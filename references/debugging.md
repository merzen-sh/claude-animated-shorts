# Debugging a cartoon short: inspect the scene, not the still

A rendered still tells you what a frame *looks* like. It cannot tell you which mesh that arm is, where it is
in metres, whether the culler dropped a character, or whether the caption band overlaps a face at frame 900
but not 901. This playbook answers those questions from the live scene.

**Core principle:** runtime truth over visual guessing. Every claim about geometry, framing or timing comes
back as a number and an object id, and every failure leaves evidence that can be pasted into a report.

## Three layers, cheapest first

| Layer | Runs in | Cost | Answers |
|---|---|---|---|
| **1. Node oracle** | Node, no browser | <1 s | world position, screen box, overlap, safe zone, ray/frustum, caption band |
| **2. Runtime bridge** | live Player / Studio page | seconds | what actually reached the scene graph: identity, material, visibility, culling, GL state |
| **3. Pixels** | `renderStill` / `short_qa.py` | 3–8 s per still, ~10 min per film | colour, ink, shading, grain, real loudness |

Start at layer 1 for anything that is a number. Go to layer 2 only when the scene graph can disagree with
the story data. Go to layer 3 only for questions that are genuinely about pixels.

Never reach for layer 3 to answer a layer-1 question — that is how a 30-second check becomes a 40-minute
render loop.

## Layer 1 — Node oracle (`templates/debug/oracle.ts`, `invariants.ts`)

`story.ts` and `cast.ts` are pure: `camAt(id, f)` and `stage(id, t, cam)` return camera keys and placements
with no DOM and no GPU. Project them yourself and the whole film can be swept in milliseconds.

```ts
import { camBasis, cardRect, captionBand, safeZone } from "./debug/oracle";
import { insideFrame, disjoint, clearOfLens, formatEvidence } from "./debug/invariants";
import { cardOf } from "./debug/inspect";

const cam = camAt(id, f);                       // {pos, look, fov, roll}
const aspect = 1080 / 1920;
const place = stage(id, f / FPS, bridge.bridgeState(id, f / FPS), { pos: V(...), right });
const einstein = cardOf(place.places.find((p) => p.id === "einstein#0")!);

const checks = [
  insideFrame(f, einstein, cam, aspect, 0.02),
  clearOfLens(f, einstein, cam, 2),
  disjoint(f, { id: "hand", r: handRect }, { id: "face", r: faceRect }),
];
if (!checks.every((c) => c.ok)) console.error(formatEvidence(checks));
```

`cardOf()` derives the card's world size from its canvas size and scale, so it needs no geometry access:
`worldW = (canvasW / canvasScale) * SU * place.scale` (SU = 2.16 m per 1000 design units).

**Sweep, don't spot-check.** A loop over all frames with `if (!insideFrame(...).ok) hits.push(f)` finds the
one frame where a character clips the edge — something no still review reliably finds.

**Declare subjects before trusting `insideFrame`.** A crowd member cut by the frame edge is normal framing,
not a defect. The sweep only checks containment for placements the entry marks as focal subjects:

```ts
export const subjects = ["einstein#0"];          // ids
// or, when ids are generated:
export const isSubject = (p) => p.id?.startsWith("hero");
```

With neither declared, `insideFrame` is skipped and the report says so. `clearOfLens` still runs for every
placement, because nothing should swell at the lens.

One command does the whole film (entry: `src/layout-entry.ts`, copied from
`templates/debug/layout-entry.example.ts`):

```
node templates/scripts/layout_report.mjs                  # all frames -> out/layout/layout.md + layout.jsonl
node templates/scripts/layout_report.mjs --frames 0-300   # a range while iterating
node templates/scripts/layout_report.mjs --no-fail        # report only, exit 0
```

`layout.jsonl` is one violation per line, ready to feed back into the render QA with
`python scripts/short_qa.py final.mp4 out/qa shots.json --layout out/layout/layout.jsonl`.

## Layer 2 — Runtime bridge (`templates/debug/`)

`inspect.ts` reads the real scene graph; `DebugBridge.tsx` publishes it; `debug-client.mjs` drives it.

```
templates/debug/player-entry.tsx   <- <Player> page; edit the SHORT import, serve with vite
templates/debug/debug-client.mjs   <- seek + dump + screenshot from the CLI
templates/debug/inspect.ts         <- dumpWorld(), cardOf(), placeById()
```

