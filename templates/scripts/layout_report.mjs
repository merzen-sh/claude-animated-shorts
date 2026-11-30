#!/usr/bin/env node
// Sweep every frame's placements through the Node oracle and write layout.jsonl + layout.md.
// No browser, no GPU, no bundle of the film: only story/cast data, so a 1800-frame film takes seconds.
//
// Usage:
//   node templates/scripts/layout_report.mjs
//   node templates/scripts/layout_report.mjs --entry src/layout-entry.ts --frames 0-300 --out out/layout
//   node templates/scripts/layout_report.mjs --frames 120,400,1210 --no-fail
//
// The entry module is yours (copy templates/debug/layout-entry.example.ts):
//   export const total = 1800, fps = 30;
//   export const frame = (f) => ({ cam: camAt(id, f), places: stage(...).places });
//
// Needs esbuild in the project: it ships with @remotion/bundler.
import path from "node:path";
import { ROOT } from "./config.mjs";
import { loadProject, parseFrames } from "./layout-lib.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const outRel = flag("out", "out/layout");
let loaded;
try {
  loaded = await loadProject(flag("entry", "src/layout-entry.ts"), outRel, "layout");
} catch (err) {
  console.error(`layout_report: ${err.message}`);
  process.exit(2);
}
const { default: project, run } = loaded;

const code = run(project, {
  out: path.resolve(ROOT, outRel),
  frames: parseFrames(flag("frames", "all")),
  aspect: flag("aspect") ? Number(flag("aspect")) : undefined,
  lensClearance: flag("lens") ? Number(flag("lens")) : undefined,
  failOnViolation: !has("no-fail"),
});
process.exit(code);
