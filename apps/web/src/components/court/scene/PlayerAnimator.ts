import type { AnimationGroup } from "@babylonjs/core";
import { SERVE_LEAD_SECONDS } from "@/lib/serve-toss";
import type { PlayerGender } from "@/lib/player-looks";
import type { PlayerClip } from "./loadPlayer";
import { isMovementClip, STRIDE_SPEED_MPS, type MovementClip } from "./playerLocomotion";
import type { StrokeProfile, SwingClip } from "./playerStroke";
export type { SwingClip } from "./playerStroke";

/** Rally shots land roughly a second apart, so only the stroke either side of
 *  contact fits — the clips themselves are 3-5s of mostly idle padding. */
const SWING_LEAD_SECONDS = 0.85;
export const SWING_FOLLOW_SECONDS = 0.75;

export function swingLead(clip: SwingClip): number {
  return clip === "serve" ? SERVE_LEAD_SECONDS : SWING_LEAD_SECONDS;
}

const FADE_SECONDS = 0.24;
/** Arms travel far between a stroke and a run, so this blend needs longer than a change of stride. */
const STROKE_FADE_SECONDS = 0.45;
const WEIGHT_EPSILON = 0.004;
const JOG_THRESHOLD_MPS = 1.2;
/** Ground speed the jog clip was captured at; rate-scaling around it keeps the
 *  feet roughly planted instead of skating. */
const JOG_REFERENCE_MPS = 3.2;
const JOG_RATE_MIN = 0.65;
const JOG_RATE_MAX = 1.7;
const STRIDE_RATE_MIN = 0.6;
const STRIDE_RATE_MAX = 1.9;

export type SwingPhase = {
  clip: SwingClip;
  /** Negative before contact, positive after. */
  secondsFromContact: number;
};

export type AnimatorInput = {
  swing: SwingPhase | null;
  groundSpeedMps: number;
  direction?: MovementClip;
  deltaReplaySeconds: number;
  seeked: boolean;
};

export class PlayerAnimator {
  private readonly clips: Partial<Record<PlayerClip, AnimationGroup>>;
  private readonly strokes: Partial<Record<SwingClip, StrokeProfile>>;
  private readonly weights = new Map<PlayerClip, number>();
  private idleSeconds = 0;
  private jogSeconds = 0;
  private stridePhase = 0;

  constructor(
    clips: Partial<Record<PlayerClip, AnimationGroup>>,
    strokes: Partial<Record<SwingClip, StrokeProfile>>,
    private readonly gender: PlayerGender = "male",
  ) {
    this.clips = clips;
    this.strokes = strokes;
    for (const group of Object.values(clips)) {
      group?.stop();
    }
    for (const clip of Object.keys(clips) as PlayerClip[]) {
      if (!isSwing(clip)) this.weights.set(clip, clip === "idle" ? 1 : 0);
    }
  }

  update(input: AnimatorInput): void {
    const movement = this.locomotionClip(input.groundSpeedMps, input.direction);
    const swing = input.swing && this.clips[input.swing.clip] ? input.swing : null;
    const elapsed = input.seeked ? 0 : input.deltaReplaySeconds;
    const step = input.seeked ? 1 : elapsed / FADE_SECONDS;
    if (input.seeked) {
      this.idleSeconds = 0;
      this.jogSeconds = 0;
      this.stridePhase = 0;
    } else {
      this.idleSeconds += elapsed;
      this.jogSeconds += elapsed * this.locomotionRate(input.groundSpeedMps);
      this.advanceStride(movement, input.groundSpeedMps, elapsed);
    }

    let total = 0;
    for (const clip of this.weights.keys()) {
      const next = approach(this.weights.get(clip) ?? 0, clip === movement ? 1 : 0, step);
      this.weights.set(clip, next);
      total += next;
    }
    // Babylon blends an under-weighted pose back toward the bind pose, which
    // shows up as a T-pose ghost mid-fade, so weights must always sum to one.
    if (total <= WEIGHT_EPSILON && this.clips[movement]) {
      this.weights.set(movement, 1);
      total = 1;
    }
    const swingWeight = swing ? total <= WEIGHT_EPSILON ? 1 : strokeBlend(swing) : 0;

    for (const [clip, group] of Object.entries(this.clips) as [
      PlayerClip,
      AnimationGroup | undefined,
    ][]) {
      if (!group) continue;
      const weight = isSwing(clip)
        ? (swing?.clip === clip ? swingWeight : 0)
        : total > 0 ? (this.weights.get(clip) ?? 0) / total * (1 - swingWeight) : 0;
      if (weight <= WEIGHT_EPSILON) {
        if (group.isStarted) group.stop();
        continue;
      }

      if (!group.isStarted) {
        group.start(false);
        group.pause();
      }
      group.setWeightForAllAnimatables(weight);
      group.goToFrame(this.frameFor(clip, group, swing), true);
    }
  }

  private frameFor(clip: PlayerClip, group: AnimationGroup, swing: SwingPhase | null): number {
    const fps = clipFps(group);
    if (isSwing(clip)) {
      const impact = this.strokes[clip]?.frame ?? (group.from + group.to) / 2;
      return clamp(impact + (swing?.secondsFromContact ?? 0) * fps, group.from, group.to);
    }
    const span = group.to - group.from;
    if (span <= 0) return group.from;
    if (isMovementClip(clip)) return group.from + span * this.stridePhase;
    if (clip === "jog") return group.from + (this.jogSeconds * fps) % span;
    // Both vendor idle clips open with a pose that precedes the grounded ready stance.
    return group.from + span * 0.4 + (this.idleSeconds * fps) % (span * 0.5);
  }

  private locomotionClip(groundSpeedMps: number, direction?: MovementClip): PlayerClip {
    if (groundSpeedMps < JOG_THRESHOLD_MPS) return "idle";
    if (direction && this.clips[direction]) return direction;
    return this.clips.jog ? "jog" : "idle";
  }

  private advanceStride(clip: PlayerClip, speed: number, elapsed: number): void {
    if (!isMovementClip(clip)) return;
    const group = this.clips[clip];
    if (!group || group.to <= group.from) return;
    const rate = clamp(speed / STRIDE_SPEED_MPS[this.gender][clip], STRIDE_RATE_MIN, STRIDE_RATE_MAX);
    this.stridePhase = (this.stridePhase + elapsed * rate * clipFps(group) / (group.to - group.from)) % 1;
  }

  private locomotionRate(groundSpeedMps: number): number {
    return clamp(groundSpeedMps / JOG_REFERENCE_MPS, JOG_RATE_MIN, JOG_RATE_MAX);
  }

  dispose(): void {
    for (const group of Object.values(this.clips)) {
      group?.stop();
    }
  }
}

function isSwing(clip: PlayerClip): clip is SwingClip {
  return clip === "serve" || clip === "forehand" || clip === "backhand" || clip === "smash";
}

function clipFps(group: AnimationGroup): number {
  return group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
}

export function strokeBlend({ clip, secondsFromContact }: SwingPhase): number {
  const window = secondsFromContact < 0 ? swingLead(clip) : SWING_FOLLOW_SECONDS;
  const t = clamp((window - Math.abs(secondsFromContact)) / STROKE_FADE_SECONDS, 0, 1);
  return t * t * (3 - 2 * t);
}

function approach(current: number, goal: number, step: number): number {
  if (step >= 1) return goal;
  return current + (goal - current) * Math.max(0, step);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
