import { describe, expect, it } from "vitest";

import { hasSound, splitAudio } from "@/lib/entry/audio";
import { cleanTranscript, voicePrompt } from "@/lib/entry/voice-text";

const RATE = 16000;
/** a steady tone with silent gaps, given as [seconds, loud?] pieces */
function recording(pieces: [number, boolean][]): Float32Array {
  const out = new Float32Array(pieces.reduce((n, [s]) => n + s * RATE, 0));
  let at = 0;
  for (const [seconds, loud] of pieces) {
    for (let i = 0; i < seconds * RATE; i++) out[at + i] = loud ? Math.sin(i / 5) * 0.3 : 0;
    at += seconds * RATE;
  }
  return out;
}

describe("voice notes", () => {
  it("listens for geology words in English, and for the user's own words in every language", () => {
    const english = voicePrompt("english", "Inflata, Tasiast; birrimian");
    expect(english).toContain("saprolite");
    expect(english).toContain("Inflata, Tasiast, birrimian");
    expect(voicePrompt("french", "Inflata")).toBe("Inflata.");
    expect(voicePrompt("french", " ")).toBe("");
  });

  it("drops noise marks and mends rock names written as everyday words", () => {
    expect(
      cleanTranscript(
        "[wind] Weekly weathered granite, minor ladder I gravel, chloride and sericide alteration.",
      ),
    ).toBe("Weakly weathered granite, minor laterite gravel, chlorite and sericite alteration.");
    expect(cleanTranscript("Minor phrygienous laterite gravel")).toBe(
      "Minor ferruginous laterite gravel",
    );
    expect(cleanTranscript("Sampled weekly, sodium chloride crust")).toBe(
      "Sampled weekly, sodium chloride crust",
    );
  });

  it("treats a silent recording as holding no words", () => {
    expect(hasSound(recording([[2, false]]), RATE)).toBe(false);
    expect(
      hasSound(
        recording([
          [1, false],
          [1, true],
        ]),
        RATE,
      ),
    ).toBe(true);
  });

  it("cuts a long recording in the pause, never above 28 seconds a piece", () => {
    const pieces = splitAudio(
      recording([
        [24, true],
        [1, false],
        [20, true],
      ]),
      RATE,
    );
    expect(pieces).toHaveLength(2);
    expect((pieces[0]?.length ?? 0) / RATE).toBeGreaterThanOrEqual(24);
    expect((pieces[0]?.length ?? 0) / RATE).toBeLessThanOrEqual(25);
    expect(pieces.every((p) => p.length <= 28 * RATE)).toBe(true);
    expect(pieces.reduce((n, p) => n + p.length, 0)).toBe(45 * RATE);
    expect(splitAudio(recording([[10, true]]), RATE)).toHaveLength(1);
  });
});
