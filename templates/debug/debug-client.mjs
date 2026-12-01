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
import { createHash } from "node:crypto";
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

// GPU first: software WebGL stalls on crowd-heavy shots (a 540x960 frame went from 2m13s to 9s).
// `--software` forces SwiftShader for machines without a usable GPU.
const software = args.includes("--software");
const launchArgs = software
  ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
  : ["--use-gl=angle", "--use-angle=gl", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"];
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
page.on("response", (r) => { if (r.status() === 404) console.log("[404]", r.url()); });
page.setDefaultTimeout(settleTimeout);
page.on("pageerror", (e) => console.log("[page exception]", String(e).slice(0, 300)));

await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => !!window.__short && !!window.__seek, null, { timeout: settleTimeout });

if (outDir) fs.mkdirSync(outDir, { recursive: true });

// fail early with a clear message instead of a 30 s waitForFunction timeout
const totalFrames = await page.evaluate(() => window.__short.total ?? 0);
for (const f of frames) {
  if (!Number.isFinite(f) || f < 0 || (totalFrames > 0 && f >= totalFrames)) {
    console.error(`debug-client: frame ${f} is outside 0..${totalFrames - 1}`);
    await browser.close();
    process.exit(2);
  }
}

const seek = async (frame) => {
  const before = await page.evaluate(() => window.__short.renders);
  await page.evaluate((f) => window.__seek(f), frame);
  // __seek resolves once seekTo was issued; the Player still has to render the new frame
  await page.waitForFunction((f) => window.__short.frame === f, frame, { timeout: 30000 });
  await page.evaluate((b) => window.__short.settled(b), before);
};

// ---- determinism: the same frame reached by different seek paths must dump identically ----
// Pool/texture state that survives update() shows up here, and nowhere else.
if (args.includes("--determinism")) {
  const total = await page.evaluate(() => window.__short.total ?? 0);
  const clamp = (f) => Math.max(0, Math.min(total ? total - 1 : f, f));
  const round = (v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4
    : Array.isArray(v) ? v.map(round)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
  const canon = (d) => JSON.stringify({
    shot: d.shot,
    camera: round(d.camera),
    objects: [...d.objects].sort((a, b) => a.id.localeCompare(b.id))
      .map((o) => ({ id: o.id, visible: o.visible, world: round(o.world), box: round(o.box), screen: o.screen ? round(o.screen) : null, material: o.material })),
    expected: [...d.expected].sort(), extra: [...d.extra].sort(), missing: [...d.missing].sort(),
    layers: (d.layers ?? []).map((l) => ({ key: l.key, shot: l.shot, objects: [...l.objects].sort() })).sort((a, b) => a.key.localeCompare(b.key)),
  });
  const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

  const report = [];
  let failed = 0;
  for (const frame of frames) {
    const paths = [
      ["direct", [frame]],
      ["backward+60", [clamp(frame + 60), frame]],
      ["from-start", [0, frame]],
      ["from-mid", [Math.floor((total || 1) / 2), frame]],
    ];
    const seen = [];
    for (const [name, pathFrames] of paths) {
      for (const f of pathFrames) await seek(f);
      const d = await page.evaluate(() => window.__short.dump());
      seen.push({ name, hash: hash(canon(d)), dump: d });
    }
    const base = seen[0];
    const different = seen.filter((s) => s.hash !== base.hash).map((s) => s.name);
    const ok = different.length === 0;
    if (!ok) {
      failed++;
      console.log(`FAIL determinism @ frame ${frame}: ${different.join(", ")} differ from direct`);
      const baseIds = new Map(base.dump.objects.map((o) => [o.id, JSON.stringify(round(o))]));
      for (const s of seen.slice(1)) {
        const ids = s.dump.objects.map((o) => o.id).filter((id) => baseIds.get(id) !== JSON.stringify(round(s.dump.objects.find((o) => o.id === id))));
        if (ids.length) console.log(`  ${s.name}: objects differ -> ${ids.slice(0, 8).join(", ")}${ids.length > 8 ? ` (+${ids.length - 8})` : ""}`);
        for (const f of ["shot", "camera", "expected", "extra", "missing", "layers"]) {
          if (JSON.stringify(round(base.dump[f])) !== JSON.stringify(round(s.dump[f]))) {
            console.log(`  ${s.name}: ${f} differs`);
            if (f === "layers") {
              const k = (d) => (d.layers ?? []).map((l) => `${l.key}@${l.shot}:${l.objects.length}`).join(",");
              console.log(`    direct: ${k(base.dump)}`);
              console.log(`    ${s.name}: ${k(s.dump)}`);
            }
          }
        }
      }
      if (base.dump.missing.length) console.log(`  direct missing: ${base.dump.missing.join(", ")}`);
    } else {
      console.log(`ok determinism @ frame ${frame}  ${base.hash}`);
    }
    report.push({ frame, ok, hashes: Object.fromEntries(seen.map((s) => [s.name, s.hash])), different });
  }

  if (outDir) {
    fs.writeFileSync(path.join(outDir, "determinism.json"), JSON.stringify(report, null, 2));
    console.log(`wrote ${path.join(outDir, "determinism.json")}`);
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
}

const results = [];

for (const frame of frames) {
  await seek(frame);

  if (expression) {
    const value = await page.evaluate((src) => new Function(`return (${src})`)(), expression);
    console.log(`frame ${frame} eval:`, JSON.stringify(value, null, 2));
  }

  const dump = await page.evaluate(() => window.__short.dump());
  const shot = outDir ? path.join(outDir, `frame_${String(frame).padStart(4, "0")}.png`) : "";
  if (shot) {
    // ask for one render, then capture. Headless Chromium can stall on a static WebGL surface,
    // so fall back to CDP and finally to a canvas readback.
    await page.evaluate(() => new Promise((r) => {
      window.__short.invalidate();
      requestAnimationFrame(() => requestAnimationFrame(() => r(true)));
    }));
    try {
      await page.screenshot({ path: shot, timeout: 20000 });
    } catch {
      console.log("[shot] playwright timed out; using CDP capture");
      const cdp = await page.context().newCDPSession(page);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.writeFileSync(shot, Buffer.from(data, "base64"));
    }
  }

  const summary = {
    frame: dump.frame,
    shot: dump.shot,
    objects: dump.objects.length,
    visible: dump.objects.filter((o) => o.visible).length,
    missing: dump.missing,          // asked for, dropped by the culler: the pop signature
    extra: dump.extra,
    camera: dump.camera,
    layers: (dump.layers ?? []).map((l) => `${l.key}@shot${l.shot}:${l.objects.length}`),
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
