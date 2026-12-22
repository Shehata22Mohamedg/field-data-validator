import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type FileInput,
  type Settings,
} from "@/lib/validation/engine";
import {
  SIEVING_SETTINGS,
  normalizeSievingSettings,
  type SievingSettings,
} from "@/lib/sieving/engine";
import { newSheet, type EntrySheet } from "@/lib/entry/sheet";
import {
  VOICE_LANGUAGES,
  VOICE_QUALITIES,
  type VoiceLanguage,
  type VoiceQuality,
} from "@/lib/entry/speech";
import {
  SETTINGS_CACHE_KEY,
  buildSettingsFile,
  fetchSettingsFile,
  parseSettingsCache,
  type SettingsSnapshot,
} from "@/lib/settings-cache";
import { makeLock, opensLock, type SettingsLock } from "@/lib/settings-lock";

// Compare in one canonical key order: a loaded file and the embedded defaults order keys differently.
const fieldKey = (s: Settings) => JSON.stringify(normalizeSettings(s));
const sievingKey = (s: SievingSettings) => JSON.stringify(normalizeSievingSettings(s));
const DEFAULT_FIELD_KEY = fieldKey(DEFAULT_SETTINGS);
const DEFAULT_SIEVING_KEY = sievingKey(SIEVING_SETTINGS);

const DRAFT_KEY = "field-entry.draft.v1";
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): Record<string, string> =>
  isRecord(v)
    ? Object.fromEntries(
        Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"),
      )
    : {};
/** The unfinished entry sheet kept on this device, or null when there is none or it cannot be read. */
function readDraft(): {
  entry: EntrySheet;
  language: VoiceLanguage | null;
  quality: VoiceQuality | null;
  words: string;
} | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
    if (!isRecord(raw) || !isRecord(raw["entry"])) return null;
    const e = raw["entry"];
    if (!Array.isArray(e["rows"]) || !Array.isArray(e["shared"])) return null;
    const language = VOICE_LANGUAGES.find((l) => l.code === raw["language"])?.code ?? null;
    return {
      language,
      quality: VOICE_QUALITIES.find((q) => q.code === raw["quality"])?.code ?? null,
      words: typeof raw["words"] === "string" ? raw["words"] : "",
      entry: {
        header: strings(e["header"]),
        shared: e["shared"].filter((k): k is string => typeof k === "string"),
        grid: typeof e["grid"] === "string" ? e["grid"] : "",
        page: typeof e["page"] === "string" ? e["page"] : "",
        rows: e["rows"].map(strings),
      },
    };
  } catch {
    return null;
  }
}

export type SettingsFileStatus = "loading" | "ready" | "offline";

interface Store {
  settings: Settings;
  setSettings: (next: Settings) => void;
  /** change the settings on a copy; only works once the settings password has been entered */
  update: (change: (draft: Settings) => void) => void;
  isDefault: boolean;
  /** the sieving validator's own settings, kept in the same settings file under "sieving" */
  sieving: SievingSettings;
  setSieving: (next: SievingSettings) => void;
  updateSieving: (change: (draft: SievingSettings) => void) => void;
  isSievingDefault: boolean;
  /** whether the published settings file could be read, or the copy kept on this device is in use */
  fileStatus: SettingsFileStatus;
  reloadSettingsFile: () => void;
  /** the file already has a password */
  hasPassword: boolean;
  /** the password was entered in this tab, so settings can be changed */
  unlocked: boolean;
  /** changes made here that are not in the published file yet */
  unpublished: boolean;
  unlock: (password: string) => Promise<boolean>;
  /** create the one password, only while the file has none; it can never be replaced in the app */
  setPassword: (password: string) => Promise<void>;
  lockSettings: () => void;
  /** the full file to download and publish */
  settingsFile: () => string;
  sievingFiles: FileInput[];
  setSievingFiles: (next: FileInput[] | ((prev: FileInput[]) => FileInput[])) => void;
  files: FileInput[];
  setFiles: (next: FileInput[] | ((prev: FileInput[]) => FileInput[])) => void;
  /** the data-entry sheet; null until the copy kept on this device has been looked up */
  entry: EntrySheet | null;
  setEntry: (next: EntrySheet | ((prev: EntrySheet) => EntrySheet)) => void;
  voiceLanguage: VoiceLanguage;
  setVoiceLanguage: (next: VoiceLanguage) => void;
  voiceQuality: VoiceQuality;
  setVoiceQuality: (next: VoiceQuality) => void;
  /** the user's own names and terms the voice notes should listen for */
  voiceWords: string;
  setVoiceWords: (next: string) => void;
}

const Ctx = createContext<Store | null>(null);

