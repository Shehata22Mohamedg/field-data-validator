// Voice notes: record from the microphone, then turn the recording into text on the device.
// Browser-only; call these from event handlers and effects.

export const VOICE_LANGUAGES = [
  { code: "english", label: "English" },
  { code: "french", label: "Français" },
  { code: "arabic", label: "العربية" },
  { code: "auto", label: "Auto-detect" },
] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number]["code"];
/** size of the one-time download, shown before it starts */
export const VOICE_DOWNLOAD_MB = 80;
const READY_KEY = "field-entry.voice-ready";

export type VoiceStatus =
  | { state: "idle" | "ready" }
  | { state: "loading"; percent: number | null }
  | { state: "failed"; message: string };

type Listener = (status: VoiceStatus) => void;
let worker: Worker | null = null;
let status: VoiceStatus = { state: "idle" };
const listeners = new Set<Listener>();
const pending = new Map<
  number,
  { resolve: (text: string) => void; reject: (error: Error) => void }
>();
let nextId = 1;
let readyWaiters: { resolve: () => void; reject: (error: Error) => void }[] = [];

function setStatus(next: VoiceStatus) {
  status = next;
  for (const l of listeners) l(next);
}
export function voiceStatus(): VoiceStatus {
  return status;
}
export function onVoiceStatus(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** true when the voice model was downloaded on this device before */
export function voiceWasPrepared(): boolean {
  try {
    return localStorage.getItem(READY_KEY) === "1";
  } catch {
    return false;
  }
}

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
    const msg = event.data;
    if (msg["type"] === "progress") {
      const total = Number(msg["total"]);
      setStatus({
        state: "loading",
        percent: total > 0 ? Math.min(99, Math.round((Number(msg["loaded"]) / total) * 100)) : null,
      });
    } else if (msg["type"] === "ready") {
      try {
        localStorage.setItem(READY_KEY, "1");
      } catch {
        /* storage unavailable */
      }
      setStatus({ state: "ready" });
      for (const w of readyWaiters) w.resolve();
      readyWaiters = [];
    } else if (msg["type"] === "result") {
      pending.get(Number(msg["id"]))?.resolve(String(msg["text"] ?? ""));
      pending.delete(Number(msg["id"]));
    } else if (msg["type"] === "error") {
      const error = new Error(String(msg["message"] ?? "Voice recognition failed"));
      const id = Number(msg["id"]);
      if (id === -1) {
        setStatus({ state: "failed", message: error.message });
        for (const w of readyWaiters) w.reject(error);
        readyWaiters = [];
      } else {
        pending.get(id)?.reject(error);
        pending.delete(id);
      }
    }
  };
  return worker;
}

/** Download (first time) and start the voice model. Resolves when it can transcribe. */
export function prepareVoice(): Promise<void> {
  if (status.state === "ready") return Promise.resolve();
  const promise = new Promise<void>((resolve, reject) => readyWaiters.push({ resolve, reject }));
  if (status.state !== "loading") {
    setStatus({ state: "loading", percent: null });
    getWorker().postMessage({ type: "load" });
  }
  return promise;
}

export async function transcribe(audio: Float32Array, language: VoiceLanguage): Promise<string> {
  await prepareVoice();
  const id = nextId++;
  return new Promise<string>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ type: "transcribe", id, audio, language }, [audio.buffer]);
  });
}

export interface Recording {
  /** stop and get the sound as 16 kHz mono samples */
  stop: () => Promise<Float32Array>;
  cancel: () => void;
}
export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.start();
  const release = () => stream.getTracks().forEach((t) => t.stop());
  return {
    cancel: () => {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
    stop: () =>
      new Promise<Float32Array>((resolve, reject) => {
        recorder.onstop = async () => {
          release();
          try {
            const data = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
            const ctx = new AudioContext({ sampleRate: 16000 });
            const decoded = await ctx.decodeAudioData(data);
            void ctx.close();
            const mono = new Float32Array(decoded.length);
            for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
              const samples = decoded.getChannelData(ch);
              for (let i = 0; i < samples.length; i++)
                mono[i] = (mono[i] ?? 0) + (samples[i] ?? 0) / decoded.numberOfChannels;
            }
            resolve(mono);
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        };
        recorder.stop();
      }),
  };
}

/** Whisper marks silence and noises in brackets; keep only the spoken words. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
