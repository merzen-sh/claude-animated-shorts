// Copy to src/layout-entry.ts in the project and point the imports at this short.
// This is the only project-specific file the Node sweep needs.
//
// It returns, per frame, the camera and the placements the story asks for.
// Everything else (projection, safe zone, lens distance, project rules) lives in templates/debug.
import * as THREE from "three";
import { FPS, TOTAL, camAt, shotAt, bridgeState } from "./videos/bridge/story";
import { stage } from "./videos/bridge/cast";
import { camBasis, cardRect } from "./debug/oracle";
import { Check, disjoint } from "./debug/invariants";

export const fps = FPS;
export const total = TOTAL;
const ASPECT = 1080 / 1920;

export const frame = (f: number) => {
  const shot = shotAt(f).id;
  const t = f / FPS;
  const cam = camAt(shot, f);
  const basis = camBasis(cam);

  // stage() needs the camera's right vector; the basis gives it without a three.js camera
  const right = new THREE.Vector3(basis.right[0], basis.right[1], basis.right[2]);
  const st = stage(shot, t, bridgeState(shot, t), { pos: new THREE.Vector3(...cam.pos), right });

  return { cam, places: st.places, aspect: ASPECT, rules: rules(f) };
};

// Optional project-specific checks. Return [] when there is nothing extra to assert for this frame.
const rules = (f: number): Check[] => {
  const shot = shotAt(f).id;
  if (shot !== 9) return [];
  const t = f / FPS;
  const cam = camAt(shot, f);
  const basis = camBasis(cam);
  const right = new THREE.Vector3(basis.right[0], basis.right[1], basis.right[2]);
  const st = stage(shot, t, bridgeState(shot, t), { pos: new THREE.Vector3(...cam.pos), right });
  const kid = st.places.find((p) => p.id === "swing");
  const parent = st.places.find((p) => p.id?.startsWith("parent"));
  if (!kid || !parent) return [];
  // the kid is small and close: measure the hand (torso band) against the parent's face
  const hand = cardRect({ id: "swing:hand", pos: [kid.x, kid.y + 0.42 * 1.6, kid.z], w: 0.6, h: 0.4 }, basis, ASPECT);
  const face = cardRect({ id: `${parent.id}:face`, pos: [parent.x, parent.y + 0.8 * 1.7, parent.z], w: 0.5, h: 0.3 }, basis, ASPECT);
  return [disjoint(f, { id: "swing:hand", r: hand }, { id: `${parent.id}:face`, r: face })];
};
