// Getting a recording ready for the voice engine, which listens to at most 30 seconds at a time.
// Pure (no browser APIs), so it can be unit-tested.

function loudness(samples: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += (samples[i] ?? 0) ** 2;
  return to > from ? Math.sqrt(sum / (to - from)) : 0;
}
/** False for a recording that holds only silence, which the engine would turn into made-up words. */
export function hasSound(samples: Float32Array, rate: number): boolean {
  const frame = Math.max(1, Math.round(rate * 0.05));
  for (let at = 0; at + frame <= samples.length; at += frame)
    if (loudness(samples, at, at + frame) > 0.004) return true;
  return false;
}
/**
 * Cut a long recording into pieces of at most `maxSeconds`, each cut placed at the quietest
 * moment of the piece's last `searchSeconds`, so that words are not split in two.
 */
export function splitAudio(
  samples: Float32Array,
  rate: number,
  maxSeconds = 28,
  searchSeconds = 8,
): Float32Array[] {
  const max = Math.round(maxSeconds * rate);
  const frame = Math.max(1, Math.round(rate * 0.2));
  const out: Float32Array[] = [];
  let start = 0;
  while (samples.length - start > max) {
    const end = start + max;
    let cut = end;
    let quietest = Infinity;
    for (let at = end - Math.round(searchSeconds * rate); at + frame <= end; at += frame) {
      const level = loudness(samples, at, at + frame);
      if (level < quietest) {
        quietest = level;
        cut = at + Math.round(frame / 2);
      }
    }
    out.push(samples.subarray(start, cut));
    start = cut;
  }
  if (samples.length > start) out.push(samples.subarray(start));
  return out;
}
