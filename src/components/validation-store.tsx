import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { DEFAULT_SETTINGS, type FileInput, type Settings } from "@/lib/validation/engine";
import { SIEVING_SETTINGS, type SievingSettings } from "@/lib/sieving/engine";
import { newSheet, type EntrySheet } from "@/lib/entry/sheet";
import {
  VOICE_LANGUAGES,
  VOICE_QUALITIES,
  type VoiceLanguage,
  type VoiceQuality,
} from "@/lib/entry/speech";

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

interface Store {
  settings: Settings;
  setSettings: (next: Settings) => void;
  /** change the settings on a copy */
  update: (change: (draft: Settings) => void) => void;
  isDefault: boolean;
  /** the sieving validator's own settings, kept in the same settings file under "sieving" */
  sieving: SievingSettings;
  setSieving: (next: SievingSettings) => void;
  updateSieving: (change: (draft: SievingSettings) => void) => void;
  isSievingDefault: boolean;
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

// Settings, uploaded files and the entry sheet live here so they survive moving between screens.
export function ValidationProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [sieving, setSieving] = useState<SievingSettings>(SIEVING_SETTINGS);
  const [sievingFiles, setSievingFiles] = useState<FileInput[]>([]);
  const [files, setFiles] = useState<FileInput[]>([]);
  const [entry, setEntryState] = useState<EntrySheet | null>(null);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("english");
  const [voiceQuality, setVoiceQuality] = useState<VoiceQuality>("accurate");
  const [voiceWords, setVoiceWords] = useState("");

  // The unfinished entry sheet stays on this device only (the user chose this); nothing goes online.
  useEffect(() => {
    const draft = readDraft();
    setEntryState(draft?.entry ?? newSheet(DEFAULT_SETTINGS));
    if (draft?.language) setVoiceLanguage(draft.language);
    if (draft?.quality) setVoiceQuality(draft.quality);
    if (draft?.words) setVoiceWords(draft.words);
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
      setSettings,
      update: (change) => {
        const draft = structuredClone(settings);
        change(draft);
        setSettings(draft);
      },
      isDefault: settings === DEFAULT_SETTINGS,
      sieving,
      setSieving,
      updateSieving: (change) => {
        const draft = structuredClone(sieving);
        change(draft);
        setSieving(draft);
      },
      isSievingDefault: sieving === SIEVING_SETTINGS,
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
    [settings, sieving, files, sievingFiles, entry, voiceLanguage, voiceQuality, voiceWords],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useValidation(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error("useValidation must be used inside ValidationProvider");
  return store;
}
