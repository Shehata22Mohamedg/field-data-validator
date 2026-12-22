import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/validation/engine";
import { SIEVING_SETTINGS } from "@/lib/sieving/engine";
import { parseSettingsCache, serializeSettingsCache } from "@/lib/settings-cache";

describe("offline settings cache", () => {
  it("restores both complete settings sets and their shared revision time", () => {
    const raw = serializeSettingsCache({
      settings: { ...DEFAULT_SETTINGS, sheetName: "Cached Field" },
      sieving: { ...SIEVING_SETTINGS, sheetName: "Cached Sieving" },
      updatedAt: "2026-12-22T11:00:00.000Z",
    });
    const cached = parseSettingsCache(raw);
    expect(cached?.settings.sheetName).toBe("Cached Field");
    expect(cached?.sieving.sheetName).toBe("Cached Sieving");
    expect(cached?.updatedAt).toBe("2026-12-22T11:00:00.000Z");
  });

  it("uses defaults for a missing sieving set and rejects unreadable cache data", () => {
    const cached = parseSettingsCache(JSON.stringify({ settings: DEFAULT_SETTINGS }));
    expect(cached?.sieving).toEqual(SIEVING_SETTINGS);
    expect(parseSettingsCache("not json")).toBeNull();
    expect(parseSettingsCache(null)).toBeNull();
  });
});
