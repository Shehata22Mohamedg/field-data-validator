// Speech-to-text that runs on the device. The model is downloaded once, kept in the browser's
// storage, and used without internet afterwards. Runs in a worker so typing stays smooth.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

const MODEL = "onnx-community/whisper-base";
env.allowLocalModels = false;

type Request =
  { type: "load" } | { type: "transcribe"; id: number; audio: Float32Array; language: string };
let loading: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!loading) {
    const totals = new Map<string, { loaded: number; total: number }>();
    loading = pipeline("automatic-speech-recognition", MODEL, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p) => {
        if (p.status !== "progress") return;
        totals.set(p.file, { loaded: p.loaded, total: p.total });
        let loaded = 0;
        let total = 0;
        for (const t of totals.values()) {
          loaded += t.loaded;
          total += t.total;
        }
        self.postMessage({ type: "progress", loaded, total });
      },
    }).catch((error: unknown) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const msg = event.data;
  try {
    const asr = await load();
    if (msg.type === "load") {
      self.postMessage({ type: "ready" });
      return;
    }
    const options =
      msg.language === "auto"
        ? { task: "transcribe" }
        : { task: "transcribe", language: msg.language };
    const out = await asr(msg.audio, { ...options, chunk_length_s: 30, stride_length_s: 5 });
    const text = (Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text).trim();
    self.postMessage({ type: "result", id: msg.id, text });
  } catch (error) {
    self.postMessage({
      type: "error",
      id: msg.type === "transcribe" ? msg.id : -1,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
