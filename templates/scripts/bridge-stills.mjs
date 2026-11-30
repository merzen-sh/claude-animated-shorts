// usage: node scripts/bridge-stills.mjs <outPrefix> <frame,frame,...> [scale]
// BRIDGE_ENTRY=src/sandboxes/<name>/index.tsx renders a sandbox copy instead of the main project entry.
// Machine paths (Chrome, temp dir, composition, entry) live in scripts/config.mjs or the env.
import { CHROME, COMPOSITION, ENTRY, REMOTION_TMP, ROOT } from "./config.mjs";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";

const [prefix, frames, scale = "0.5"] = process.argv.slice(2);
const chromiumOptions = { gl: "angle" };
const entry = path.resolve(ROOT, process.env.BRIDGE_ENTRY || ENTRY);
const serveUrl = await bundle({ entryPoint: entry, publicDir: path.resolve(ROOT, "public") });
const composition = await selectComposition({ serveUrl, id: COMPOSITION, chromiumOptions, browserExecutable: CHROME });
const onBrowserLog = (l) => { if (l.type === "error" || l.type === "warning") console.log(`[${l.type}]`, l.text.slice(0, 300)); };
for (const f of frames.split(",").map(Number)) {
  const t0 = Date.now();
  await renderStill({ composition, serveUrl, frame: f, output: `${prefix}${f}.jpg`, imageFormat: "jpeg", jpegQuality: 88, scale: Number(scale),
    chromiumOptions, browserExecutable: CHROME, timeoutInMilliseconds: 180000, onBrowserLog });
  console.log("still", f, ((Date.now() - t0) / 1000).toFixed(1) + "s");
}
