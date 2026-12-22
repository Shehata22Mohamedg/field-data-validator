import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ValidationProvider, useValidation } from "@/components/validation-store";
import { DEFAULT_SETTINGS } from "@/lib/validation/engine";
import { SIEVING_SETTINGS } from "@/lib/sieving/engine";
import { buildSettingsFile, parseSettingsFile } from "@/lib/settings-cache";
import { makeLock } from "@/lib/settings-lock";

const wrapper = ({ children }: { children: ReactNode }) => (
  <ValidationProvider>{children}</ValidationProvider>
);

async function publish(withLock: boolean) {
  const body = buildSettingsFile({
    settings: { ...DEFAULT_SETTINGS, sheetName: "Published Field" },
    sieving: SIEVING_SETTINGS,
    lock: withLock ? await makeLock("test only password") : null,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status: 200 })),
  );
}

describe("password-protected settings file", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("is read-only without the password and editable with it", async () => {
    await publish(true);
    const { result } = renderHook(() => useValidation(), { wrapper });
    await waitFor(() => expect(result.current.fileStatus).toBe("ready"));
    expect(result.current.settings.sheetName).toBe("Published Field");
    expect(result.current.hasPassword).toBe(true);

    const before = result.current.settings;
    const beforeSieving = result.current.sieving;
    act(() => {
      result.current.update((draft) => void (draft.sheetName = "Not allowed"));
      result.current.setSettings({ ...before, sheetName: "Not allowed" });
      result.current.updateSieving((draft) => void (draft.sheetName = "Not allowed"));
      result.current.setSieving({ ...beforeSieving, sheetName: "Not allowed" });
    });
    expect(result.current.settings).toBe(before);
    expect(result.current.sieving).toBe(beforeSieving);

    let opened = true;
    await act(async () => void (opened = await result.current.unlock("wrong password")));
    expect(opened).toBe(false);
    expect(result.current.unlocked).toBe(false);

    await act(async () => void (opened = await result.current.unlock("test only password")));
    expect(opened).toBe(true);
    act(() => result.current.update((draft) => void (draft.sheetName = "Changed Field")));
    act(() => result.current.updateSieving((draft) => void (draft.sheetName = "Changed Sieving")));
    expect(result.current.unpublished).toBe(true);

    const file = parseSettingsFile(JSON.parse(result.current.settingsFile()));
    expect(file.settings.sheetName).toBe("Changed Field");
    expect(file.sieving.sheetName).toBe("Changed Sieving");
    expect(file.lock).not.toBeNull();
    // the one password cannot be replaced in the app, even after unlocking
    await act(async () => result.current.setPassword("another password"));
    expect(parseSettingsFile(JSON.parse(result.current.settingsFile())).lock).toEqual(file.lock);
    act(() => result.current.lockSettings());
    await act(async () => void (opened = await result.current.unlock("another password")));
    expect(opened).toBe(false);
    // unpublished edits are never kept on the device
    expect(localStorage.getItem("field-settings.file-cache.v1")).toContain("Published Field");
  });

  it("lets the first editor create the password when the file has none", async () => {
    await publish(false);
    const { result } = renderHook(() => useValidation(), { wrapper });
    await waitFor(() => expect(result.current.fileStatus).toBe("ready"));
    expect(result.current.hasPassword).toBe(false);
    expect(result.current.isSievingDefault).toBe(true);
    act(() => result.current.update((draft) => void (draft.sheetName = "Not allowed")));
    expect(result.current.settings.sheetName).toBe("Published Field");
    await act(async () => result.current.setPassword("test only password"));
    expect(result.current.unlocked).toBe(true);
    expect(parseSettingsFile(JSON.parse(result.current.settingsFile())).lock).not.toBeNull();
  });

  it("uses the copy kept on the device when the site cannot be reached", async () => {
    localStorage.setItem(
      "field-settings.file-cache.v1",
      buildSettingsFile({
        settings: { ...DEFAULT_SETTINGS, sheetName: "Kept Field" },
        sieving: SIEVING_SETTINGS,
        lock: null,
      }),
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { result } = renderHook(() => useValidation(), { wrapper });
    await waitFor(() => expect(result.current.fileStatus).toBe("offline"));
    expect(result.current.settings.sheetName).toBe("Kept Field");
  });
});
