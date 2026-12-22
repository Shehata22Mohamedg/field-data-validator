import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { appPath } from "@/lib/app-path";
import { Button } from "@/components/ui/button";

type Access = { user: User | null; canEdit: boolean; loading: boolean; error: string };
const Context = createContext<Access>({ user: null, canEdit: false, loading: true, error: "" });
export const useSettingsAuth = () => useContext(Context);

/** One identity listener for the app. Permissions always come from Cloud, never device storage. */
export function SettingsAuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [access, setAccess] = useState<Access>({
    user: null,
    canEdit: false,
    loading: true,
    error: "",
  });
  useEffect(() => {
    let active = true;
    let revision = 0;
    async function refresh() {
      const current = ++revision;
      setAccess({ user: null, canEdit: false, loading: true, error: "" });
      try {
        const { data, error } = await supabase.auth.getUser();
        if (error && error.name !== "AuthSessionMissingError") throw error;
        const user = data.user;
        let canEdit = false;
        if (user) {
          const roles = await supabase.from("user_roles").select("role").eq("user_id", user.id);
          if (roles.error) throw roles.error;
          canEdit = roles.data.some(({ role }) => role === "admin" || role === "settings_editor");
        }
        if (active && current === revision) setAccess({ user, canEdit, loading: false, error: "" });
      } catch {
        if (active && current === revision)
          setAccess({
            user: null,
            canEdit: false,
            loading: false,
            error: "Sign-in permissions could not be checked. Settings remain read-only.",
          });
      }
    }
    void refresh();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      // Do not call another auth method inside the auth client's locked callback.
      setAccess({ user: null, canEdit: false, loading: true, error: "" });
      setTimeout(() => {
        if (active) void refresh();
      }, 0);
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => {
      active = false;
      revision++;
      data.subscription.unsubscribe();
    };
  }, [queryClient, router]);
  return <Context.Provider value={access}>{children}</Context.Provider>;
}

export function SettingsSignIn() {
  const access = useSettingsAuth();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (creating) {
        const result = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: new URL(appPath("/settings"), window.location.origin).href },
        });
        if (result.error) throw result.error;
        setNotice(
          result.data.session
            ? "Account created. Editing still requires administrator approval."
            : "Check your email to confirm your account, then sign in. Editing requires administrator approval.",
        );
      } else {
        const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (result.error) throw result.error;
      }
      setPassword("");
    } catch {
      setError(
        creating
          ? "Could not create the account. Check your email and password, or try again later."
          : "Could not sign in. Check your email and password and confirm your email first.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      const result = await supabase.auth.signOut();
      if (result.error) throw result.error;
    } catch {
      setError("Could not sign out. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mb-6 rounded-md border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">
            Settings are {access.canEdit ? "editable" : "read-only"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Everyone can view settings. Only approved signed-in editors can change the shared
            version. No profiles are stored.
          </p>
        </div>
        {access.user && (
          <Button variant="outline" disabled={busy} onClick={() => void signOut()}>
            Sign out
          </Button>
        )}
      </div>
      {access.loading ? (
        <p role="status" className="mt-3 text-sm">
          Checking sign-in permissions…
        </p>
      ) : access.user ? (
        <p className="mt-3 text-sm">
          Signed in as {access.user.email}.{" "}
          {access.canEdit
            ? "Changes save automatically online."
            : "Your account has not been approved to edit settings."}
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 block rounded-md border border-input bg-background px-3 py-2"
            />
          </label>
          <label className="text-sm">
            Password
            <input
              type="password"
              autoComplete={creating ? "new-password" : "current-password"}
              minLength={creating ? 8 : undefined}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 block rounded-md border border-input bg-background px-3 py-2"
            />
          </label>
          <Button disabled={busy}>{creating ? "Create account" : "Sign in to edit"}</Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setCreating(!creating);
              setError("");
              setNotice("");
            }}
          >
            {creating ? "Use existing account" : "New editor account"}
          </Button>
        </form>
      )}
      {(error || access.error) && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error || access.error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm">
          {notice}
        </p>
      )}
    </section>
  );
}