// Uploaded files and field drafts never leave the device. Settings come from the published file.
export function ValidationProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [sieving, setSievingState] = useState<SievingSettings>(SIEVING_SETTINGS);
  const [lock, setLock] = useState<SettingsLock | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [unpublished, setUnpublished] = useState(false);
  const [sievingFiles, setSievingFiles] = useState<FileInput[]>([]);
  const [files, setFiles] = useState<FileInput[]>([]);
  const [entry, setEntryState] = useState<EntrySheet | null>(null);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("english");
  const [voiceQuality, setVoiceQuality] = useState<VoiceQuality>("accurate");
  const [voiceWords, setVoiceWords] = useState("");
  const [fileStatus, setFileStatus] = useState<SettingsFileStatus>("loading");
  const editingRef = useRef(false);
  const mountedRef = useRef(true);
  editingRef.current = unlocked;

  const applySnapshot = useCallback((snapshot: SettingsSnapshot) => {
    setSettingsState(snapshot.settings);
    setSievingState(snapshot.sieving);
    setLock(snapshot.lock);
  }, []);

  const reloadSettingsFile = useCallback(async () => {
    try {
      const published = await fetchSettingsFile();
      // Never replace what an editor is working on in this tab.
      if (!mountedRef.current || editingRef.current) return;
      applySnapshot(published);
      setFileStatus("ready");
      try {
        // Only the published copy is kept for offline use, never unpublished edits.
        localStorage.setItem(SETTINGS_CACHE_KEY, buildSettingsFile(published));
      } catch {
        /* storage full or unavailable: the settings still work in this tab */
      }
    } catch {
      if (mountedRef.current) setFileStatus("offline");
    }
  }, [applySnapshot]);

  useEffect(() => {
    mountedRef.current = true;
    try {
      const cached = parseSettingsCache(localStorage.getItem(SETTINGS_CACHE_KEY));
      if (cached) applySnapshot(cached);
    } catch {
      /* validation still works with the embedded defaults */
    }
    void reloadSettingsFile();
    return () => {
      mountedRef.current = false;
    };
  }, [applySnapshot, reloadSettingsFile]);

  // The unfinished entry sheet stays on this device only; nothing goes online.
  useEffect(() => {
    const draft = readDraft();
    setEntryState(draft?.entry ?? newSheet(settings));
    if (draft?.language) setVoiceLanguage(draft.language);
    if (draft?.quality) setVoiceQuality(draft.quality);
    if (draft?.words) setVoiceWords(draft.words);
    // The entry layout follows the settings that were current when the sheet was created.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!entry) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            entry,
            language: voiceLanguage,
            quality: voiceQuality,
            words: voiceWords,
          }),
        );
      } catch {
        /* storage full or unavailable: the sheet still lives in this tab */
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [entry, voiceLanguage, voiceQuality, voiceWords]);

  const value = useMemo<Store>(
    () => ({
      settings,
      setSettings: (next) => {
        if (!unlocked) return;
        setSettingsState(next);
        setUnpublished(true);
      },
      update: (change) => {
        if (!unlocked) return;
        const draft = structuredClone(settings);
        change(draft);
        setSettingsState(draft);
        setUnpublished(true);
      },
      isDefault: fieldKey(settings) === DEFAULT_FIELD_KEY,
      sieving,
      setSieving: (next) => {
        if (!unlocked) return;
        setSievingState(next);
        setUnpublished(true);
      },
      updateSieving: (change) => {
        if (!unlocked) return;
        const draft = structuredClone(sieving);
        change(draft);
        setSievingState(draft);
        setUnpublished(true);
      },
      isSievingDefault: sievingKey(sieving) === DEFAULT_SIEVING_KEY,
      fileStatus,
      reloadSettingsFile: () => void reloadSettingsFile(),
      hasPassword: lock !== null,
      unlocked,
      unpublished,
      unlock: async (password) => {
        if (!lock || !(await opensLock(lock, password))) return false;
        setUnlocked(true);
        return true;
      },
      setPassword: async (password) => {
        if (lock) return;
        setLock(await makeLock(password));
        setUnlocked(true);
        setUnpublished(true);
      },
      lockSettings: () => setUnlocked(false),
      settingsFile: () => buildSettingsFile({ settings, sieving, lock }),
      files,
      setFiles,
      sievingFiles,
      setSievingFiles,
      entry,
      setEntry: (next) =>
        setEntryState((prev) => (typeof next === "function" ? (prev ? next(prev) : prev) : next)),
      voiceLanguage,
      setVoiceLanguage,
      voiceQuality,
      setVoiceQuality,
      voiceWords,
      setVoiceWords,
    }),
    [
      settings,
      sieving,
      files,
      sievingFiles,
      entry,
      voiceLanguage,
      voiceQuality,
      voiceWords,
      fileStatus,
      lock,
      unlocked,
      unpublished,
      reloadSettingsFile,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useValidation(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error("useValidation must be used inside ValidationProvider");
  return store;
}
