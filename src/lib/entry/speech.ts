// Voice notes: record from the microphone, then turn the recording into text on the device.
// Browser-only; call these from event handlers and effects.
import { voicePrompt } from "./voice-text";

export const VOICE_LANGUAGES = [
  { code: "english", label: "English", whisper: "en" },
  { code: "french", label: "Français", whisper: "fr" },
  { code: "arabic", label: "العربية", whisper: "ar" },
] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number]["code"];
export const VOICE_QUALITIES = [
  { code: "accurate", label: "Most accurate" },
  { code: "fast", label: "Faster, less accurate" },
] as const;
export type VoiceQuality = (typeof VOICE_QUALITIES)[number]["code"];

export interface VoiceModel {
  /** model name on the hub; the ".en" ones understand English only and do it better */
  model: string;
  encoder: "q8" | "fp32";
  /** two-letter language code, or null for an English-only model */
  language: string | null;
  /** size of the one-time download, shown before it starts */
  megabytes: number;
  key: string;
}
/** Which voice model serves a language at a quality. Measured on dictated geology notes. */
export function voiceModel(language: VoiceLanguage, quality: VoiceQuality): VoiceModel {
  const english = language === "english";
  const model = `onnx-community/whisper-${quality === "accurate" ? "small" : "base"}${english ? ".en" : ""}`;
  const encoder = quality === "accurate" ? "q8" : "fp32";
  return {
    model,
    encoder,
    language: english ? null : (VOICE_LANGUAGES.find((l) => l.code === language)?.whisper ?? null),
    megabytes: quality === "accurate" ? 250 : 140,
    key: `${model}|${encoder}`,
  };
}
const READY_KEY = "field-entry.voice-models";

export type VoiceStatus =
  | { state: "idle" }
  | { state: "ready"; key: string }
  | { state: "loading"; key: string; percent: number | null }
  | { state: "failed"; key: string; message: string };

type Listener = (status: VoiceStatus) => void;
let worker: Worker | null = null;
let status: VoiceStatus = { state: "idle" };
const listeners = new Set<Listener>();
const pending = new Map<
  number,
  { resolve: (text: string) => void; reject: (error: Error) => void }
>();
let nextId = 1;
let readyWaiters: { key: string; resolve: () => void; reject: (error: Error) => void }[] = [];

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
function preparedKeys(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(READY_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}
/** true when this voice model was downloaded on this device before */
export function voiceWasPrepared(model: VoiceModel): boolean {
  return preparedKeys().includes(model.key);
}

function settle(key: string, error: Error | null) {
  for (const w of readyWaiters.filter((x) => x.key === key))
    if (error) w.reject(error);
    else w.resolve();
  readyWaiters = readyWaiters.filter((x) => x.key !== key);
}
function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
    const msg = event.data;
    const key = String(msg["key"] ?? "");
    // a model the user has since switched away from finishes quietly
    const shown = status.state !== "idle" && status.key === key;
    if (msg["type"] === "progress") {
      const total = Number(msg["total"]);
      if (shown && status.state === "loading")
        setStatus({
          state: "loading",
          key,
          percent:
            total > 0 ? Math.min(99, Math.round((Number(msg["loaded"]) / total) * 100)) : null,
        });
    } else if (msg["type"] === "ready") {
      try {
        localStorage.setItem(READY_KEY, JSON.stringify([...new Set([...preparedKeys(), key])]));
      } catch {
        /* storage unavailable */
      }
      if (shown) setStatus({ state: "ready", key });
      settle(key, null);
    } else if (msg["type"] === "result") {
      pending.get(Number(msg["id"]))?.resolve(String(msg["text"] ?? ""));
      pending.delete(Number(msg["id"]));
    } else if (msg["type"] === "error") {
      const error = new Error(String(msg["message"] ?? "Voice recognition failed"));
      const id = Number(msg["id"]);
      if (id === -1) {
        if (shown) setStatus({ state: "failed", key, message: error.message });
        settle(key, error);
      } else {
        pending.get(id)?.reject(error);
        pending.delete(id);
      }
    }
  };
  return worker;
}

/** Download (first time) and start a voice model. Resolves when it can transcribe. */
export function prepareVoice(model: VoiceModel): Promise<void> {
  if (status.state === "ready" && status.key === model.key) return Promise.resolve();
  const promise = new Promise<void>((resolve, reject) =>
    readyWaiters.push({ key: model.key, resolve, reject }),
  );
  if (status.state !== "loading" || status.key !== model.key) {
    setStatus({ state: "loading", key: model.key, percent: null });
    getWorker().postMessage({ type: "load", model: model.model, encoder: model.encoder });
  }
  return promise;
}

/** Turn a recording into text. `extraWords` are the user's own names and terms to listen for. */
export async function transcribe(
  audio: Float32Array,
  model: VoiceModel,
  language: VoiceLanguage,
  extraWords: string,
): Promise<string> {
  await prepareVoice(model);
  const id = nextId++;
  return new Promise<string>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage(
      {
        type: "transcribe",
        id,
        model: model.model,
        encoder: model.encoder,
        audio,
        language: model.language,
        prompt: voicePrompt(language, extraWords),
      },
      [audio.buffer],
    );
  });
}

export interface Recording {
  /** stop and get the sound as 16 kHz mono samples */
  stop: () => Promise<Float32Array>;
  cancel: () => void;
}
export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  // a generous bit rate: heavy compression smears the consonants the engine needs
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 96000 });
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
