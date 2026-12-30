import type { ReplayFrame } from "@/types/replay";
import { RallyMotionPlan, type FootIndex, type GroundPoint, type Strike } from "./playerMotionPlan";
import type { StrokeProfile, SwingClip } from "./playerStroke";
import type { SwingCue } from "./swingCues";

type Side = "home" | "away";
export type PlayerReach = {
  strokes: Partial<Record<SwingClip, StrokeProfile>>;
  /** Hip centre relative to the player root, which no clip moves. */
  hips: GroundPoint;
};
type PointSpan = { first: ReplayFrame; last: ReplayFrame };

const NET_HEADING: Record<Side, number> = { home: 0, away: Math.PI };
const RECOVERY_DEPTH_METRES = 12.6;
/** Both rigs are right-handed, so the closed stance follows from the stroke alone. */
const LEAD_FOOT: Record<SwingClip, FootIndex> = { serve: 0, forehand: 0, smash: 0, backhand: 1 };

/** Plans are built per point on demand: a full match holds hundreds and only one is on screen. */
export class RallyPlans {
  private readonly points = new Map<number, PointSpan>();
  private readonly plans = new Map<string, RallyMotionPlan>();

  constructor(
    frames: readonly ReplayFrame[],
    private readonly cues: readonly SwingCue[],
    private readonly players: Record<Side, PlayerReach>,
  ) {
    for (const frame of frames) {
      const span = this.points.get(frame.pointSequence);
      if (span) span.last = frame;
      else this.points.set(frame.pointSequence, { first: frame, last: frame });
    }
  }

  get(pointSequence: number, side: Side): RallyMotionPlan | undefined {
    const key = `${pointSequence}:${side}`;
    const existing = this.plans.get(key);
    if (existing) return existing;
    const span = this.points.get(pointSequence);
    if (!span) return;
    const heading = NET_HEADING[side];
    const cues = this.cues.filter((cue) => cue.pointSequence === pointSequence);
    const plan = new RallyMotionPlan({
      start: { timeSeconds: span.first.timeSeconds, x: span.first[side].x, z: span.first[side].y },
      endSeconds: span.last.timeSeconds,
      strikes: cues.filter((cue) => cue.side === side).map((cue) => this.strikeStance(cue, heading)),
      opponentContacts: cues.filter((cue) => cue.side !== side).map((cue) => cue.timeSeconds),
      recovery: { x: 0, z: -Math.cos(heading) * RECOVERY_DEPTH_METRES },
      finish: { x: span.last[side].x, z: span.last[side].y },
      heading,
    });
    this.plans.set(key, plan);
    return plan;
  }

  private strikeStance({ timeSeconds, clip, side, contact }: SwingCue, heading: number): Strike {
    const { strokes, hips } = this.players[side];
    const profile = strokes[clip];
    if (!profile) return { timeSeconds, x: contact.x, z: contact.y };
    const x = profile.strings.x - hips.x;
    const z = profile.strings.z - hips.z;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    return {
      timeSeconds,
      x: contact.x - (x * cos + z * sin),
      z: contact.y - (z * cos - x * sin),
      lead: LEAD_FOOT[clip],
    };
  }
}
