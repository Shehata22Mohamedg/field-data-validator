import { useEffect, useState } from "react";
import { CheckCircle2, Download, Loader2, Mic } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useValidation } from "@/components/validation-store";
import {
  VOICE_DOWNLOAD_MB,
  VOICE_LANGUAGES,
  onVoiceStatus,
  prepareVoice,
  voiceStatus,
  voiceWasPrepared,
  type VoiceStatus,
} from "@/lib/entry/speech";

/** Language of the voice notes and the one-time download that makes them work without internet. */
export function VoiceSetup() {
  const { voiceLanguage, setVoiceLanguage } = useValidation();
  const [status, setStatus] = useState<VoiceStatus>({ state: "idle" });
  const [prepared, setPrepared] = useState(false);
  useEffect(() => {
    setStatus(voiceStatus());
    setPrepared(voiceWasPrepared());
    return onVoiceStatus((s) => {
      setStatus(s);
      if (s.state === "ready") setPrepared(true);
    });
  }, []);

  const loading = status.state === "loading";
  return (
    <section
      aria-label="Voice notes"
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-md border border-border bg-card px-4 py-3 sm:flex sm:flex-wrap"
    >
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <Mic className="size-4 shrink-0 text-primary" />
        <span className="min-w-0">
          <span className="font-medium">Voice notes</span>{" "}
          <span className="text-muted-foreground" data-testid="voice-status">
            {loading
              ? `Getting ready${status.percent === null ? "…" : ` ${status.percent}%`}`
              : prepared
                ? "Ready — works without internet on this device"
                : `One-time download of about ${VOICE_DOWNLOAD_MB} MB, then works without internet`}
          </span>
        </span>
      </div>
      <select
        aria-label="Language you speak the notes in"
        value={voiceLanguage}
        onChange={(e) => {
          const next = VOICE_LANGUAGES.find((l) => l.code === e.target.value);
          if (next) setVoiceLanguage(next.code);
        }}
        className="h-9 shrink-0 rounded-md border border-input bg-card px-2 text-sm"
      >
        {VOICE_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
      {prepared && !loading ? (
        <span className="col-span-full flex items-center gap-1 text-sm text-success sm:ml-auto">
          <CheckCircle2 className="size-4" /> Downloaded
        </span>
      ) : (
        <Button
          variant="outline"
          size="sm"
          className="col-span-full sm:ml-auto"
          disabled={loading}
          onClick={() =>
            void prepareVoice().catch(() =>
              toast.error(
                "The voice download did not finish. Check the internet connection and try again.",
              ),
            )
          }
        >
          {loading ? <Loader2 className="animate-spin" /> : <Download />} Get voice notes ready
        </Button>
      )}
    </section>
  );
}
