// Speech-to-text that runs on the device. The model is downloaded once, kept in the browser's
// storage, and used without internet afterwards. Runs in a worker so typing stays smooth.
import {
  AutoProcessor,
  AutoTokenizer,
  WhisperForConditionalGeneration,
  env,
  type Tensor,
} from "@huggingface/transformers";

import { hasSound, splitAudio } from "./audio";

env.allowLocalModels = false;
const RATE = 16000;
/** the engine reads at most 448 tokens at once: the hint, the start marks and the words it writes */
const MAX_PROMPT_TOKENS = 200;
const MAX_NEW_TOKENS = 220;

interface ModelRef {
  /** model name on the hub */
  model: string;
  /** precision of the listening half; the writing half is always 8-bit */
  encoder: "q8" | "fp32";
}
type Request =
  | ({ type: "load" } & ModelRef)
  | ({
      type: "transcribe";
      id: number;
      audio: Float32Array;
      /** two-letter code, or null for an English-only model */
      language: string | null;
      /** words to expect, see voice-text.ts */
      prompt: string;
    } & ModelRef);

interface Engine {
  key: string;
  processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
  tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>;
  model: Awaited<ReturnType<typeof WhisperForConditionalGeneration.from_pretrained>>;
}
const keyOf = (ref: ModelRef): string => `${ref.model}|${ref.encoder}`;
let current: { key: string; engine: Promise<Engine> } | null = null;

function load(ref: ModelRef): Promise<Engine> {
  const key = keyOf(ref);
  if (current?.key === key) return current.engine;
  const previous = current?.engine;
  const totals = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (p: {
    status: string;
    file?: string;
    loaded?: number;
    total?: number;
  }) => {
    if (p.status !== "progress" || p.file === undefined) return;
    totals.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
    let loaded = 0;
    let total = 0;
    for (const t of totals.values()) {
      loaded += t.loaded;
      total += t.total;
    }
    self.postMessage({ type: "progress", key, loaded, total });
  };
  const engine = (async (): Promise<Engine> => {
    // only one model is kept in memory: a phone has little to spare
    if (previous) await previous.then((old) => old.model.dispose()).catch(() => undefined);
    const [processor, tokenizer, model] = await Promise.all([
      AutoProcessor.from_pretrained(ref.model, { progress_callback }),
      AutoTokenizer.from_pretrained(ref.model, { progress_callback }),
      WhisperForConditionalGeneration.from_pretrained(ref.model, {
        dtype: { encoder_model: ref.encoder, decoder_model_merged: "q8" },
        device: "wasm",
        progress_callback,
      }),
    ]);
    return { key, processor, tokenizer, model };
  })();
  current = { key, engine };
  engine.catch(() => {
    if (current?.engine === engine) current = null;
  });
  return engine;
}

async function transcribe(
  engine: Engine,
  audio: Float32Array,
  language: string | null,
  prompt: string,
): Promise<string> {
  if (!hasSound(audio, RATE)) return "";
  const { processor, tokenizer, model } = engine;
  const id = (token: string): number => Number(tokenizer.convert_tokens_to_ids(token));
  const start =
    language === null
      ? [id("<|startoftranscript|>"), id("<|notimestamps|>")]
      : [
          id("<|startoftranscript|>"),
          id(`<|${language}|>`),
          id("<|transcribe|>"),
          id("<|notimestamps|>"),
        ];
  // the hint goes in as "what was said just before", which is how Whisper learns the spelling to use
  const hint =
    prompt === ""
      ? []
      : [
          id("<|startofprev|>"),
          ...tokenizer
            .encode(` ${prompt}`, { add_special_tokens: false })
            .slice(-MAX_PROMPT_TOKENS),
        ];
  const init = [...hint, ...start];
  const parts: string[] = [];
  for (const piece of splitAudio(audio, RATE)) {
    const { input_features } = (await processor(piece)) as { input_features: Tensor };
    const out = (await model.generate({
      input_features,
      decoder_input_ids: init,
      max_new_tokens: MAX_NEW_TOKENS,
    } as Parameters<typeof model.generate>[0])) as Tensor;
    const ids = (out.tolist() as (number | bigint)[][])[0] ?? [];
    parts.push(
      tokenizer.decode(ids.slice(init.length).map(Number), { skip_special_tokens: true }).trim(),
    );
  }
  return parts.filter((p) => p !== "").join(" ");
}

// one request at a time, so two models are never loading together
let queue: Promise<void> = Promise.resolve();
self.onmessage = (event: MessageEvent<Request>) => {
  const msg = event.data;
  queue = queue.then(async () => {
    try {
      const engine = await load(msg);
      if (msg.type === "load") {
        self.postMessage({ type: "ready", key: engine.key });
        return;
      }
      const text = await transcribe(engine, msg.audio, msg.language, msg.prompt);
      self.postMessage({ type: "result", id: msg.id, text });
    } catch (error) {
      self.postMessage({
        type: "error",
        id: msg.type === "transcribe" ? msg.id : -1,
        key: keyOf(msg),
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });
};
