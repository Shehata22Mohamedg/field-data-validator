import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { DEFAULT_SETTINGS, type FileInput, type Settings } from "@/lib/validation/engine";

interface Store {
  settings: Settings;
  setSettings: (next: Settings) => void;
  /** change the settings on a copy */
  update: (change: (draft: Settings) => void) => void;
  isDefault: boolean;
  files: FileInput[];
  setFiles: (next: FileInput[] | ((prev: FileInput[]) => FileInput[])) => void;
}

const Ctx = createContext<Store | null>(null);

// Settings and uploaded files live here so they survive moving between the two screens.
export function ValidationProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [files, setFiles] = useState<FileInput[]>([]);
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
      files,
      setFiles,
    }),
    [settings, files],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useValidation(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error("useValidation must be used inside ValidationProvider");
  return store;
}
