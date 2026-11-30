#!/usr/bin/env node
// Find the first frame where a rule starts failing, without sweeping the whole film.
//
// Usage:
//   node templates/scripts/bisect.mjs --good 100 --bad 1210
//   node templates/scripts/bisect.mjs --good 100 --bad 1210 --rule insideFrame --object einstein
//   node templates/scripts/bisect.mjs --good 100 --bad 1210 --entry src/layout-entry.ts
//
// It binary-searches the interval [good, bad] for the boundary, then prints the frames around it
// with their verdict so you can see the transition rather than trusting one midpoint.
// The search assumes the failure is monotone inside the interval (your "it was fine at fA" claim).
import { loadProject, parseFrames } from "./layout-lib.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};

const entry = flag("entry", "src/layout-entry.ts");
const rule = flag("rule", "");
const object = flag("object", "");
const aspect = flag("aspect") ? Number(flag("aspect")) : undefined;
const lens = flag("lens") ? Number(flag("lens")) : undefined;
let good = Number(flag("good", "0"));
let bad = Number(flag("bad", ""));

if (!Number.isFinite(bad)) {
  console.error("bisect: --bad <frame> is required (a frame where the rule fails)");
  process.exit(2);
}
if (good === bad) {
  console.error("bisect: --good and --bad must differ");
  process.exit(2);
}
let reversed = false;
if (good > bad) { [good, bad] = [bad, good]; reversed = true; }

const { default: project, checkFrame } = await loadProject(entry, "out/layout", "bisect");

const matches = (c) =>
  (c.objects ?? []).some((o) => o.includes(object)) && c.name.toLowerCase().includes(rule.toLowerCase());

const fails = (f) => {
  if (f < 0 || (project.total && f >= project.total)) return false;
  const checks = checkFrame(project, f, aspect, lens);
  const bad = checks.filter((c) => !c.ok && matches(c));
  return bad.length ? bad : null;
};

const badChecks = fails(bad);
if (!badChecks) {
  console.error(`bisect: frame ${bad} does not fail ${rule || "any rule"} ${object ? `for ${object}` : ""}`);
  process.exit(2);
}
if (fails(good)) {
  console.error(`bisect: frame ${good} already fails — widen the range or narrow --rule/--object`);
  process.exit(2);
}

let lo = good, hi = bad;
while (Math.abs(hi - lo) > 1) {
  const mid = Math.floor((lo + hi) / 2);
  if (fails(mid)) hi = mid; else lo = mid;
}

const fps = project.fps ?? 30;
console.log(`bisect: first failing frame = ${hi} (${(hi / fps).toFixed(2)} s)`);
if (reversed) console.log(`  note: --good/--bad were given in reverse (${bad} < ${good}); searched the same interval`);

const from = Math.max(0, hi - 2), to = hi + 2;
console.log("  frame  ok  first failure");
for (let f = from; f <= to; f++) {
  const c = fails(f);
  const first = c ? `${c[0].name} ${(c[0].objects ?? []).join(",")}` : "-";
  console.log(`  ${String(f).padStart(5)}  ${c ? "FAIL" : "ok  "} ${first}`);
}

if (badChecks[0]) {
  console.log("\n  evidence at the boundary:");
  console.log(`  expected:  ${JSON.stringify(badChecks[0].expected)}`);
  console.log(`  actual:    ${JSON.stringify(badChecks[0].actual)}`);
  if (badChecks[0].note) console.log(`  note:      ${badChecks[0].note}`);
}

process.exit(0);
