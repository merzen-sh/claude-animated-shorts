// Standalone debug page: the real composition inside <Player>, with a seek API the client drives.
// Serve it with the smallest bundler you have (vite: `npx vite`), then point debug-client.mjs at it.
//
//   ?frame=1210 opens on a frame; DebugBridge publishes window.__short and this page adds window.__seek.
//
// Edit SHORT to the composition the short uses; everything else stays the same between projects.
import React, { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Player, PlayerRef } from "@remotion/player";
import { BridgeShort, BRIDGE_FRAMES } from "../videos/lighting/Bridge";
import type { DebugProps } from "./DebugBridge";

// The composition hardcodes ThreeCanvas at 1080x1920 (like the final render), so the debug page must use
// the same size: a smaller composition crops the canvas instead of scaling it.
const SHORT = { component: BridgeShort, durationInFrames: BRIDGE_FRAMES, fps: 30, width: 1080, height: 1920 };

const debug: DebugProps = {
  enabled: true,
  expose: true,
  paint: new URLSearchParams(location.search).get("paint") === "1",
  bbox: new URLSearchParams(location.search).get("bbox") === "1",
  wire: new URLSearchParams(location.search).get("wire") === "1",
};

const App: React.FC = () => {
  const ref = useRef<PlayerRef>(null);
  useEffect(() => {
    // the client's only entry point: seekTo is a no-op until the player has mounted, so retry briefly
    (window as unknown as { __seek?: (f: number) => Promise<void> }).__seek = (f: number) => new Promise<void>((resolve) => {
      const t = setInterval(() => { if (ref.current) { ref.current.seekTo(f); clearInterval(t); resolve(); } }, 16);
    });
  }, []);
  const start = Number(new URLSearchParams(location.search).get("frame") ?? 0);
  return (
    <Player
      ref={ref}
      component={SHORT.component}
      durationInFrames={SHORT.durationInFrames}
      fps={SHORT.fps}
      compositionWidth={SHORT.width}
      compositionHeight={SHORT.height}
      inputProps={{ debug }}
      initialFrame={Number.isFinite(start) ? start : 0}
      controls={false}
      clickToPlay={false}
      initiallyMuted
      style={{ width: "100vw", height: "100vh" }}
    />
  );
};

createRoot(document.getElementById("root")!).render(<App />);
