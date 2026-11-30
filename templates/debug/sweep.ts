// Node-side sweep: every frame's placements -> screen-space checks -> JSONL + Markdown.
// Bundled and executed by scripts/layout_report.mjs (esbuild handles the TypeScript).
//
// The project supplies a tiny entry module (see templates/debug/layout-entry.example.ts):
//   export const fps = 30, total = 1800;
//   export const frame = (f) => ({ cam, places });
//   export const rules = (f, ctx) => Check[];      // optional, project-specific invariants
import fs from "node:fs";
import path from "node:path";
import { Card, Cam } from "./oracle";
import { Check, clearOfLens, insideFrame } from "./invariants";
import { PlaceLike, cardOf } from "./inspect";

export type FrameData = { cam: Cam; places: PlaceLike[]; aspect?: number; rules?: Check[] };
export type Project = { fps?: number; total: number; frame: (f: number) => FrameData | null };

export type SweepOptions = {
  out: string;
  frames?: number[];
  aspect?: number;
  failOnViolation?: boolean;
  /** metres: props closer than this to the lens are flagged (default 2) */
  lensClearance?: number;
};

type Row = { frame: number; checks: Array<Omit<Check, "ok" | "frame">> };

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** The checks for one frame. Shared by the sweep and by bisect.mjs. */
export const checkFrame = (project: Project, f: number, aspect = 1080 / 1920, lensClearance = 2): Check[] => {
  const data = project.frame(f);
  if (!data) return [];
  const a = data.aspect ?? aspect;
  const checks: Check[] = [];
  for (const p of data.places) {
    const c: Card = cardOf(p);
    checks.push(insideFrame(f, c, data.cam, a));
    checks.push(clearOfLens(f, c, data.cam, lensClearance));
  }
  if (data.rules) checks.push(...data.rules);
  return checks;
};

export const run = (project: Project, opts: SweepOptions): number => {
  const total = project.total ?? 1800;
  const fps = project.fps ?? 30;
  const frames = opts.frames?.length ? opts.frames : Array.from({ length: total }, (_, i) => i);
  const aspect = opts.aspect ?? 1080 / 1920;
  const minDist = opts.lensClearance ?? 2;

  const rows: Row[] = [];
  let missingIds = 0;
  const seen = new Set<string>();

  for (const f of frames) {
    const data = project.frame(f);
    if (!data) continue;
    for (const p of data.places) { if (!p.id) missingIds++; else seen.add(p.id); }
    const bad = checkFrame(project, f, aspect, minDist).filter((c) => !c.ok);
    if (bad.length) rows.push({ frame: f, checks: bad.map(({ name, objects, expected, actual, note }) => ({ name, objects, expected, actual, note })) });
  }

  fs.mkdirSync(opts.out, { recursive: true });
  const jsonl = path.join(opts.out, "layout.jsonl");
  fs.writeFileSync(jsonl, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));

  // group by rule + object so 400 failing frames read as one problem
  const groups = new Map<string, { name: string; objects: string[]; frames: number[]; note?: string }>();
  for (const r of rows) for (const c of r.checks) {
    const key = `${c.name}|${(c.objects ?? []).join(",")}`;
    const g = groups.get(key) ?? { name: c.name, objects: c.objects ?? [], frames: [], note: c.note };
    g.frames.push(r.frame);
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.frames.length - a.frames.length);

  const md: string[] = [
    "# Layout report",
    "",
    `frames checked: ${frames.length} (${frames[0] ?? "-"}..${frames[frames.length - 1] ?? "-"}), aspect ${aspect.toFixed(4)}, lens clearance ${minDist} m`,
    `frames with a violation: ${rows.length}`,
    missingIds ? `WARNING: ${missingIds} placements had no stable \`id\`; they fall back to the drawing key and cannot be grouped.` : "",
    "",
    "| rule | objects | frames | first | last | note |",
    "|---|---|---|---|---|---|",
    ...sorted.map((g) => `| ${g.name} | ${g.objects.join(", ")} | ${g.frames.length} | ${g.frames[0]} | ${g.frames[g.frames.length - 1]} | ${g.note ?? ""} |`),
    "",
  ].filter(Boolean);

  if (rows.length) {
    const first = rows[0];
    md.push("## First failure", "", "```", `FAIL ${first.checks[0].name} @ frame ${first.frame} (${(first.frame / fps).toFixed(2)} s)`);
    for (const c of first.checks) {
      if (c.objects?.length) md.push(`  object(s): ${c.objects.join(", ")}`);
      md.push(`  expected:  ${JSON.stringify(c.expected)}`, `  actual:    ${JSON.stringify(c.actual)}`);
      if (c.note) md.push(`  note:      ${c.note}`);
    }
    md.push("```", "");
  }

  const report = path.join(opts.out, "layout.md");
  fs.writeFileSync(report, md.join("\n"));

  console.log(`layout: ${frames.length} frames, ${rows.length} with violations -> ${path.relative(process.cwd(), report)}`);
  console.log(`  jsonl: ${path.relative(process.cwd(), jsonl)}`);
  if (missingIds) console.log(`  warn: ${missingIds} placements had no id (add Place.id in cast.ts)`);
  for (const g of sorted.slice(0, 8)) console.log(`  ${g.name} ${g.objects.join(",")} — ${g.frames.length} frames (first ${g.frames[0]})`);

  const fail = opts.failOnViolation !== false && rows.length > 0;
  return fail ? 1 : 0;
};
