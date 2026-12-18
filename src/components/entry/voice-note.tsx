import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { useValidation } from "@/components/validation-store";
import {
  prepareVoice,
  startRecording,
  transcribe,
  voiceModel,
  voiceWasPrepared,
  type Recording,
} from "@/lib/entry/speech";
import { cleanTranscript } from "@/lib/entry/voice-text";

const MAX_SECONDS = 120;

/** Notes box with a microphone: speak, and the words are added to the text. Works without internet once prepared. */
export function VoiceNote({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}) {
  const { voiceLanguage, voiceQuality, voiceWords } = useValidation();
  const model = voiceModel(voiceLanguage, voiceQuality);
  const needsDownload = `Voice notes need a one-time download (about ${model.megabytes} MB). Connect to the internet once and press “Get voice notes ready”.`;
  const [phase, setPhase] = useState<"idle" | "recording" | "working">("idle");
  const [seconds, setSeconds] = useState(0);
  const recording = useRef<Recording | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => () => recording.current?.cancel(), []);
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);
  useEffect(() => {
    if (phase === "recording" && seconds >= MAX_SECONDS) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, phase]);

  async function start() {
    if (!navigator.onLine && !voiceWasPrepared(model)) {
      toast.error(needsDownload);
      return;
    }
    try {
      recording.current = await startRecording();
    } catch {
      toast.error(
        "The microphone could not be used. Allow microphone access for this app and try again.",
      );
      return;
    }
    // start loading the voice model while the geologist is speaking
    void prepareVoice(model).catch(() => undefined);
    setSeconds(0);
    setPhase("recording");
  }

  async function stop() {
    const rec = recording.current;
    recording.current = null;
    if (!rec) return;
    setPhase("working");
    try {
      const text = cleanTranscript(
        await transcribe(await rec.stop(), model, voiceLanguage, voiceWords),
        voiceLanguage,
      );
      if (text === "") toast.message("No words were heard. Hold the phone closer and try again.");
      else onChange(latest.current.trim() === "" ? text : `${latest.current.trim()} ${text}`);
    } catch {
      toast.error(
        navigator.onLine
          ? "The recording could not be turned into text. Try again."
          : needsDownload,
      );
    } finally {
      setPhase("idle");
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-2">
      <textarea
        aria-label={label}
        value={value}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Type, or press the microphone and speak"
        className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="button"
        onClick={() => void (phase === "recording" ? stop() : start())}
        disabled={phase === "working"}
        aria-label={phase === "recording" ? "Stop recording" : "Record a voice note"}
        className={cn(
          "flex w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors disabled:opacity-70",
          phase === "recording"
            ? "bg-destructive text-destructive-foreground"
            : "bg-primary text-primary-foreground hover:bg-primary/90",
        )}
      >
        {phase === "working" ? (
          <Loader2 className="size-5 animate-spin" />
        ) : phase === "recording" ? (
          <Square className="size-5" />
        ) : (
          <Mic className="size-5" />
        )}
        <span aria-live="polite">
          {phase === "working"
            ? "Writing…"
            : phase === "recording"
              ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
              : "Speak"}
        </span>
      </button>
      <p className="col-span-full text-xs text-muted-foreground">
        Speak in short sentences with the microphone close. Review the words and numbers before
        exporting — voice recognition can still mishear them.
      </p>
    </div>
  );
}