One command (bundles the page, serves it with `public/`, dumps, screenshots, exits):

```
node templates/scripts/runtime-inspect.mjs --frame 1210 --out out/inspect
node templates/scripts/runtime-inspect.mjs --frames 120,400,1210 --paint   # with the flat-paint overlay
node templates/scripts/runtime-inspect.mjs --url http://localhost:5173 --frame 900  # existing page
node templates/scripts/runtime-inspect.mjs --frame 1210 --software          # no usable GPU
```

- **GPU first.** Software WebGL stalls on crowd-heavy shots: one 1080x1920 frame went from 2m13s (SwiftShader)
  to 9s (GPU). `--software` forces the slow path.
- **The page must stay 1080x1920.** The composition hardcodes `ThreeCanvas` at that size; a smaller Player
  composition crops the canvas instead of scaling it.
- `--determinism` covers crossfades: both worlds register, and a dump is only accepted once every layer has
  posed the target frame.

Or drive the pieces by hand:

```
npx vite templates/debug/player-entry.html      # or any static server
node templates/debug/debug-client.mjs http://localhost:5173 --frame 1210 --out out/inspect
```

The dump answers, per object: `id`, `visible`, world `box`, `screen` rect, and `material`. It also reports
`expected` vs actual ids, so `missing` is the culling signature — a character the story placed but the
frustum test dropped.

### Readiness: never `sleep`

`@remotion/three` does not set `frameloop="demand"`; R3F keeps rendering on rAF. After a seek there is no
built-in "scene settled" event, so waiting a fixed number of milliseconds is the main source of flake.

The debug handle exposes `settled(after)` which resolves when `gl.info.render.frame` advances past `after`.
The client captures the counter *before* seeking and waits for it to move:

```js
const before = await page.evaluate(() => window.__short.renders);
await page.evaluate((f) => window.__seek(f), frame);
await page.evaluate((b) => window.__short.settled(b), before);
```

### Determinism: the same frame, four ways

Pooled actors and canvas textures can carry state across `update()`. Reach the same frame along different
paths and the dump must be identical; if it is not, the difference names the leaked object.

```
node templates/scripts/runtime-inspect.mjs --frame 1210 --determinism --out out/inspect
```

It seeks `direct`, `backward+60`, `from-start` and `from-mid`, canonicalises each dump (rounded numbers,
objects sorted by id) and compares hashes. Output is one line per frame, `determinism.json` for the record,
and exit 1 on a mismatch with the differing object ids. Add `--frames 120,400,1210` for several frames.

## Layer 3 — Pixels

Keep `bridge-stills.mjs` for look questions and `short_qa.py` for the whole-film gate. Two rules:

- A screenshot is **evidence**, never an oracle: GPU and ANGLE differ per machine, so never gate on
  pixel equality across machines.
- When `short_qa.py` gets `--layout`, it draws a red border and the rule name on every failing contact-sheet
  cell, so the structural report and the pixels are read together.
- Pixel QA is late and expensive. Run it once the structural checks pass, not instead of them.

## Invariant catalogue (the house rules as checks)

| Invariant | Helper | Failure it catches |
|---|---|---|
| Everything stays inside the frame | `insideFrame(f, card, cam, aspect, 0.02)` | clipped hands, feet, hats at the frame edge |
| Captions live in the bottom band and clear the face | `captionClearOfFace(f, subject, cam, aspect)` | caption over a chin at a low camera |
| Two regions never touch | `disjoint(f, a, b, minGap)` | hand over face, label over eyes, rail over a torso |
| Nothing but sky within 2 m of the lens | `clearOfLens(f, card, cam, 2)` | props swelling into cut-off blobs |
| A rail crosses legs, not the torso | `railClearOfTorso(f, [a, b], who, cam, aspect)` | balcony rails through chests |
| Only two characters share a silhouette when intended | `noScreenOverlap(f, a, b, cam, aspect, maxIou)` | accidental crowd pile-ups |
| The scene contains every placement the story asked for | `expectedVisible(f, expected, actual)` | culling pops, a missing soldier |
| Card time-constant matches its voice unit | `UNIT` / `talkAt` tables | mouth moving with no speaker |

Make project rules executable the same way: any sentence in `HOUSE-CONTRACT.md` that reduces to a distance,
a band, an ordering or a count belongs in `invariants.ts`, not in prose.

