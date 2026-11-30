// One place for every path the template scripts need, so a new machine only edits this file
// (or sets the env vars). Import it first; it also points Remotion's temp dir at a big drive.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

/** Project root: the folder that holds src/ and public/. SHORT_ROOT overrides. */
export const ROOT = process.env.SHORT_ROOT ? path.resolve(process.env.SHORT_ROOT) : process.cwd();

/** Chrome/Chromium for stills and the debug client. CHROME=/path/to/chrome overrides. */
export const CHROME = process.env.CHROME ?? (process.platform === "win32"
  ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
  : process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/google-chrome-stable");

/** Remotion copies public/ into the temp dir on every bundle: keep that on a big drive. */
export const REMOTION_TMP = process.env.REMOTION_TMP ?? "";
if (REMOTION_TMP) {
  fs.mkdirSync(REMOTION_TMP, { recursive: true });
  process.env.TEMP = REMOTION_TMP;
  process.env.TMP = REMOTION_TMP;
}

/** Composition id and entry point for stills/renders. */
export const COMPOSITION = process.env.COMPOSITION ?? "BridgeShort";
export const ENTRY = process.env.SHORT_ENTRY ?? "src/index.ts";

/** Resolve a dependency from the project (not from wherever this skill file lives). */
export const requireFromProject = (name) => createRequire(path.join(ROOT, "package.json"))(name);

export const outPath = (...parts) => path.join(ROOT, ...parts);
