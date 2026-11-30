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
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { ROOT } from "./config.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const entryRel = flag("entry", "src/layout-entry.ts");
const outRel = flag("out", "out/layout");
const entry = path.resolve(ROOT, entryRel);
const out = path.resolve(ROOT, outRel);
const sweepSrc = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../debug/sweep.ts");

if (!fs.existsSync(entry)) {
  console.error(`layout_report: no entry at ${path.relative(ROOT, entry)}`);
  console.error("Create it from templates/debug/layout-entry.example.ts:");
  console.error("  export const total = 1800; export const fps = 30;");
  console.error("  export const frame = (f) => ({ cam, places });");
  process.exit(2);
}

const parseFrames = (spec, total) => {
  if (!spec || spec === "all") return undefined;
  const out = [];
  for (const part of spec.split(",")) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) { for (let f = +m[1]; f <= +m[2]; f++) out.push(f); }
    else if (part.trim()) out.push(Number(part));
  }
  return out.length ? out : undefined;
};

const requireFromProject = createRequire(path.join(ROOT, "package.json"));
let esbuild;
try { esbuild = requireFromProject("esbuild"); }
catch { console.error("layout_report: esbuild not found. It ships with @remotion/bundler; run npm i -D esbuild."); process.exit(2); }

fs.mkdirSync(out, { recursive: true });

// A Node shim for the DOM objects cast/paint touch at module scope (canvas creation, no drawing).
const SHIM = `
const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop, set: () => true });
const canvas = () => ({ width: 0, height: 0, style: {}, getContext: () => noop, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
if (!globalThis.document) globalThis.document = { createElement: canvas, createElementNS: canvas, addEventListener() {}, removeEventListener() {} };
if (!globalThis.window) globalThis.window = globalThis;
if (!globalThis.requestAnimationFrame) globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
if (!globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
`;

const opts = {
  out,
  frames: parseFrames(flag("frames", "all")),
  aspect: flag("aspect") ? Number(flag("aspect")) : undefined,
  lensClearance: flag("lens") ? Number(flag("lens")) : undefined,
  failOnViolation: !has("no-fail"),
};

// Generate a runner that imports the project entry; esbuild bundles it to one Node ESM file.
const gen = path.join(out, ".run.ts");
const bundle = path.join(out, ".run.mjs");
fs.writeFileSync(gen, [
  `import { run } from ${JSON.stringify(sweepSrc)};`,
  `import * as project from ${JSON.stringify(entry)};`,
  `process.exitCode = run(project, ${JSON.stringify(opts)});`,
  "",
].join("\n"));

await esbuild.build({
  entryPoints: [gen], outfile: bundle, bundle: true, platform: "node", format: "esm", target: "node20",
  jsx: "automatic", logLevel: "silent", banner: { js: SHIM },
  external: ["three", "three/*", "remotion", "remotion/*", "@remotion/*", "@react-three/*", "postprocessing", "react", "react-dom", "node:*"],
});

await import(pathToFileURL(bundle).href);
process.exit(process.exitCode ?? 0);
