import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/validation/engine";
import { SIEVING_SETTINGS } from "@/lib/sieving/engine";
import { buildSettingsFile, parseSettingsCache, parseSettingsFile } from "@/lib/settings-cache";

const lock = { salt: "test salt", digest: "a".repeat(64) };

describe("settings file", () => {
  it("keeps both settings sets and the password lock through a download and reload", () => {
    const raw = buildSettingsFile({
      settings: { ...DEFAULT_SETTINGS, sheetName: "File Field" },
      sieving: { ...SIEVING_SETTINGS, sheetName: "File Sieving" },
      lock,
    });
    const file = parseSettingsCache(raw);
    expect(file?.settings.sheetName).toBe("File Field");
    expect(file?.sieving.sheetName).toBe("File Sieving");
    expect(file?.lock).toEqual(lock);
  });

  it("uses defaults for a missing sieving set, no lock without a valid one, and rejects unreadable data", () => {
    const file = parseSettingsFile({ ...DEFAULT_SETTINGS, lock: { salt: "x", digest: "bad" } });
    expect(file.sieving).toEqual(SIEVING_SETTINGS);
    expect(file.lock).toBeNull();
    expect(parseSettingsCache("not json")).toBeNull();
    expect(parseSettingsCache(null)).toBeNull();
  });

  it("the file published with the site is readable", () => {
    const raw: unknown = JSON.parse(readFileSync("public/validation_settings.json", "utf8"));
    const file = parseSettingsFile(raw);
    expect(file.settings.columns.length).toBeGreaterThan(0);
    expect(file.sieving.columns.length).toBeGreaterThan(0);
  });
});
