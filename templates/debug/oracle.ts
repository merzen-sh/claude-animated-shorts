// Pure layout math for the cartoon-short pipeline. No imports, no DOM, no three.js:
// this file runs in Node, so a whole film's placements can be swept in milliseconds.
//
// Coordinate conventions (match story.ts / cast.ts):
//   - world is Y-up, metres; a card's `pos` is its FEET anchor, the card grows UP by `h`.
//   - screen space is 0..1 with v growing DOWN (u = x/width, v = y/height), like a screenshot.
//   - fov is the vertical field of view in degrees (three.js PerspectiveCamera).
//
// Every function returns plain numbers, so evidence can be printed and diffed.

export type V3 = [number, number, number];
export type Cam = { pos: V3; look: V3; fov: number; roll?: number };
export type Rect = { x0: number; y0: number; x1: number; y1: number };
export type Card = { id?: string; pos: V3; w: number; h: number; anchor?: "feet" | "center" };

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const distance = (a: V3, b: V3) => length(sub(a, b));

export type Basis = { pos: V3; right: V3; up: V3; fwd: V3; tanHalf: number };

/** Camera basis matching three.js `lookAt` + `rotateZ(roll)`. */
export const camBasis = (cam: Cam): Basis => {
  const fwd = norm(sub(cam.look, cam.pos));
  let right = norm(cross(fwd, [0, 1, 0]));
  let up = cross(right, fwd);
  const roll = cam.roll ?? 0;
  if (roll) {
    // three rotates the camera about its local +Z (which is -fwd); turning the basis the
    // other way makes projected points land where the render puts them.
    const c = Math.cos(-roll), s = Math.sin(-roll);
    const r2 = add(mul(right, c), mul(up, s));
    const u2 = add(mul(right, -s), mul(up, c));
    right = r2;
    up = u2;
  }
  return { pos: cam.pos, right, up, fwd, tanHalf: Math.tan((cam.fov * Math.PI) / 360) };
};

export type Projected = { u: number; v: number; z: number };

/** Point -> screen (0..1, v down). null when the point is behind the camera (or at it). */
export const projectPoint = (p: V3, b: Basis, aspect: number): Projected | null => {
  const d = sub(p, b.pos);
  const z = dot(d, b.fwd);
  if (z <= 1e-4) return null;
  const nx = dot(d, b.right) / (z * b.tanHalf * aspect);
  const ny = dot(d, b.up) / (z * b.tanHalf);
  return { u: (nx + 1) / 2, v: (1 - ny) / 2, z };
};

/** Screen rect of an axis-aligned, camera-facing card. null when any corner is behind the camera. */
export const cardRect = (card: Card, b: Basis, aspect: number): Rect | null => {
  const [x, y, z] = card.pos;
  const y0 = card.anchor === "center" ? y - card.h / 2 : y;
  const y1 = card.anchor === "center" ? y + card.h / 2 : y + card.h;
  const xs = [x - card.w / 2, x + card.w / 2];
  let r: Rect | null = null;
  for (const cx of xs) for (const cy of [y0, y1]) {
    const p = projectPoint([cx, cy, z], b, aspect);
    if (!p) return null;
    r = r ? { x0: Math.min(r.x0, p.u), y0: Math.min(r.y0, p.v), x1: Math.max(r.x1, p.u), y1: Math.max(r.y1, p.v) }
          : { x0: p.u, y0: p.v, x1: p.u, y1: p.v };
  }
  return r;
};

/** A vertical slice of a card, as a fraction of its height above the feet (torso, face, ...). */
export const sliceRect = (card: Card, b: Basis, aspect: number, fromFeet: number, toFeet: number): Rect | null =>
  cardRect({ ...card, pos: [card.pos[0], card.pos[1] + fromFeet * card.h, card.pos[2]], h: (toFeet - fromFeet) * card.h }, b, aspect);

/** Screen rect of a world-space segment (a rail, a rope, a sight line). */
export const segmentRect = (a: V3, c: V3, b: Basis, aspect: number, pad = 0): Rect | null => {
  const pa = projectPoint(a, b, aspect), pc = projectPoint(c, b, aspect);
  if (!pa || !pc) return null;
  return {
    x0: Math.min(pa.u, pc.u) - pad, y0: Math.min(pa.v, pc.v) - pad,
    x1: Math.max(pa.u, pc.u) + pad, y1: Math.max(pa.v, pc.v) + pad,
  };
};

export const frameRect: Rect = { x0: 0, y0: 0, x1: 1, y1: 1 };
export const fullHeight = (r: Rect) => r.y1 - r.y0;
export const fullWidth = (r: Rect) => r.x1 - r.x0;

export const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

export const area = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
/** Intersection over union: 0 = disjoint, 1 = identical. */
export const iou = (a: Rect, b: Rect) => {
  const i = overlapArea(a, b);
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
};

/** Shortest gap between two rects (0 when they touch or overlap). */
export const rectDistance = (a: Rect, b: Rect) => {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dy = Math.max(a.y0 - b.y1, b.y0 - a.y1, 0);
  return Math.hypot(dx, dy);
};

export const contains = (outer: Rect, inner: Rect) =>
  inner.x0 >= outer.x0 && inner.x1 <= outer.x1 && inner.y0 >= outer.y0 && inner.y1 <= outer.y1;

/** Frame minus a margin, in frame fraction (0.02 = 2 % of the frame on every side). */
export const safeZone = (margin: number): Rect => ({ x0: margin, y0: margin, x1: 1 - margin, y1: 1 - margin });

/** The caption band: bottom `pct` of the frame (house rule: captions sit in the bottom 15 %). */
export const captionBand = (pct = 0.15): Rect => ({ x0: 0, y0: 1 - pct, x1: 1, y1: 1 });

export const rect = (r: Rect) => `[${r.x0.toFixed(3)},${r.y0.toFixed(3)} .. ${r.x1.toFixed(3)},${r.y1.toFixed(3)}]`;
export const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
