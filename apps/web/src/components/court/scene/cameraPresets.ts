import type { CameraPresetId } from "@/components/court/cameraPresetIds";
import { HALF_LENGTH_METRES } from "@/lib/court-geometry";
import { Vector3 } from "@babylonjs/core";

export type { CameraPresetId };
export { CAMERA_PRESET_LABELS, DEFAULT_CAMERA_PRESET } from "@/components/court/cameraPresetIds";

export type CameraPose = {
  alpha: number;
  beta: number;
  radius: number;
  target: Vector3;
};

/** Broadcast-style framing — court is the hero, stands as a rim. */
export const CAMERA_PRESETS: Record<CameraPresetId, CameraPose> = {
  tv: {
    alpha: Math.PI / 2,
    beta: 1.1,
    radius: HALF_LENGTH_METRES * 2.4,
    target: new Vector3(0, 0.2, 1.5),
  },
  baseline: {
    alpha: Math.PI / 2,
    beta: 1.28,
    radius: HALF_LENGTH_METRES * 2.05,
    target: new Vector3(0, 0.9, 2),
  },
  birdsEye: {
    alpha: Math.PI / 2,
    beta: 0.28,
    radius: HALF_LENGTH_METRES * 3.1,
    target: new Vector3(0, 0, 0),
  },
};
