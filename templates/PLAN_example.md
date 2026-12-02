# Shot Plan — `<title>`

**Composition:** `<Name>` · 1080×1920 · 30 fps · `<TOTAL>` frames (`<duration>` s)

**Source of Truth:** `voice/lines.json` + `voice/words.json` + `voice/captions.json`. All timing must derive from these files. No hardcoded seconds in code.

## Timeline

| ID | Frames | Voice | Lines | Location | Lighting | Crowd | Shot / cInf | Focus | Transition |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | 0–185 | 0.00–2.77 | L1–L2 | Park | Day | None | CU / 12 | Bin mouth | Fade |
| 2 | 185–337 | 2.99–5.41 | L3–L4 | Park | Day | Park | Wide / 7 | Bin row | Cut |

**Rules:** Boundaries align with line starts (or 0.1–0.2s before first word). No static camera holds ≥ 4f. Every shot has camera movement. Wide: `cInf 4–7` · Medium: `8–10` · Close-up: `12–16`.

## Shots

### 1 — Hook: `<what the frame must prove>`
- **Voice:** Line IDs, word IDs, timestamps.
- **Intent:** What the viewer must understand.
- **Environment:** Location, layout, props and positions.
- **Action:** On-screen events in chronological order.
- **Camera:** `pos → look`, FOV, `cInf`, focus point, movement A→B over N frames, roll.
- **Cast:** Character positions, actions and expressions per word; reactions 0–3f before the word.
- **FX:** Effect, trigger frame, duration and intensity.
- **Sound:** Cue, exact frame / word, duration and class.
- **Trap Check:** Occlusion, clipping, collisions, ground contact and readable silhouettes.

### 2 — Setting: `<place, year, scale>`
Same specification structure.

### 3 — `<shot purpose>`
Same specification structure.

**Target:** 10–15 shots for a 55–70s short.

## Frame-Exact Sound Cues

| Frame | Voice Word | Cue | Class | Duration |
|---:|---|---|---|---|
| 123 | "หลุม" | Deep fall + distant clang | Impact | 2.6s |

Classes: `normal` / `emph` / `impact`.

## Continuity & Traps

- **Environment:** Consistent geometry, lighting and world coordinates.
- **Characters:** Consistent scale, positions, appearance and actions.
- **Props:** Track position, rotation and state across shots.
- **Camera:** Maintain spatial and screen-direction continuity.
- **Physics:** No floating, clipping, intersections or unexplained movement.

## Pre-production Gate

- [ ] All voice lines, words and captions assigned.
- [ ] Every shot has clear intent and complete camera specifications.
- [ ] Character actions, expressions and prop states defined.
- [ ] environment continuity verified.
- [ ] FX and sound cues frame-aligned.
- [ ] Known visual traps have prevention checks.
- [ ] Total frames match composition duration.

**Do not touch code until the Shot Plan is complete and validated.**
