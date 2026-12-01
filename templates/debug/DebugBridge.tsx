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
      /** request one render (the loop runs on demand while debug is enabled) */
      invalidate: () => void;
    };
  }
}

type LayerDump = { key: string; shot: () => number; frame: () => number; dump: () => ReturnType<typeof dumpWorld> };
/** every mounted world: a crossfade has two, and a dump that hides one of them is a lie */
const LAYERS = new Map<string, LayerDump>();

const palette = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#008080", "#9a6324", "#800000", "#808000", "#000075", "#e6beff", "#46f0f0"];
const colourFor = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length];
};

export const DebugBridge: React.FC<{ world: WorldLike; debug: DebugProps; layerKey?: string; expectedLayers?: number }> = ({ world, debug, layerKey, expectedLayers }) => {
  const f = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const { camera, scene, gl } = useThree();
  const key = layerKey ?? "base";
  const dump = () => dumpWorld(world, camera as THREE.PerspectiveCamera);
  const invalidate = useThree((s) => s.invalidate);
  const setFrameloop = useThree((s) => s.setFrameloop);

  // While debugging, render on demand instead of 60 fps. A heavy shot (water crowd, crossfade) otherwise
  // saturates a software WebGL context and the page stops answering.
  useEffect(() => {
    if (!debug.enabled) return;
    setFrameloop("demand");
    invalidate();
    return () => setFrameloop("always");
  }, [debug.enabled, setFrameloop, invalidate]);
  useEffect(() => { if (debug.enabled) invalidate(); }, [f, debug.enabled, invalidate]);

  // 1. publish the live handle every frame (cheap: one object write)
  useEffect(() => {
    // one writer: the base layer owns window.__short; every layer still registers for the dump
    if (!debug.enabled || debug.expose === false || key !== "base") return;
    const cam = camera as THREE.PerspectiveCamera;
    window.__short = {
      frame: f,
      total: durationInFrames,
      fps,
      get renders() { return gl.info.render.frame; },
      camera: cam,
      scene,
      gl,
      dump: () => ({
        ...dump(),
        layers: [...LAYERS.entries()].map(([k, l]) => ({ key: k, shot: l.shot(), objects: l.dump().objects.map((o) => o.id) })),
      }),
      find: (id: string) => world.registry?.get(id),
      invalidate,
      settled: (after: number) => new Promise<number>((resolve) => {
        invalidate();
        const t0 = performance.now();
        const target = f;
        // a crossfade mounts a second world; wait until it exists and every layer has posed the target frame
        const expected = expectedLayers ?? 1;
        const posed = () => LAYERS.size >= expected && [...LAYERS.values()].every((l) => l.frame() === target);
        const done = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(gl.info.render.frame)));
        const tick = () => {
          if (performance.now() - t0 > 4000) resolve(gl.info.render.frame);
          else if (gl.info.render.frame > after && posed()) done();
          else requestAnimationFrame(tick);
        };
        tick();
      }),
    };
  });

  // 1b. register this world so a crossfade reports both layers
  useEffect(() => {
    if (!debug.enabled) return;
    LAYERS.set(key, { key, shot: () => world.lastShot ?? -1, frame: () => world.lastFrame ?? -1, dump });
    return () => { LAYERS.delete(key); };
  }, [debug.enabled, key, world]);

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
