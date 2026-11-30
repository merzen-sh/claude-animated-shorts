#!/usr/bin/env node
// Seek the live Runtime, dump the scene, and (optionally) take a screenshot.
//
// Contract with the page (see player-entry.tsx):
//   window.__seek(frame)  -> seeks the Remotion Player
//   window.__short        -> published by DebugBridge.tsx (frame, renders, camera, gl, dump())
//
// Usage:
//   node templates/debug/debug-client.mjs http://localhost:5173 --frame 1210
//   node templates/debug/debug-client.mjs <url> --frames 120,400,1210 --out out/inspect
//   node templates/debug/debug-client.mjs <url> --frame 1210 --eval "window.__short.dump().missing"
//
// Needs: `playwright` in the project (npm i -D playwright). Chromium must be installed.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

let chromium;
try { ({ chromium } = createRequire(path.join(process.cwd(), "package.json"))("playwright")); }
catch {
  console.error("debug-client: playwright not found. Run: npm i -D playwright && npx playwright install chromium");
  process.exit(2);
}

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("http")) ?? "http://localhost:5173";
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const frames = flag("frames", flag("frame", "0")).split(",").map(Number);
const outDir = flag("out", "");
const expression = flag("eval", "");
const settleTimeout = Number(flag("timeout", "60000"));

const launchArgs = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
let browser;
try {
  browser = await chromium.launch({ headless: true, args: launchArgs });
} catch (err) {
  // many machines have Chrome but not Playwright's bundled Chromium
  const system = [process.env.CHROME, "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    .filter(Boolean).find((p) => fs.existsSync(p));
  if (!system) throw err;
  console.log(`[debug-client] bundled chromium unavailable, using ${system}`);
  browser = await chromium.launch({ headless: true, executablePath: system, args: launchArgs });
}
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on("console", (m) => { if (m.type() === "error") console.log("[page error]", m.text().slice(0, 300)); });
page.on("pageerror", (e) => console.log("[page exception]", String(e).slice(0, 300)));

await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => !!window.__short && !!window.__seek, null, { timeout: settleTimeout });

if (outDir) fs.mkdirSync(outDir, { recursive: true });
const results = [];

for (const frame of frames) {
  const before = await page.evaluate(() => window.__short.renders);
  await page.evaluate((f) => window.__seek(f), frame);
  await page.evaluate((b) => window.__short.settled(b), before);

  if (expression) {
    const value = await page.evaluate((src) => new Function(`return (${src})`)(), expression);
    console.log(`frame ${frame} eval:`, JSON.stringify(value, null, 2));
  }

  const dump = await page.evaluate(() => window.__short.dump());
  const shot = outDir ? path.join(outDir, `frame_${String(frame).padStart(4, "0")}.png`) : "";
  if (shot) await page.screenshot({ path: shot });

  const summary = {
    frame: dump.frame,
    shot: dump.shot,
    objects: dump.objects.length,
    visible: dump.objects.filter((o) => o.visible).length,
    missing: dump.missing,          // asked for, dropped by the culler: the pop signature
    extra: dump.extra,
    camera: dump.camera,
    screenshot: shot || null,
  };
  console.log(JSON.stringify(summary, null, 2));
  results.push({ requestedFrame: frame, ...summary, dump });
}

if (outDir) {
  fs.writeFileSync(path.join(outDir, "dump.json"), JSON.stringify(results, null, 2));
  console.log(`wrote ${path.join(outDir, "dump.json")}`);
}

await browser.close();
