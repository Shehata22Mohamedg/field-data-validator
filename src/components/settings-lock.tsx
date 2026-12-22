import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useValidation } from "@/components/validation-store";
import { SETTINGS_FILE_NAME } from "@/lib/settings-cache";

const input = "mt-1 block rounded-md border border-input bg-background px-3 py-2";

/** Read-only until the one password kept inside the settings file is entered; the app never creates or changes it. */
export function SettingsLock({ onDownload }: { onDownload: () => void }) {
  const { hasPassword, unlocked, unpublished, unlock, lockSettings, fileStatus } = useValidation();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!(await unlock(password))) {
        setError("Incorrect password.");
        return;
      }
      setPassword("");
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
            Everyone can read the settings. Changing them needs the one settings password, which
            cannot be created or changed in the app.
            {!hasPassword &&
              fileStatus !== "loading" &&
              " The settings file has no password yet, so the settings cannot be changed."}
            {fileStatus === "offline" &&
              " The site’s settings file cannot be reached, so the last copy kept on this device is in use."}
          </p>
        </div>
        {unlocked && (
          <Button variant="outline" onClick={lockSettings}>
            Lock settings
          </Button>
        )}
      </div>
      {fileStatus !== "loading" && hasPassword && !unlocked && (
        <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Settings password
            <input
              className={input}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <Button disabled={busy}>Unlock settings</Button>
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
