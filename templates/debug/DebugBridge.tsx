// Mounted inside <ThreeCanvas>, next to the world. When inputProps `debug.enabled` is on, it:
//   1. publishes window.__short (frame, camera, scene, gl, dump()) for the Playwright client,
//   2. applies temporary diagnostic overrides (flat paint / wireframe / bounding boxes),
//   3. removes every override on unmount or when a flag is turned off.
// With debug off it publishes nothing and returns null, so the production render is untouched.
import React, { useEffect } from "react";
import * as THREE from "three";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { useThree } from "@react-three/fiber";
import { WorldLike, dumpWorld } from "./inspect";

export type DebugProps = {
  /** master switch; false/absent = zero effect on the render */
  enabled?: boolean;
  /** expose window.__short (needed by the Playwright client) */
  expose?: boolean;
  /** flat colour per mesh: separates arm / body / chalk cards that share a silhouette */
  paint?: boolean;
  /** force wireframe on the paint material */
  wire?: boolean;
  /** green Box3Helper per visible mesh */
  bbox?: boolean;
};

declare global {
  interface Window {
    __short?: {
      frame: number;
      renders: number;
      total: number;
      fps: number;
      camera: THREE.PerspectiveCamera;
      scene: THREE.Scene;
      gl: THREE.WebGLRenderer;
      dump: () => ReturnType<typeof dumpWorld>;
      find: (id: string) => THREE.Object3D | undefined;
      /** waits for the next rendered frame after a seek (never call before seeking) */
      settled: (after: number) => Promise<number>;
    };
  }
}

const palette = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#008080", "#9a6324", "#800000", "#808000", "#000075", "#e6beff", "#46f0f0"];
const colourFor = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length];
};

export const DebugBridge: React.FC<{ world: WorldLike; debug: DebugProps }> = ({ world, debug }) => {
  const f = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const { camera, scene, gl } = useThree();

  // 1. publish the live handle every frame (cheap: one object write)
  useEffect(() => {
    if (!debug.enabled || debug.expose === false) return;
    const cam = camera as THREE.PerspectiveCamera;
    window.__short = {
      frame: f,
      total: durationInFrames,
      fps,
      get renders() { return gl.info.render.frame; },
      camera: cam,
      scene,
      gl,
      dump: () => dumpWorld(world, cam),
      find: (id: string) => world.registry?.get(id),
      settled: (after: number) => new Promise<number>((resolve) => {
        const tick = () => (gl.info.render.frame > after ? resolve(gl.info.render.frame) : requestAnimationFrame(tick));
        tick();
      }),
    };
  });

  // 2. flat paint / wireframe, restored on cleanup
  useEffect(() => {
    if (!debug.enabled || !debug.paint) return;
    const saved: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
    world.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      saved.push([m, m.material]);
      m.material = new THREE.MeshBasicMaterial({ color: colourFor(m.name || String(m.id)), wireframe: !!debug.wire });
    });
    return () => { for (const [m, mat] of saved) m.material = mat; };
  }, [debug.enabled, debug.paint, debug.wire, world]);

  // 3. bounding boxes, removed on cleanup. Diagnostic only: helpers are rebuilt per frame while enabled.
  useEffect(() => {
    if (!debug.enabled || !debug.bbox) return;
    const helpers: THREE.Box3Helper[] = [];
    for (const obj of world.registry?.values() ?? []) {
      const h = new THREE.Box3Helper(new THREE.Box3().setFromObject(obj), new THREE.Color("#22ff66"));
      // helpers live in world space; the world root is not transformed, so scene-level is right
      scene.add(h);
      helpers.push(h);
    }
    return () => { for (const h of helpers) scene.remove(h); };
  }, [debug.enabled, debug.bbox, f, world, scene]);

  return null;
};
