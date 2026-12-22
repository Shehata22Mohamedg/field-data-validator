import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidationProvider, useValidation } from "@/components/validation-store";

const shared = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/shared-settings", () => ({
  loadSharedSettings: shared.load,
  saveSharedSettings: shared.save,
}));
vi.mock("@/integrations/supabase/client", () => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  return { supabase: { channel: vi.fn(() => channel), removeChannel: vi.fn() } };
});

describe("shared settings synchronization", () => {
  beforeEach(() => {
    shared.load.mockReset().mockResolvedValue(null);
    shared.save.mockReset().mockImplementation(async (snapshot) => ({
      ...snapshot,
      updatedAt: "2026-12-22T11:15:00.000Z",
    }));
    localStorage.clear();
  });

  it("automatically saves both settings sets after an authorized change", async () => {
    const { result } = renderHook(() => useValidation(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ValidationProvider editor={{ userId: "editor-user-id", canEdit: true }}>
          {children}
        </ValidationProvider>
      ),
    });
    await waitFor(() => expect(shared.load).toHaveBeenCalledOnce());

    act(() => result.current.update((draft) => void (draft.sheetName = "Shared Field")));
    act(() => result.current.updateSieving((draft) => void (draft.sheetName = "Shared Sieving")));

    await waitFor(() => expect(shared.save).toHaveBeenCalledOnce());
    expect(shared.save).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({ sheetName: "Shared Field" }),
        sieving: expect.objectContaining({ sheetName: "Shared Sieving" }),
      }),
      "editor-user-id",
    );
    await waitFor(() => expect(result.current.sharedStatus).toBe("saved"));
  });

  it.each([null, { userId: "unapproved-user", canEdit: false }])(
    "does not change or save settings for an unapproved user (%j)",
    async (editor) => {
      const { result } = renderHook(() => useValidation(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <ValidationProvider editor={editor}>{children}</ValidationProvider>
        ),
      });
      await waitFor(() => expect(result.current.sharedStatus).toBe("ready"));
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
      expect(shared.save).not.toHaveBeenCalled();
    },
  );
});
