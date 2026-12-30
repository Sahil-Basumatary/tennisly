import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import type { PlayerGender } from "@/lib/player-looks";
import type { RacketGrip } from "./playerRacket";

export type SwingClip = "serve" | "forehand" | "backhand" | "smash";
export type StrokeProfile = { frame: number; strings: Vector3; release?: Vector3 };

// These are the measured racket contact frames, not the wrist speed peaks.
const IMPACT_FRAMES: Record<PlayerGender, Record<SwingClip, number>> = {
  female: { serve: 314, forehand: 76, backhand: 97, smash: 74 },
  male: { serve: 166, forehand: 163, backhand: 98, smash: 166 },
};

/** Seconds before contact that the tossing arm passes shoulder height and lets go. */
export const TOSS_SECONDS: Record<PlayerGender, number> = { female: 0.85, male: 1 };
/** Knuckles to the middle of a ball held in the fingertips. */
const BALL_IN_HAND_METRES = 0.1;

export function ballInHand(hand: TransformNode): Vector3 {
  const wrist = hand.computeWorldMatrix(true).getTranslation();
  const knuckles = hand.getChildTransformNodes(true).find((node) => node.name === "LeftFinger2");
  if (!knuckles) return wrist;
  const palm = knuckles.computeWorldMatrix(true).getTranslation();
  return palm.add(palm.subtract(wrist).normalize().scale(BALL_IN_HAND_METRES));
}

export function measureStrokeProfiles(
  gender: PlayerGender,
  clips: Partial<Record<SwingClip, AnimationGroup>>,
  racket: RacketGrip | undefined,
  tossHand?: TransformNode,
): Partial<Record<SwingClip, StrokeProfile>> {
  const profiles: Partial<Record<SwingClip, StrokeProfile>> = {};
  if (!racket) return profiles;
  for (const clip of Object.keys(IMPACT_FRAMES[gender]) as SwingClip[]) {
    const group = clips[clip];
    if (!group) continue;
    const frame = Math.min(group.to, Math.max(group.from, IMPACT_FRAMES[gender][clip]));
    group.start(false);
    try {
      group.goToFrame(frame);
      profiles[clip] = {
        frame,
        strings: Vector3.TransformCoordinates(racket.strings, racket.mesh.computeWorldMatrix(true)),
      };
      if (clip === "serve" && tossHand) {
        const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
        group.goToFrame(Math.max(group.from, frame - TOSS_SECONDS[gender] * fps));
        profiles[clip].release = ballInHand(tossHand);
      }
    } finally {
      group.stop();
    }
  }
  return profiles;
}
