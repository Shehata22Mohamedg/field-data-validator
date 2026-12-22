import { normalizeSettings, type Settings } from "@/lib/validation/engine";
import { normalizeSievingSettings, type SievingSettings } from "@/lib/sieving/engine";
import { validLock, type SettingsLock } from "@/lib/settings-lock";
import { appPath } from "@/lib/app-path";

/** The one settings file published with the site; the Python scripts read the same file. */
export const SETTINGS_FILE_NAME = "validation_settings.json";
export const SETTINGS_CACHE_KEY = "field-settings.file-cache.v1";

export interface SettingsSnapshot {
  settings: Settings;
  sieving: SievingSettings;
  /** null until a password has been created for the file */
  lock: SettingsLock | null;
}

/** Read a settings file: field settings at the top level, sieving under "sieving", password under "lock". */
export function parseSettingsFile(raw: unknown): SettingsSnapshot {
  const has = (key: string): unknown =>
    typeof raw === "object" && raw !== null && key in raw
      ? (raw as Record<string, unknown>)[key]
      : null;
  const lock = has("lock");
  return {
    settings: normalizeSettings(raw),
    sieving: normalizeSievingSettings(has("sieving")),
    lock: validLock(lock) ? { salt: lock.salt, digest: lock.digest } : null,
  };
}

export function buildSettingsFile(snapshot: SettingsSnapshot): string {
  return JSON.stringify(
    {
      ...snapshot.settings,
      sieving: snapshot.sieving,
      ...(snapshot.lock ? { lock: snapshot.lock } : {}),
    },
    null,
    1,
  );
}

/** Parse the last published copy kept for offline use; unreadable data falls back to defaults. */
export function parseSettingsCache(raw: string | null): SettingsSnapshot | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return parseSettingsFile(value);
  } catch {
    return null;
  }
}

/** Fetch the settings file published with the site, always asking for the newest copy. */
export async function fetchSettingsFile(): Promise<SettingsSnapshot> {
  const response = await fetch(appPath(SETTINGS_FILE_NAME), { cache: "no-store" });
  if (!response.ok) throw new Error(`Settings file: ${response.status}`);
  const raw: unknown = await response.json();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error("Settings file is not an object");
  return parseSettingsFile(raw);
}
