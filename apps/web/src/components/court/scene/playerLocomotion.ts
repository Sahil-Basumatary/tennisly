import type { PlayerGender } from "@/lib/player-looks";
import type { SwingClip } from "./playerStroke";

export type MovementClip = "shuffle_left" | "shuffle_right" | "run_forward" | "recover_back";
export type GroundVelocity = { x: number; z: number };

// Average root travel over the matching 30 fps windows in the source FBXs.
export const STRIDE_SPEED_MPS: Record<PlayerGender, Record<MovementClip, number>> = {
  male: { shuffle_left: 1.76, shuffle_right: 2.43, run_forward: 1.9, recover_back: 1.89 },
  female: { shuffle_left: 2.23, shuffle_right: 2.45, run_forward: 2.19, recover_back: 1.83 },
};

export function movementDirection(velocity: GroundVelocity, heading: number): MovementClip {
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  const lateral = velocity.x * cos - velocity.z * sin;
  const depth = velocity.x * sin + velocity.z * cos;
  if (Math.abs(lateral) >= Math.abs(depth)) return lateral < 0 ? "shuffle_left" : "shuffle_right";
  return depth < 0 ? "recover_back" : "run_forward";
}

/** Players read the ball early, so nobody opens to one side on the way to a stroke that coils to the other. */
export function strideToward(direction: MovementClip, nextStroke: SwingClip | null): MovementClip {
  const opposed = nextStroke === "backhand" ? "shuffle_right" : nextStroke === "forehand" ? "shuffle_left" : null;
  return direction === opposed ? "run_forward" : direction;
}

export function isMovementClip(name: string): name is MovementClip {
  return name === "shuffle_left" || name === "shuffle_right" || name === "run_forward" || name === "recover_back";
}
