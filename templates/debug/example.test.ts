// Example checks for the Node layer. Copy next to the project, rename, keep the shape.
// Run: npx vitest run templates/debug/example.test.ts
//
// Why these checks: each one caught a real "it looked fine in the still" bug —
// a hand over the face, a caption over the face, a character clipped by the frame edge,
// a prop swelling at the lens. They need no browser and no render, so they run in <1 s.
import { describe, it, expect } from "vitest";
import { Cam, projectPoint, camBasis, cardRect, captionBand, iou, rectDistance } from "./oracle";
import { insideFrame, disjoint, clearOfLens, captionClearOfFace, formatEvidence, allOk } from "./invariants";

const cam: Cam = { pos: [0, 1.5, 5], look: [0, 1.5, 0], fov: 40 };
const aspect = 1080 / 1920; // vertical short
const body = { id: "einstein", pos: [0, 0, 0] as [number, number, number], w: 1.296, h: 2.16 };

describe("oracle", () => {
  it("puts the look target in the middle of the frame", () => {
    const p = projectPoint(cam.look, camBasis(cam), aspect)!;
    expect(p.u).toBeCloseTo(0.5, 6);
    expect(p.v).toBeCloseTo(0.5, 6);
  });

  it("measures a card in screen space", () => {
    const r = cardRect(body, camBasis(cam), aspect)!;
    expect((r.x0 + r.x1) / 2).toBeCloseTo(0.5, 3);           // centred
    expect(r.y1).toBeGreaterThan(r.y0);                       // v grows down
    // vertical size = h / (2 * z * tan(fov/2)): 2.16 / (2 * 5 * tan20) = 0.593 of the frame
    expect(r.y1 - r.y0).toBeCloseTo(0.593, 2);
  });

  it("returns null behind the camera instead of inventing a rect", () => {
    expect(projectPoint([0, 1.5, 10], camBasis(cam), aspect)).toBeNull();
  });

  it("keeps the caption band in the bottom 15 %", () => {
    expect(captionBand().y0).toBeCloseTo(0.85, 6);
  });

  it("scores overlap", () => {
    const a = { x0: 0.4, y0: 0.2, x1: 0.6, y1: 0.4 };
    expect(iou(a, a)).toBeCloseTo(1, 6);
    expect(iou(a, { x0: 0.8, y0: 0.8, x1: 0.9, y1: 0.9 })).toBe(0);
    expect(rectDistance(a, { x0: 0.7, y0: 0.2, x1: 0.8, y1: 0.4 })).toBeCloseTo(0.1, 6);
  });
});

describe("invariants", () => {
  it("fails a card clipped by the frame edge and names the object", () => {
    const c = insideFrame(1210, { ...body, id: "einstein", pos: [4.2, 0, 0] }, cam, aspect);
    expect(c.ok).toBe(false);
    expect(c.objects).toEqual(["einstein"]);
    expect(formatEvidence([c])).toContain("FAIL insideFrame @ frame 1210");
  });

  it("fails when two regions touch and passes when they are apart", () => {
    const face = { x0: 0.4, y0: 0.1, x1: 0.6, y1: 0.3 };
    expect(disjoint(1, { id: "hand", r: { x0: 0.45, y0: 0.2, x1: 0.55, y1: 0.25 } }, { id: "face", r: face }).ok).toBe(false);
    expect(disjoint(1, { id: "hand", r: { x0: 0.7, y0: 0.5, x1: 0.8, y1: 0.6 } }, { id: "face", r: face }).ok).toBe(true);
  });

  it("fails a prop closer than 2 m to the lens", () => {
    expect(clearOfLens(1, { ...body, pos: [0, 1.4, 4.2] }, cam, 2).ok).toBe(false);
    expect(clearOfLens(1, { ...body, pos: [0, 0, 0] }, cam, 2).ok).toBe(true);
  });

  it("fails a subject whose face sits in the caption band", () => {
    // camera 1.5 m up and level: this subject's head projects below v = 0.85
    const low = { ...body, id: "kid", pos: [0, -2, 0] as [number, number, number] };
    const c = captionClearOfFace(1, low, cam, aspect);
    expect(c.ok).toBe(false);
    expect(c.objects).toEqual(["caption", "kid:face"]);
    expect(formatEvidence([c])).toContain("caption");
    // and passes once the subject is high enough in frame
    expect(captionClearOfFace(1, body, cam, aspect).ok).toBe(true);
  });
});
