import { expect, it } from "vitest";
import { CAMERA_PRESETS } from "./cameraPresets";

/** Deepest a player's shoes get: contact 1.5 m behind the baseline, with the feet a stride further back. */
const DEEPEST_SHOE_METRES = 14.3;
const HALF_FOV_RADIANS = 0.4;
/** Share of the half-frame left clear above the transport controls. */
const CLEAR_OF_CONTROLS = 0.84;

it.each(["tv", "baseline"] as const)("keeps the near player's shoes in the %s shot", (preset) => {
  const { beta, radius, target } = CAMERA_PRESETS[preset];
  const height = target.y + radius * Math.cos(beta);
  const depth = target.z + radius * Math.sin(beta);
  const below = Math.atan2(height, depth - DEEPEST_SHOE_METRES) - (Math.PI / 2 - beta);
  expect(Math.tan(below) / Math.tan(HALF_FOV_RADIANS)).toBeLessThan(CLEAR_OF_CONTROLS);
});
