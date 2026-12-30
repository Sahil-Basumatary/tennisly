import { NullEngine, Quaternion, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import { expect, it } from "vitest";
import { strikeWeight, TorsoTilt } from "./playerAlignment";

it("eases into contact and lets go before the follow-through ends", () => {
  expect(strikeWeight(0)).toBe(1);
  expect(strikeWeight(-0.2)).toBeGreaterThan(0);
  expect(strikeWeight(-0.6)).toBe(0);
  expect(strikeWeight(0.3)).toBe(0);
});

it("reports the ground offset its lean gives the strings", () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const hips = new TransformNode("hips", scene);
    const spine = new TransformNode("spine", scene);
    spine.parent = hips;
    spine.position.y = 1;
    spine.rotationQuaternion = Quaternion.Identity();
    const strings = new Vector3(0.7, 1.4, 0.3);
    const local = strings.subtract(spine.position);
    const tilt = new TorsoTilt();
    tilt.apply(spine, strings, 1.25, 1);
    const moved = Vector3.TransformCoordinates(local, spine.computeWorldMatrix(true));
    expect(moved.y).toBeCloseTo(1.25, 4);
    expect(tilt.shift.x).toBeCloseTo(moved.x - strings.x, 4);
    expect(tilt.shift.z).toBeCloseTo(moved.z - strings.z, 4);
  } finally {
    engine.dispose();
  }
});
