# Lip-sync (template)

Copy `talk.ts` into `src/videos/<name>/`, then generate `lipsync.ts` from the voice's `words.json`
(one unit per on-screen line) with `scripts/lipsync.py`:

```bash
python scripts/lipsync.py words.json --speaker guide --unit N08 --a 17.367 --b 19.267 -o lipsync.ts
# or a units.json list: python scripts/lipsync.py words.json --units units.json -o lipsync.ts
```

Wire three things:

1. **Mouth** — in `toon.ts`, add the five shapes and call them from `faceFront` while `talk.open > 0.06`:

```ts
export type Talk = { open: number; shape: number };
const talkMouth = (p: Pen, talk: Talk, mx: number, my: number, u: number) => {
  const k = 0.45 + 0.55 * talk.open;
  switch (talk.shape % 5) {
    case 0: dmouth(p, mx, my - u, 10 * u * k, 8 * u * k, u, true); break;
    case 1: dmouth(p, mx, my - u, 13 * u * k, 4.8 * u * k, u); break;
    case 2: p.ell(mx, my + 2 * u, 6.5 * u * k, 8.5 * u * k, MOUTH, 3 * u); break;
    case 3: p.ell(mx, my + 2 * u, 4.6 * u * k, 5.4 * u * k, MOUTH, 2.6 * u); break;
    default: p.stroke([[mx - 7 * u * k, my], [mx + 7 * u * k, my - 0.8 * u]], 3.6 * u); break;
  }
};
```

Pass `talk?: Talk` through `FrontOpts` and swap `mouth(...)` for `talkMouth(...)` when it is set.

2. **Cast** — give the speaker `talk: talkAt("<speaker>", f)`. Everyone else keeps their expression face.

3. **Timing** — word times come from the same `words.json` the cut is timed to, so no extra sync. Keep the
   unit window inside one shot; if the camera cuts away, end the unit.

Rules that matter: only one speaker at a time; the mouth opens on the word and closes at its edges (0.045 s);
~12 shapes/s; do not try to match phonemes — 5 shapes read as speech and never as the wrong word.
