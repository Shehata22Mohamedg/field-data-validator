import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useValidation } from "@/components/validation-store";
import { MIN_PASSWORD_LENGTH } from "@/lib/settings-lock";
import { SETTINGS_FILE_NAME } from "@/lib/settings-cache";

const input = "mt-1 block rounded-md border border-input bg-background px-3 py-2";

/** Read-only until the password kept inside the settings file is entered. */
export function SettingsLock({ onDownload }: { onDownload: () => void }) {
  const { hasPassword, unlocked, unpublished, unlock, setPassword, lockSettings, fileStatus } =
    useValidation();
  const [password, setPasswordText] = useState("");
  const [confirm, setConfirm] = useState("");
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = !hasPassword || (unlocked && changing);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (creating) {
        if (password.length < MIN_PASSWORD_LENGTH || password !== confirm) {
          setError(
            `Use at least ${MIN_PASSWORD_LENGTH} characters and enter the same password twice.`,
          );
          return;
        }
        await setPassword(password);
        setChanging(false);
      } else if (!(await unlock(password))) {
        setError("Incorrect password.");
        return;
      }
      setPasswordText("");
      setConfirm("");
    } catch {
      setError("The password could not be checked on this device. Settings remain read-only.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6 rounded-md border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Settings are {unlocked ? "unlocked" : "read-only"}</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Everyone can read the settings. Changing them needs the settings password.
            {fileStatus === "offline" && " The site’s settings file cannot be reached, so the last copy kept on this device is in use."}
          </p>
        </div>
        {unlocked && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setChanging(!changing)}>
              {changing ? "Keep password" : "Change password"}
            </Button>
            <Button variant="outline" onClick={lockSettings}>
              Lock settings
            </Button>
          </div>
        )}
      </div>
      {fileStatus !== "loading" && (!unlocked || changing) && (
        <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            {creating ? "New settings password" : "Settings password"}
            <input
              className={input}
              type="password"
              autoComplete={creating ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPasswordText(e.target.value)}
              required
            />
          </label>
          {creating && (
            <label className="text-sm">
              Confirm settings password
              <input
                className={input}
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </label>
          )}
          <Button disabled={busy}>
            {creating ? (changing ? "Save new password" : "Set password and unlock") : "Unlock settings"}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {unpublished && (
        <div role="status" className="mt-4 rounded-md border border-border bg-muted p-3 text-sm">
          <p>
            Your changes work in this browser tab only. To give them to everyone, download the
            settings file and replace <strong>public/{SETTINGS_FILE_NAME}</strong> on GitHub.
          </p>
          <Button size="sm" className="mt-2" onClick={onDownload}>
            Download settings file
          </Button>
        </div>
      )}
    </section>
  );
}
