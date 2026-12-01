#!/usr/bin/env node
// One command for the runtime layer: bundle the Player page, serve it (with public/), drive the
// debug client, then shut everything down. No dev server left running.
//
// Usage:
//   node templates/scripts/runtime-inspect.mjs --frame 1210 --out out/inspect
//   node templates/scripts/runtime-inspect.mjs --frames 120,400,1210 --paint
//   node templates/scripts/runtime-inspect.mjs --url http://localhost:5173 --frame 900   # use an existing page
//
// The page entry defaults to src/debug/player-entry.tsx (copy templates/debug/player-entry.tsx there
// and point its SHORT import at the composition).
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { ROOT } from "./config.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);
const here = path.dirname(new URL(import.meta.url).pathname);
const localClient = path.resolve(here, "../debug/debug-client.mjs");
const projectClient = path.resolve(ROOT, "src/debug/debug-client.mjs");
const client = process.env.SHORT_DEBUG_CLIENT || (fs.existsSync(projectClient) ? projectClient : localClient);

// forward the flags debug-client understands
const forward = [];
for (const name of ["frame", "frames", "out", "eval", "timeout"]) {
  const v = flag(name);
  if (v !== undefined) forward.push(`--${name}`, v);
}
if (has("determinism")) forward.push("--determinism");
if (has("software")) forward.push("--software");

const existing = flag("url");
if (existing) {
  const child = spawn(process.execPath, [client, existing, ...forward], { stdio: "inherit", cwd: ROOT });
  child.on("exit", (code) => process.exit(code ?? 0));
} else {
  const entryRel = flag("entry", "src/debug/player-entry.tsx");
  const entry = path.resolve(ROOT, entryRel);
  if (!fs.existsSync(entry)) {
    console.error(`runtime-inspect: no page entry at ${entryRel}`);
    console.error("Copy templates/debug/player-entry.tsx to src/debug/ and point its SHORT import at the composition.");
    process.exit(2);
  }

  const requireFromProject = createRequire(path.join(ROOT, "package.json"));
  let esbuild;
  try { esbuild = requireFromProject("esbuild"); }
  catch { console.error("runtime-inspect: esbuild not found (ships with @remotion/bundler)."); process.exit(2); }

  const dir = path.resolve(ROOT, flag("out", "out/inspect"), ".page");
  fs.mkdirSync(dir, { recursive: true });
  const js = path.join(dir, "page.js");

  await esbuild.build({
    entryPoints: [entry], outfile: js, bundle: true, platform: "browser", format: "iife",
    target: "es2020", jsx: "automatic", logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  fs.writeFileSync(path.join(dir, "index.html"),
    '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body,#root{margin:0;height:100%;background:#000;overflow:hidden}</style><div id="root"></div><script src="/page.js"></script>');

  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".glb": "model/gltf-binary", ".mp4": "video/mp4" };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (p === "/") p = "/index.html";
    let hit = null;
    for (const root of [dir, path.join(ROOT, "public")]) {
      const f = path.join(root, p);
      if (!f.startsWith(root)) continue;                 // no path traversal
      if (fs.existsSync(f) && fs.statSync(f).isFile()) { hit = f; break; }
    }
    if (!hit) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "content-type": types[path.extname(hit)] ?? "application/octet-stream" });
    fs.createReadStream(hit).pipe(res);
  });

  await new Promise((resolve) => server.listen(Number(flag("port", "0")), "127.0.0.1", resolve));
  const port = server.address().port;
  const query = ["paint", "bbox", "wire"].filter(has).map((k) => `${k}=1`).join("&");
  const url = `http://127.0.0.1:${port}/${query ? `?${query}` : ""}`;
  console.log(`runtime-inspect: serving ${path.relative(ROOT, entry)} at ${url}`);

  const child = spawn(process.execPath, [client, url, ...forward], { stdio: "inherit", cwd: ROOT });
  child.on("exit", (code) => { server.close(); process.exit(code ?? 0); });
}
