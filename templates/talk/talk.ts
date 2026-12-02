// TEMPLATE. Mouth animation for spoken lines (copy next to lipsync.ts).
// Deliberately non-phonetic: each word is split into ~0.085 s beats, the shape is picked from a hash of
// (unit, word, beat), the mouth opens through the word and shuts at its edges. Only the character whose line is
// playing asks for a Talk value, so two characters can never mouth at once.
import { TALK_UNITS } from "./lipsync";

export type Talk = { open: number; shape: number };

const rnd = (a: number, b: number, c: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return x - Math.floor(x);
};

/** mouth state for `speaker` at frame f, or undefined when that character is not speaking */
export const talkAt = (speaker: string, f: number): Talk | undefined => {
  const t = f / 30;
  for (const u of TALK_UNITS) {
    if (u.speaker !== speaker || t < u.a || t > u.b) continue;
    const wi = u.words.findIndex((w) => t >= w.s && t <= w.e);
    if (wi < 0) return undefined; // a pause between words: the mouth settles back to the expression
    const w = u.words[wi];
    const edge = Math.min(1, Math.min(t - w.s, w.e - t) / 0.045);
    if (edge <= 0) return undefined;
    const beat = Math.floor((t - w.s) / 0.085);
    const h = rnd(u.unit.length + wi * 7, beat, u.unit.charCodeAt(u.unit.length - 1));
    return { open: Math.max(0.06, Math.min(1, (0.62 + 0.38 * h) * edge)), shape: Math.floor(h * 5) % 5 };
  }
  return undefined;
};
