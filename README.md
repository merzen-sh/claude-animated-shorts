# Claude Animated Shorts

The free Claude skill from the video **"How to Make Viral Animated Shorts Using Claude (Full Workflow)"**.

It makes 55-70 s vertical animated story shorts: 2D characters in a colourful 3D world, with ink outlines, a painted town, lens blur, gliding cameras, a march score and sound effects. Everything is rendered with three.js inside Remotion on your own PC, with no AI video generator.

Proven on **The Bridge That Fell for a Song**, a 67 s short about the 1831 Broughton bridge.

## What's inside
| Path | What it is |
|---|---|
| `SKILL.md` | The skill: the full pipeline, every rule, every fix, and the final look values |
| `templates/bridge/` | The full source of the bridge short: world, characters, ink, lens blur, grade, story/camera |
| `templates/audio/` | The synthesized sound: SFX, march music, the mix with ducking and loudness |
| `templates/scripts/` | Machine config (`config.mjs`), stills, layout sweep, runtime inspect, side-by-side sheets, shot merge and frame-by-frame QA |
| `templates/debug/` | Runtime inspection: scene dump, debug overlays, Player page and a Playwright seek/dump client, plus Node-only layout checks |
| `references/debugging.md` | Then staging/occlusion/invariant debugging playbook: Node oracle → runtime bridge → pixels |
| `references/STYLE_BIBLE.md` | The script and visual formula measured from 20 reference shorts |
| `references/reports/` | Seven measured reports: motion, depth, textures, characters, lighting, outlines, grade |
| `references/frames/` | 38 full-size reference frames (540x960) to compare your frames against |
| `references/sheets/` | 20 contact sheets, one per reference short, 60 frames each (1,200 frames) |

## Install
1. Copy this folder to `~/.claude/skills/cartoon-3d-short/` (clone it there, or download the ZIP).
2. You need [Remotion](https://www.remotion.dev/) with `@remotion/three`, plus Node, Python 3 and ffmpeg.
3. In Claude Code, say: *"Use the cartoon short skill and make a short about …"*.
4. To debug an existing short, `npm i -D vitest playwright` and point `templates/debug/player-entry.tsx` at the composition; see `references/debugging.md`.

Claude then follows `SKILL.md`: topic and facts, then script, then voice, then the shot plan in `story.ts`, then stills, then renders. Agents check your frames against the reports and the frames, and you get the final 2K render and sound mix.

## Notes
- Set `REMOTION_TMP` to a folder on a big drive. Every Remotion bundle copies `public/` (~1.3 GB) into the temp folder. `templates/scripts/config.mjs` reads it (plus `CHROME`, `COMPOSITION`, `SHORT_ROOT`) once per machine.
- Before a render, sweep the whole film in Node: `node templates/scripts/layout_report.mjs` (needs `src/layout-entry.ts`, copied from `templates/debug/layout-entry.example.ts`) writes `out/layout/layout.md` + `layout.jsonl`. Add `--layout out/layout/layout.jsonl` to `short_qa.py` to cross-check it against the pixels.
- For a runtime question ("which mesh is that, and where is it?"), `node templates/scripts/runtime-inspect.mjs --frame 1210` bundles the Player page, serves it, dumps the scene and screenshots it (needs `npm i -D playwright`).
- Add `--determinism` for the same frame by four seek paths; a hash mismatch names the object whose state leaked (`determinism.json`).
- Find where a problem starts: `node templates/scripts/bisect.mjs --good 100 --bad 1210 --rule insideFrame --object einstein`.
- Story, characters and voice should always be your own. Use the references for the look, not the content.

## License
The code and docs are MIT (see `LICENSE`). The reference frames are included for style study only.
