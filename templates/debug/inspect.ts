// Runtime inspection of the live three.js scene (browser only).
// Reads what actually ended up in the scene graph, so it can answer the questions a still cannot:
// which mesh is this, where is it in the world, where is it on screen, and did the culler drop it.
//
// The structural types below are deliberately loose: this file must not import the project's
// world.ts/cast.ts, so it can be copied between shorts unchanged.
import * as THREE from "three";
import { Card, Rect, V3 } from "./oracle";

/** metres per design unit; matches cast.ts (1000 units = 2.16 m) */
export const SU = 0.00216;

export type PlaceLike = {
  id?: string; key: string; x: number; y: number; z: number;
  scale?: number; size?: [number, number, number]; geo?: string;
};

export type WorldLike = {
  root: THREE.Object3D;
  registry?: Map<string, THREE.Object3D>;
  lastStage?: { places: PlaceLike[] } | null;
  lastFrame?: number;
  lastShot?: number;
};

export type DumpObject = {
  id: string;
  visible: boolean;
  world: V3;
  /** world-space bounding box, metres */
  box: { min: V3; max: V3 };
  /** screen rect 0..1 (v down); null when the mesh is behind the camera or not visible */
  screen: Rect | null;
  material: string;
};

export type Dump = {
  frame: number;
  shot: number;
  camera: { pos: V3; fov: number; aspect: number };
  objects: DumpObject[];
  /** placements the story asked for */
  expected: string[];
  /** in the scene but not asked for this frame */
  extra: string[];
  /** asked for but culled away: the pop / missing-character signature */
  missing: string[];
  /** crossfade renders two worlds; this lists every layer the bridge has mounted (ids only) */
  layers?: Array<{ key: string; shot: number; objects: string[] }>;
};

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];
const visibleInTree = (o: THREE.Object3D) => { let p: THREE.Object3D | null = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; };

const projectBox = (box: THREE.Box3, camera: THREE.PerspectiveCamera): Rect | null => {
  let r: Rect | null = null;
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    const z = p.clone().sub(camera.position).dot(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion));
    if (z <= 0) return null;
    p.project(camera);
    const u = (p.x + 1) / 2, v = (1 - p.y) / 2;
    r = r ? { x0: Math.min(r.x0, u), y0: Math.min(r.y0, v), x1: Math.max(r.x1, u), y1: Math.max(r.y1, v) } : { x0: u, y0: v, x1: u, y1: v };
  }
  return r;
};

/** Snapshot of every registered mesh. Call it after the frame has been posed and rendered. */
export const dumpWorld = (world: WorldLike, camera: THREE.PerspectiveCamera): Dump => {
  const objects: DumpObject[] = [];
  const actual: string[] = [];
  for (const [id, obj] of world.registry ?? []) {
    const visible = visibleInTree(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const mat = (obj as THREE.Mesh).material;
    objects.push({
      id, visible,
      world: v3(box.getCenter(new THREE.Vector3())),
      box: { min: v3(box.min), max: v3(box.max) },
      screen: visible ? projectBox(box, camera) : null,
      material: Array.isArray(mat) ? "multi" : (mat?.type ?? "none"),
    });
    actual.push(id);
  }
  // fx cards are anonymous by design; only cast placements are checked for the culling paradox.
  // "missing" means: the story placed it, it should be on screen, and it is NOT in the scene.
  // A placement outside the frame was culled on purpose, so it is not a paradox.
  const dir = camera.getWorldDirection(new THREE.Vector3());
  const onScreen = (p: NonNullable<WorldLike["lastStage"]>["places"][number]) => {
    const v = new THREE.Vector3(p.x, p.y + (p.scale ?? 1), p.z);
    const d = v.clone().sub(camera.position);
    if (d.dot(dir) <= 0) return false;
    v.project(camera);
    return v.x >= -0.05 && v.x <= 1.05 && v.y >= -0.05 && v.y <= 1.05;
  };
  const places = world.lastStage?.places ?? [];
  const expected = places.map((p) => p.id).filter((id): id is string => !!id);
  const missing = places.filter((p) => p.id && !actual.includes(p.id) && onScreen(p)).map((p) => p.id!);
  return {
    frame: world.lastFrame ?? -1,
    shot: world.lastShot ?? -1,
    camera: { pos: v3(camera.position), fov: camera.fov, aspect: camera.aspect },
    objects,
    expected,
    extra: actual.filter((id) => !expected.includes(id)),
    missing,
  };
};

/** World size of a cast card, derived from its canvas size and scale (no geometry access needed). */
export const cardOf = (p: PlaceLike, su = SU): Card => {
  const [w, h, k] = p.size ?? [300, 500, 0.5];
  const s = (p.scale ?? 1) * su;
  return { id: p.id ?? p.key, pos: [p.x, p.y, p.z], w: (w / k) * s, h: (h / k) * s };
};

export const placeById = (world: WorldLike, id: string) => (world.lastStage?.places ?? []).find((p) => p.id === id);
