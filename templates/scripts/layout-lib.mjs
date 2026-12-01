// Shared plumbing for the Node-side scripts: bundle a project entry with esbuild and hand back
// { project, run, checkFrame }. layout_report and bisect both use it, so they can never drift.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { ROOT } from "./config.mjs";

// cast/paint touch the DOM at module scope (canvas creation, never drawing); Node needs stubs.
const SHIM = `
const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop, set: () => true });
const canvas = () => ({ width: 0, height: 0, style: {}, getContext: () => noop, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
if (!globalThis.document) globalThis.document = { createElement: canvas, createElementNS: canvas, addEventListener() {}, removeEventListener() {} };
if (!globalThis.window) globalThis.window = globalThis;
if (!globalThis.requestAnimationFrame) globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
if (!globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
`;

export const parseFrames = (spec) => {
  if (!spec || spec === "all") return undefined;
  const out = [];
  for (const part of spec.split(",")) {
    const m = part.match(/^(\d+)-(\d+)$/);
    if (m) { for (let f = +m[1]; f <= +m[2]; f++) out.push(f); }
    else if (part.trim()) out.push(Number(part));
  }
  return out.length ? out : undefined;
};

/**
 * Bundle `entry` (a TS module exporting frame/total/fps) together with sweep.ts.
 * Returns the module namespace: { default: project, run, checkFrame }.
 */
export const loadProject = async (entryRel, outDir, tag = "run") => {
  const entry = path.resolve(ROOT, entryRel);
  if (!fs.existsSync(entry)) {
    throw new Error(`no entry at ${path.relative(ROOT, entry)} (copy templates/debug/layout-entry.example.ts)`);
  }
  const out = path.resolve(ROOT, outDir);
  fs.mkdirSync(out, { recursive: true });

  const localSweep = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../debug/sweep.ts");
  const projectSweep = path.resolve(ROOT, "src/debug/sweep.ts");
  const sweepSrc = process.env.SHORT_SWEEP || (fs.existsSync(projectSweep) ? projectSweep : localSweep);
  const requireFromProject = createRequire(path.join(ROOT, "package.json"));
  let esbuild;
  try { esbuild = requireFromProject("esbuild"); }
  catch { throw new Error("esbuild not found (it ships with @remotion/bundler): npm i -D esbuild"); }

  const gen = path.join(out, `.${tag}.ts`);
  const bundle = path.join(out, `.${tag}.mjs`);
  fs.writeFileSync(gen, [
    `export { run, checkFrame, frameGeometry } from ${JSON.stringify(sweepSrc)};`,
    `import * as project from ${JSON.stringify(entry)};`,
    `export default project;`,
    "",
  ].join("\n"));

  await esbuild.build({
    entryPoints: [gen], outfile: bundle, bundle: true, platform: "node", format: "esm", target: "node20",
    jsx: "automatic", logLevel: "silent", banner: { js: SHIM },
    external: ["three", "three/*", "remotion", "remotion/*", "@remotion/*", "@react-three/*", "postprocessing", "react", "react-dom", "node:*"],
  });

  return import(`${pathToFileURL(bundle).href}?t=${Date.now()}`);
};
