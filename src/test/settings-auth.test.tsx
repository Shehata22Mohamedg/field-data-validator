import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { SettingsAuthProvider, useSettingsAuth } from "@/components/settings-auth";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), roles: vi.fn(), invalidate: vi.fn() }));
vi.mock("@tanstack/react-router", () => {
  const router = { invalidate: mocks.invalidate };
  return { useRouter: () => router };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: vi.fn(() => ({ select: vi.fn(() => ({ eq: mocks.roles })) })),
  },
}));

describe("settings sign-in permissions", () => {
  beforeEach(() => {
    mocks.getUser
      .mockReset()
      .mockResolvedValue({
        data: { user: { id: "user-id", email: "editor@example.test" } },
        error: null,
      });
    mocks.roles.mockReset().mockResolvedValue({ data: [], error: null });
  });
  it.each(["admin", "settings_editor"])("allows the Cloud-approved %s to edit", async (role) => {
    mocks.roles.mockResolvedValue({ data: [{ role }], error: null });
    const queryClient = new QueryClient();
    const { result } = renderHook(useSettingsAuth, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <SettingsAuthProvider>{children}</SettingsAuthProvider>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.canEdit).toBe(true);
    expect(mocks.roles).toHaveBeenCalledWith("user_id", "user-id");
  });
  it("keeps a signed-in account without a role read-only", async () => {
    const queryClient = new QueryClient();
    const { result } = renderHook(useSettingsAuth, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <SettingsAuthProvider>{children}</SettingsAuthProvider>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user?.id).toBe("user-id");
    expect(result.current.canEdit).toBe(false);
  });
  it("fails closed when Cloud cannot verify permissions", async () => {
    mocks.roles.mockResolvedValue({ data: null, error: { message: "Offline" } });
    const queryClient = new QueryClient();
    const { result } = renderHook(useSettingsAuth, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <SettingsAuthProvider>{children}</SettingsAuthProvider>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.canEdit).toBe(false);
    expect(result.current.error).toContain("read-only");
  });
});