## Diagnostic overrides

Turn them on with `inputProps { debug: { enabled: true, paint: true, bbox: true } }` (Player page: `?paint=1&bbox=1`).

| Override | Use for |
|---|---|
| `paint` | flat colour per mesh: separates an arm card from the body card behind it |
| `wire` | wireframe on the same material: reads shape without shading |
| `bbox` | green `Box3Helper` per registered mesh: confirms size and anchor |

Rules:

1. Overrides only ever replace materials/objects **temporarily**; restore in the `useEffect` cleanup.
2. Re-check with the override off: the frame must match the pre-change render (compare stills, not hashes
   across machines).
3. Never ship an override that changes the default path — `debug.enabled` defaults to false and the
   production branch must be untouched.

## Failure evidence

Every failed check reports these fields; fill them all before proposing a fix.

```md
FAIL insideFrame @ frame 1210
  object(s): einstein#0
  expected:  inside [0.020,0.020 .. 0.980,0.980]
  actual:    [0.183,0.319 .. 1.043,0.912]
  note:      overflows the safe zone by 6.3% of the frame
  runtime:   { "frame": 1210, "shot": 10, "camera": {"pos":[0.1,1.7,6.2],"fov":40},
               "objects":[{"id":"einstein#0","visible":true,"screen":{...},"material":"MeshLambertMaterial"}] }
  screenshot: out/inspect/frame_1210.png
```

## Find the first bad frame (bisect)

When a frame looks right early and wrong later, do not scan the film by hand. Give the search one good frame
and one bad frame; it binary-searches the boundary and prints the frames around it.

```
node templates/scripts/bisect.mjs --good 100 --bad 1210
node templates/scripts/bisect.mjs --good 100 --bad 1210 --rule insideFrame --object einstein
```

This assumes the failure is monotone in that interval (that is what "it was fine at f100" means). It refuses
to run when the good frame already fails, so a wrong premise is caught immediately. `--rule` and `--object`
narrow the search to one invariant and one object; without them any failure counts.

## Upgrading an existing composition

`getInputProps()` throws inside `<Player>`. If the composition reads its switches only from `getInputProps()`,
wrap it once:

```ts
const safeInput = <T,>(): T => { try { return getInputProps() as T; } catch { return {} as T; } };
export const Short: React.FC<Props> = (props) => {
  const input = { ...safeInput<Props>(), ...props };   // Player passes inputProps as React props
  ...
};
```

## Traps

- **Pool index is not identity.** `Actor`s are recycled by index and placements are filtered by the frustum,
  so "actor 3" is a different character on the next frame. Identify by `Place.id` (added in `cast.ts`), never
  by index or by `Place.key` (a drawing key that changes with expression, blink and light).
- **Crossfades render two worlds.** During `XFADE` there are two `ThreeCanvas` layers; scope every selector
  by layer or the dump will mix two shots.
- **Seeking backwards leaks state.** Run the same frame along three paths (direct, backwards, across a cut)
  and compare dumps; a mismatch is pool/texture state that survived `update()`.
- **Machine paths drift between scripts.** Chrome, the temp dir, the composition id and the project entry live once in `templates/scripts/config.mjs` (env overrides: `CHROME`, `REMOTION_TMP`, `COMPOSITION`, `SHORT_ROOT`). If a script cannot find Chrome or bundles into the wrong drive, fix it there, not in each script.
- **Stills lie about occlusion and depth.** Two cards can look separated while their bounding boxes overlap
  in world space — and the reverse. Measure, then look.

## Adapting to a new project

1. `cast.ts`: add `id?: string` to `Place` and set it where placements are created (`who` + index, `"swing"`, …).
2. `world.ts`: add `registry`, `lastStage`, `lastFrame`, `lastShot`; clear the registry each `update()`;
   set `mesh.name = place.id` and register it.
3. `Bridge.tsx`: read `getInputProps().debug`, default `{ enabled: false }`, mount `<DebugBridge …>` inside
   the canvas and pass the prop down. The default path must not change.
4. `player-entry.tsx`: point the `SHORT` import at the composition, serve it, run `debug-client.mjs`.
5. Keep `SU`, the caption band and the safe margin in one place (`oracle.ts` / `inspect.ts`) — they are
   contracts between the checks and the art.
