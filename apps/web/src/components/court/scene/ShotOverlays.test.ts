import { FreeCamera, NullEngine, Scene, Vector3 } from "@babylonjs/core";
import { expect, it } from "vitest";
import type { ReplayFrame, ShotSummary } from "@/types/replay";
import { ShotOverlays } from "./ShotOverlays";

it("keeps drawing when the timeline is dragged back into a finished shot", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new FreeCamera("camera", new Vector3(0, 8, -25), scene);
  camera.setTarget(Vector3.Zero());
  const frames = [1, 1.6, 1.2, 0, 0.5].map(
    (z, i) => ({ timeSeconds: i * 0.1, shotIndex: 0, pointSequence: 1, ball: { x: 0, y: -10 + i * 5, z } }) as ReplayFrame,
  );
  const shot = {
    shotIndex: 0, pointSequence: 1, shotType: "FOREHAND_GROUNDSTROKE", hitter: "HOME", landing: { x: 0, y: 5, z: 0 },
  } as ShotSummary;
  const overlays = new ShotOverlays(scene, [shot], frames);
  for (const seconds of [0.4, 0.15, 0.4, 0.05]) {
    overlays.update(seconds, 0);
    expect(() => scene.render()).not.toThrow();
  }
  scene.dispose();
  engine.dispose();
});
