import { useEffect, useState } from "react";
import { CheckCircle2, Download, Loader2, Mic } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useValidation } from "@/components/validation-store";
import {
  VOICE_LANGUAGES,
  VOICE_QUALITIES,
  onVoiceStatus,
  prepareVoice,
  voiceModel,
  voiceStatus,
  voiceWasPrepared,
  type VoiceStatus,
} from "@/lib/entry/speech";

const select = "h-9 min-w-0 rounded-md border border-input bg-card px-2 text-sm";

/** How the voice notes listen: language, accuracy, the user's own words, and the one-time download. */
export function VoiceSetup() {
  const {
    voiceLanguage,
    setVoiceLanguage,
    voiceQuality,
    setVoiceQuality,
    voiceWords,
    setVoiceWords,
  } = useValidation();
  const model = voiceModel(voiceLanguage, voiceQuality);
  const [status, setStatus] = useState<VoiceStatus>({ state: "idle" });
  const [prepared, setPrepared] = useState(false);
  useEffect(() => {
    setStatus(voiceStatus());
    setPrepared(voiceWasPrepared(model));
    return onVoiceStatus((next) => {
      setStatus(next);
      if (next.state === "ready" && next.key === model.key) setPrepared(true);
    });
    // The model key is stable; download progress never needs to re-run the storage lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.key]);

  const loading = status.state === "loading" && status.key === model.key;
  return (
    <section
      aria-label="Voice notes"
      className="space-y-3 rounded-md border border-border bg-card px-4 py-3"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <Mic className="size-4 shrink-0 text-primary" />
          <span className="min-w-0">
            <span className="font-medium">Voice notes</span>{" "}
            <span className="text-muted-foreground" data-testid="voice-status">
              {loading
                ? `Getting ready${status.percent === null ? "…" : ` ${status.percent}%`}`
                : prepared
                  ? "Ready — works without internet on this device"
                  : `One-time download of about ${model.megabytes} MB, then works without internet`}
            </span>
          </span>
        </div>
        {prepared && !loading ? (
          <span className="flex shrink-0 items-center gap-1 text-sm text-success">
            <CheckCircle2 className="size-4" /> Downloaded
          </span>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="col-span-full sm:col-span-1"
            disabled={loading}
            onClick={() =>
              void prepareVoice(model).catch(() =>
                toast.error(
                  "The voice download did not finish. Check the internet connection and try again.",
                ),
              )
            }
          >
            {loading ? <Loader2 className="animate-spin" /> : <Download />} Get voice notes ready
          </Button>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-[auto_auto_minmax(0,1fr)]">
        <select
          aria-label="Language you speak the notes in"
          value={voiceLanguage}
          onChange={(e) => {
            const next = VOICE_LANGUAGES.find((l) => l.code === e.target.value);
            if (next) setVoiceLanguage(next.code);
          }}
          className={select}
        >
          {VOICE_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Voice accuracy"
          value={voiceQuality}
          onChange={(e) => {
            const next = VOICE_QUALITIES.find((q) => q.code === e.target.value);
            if (next) setVoiceQuality(next.code);
          }}
          className={select}
        >
          {VOICE_QUALITIES.map((q) => (
            <option key={q.code} value={q.code}>
              {q.label}
            </option>
          ))}
        </select>
        <input
          aria-label="Your own words to listen for"
          value={voiceWords}
          onChange={(e) => setVoiceWords(e.target.value)}
          placeholder="Your own words to listen for: place names, local rock names (comma between)"
          autoComplete="off"
          className={`${select} w-full`}
        />
      </div>
    </section>
  );
}
