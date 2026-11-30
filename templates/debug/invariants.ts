// Named checks that turn the house rules into pass/fail evidence.
// Pure, dependency-free: import this from a Node test and from the browser bridge alike,
// so the rule is written once and can never drift between the two.
import {
  Cam, Card, Rect, V3, camBasis, cardRect, sliceRect, segmentRect, captionBand, safeZone,
  contains, overlapArea, iou, rectDistance, area, distance, pct, rect,
} from "./oracle";

export type Check = {
  name: string;
  ok: boolean;
  frame?: number;
  objects?: string[];
  expected?: unknown;
  actual?: unknown;
  note?: string;
};

const base = (name: string, ok: boolean, extra: Omit<Check, "name" | "ok"> = {}): Check => ({ name, ok, ...extra });

/** Every card that must be on screen sits inside the frame minus `margin`. */
export const insideFrame = (frame: number, card: Card, cam: Cam, aspect: number, margin = 0.02): Check => {
  const r = cardRect(card, camBasis(cam), aspect);
  if (!r) return base("insideFrame", false, { frame, objects: [card.id ?? "?"], expected: `fully in front of the camera, inside ${rect(safeZone(margin))}`, actual: "corner behind the camera", note: "card is clipped by the near plane" });
  const zone = safeZone(margin);
  const ok = contains(zone, r);
  const over = Math.max(zone.x0 - r.x0, r.x1 - zone.x1, zone.y0 - r.y0, r.y1 - zone.y1, 0);
  return base("insideFrame", ok, {
    frame, objects: [card.id ?? "?"],
    expected: `inside ${rect(zone)}`, actual: rect(r),
    note: ok ? undefined : `overflows the safe zone by ${pct(over)} of the frame`,
  });
};

/** Two screen regions must not touch (hand vs face, caption vs face, label vs eye line). */
export const disjoint = (frame: number, a: { id?: string; r: Rect | null }, b: { id?: string; r: Rect | null }, minGap = 0): Check => {
  const ids = [a.id ?? "A", b.id ?? "B"];
  if (!a.r || !b.r) return base("disjoint", false, { frame, objects: ids, expected: "both regions project on screen", actual: `${ids[0]}=${a.r ? "ok" : "behind camera"}, ${ids[1]}=${b.r ? "ok" : "behind camera"}` });
  const gap = rectDistance(a.r, b.r);
  const ok = minGap > 0 ? gap >= minGap : overlapArea(a.r, b.r) === 0;
  return base("disjoint", ok, {
    frame, objects: ids,
    expected: minGap > 0 ? `gap >= ${pct(minGap)}` : "no overlap",
    actual: `gap ${pct(gap)}, IoU ${iou(a.r, b.r).toFixed(3)}`,
    note: ok ? undefined : `${ids[0]} overlaps ${ids[1]} by ${pct(Math.sqrt(overlapArea(a.r, b.r)))} of a side`,
  });
};

/** A card's hand/foot slice stays clear of another card's face slice. */
export const handClearOfFace = (frame: number, who: Card, other: Card, cam: Cam, aspect: number, gap = 0): Check => {
  const b = camBasis(cam);
  const hand = sliceRect(who, b, aspect, 0.42, 0.68);   // torso/arm band
  const face = sliceRect(other, b, aspect, 0.82, 0.99); // head band
  return disjoint(frame, { id: `${who.id}:hand`, r: hand }, { id: `${other.id}:face`, r: face }, gap);
};

/** Captions live in the bottom band and must not overlap the subject's face. */
export const captionClearOfFace = (frame: number, subject: Card, cam: Cam, aspect: number, band = captionBand(), minGap = 0): Check => {
  const face = sliceRect(subject, camBasis(cam), aspect, 0.8, 1.0);
  return disjoint(frame, { id: "caption", r: band }, { id: `${subject.id}:face`, r: face }, minGap);
};

/** Nothing but the sky may sit closer than `minDist` metres to the lens (huge cut-off blobs). */
export const clearOfLens = (frame: number, card: Card, cam: Cam, minDist = 2): Check => {
  const d = distance(card.pos, cam.pos);
  return base("clearOfLens", d >= minDist, {
    frame, objects: [card.id ?? "?"], expected: `>= ${minDist} m from the lens`, actual: `${d.toFixed(2)} m`,
  });
};

/** A rail/rope must cross legs or air, not the torso band of a character. */
export const railClearOfTorso = (frame: number, rail: [V3, V3], who: Card, cam: Cam, aspect: number): Check => {
  const b = camBasis(cam);
  const torso = sliceRect(who, b, aspect, 0.42, 0.78);
  const line = segmentRect(rail[0], rail[1], b, aspect, 0.004);
  return disjoint(frame, { id: `${who.id}:torso`, r: torso }, { id: "rail", r: line });
};

/** Two things that should never share screen space (two characters, a prop and a head). */
export const noScreenOverlap = (frame: number, a: Card, b: Card, cam: Cam, aspect: number, maxIou = 0): Check => {
  const bb = camBasis(cam);
  const ra = cardRect(a, bb, aspect), rb = cardRect(b, bb, aspect);
  if (!ra || !rb) return base("noScreenOverlap", false, { frame, objects: [a.id ?? "A", b.id ?? "B"], expected: "both on screen", actual: "one is behind the camera" });
  const v = iou(ra, rb);
  return base("noScreenOverlap", v <= maxIou, {
    frame, objects: [a.id ?? "A", b.id ?? "B"], expected: `IoU <= ${maxIou}`, actual: `IoU ${v.toFixed(3)}, ${pct(area(ra))} / ${pct(area(rb))} of frame`,
  });
};

/** A placement that the story asked for but the scene dropped (frustum culling): pop / missing character. */
export const expectedVisible = (frame: number, expectedIds: string[], actualIds: string[]): Check => {
  const missing = expectedIds.filter((id) => !actualIds.includes(id));
  return base("expectedVisible", missing.length === 0, {
    frame, objects: missing, expected: `${expectedIds.length} placements in the scene`, actual: `${actualIds.length} meshes; missing ${missing.join(", ") || "none"}`,
  });
};

export const allOk = (checks: Check[]) => checks.every((c) => c.ok);

/** The block an agent pastes into a bug report / PR comment when a check fails. */
export const formatEvidence = (checks: Check[]): string => {
  const lines: string[] = [];
  for (const c of checks) {
    if (c.ok) continue;
    lines.push(`FAIL ${c.name}${c.frame === undefined ? "" : ` @ frame ${c.frame}`}`);
    if (c.objects?.length) lines.push(`  object(s): ${c.objects.join(", ")}`);
    if (c.expected !== undefined) lines.push(`  expected:  ${JSON.stringify(c.expected)}`);
    if (c.actual !== undefined) lines.push(`  actual:    ${JSON.stringify(c.actual)}`);
    if (c.note) lines.push(`  note:      ${c.note}`);
  }
  return lines.length ? lines.join("\n") : "all checks passed";
};
