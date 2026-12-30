import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
import type { PlayerGender } from "@/lib/player-looks";
import type { RacketGrip } from "./playerRacket";

export type SwingClip = "serve" | "forehand" | "backhand" | "smash";
export type StrokeProfile = { frame: number; strings: Vector3 };

// These are the measured racket contact frames, not the wrist speed peaks.
const IMPACT_FRAMES: Record<PlayerGender, Record<SwingClip, number>> = {
  female: { serve: 314, forehand: 76, backhand: 97, smash: 74 },
  male: { serve: 166, forehand: 163, backhand: 98, smash: 166 },
};

export function measureStrokeProfiles(
  gender: PlayerGender,
  clips: Partial<Record<SwingClip, AnimationGroup>>,
  racket: RacketGrip | undefined,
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
    } finally {
      group.stop();
    }
  }
  return profiles;
}
