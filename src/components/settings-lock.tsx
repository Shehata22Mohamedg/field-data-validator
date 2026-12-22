import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { passwordDigest, SETTINGS_LOCK_KEY, validLock } from "@/lib/settings-lock";

export function SettingsLock({
  unlocked,
  onChange,
}: {
  unlocked: boolean;
  onChange: (value: boolean) => void;
}) {
  const [lock, setLock] = useState<{ salt: string; digest: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(SETTINGS_LOCK_KEY) ?? "null");
      if (validLock(raw)) setLock(raw);
    } catch {
      /* settings stay read-only */
    }
    setReady(true);
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!lock && (password.length < 4 || password !== confirm)) {
        setError("Use at least 4 characters and enter the same password twice.");
        return;
      }
      if (lock) {
        if ((await passwordDigest(password, lock.salt)) !== lock.digest) {
          setError("Incorrect password.");
          return;
        }
      } else {
        const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        const next = { salt, digest: await passwordDigest(password, salt) };
        localStorage.setItem(SETTINGS_LOCK_KEY, JSON.stringify(next));
        setLock(next);
      }
      setPassword("");
      setConfirm("");
      onChange(true);
    } catch {
      setError("Could not access this device’s password storage. Settings remain read-only.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mb-6 rounded-md border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Settings are {unlocked ? "unlocked" : "read-only"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Offline editing lock on this device only. Settings remain visible; this is not secure
            access protection.
          </p>
        </div>
        {unlocked && (
          <Button variant="outline" onClick={() => onChange(false)}>
            Lock settings
          </Button>
        )}
      </div>
      {ready && !unlocked && (
        <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            {lock ? "Settings password" : "Create settings password"}
            <input
              className="mt-1 block rounded-md border border-input bg-background px-3 py-2"
              type="password"
              autoComplete={lock ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {!lock && (
            <label className="text-sm">
              Confirm settings password
              <input
                className="mt-1 block rounded-md border border-input bg-background px-3 py-2"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </label>
          )}
          <Button disabled={busy}>{lock ? "Unlock settings" : "Set password and unlock"}</Button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
