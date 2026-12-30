import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import type { PlayerClip } from "./loadPlayer";
import type { Leg } from "./playerLegs";
import { isMovementClip } from "./playerLocomotion";

/** The capture volume was not lined up with the court: the net sits this far round in every take. */
const CAPTURE_NET_YAW = 0.61;
/** Side-to-side takes were also shot a quarter turn round, so untreated they run with their back to the net. */
const LATERAL_CLIPS: ReadonlySet<PlayerClip> = new Set<PlayerClip>(["jog", "shuffle_left", "shuffle_right"]);
/** The run loops were cut from longer turns; replayed whole, that turn snaps back on every stride. */
const LOOP_SWAY_SHARE = 0.25;

/** Turns every clip to face the net. Clips that disagree on it spin the body whenever they blend. */
export function squareClipsToNet(clips: Partial<Record<PlayerClip, AnimationGroup>>, legs: readonly Leg[]): void {
  const [left, right] = legs;
  const hip = left?.thigh.parent as TransformNode | null | undefined;
  if (!left || !right || !hip?.parent) return;
  const toWorld = hip.parent.computeWorldMatrix(true).clone();
  const toParent = Matrix.Invert(toWorld);
  const up = Vector3.TransformNormal(Vector3.UpReadOnly, toParent).normalize();
  // A mirrored glTF root reverses the sense of any rotation expressed below it.
  const sense = toParent.determinant() < 0 ? -1 : 1;
  const across = right.thigh.position.subtract(left.thigh.position);
  const yawOf = (rotation: Quaternion): number => {
    const line = Vector3.TransformNormal(across.applyRotationQuaternion(rotation), toWorld);
    return Math.atan2(-line.z, line.x);
  };
  for (const [name, group] of Object.entries(clips) as [PlayerClip, AnimationGroup | undefined][]) {
    const net = CAPTURE_NET_YAW + (LATERAL_CLIPS.has(name) ? Math.PI / 2 : 0);
    for (const { target, animation } of group?.targetedAnimations ?? []) {
      if (target !== hip || animation.targetProperty !== "rotationQuaternion") continue;
      const keys = animation.getKeys();
      const yaws = keys.map((key) => yawOf(key.value as Quaternion));
      const mean = Math.atan2(sum(yaws.map(Math.sin)), sum(yaws.map(Math.cos)));
      animation.setKeys(keys.map((key, i) => {
        const drift = isMovementClip(name) ? wrapAngle(yaws[i]! - mean) * (1 - LOOP_SWAY_SHARE) : 0;
        const turn = Quaternion.RotationAxis(up, -(net + drift) * sense);
        return { ...key, value: turn.multiply(key.value as Quaternion) };
      }));
    }
  }
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}
