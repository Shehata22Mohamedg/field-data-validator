import { normalizeSettings, type Settings } from "@/lib/validation/engine";
import { normalizeSievingSettings, type SievingSettings } from "@/lib/sieving/engine";

export const SETTINGS_CACHE_KEY = "field-settings.shared-cache.v1";

export interface SettingsSnapshot {
  settings: Settings;
  sieving: SievingSettings;
  updatedAt: string | null;
}

/** Parse the last shared copy kept for offline use; corrupt or unavailable data falls back to defaults. */
export function parseSettingsCache(raw: string | null): SettingsSnapshot | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || !("settings" in value)) return null;
    return {
      settings: normalizeSettings(value.settings),
      sieving: normalizeSievingSettings("sieving" in value ? value.sieving : null),
      updatedAt:
        "updatedAt" in value && typeof value.updatedAt === "string" ? value.updatedAt : null,
    };
  } catch {
    return null;
  }
}

export function serializeSettingsCache(snapshot: SettingsSnapshot): string {
  return JSON.stringify(snapshot);
}
