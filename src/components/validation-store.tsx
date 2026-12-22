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

import { DEFAULT_SETTINGS, type FileInput, type Settings } from "@/lib/validation/engine";
import { SIEVING_SETTINGS, type SievingSettings } from "@/lib/sieving/engine";
import { newSheet, type EntrySheet } from "@/lib/entry/sheet";
import {
  VOICE_LANGUAGES,
  VOICE_QUALITIES,
  type VoiceLanguage,
  type VoiceQuality,
} from "@/lib/entry/speech";
import {
  SETTINGS_CACHE_KEY,
  parseSettingsCache,
  serializeSettingsCache,
  type SettingsSnapshot,
} from "@/lib/settings-cache";
import { loadSharedSettings, saveSharedSettings } from "@/lib/shared-settings";
import { supabase } from "@/integrations/supabase/client";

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

export type SharedSettingsStatus = "loading" | "ready" | "saving" | "saved" | "offline" | "error";

interface Store {
  settings: Settings;
  setSettings: (next: Settings) => void;
  /** change the settings on a copy and automatically save the shared version */
  update: (change: (draft: Settings) => void) => void;
  isDefault: boolean;
  /** the sieving validator's own settings, kept in the same settings file under "sieving" */
  sieving: SievingSettings;
  setSieving: (next: SievingSettings) => void;
  updateSieving: (change: (draft: SievingSettings) => void) => void;
  isSievingDefault: boolean;
  sharedStatus: SharedSettingsStatus;
  sharedError: string;
  sharedUpdatedAt: string | null;
  retrySharedSettings: () => void;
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

// Uploaded files and field drafts never leave the device. Only the two settings sets are shared.
export function ValidationProvider({
  children,
  editor,
}: {
  children: ReactNode;
  /** A verified administrator/settings editor supplied by the auth provider. */
  editor?: { userId: string; canEdit: boolean } | null;
}) {
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [sieving, setSievingState] = useState<SievingSettings>(SIEVING_SETTINGS);
  const [sievingFiles, setSievingFiles] = useState<FileInput[]>([]);
  const [files, setFiles] = useState<FileInput[]>([]);
  const [entry, setEntryState] = useState<EntrySheet | null>(null);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("english");
  const [voiceQuality, setVoiceQuality] = useState<VoiceQuality>("accurate");
  const [voiceWords, setVoiceWords] = useState("");
  const [sharedStatus, setSharedStatus] = useState<SharedSettingsStatus>("loading");
  const [sharedError, setSharedError] = useState("");
  const [sharedUpdatedAt, setSharedUpdatedAt] = useState<string | null>(null);
  const [cacheReady, setCacheReady] = useState(false);
  const [saveRevision, setSaveRevision] = useState(0);
  const settingsRef = useRef(settings);
  const sievingRef = useRef(sieving);
  const revisionRef = useRef(0);
  const dirtyRef = useRef(false);
  const mountedRef = useRef(true);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  settingsRef.current = settings;
  sievingRef.current = sieving;

  const applySnapshot = useCallback((snapshot: SettingsSnapshot) => {
    setSettingsState(snapshot.settings);
    setSievingState(snapshot.sieving);
    setSharedUpdatedAt(snapshot.updatedAt);
  }, []);

  const refreshShared = useCallback(async () => {
    if (dirtyRef.current) return;
    try {
      const remote = await loadSharedSettings();
      if (!mountedRef.current || dirtyRef.current) return;
      if (remote) applySnapshot(remote);
      setSharedStatus("ready");
      setSharedError("");
    } catch {
      if (!mountedRef.current) return;
      setSharedStatus("offline");
      setSharedError(
        "Shared settings cannot be reached. The last copy saved on this device is in use.",
      );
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
    setCacheReady(true);
    void refreshShared();
    const channel = supabase
      .channel(`shared-settings-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "shared_settings", filter: "id=eq.1" },
        () => void refreshShared(),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "shared_settings", filter: "id=eq.1" },
        () => void refreshShared(),
      )
      .subscribe();
    return () => {
      mountedRef.current = false;
      supabase.removeChannel(channel);
    };
  }, [applySnapshot, refreshShared]);

  // Cache the last shared copy for offline validation, without caching uploaded field data.
  useEffect(() => {
    if (!cacheReady) return;
    try {
      localStorage.setItem(
        SETTINGS_CACHE_KEY,
        serializeSettingsCache({ settings, sieving, updatedAt: sharedUpdatedAt }),
      );
    } catch {
      /* storage full or unavailable: settings still live in this tab and online */
    }
  }, [settings, sieving, sharedUpdatedAt, cacheReady]);

  const markChanged = useCallback(() => {
    dirtyRef.current = true;
    revisionRef.current += 1;
    setSaveRevision(revisionRef.current);
  }, []);

  // Signing out or losing permission must not carry an unsent edit into another account.
  useEffect(() => {
    if (editor?.canEdit) return;
    if (dirtyRef.current) {
      dirtyRef.current = false;
      revisionRef.current += 1;
      setSaveRevision(0);
      void refreshShared();
    }
  }, [editor?.canEdit, editor?.userId, refreshShared]);

  // Serialize writes so a slower older request can never overwrite a newer edit.
  useEffect(() => {
    if (!saveRevision || !editor?.canEdit || !editor.userId) return;
    const revision = saveRevision;
    setSharedStatus("saving");
    setSharedError("");
    const timer = setTimeout(() => {
      const run = async () => {
        try {
          const saved = await saveSharedSettings(
            { settings: settingsRef.current, sieving: sievingRef.current },
            editor.userId,
          );
          if (!mountedRef.current) return;
          setSharedUpdatedAt(saved.updatedAt);
          if (revision === revisionRef.current) {
            dirtyRef.current = false;
            setSharedStatus("saved");
            setSharedError("");
          }
        } catch {
          if (!mountedRef.current || revision !== revisionRef.current) return;
          setSharedStatus("error");
          setSharedError(
            "This change is saved on this device but could not be shared. Check your connection and try again.",
          );
        }
      };
      saveChainRef.current = saveChainRef.current.then(run, run);
    }, 500);
    return () => clearTimeout(timer);
  }, [saveRevision, editor?.canEdit, editor?.userId]);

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
        if (!editor?.canEdit) return;
        setSettingsState(next);
        markChanged();
      },
      update: (change) => {
        if (!editor?.canEdit) return;
        const draft = structuredClone(settings);
        change(draft);
        setSettingsState(draft);
        markChanged();
      },
      isDefault: JSON.stringify(settings) === JSON.stringify(DEFAULT_SETTINGS),
      sieving,
      setSieving: (next) => {
        if (!editor?.canEdit) return;
        setSievingState(next);
        markChanged();
      },
      updateSieving: (change) => {
        if (!editor?.canEdit) return;
        const draft = structuredClone(sieving);
        change(draft);
        setSievingState(draft);
        markChanged();
      },
      isSievingDefault: JSON.stringify(sieving) === JSON.stringify(SIEVING_SETTINGS),
      sharedStatus,
      sharedError,
      sharedUpdatedAt,
      retrySharedSettings: () => {
        if (dirtyRef.current && editor?.canEdit && editor.userId) {
          revisionRef.current += 1;
          setSaveRevision(revisionRef.current);
        } else {
          dirtyRef.current = false;
          void refreshShared();
        }
      },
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
      sharedStatus,
      sharedError,
      sharedUpdatedAt,
      markChanged,
      refreshShared,
      editor?.canEdit,
      editor?.userId,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useValidation(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error("useValidation must be used inside ValidationProvider");
  return store;
}
