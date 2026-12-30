export type GroundPoint = { x: number; z: number };
export type Waypoint = GroundPoint & { timeSeconds: number };
export type FootIndex = 0 | 1;
/** `lead` is the foot that steps toward the net for this stroke: 0 left, 1 right. */
export type Strike = Waypoint & { lead?: FootIndex };
export type RallyPlanInput = {
  start: Waypoint;
  endSeconds: number;
  /** Where the body must be at each of this player's own contacts. */
  strikes: readonly Strike[];
  opponentContacts: readonly number[];
  recovery: GroundPoint;
  finish?: GroundPoint;
  heading: number;
};
export type FootSample = GroundPoint & { lift: number; yaw: number; pitch: number; planted: boolean };
type FootPlacement = GroundPoint & { yaw: number };
type Step = { start: number; end: number; from: FootPlacement; to: FootPlacement };
type FootTrack = { origin: FootPlacement; steps: Step[] };

const MAX_SPEED_MPS = 6.2;
/** Peak-to-mean speed ratio of a minimum-jerk move. */
const MIN_JERK_PEAK = 1.875;
const RECOVERY_SHARE = 0.6;
const OPENING_REACH_SHARE = 0.65;
const MIN_LEG_SECONDS = 0.2;
const PLAN_STEP_SECONDS = 1 / 120;
const STEP_TRIGGER_METRES = 0.1;
const STEP_TRIGGER_RADIANS = 0.4;
const READY_HALF_WIDTH = 0.24;
const RUNNING_HALF_WIDTH = 0.1;
const TOE_OUT_RADIANS = 0.17;
const STRIKE_STAGGER_METRES = 0.17;
const STRIKE_STANCE_SECONDS = 0.45;
const SETTLE_SECONDS = 0.04;
const FOLLOW_THROUGH_SECONDS = 0.1;
/** Share of a swing spent leaving or meeting the court, when the shoe should not travel. */
const TOUCHDOWN_SHARE = 0.1;
const MAX_STANCE_REACH_METRES = 0.58;
/** Landing further ahead than this overstretches the leg, and the hips have to drop to meet the shoe. */
const MAX_LANDING_REACH_METRES = 0.5;
const STRANDED_LOOKAHEAD_SECONDS = 0.06;
const PUSH_OFF_SECONDS = 0.09;
const PUSH_OFF_RADIANS = 0.6;
const TURN_START_MPS = 2.6;
const TURN_FULL_MPS = 4.4;
const MAX_TURN_RADIANS = 1.25;
const BACKPEDAL_TURN_RADIANS = 0.9;
/** The run clips already open the hips, so the body adds only a little on top. */
const BODY_TURN_SHARE = 0.3;
const BODY_TURN_WINDOW_SECONDS = 0.24;
const SQUARE_BEFORE_STRIKE_SECONDS = 0.5;
const SQUARE_AFTER_STRIKE_SECONDS = 0.3;
const SQUARE_BLEND_SECONDS = 0.4;

export class RallyMotionPlan {
  readonly startSeconds: number;
  readonly endSeconds: number;
  private readonly servedAt: number;
  private readonly waypoints: Waypoint[];
  private readonly feet: readonly [FootTrack, FootTrack];

  constructor(private readonly input: RallyPlanInput) {
    this.startSeconds = input.start.timeSeconds;
    this.endSeconds = input.endSeconds;
    this.servedAt = Math.min(input.strikes[0]?.timeSeconds ?? Infinity, input.opponentContacts[0] ?? Infinity);
    this.waypoints = planWaypoints(input, this.servedAt);
    this.feet = this.planFeet();
  }

  bodyAt(timeSeconds: number): GroundPoint {
    const points = this.waypoints;
    const first = points[0]!;
    if (timeSeconds <= first.timeSeconds) return { x: first.x, z: first.z };
    for (let i = 1; i < points.length; i++) {
      const b = points[i]!;
      if (timeSeconds > b.timeSeconds) continue;
      const a = points[i - 1]!;
      const t = minimumJerk((timeSeconds - a.timeSeconds) / (b.timeSeconds - a.timeSeconds));
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    const last = points[points.length - 1]!;
    return { x: last.x, z: last.z };
  }

  velocityAt(timeSeconds: number): GroundPoint {
    const a = this.bodyAt(timeSeconds - PLAN_STEP_SECONDS);
    const b = this.bodyAt(timeSeconds + PLAN_STEP_SECONDS);
    const span = 2 * PLAN_STEP_SECONDS;
    return { x: (b.x - a.x) / span, z: (b.z - a.z) / span };
  }

  speedAt(timeSeconds: number): number {
    const { x, z } = this.velocityAt(timeSeconds);
    return Math.hypot(x, z);
  }

  /** Players run with their chest to the net, so the body turns far less than the feet do. */
  bodyHeadingAt(timeSeconds: number): number {
    const net = this.input.heading;
    let turn = 0;
    for (let i = -4; i <= 4; i++) turn += this.strideHeadingAt(timeSeconds + i * BODY_TURN_WINDOW_SECONDS / 4) - net;
    let free = 1;
    for (const strike of this.input.strikes) {
      const offset = timeSeconds - strike.timeSeconds;
      const clear = offset < 0 ? -offset - SQUARE_BEFORE_STRIKE_SECONDS : offset - SQUARE_AFTER_STRIKE_SECONDS;
      // The stroke clip owns the shoulder turn from the backswing on.
      free = Math.min(free, smooth(clear / SQUARE_BLEND_SECONDS));
    }
    return net + turn / 9 * BODY_TURN_SHARE * free;
  }

  /** Nobody covers a wide ball in a side shuffle, so the feet point into a fast run. */
  strideHeadingAt(timeSeconds: number): number {
    const net = this.input.heading;
    const { x, z } = this.velocityAt(timeSeconds);
    const weight = smooth((Math.hypot(x, z) - TURN_START_MPS) / (TURN_FULL_MPS - TURN_START_MPS));
    if (weight === 0) return net;
    const turn = wrapAngle(Math.atan2(x, z) - net);
    const limit = Math.abs(turn) > Math.PI * 0.62 ? BACKPEDAL_TURN_RADIANS : MAX_TURN_RADIANS;
    return net + Math.max(-limit, Math.min(limit, turn)) * weight;
  }

  /** Foot 0 is left, 1 is right. Pure in time, so scrubbing matches playback. */
  footAt(foot: FootIndex, timeSeconds: number): FootSample {
    const { origin, steps } = this.feet[foot];
    let low = 0;
    let high = steps.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (steps[middle]!.start <= timeSeconds) low = middle + 1;
      else high = middle;
    }
    const step = steps[low - 1];
    if (!step || timeSeconds >= step.end) {
      const next = steps[low];
      const landed = step?.end ?? this.startSeconds;
      const window = next ? Math.min(PUSH_OFF_SECONDS, (next.start - landed) * 0.7) : 0;
      const roll = next && window > 0 ? smooth((timeSeconds - next.start + window) / window) : 0;
      return { ...(step?.to ?? origin), lift: 0, pitch: next ? pushOff(next) * roll : 0, planted: true };
    }
    const phase = (timeSeconds - step.start) / (step.end - step.start);
    const t = minimumJerk((phase - TOUCHDOWN_SHARE) / (1 - 2 * TOUCHDOWN_SHARE));
    const height = Math.min(0.26, 0.05 + distance(step.from, step.to) * 0.1);
    return {
      x: step.from.x + (step.to.x - step.from.x) * t,
      z: step.from.z + (step.to.z - step.from.z) * t,
      yaw: step.from.yaw + wrapAngle(step.to.yaw - step.from.yaw) * t,
      lift: height * Math.sin(Math.PI * phase) ** 1.3,
      pitch: pushOff(step) * (1 - smooth(phase / 0.7)),
      planted: false,
    };
  }

  private neutralFoot(foot: FootIndex, timeSeconds: number): FootPlacement {
    const body = this.bodyAt(timeSeconds);
    const heading = this.strideHeadingAt(timeSeconds);
    const side = foot === 0 ? -1 : 1;
    const running = Math.min(1, this.speedAt(timeSeconds) / TURN_FULL_MPS);
    const across = side * (READY_HALF_WIDTH + (RUNNING_HALF_WIDTH - READY_HALF_WIDTH) * running);
    const strike = this.input.strikes.find((s) => Math.abs(s.timeSeconds - timeSeconds) < STRIKE_STANCE_SECONDS ||
      // A server sets the feet once and leaves them there through the toss.
      (s.timeSeconds === this.servedAt && timeSeconds < s.timeSeconds));
    const along = strike?.lead === undefined ? 0
      : (strike.lead === foot ? 1 : -1) * STRIKE_STAGGER_METRES * (1 - running);
    return {
      x: body.x + Math.cos(heading) * across + Math.sin(heading) * along,
      z: body.z - Math.sin(heading) * across + Math.cos(heading) * along,
      yaw: heading + side * TOE_OUT_RADIANS * (1 - running),
    };
  }

  private planFeet(): [FootTrack, FootTrack] {
    const tracks: [FootTrack, FootTrack] = [
      { origin: this.neutralFoot(0, this.startSeconds), steps: [] },
      { origin: this.neutralFoot(1, this.startSeconds), steps: [] },
    ];
    let previous: FootIndex = 1;
    let lastStart = -Infinity;
    for (let time = this.startSeconds; time < this.endSeconds; time += PLAN_STEP_SECONDS) {
      const speed = this.speedAt(time);
      const effort = Math.min(1, speed / MAX_SPEED_MPS);
      // Swings outlast the step interval at a run, which is what creates the flight phase.
      const interval = 0.24 - 0.05 * effort;
      const swing = 0.22 + 0.06 * effort;
      const landing = time + swing;
      const strike = this.input.strikes.find((s) => time < s.timeSeconds + FOLLOW_THROUGH_SECONDS);
      const settled = strike ? strike.timeSeconds - SETTLE_SECONDS : Infinity;
      // A stroke is hit off two planted feet, so no swing may straddle the contact.
      if (landing > settled) continue;
      const lastChance = landing + PLAN_STEP_SECONDS > settled;
      const lastStep = landing + 2 * interval > settled;
      const next: FootIndex = previous === 0 ? 1 : 0;
      for (const foot of [next, previous]) {
        const own = tracks[foot].steps.at(-1);
        if (own && time < own.end) continue;
        const from = own?.to ?? tracks[foot].origin;
        const stranded = distance(from, this.bodyAt(time + STRANDED_LOOKAHEAD_SECONDS)) > MAX_STANCE_REACH_METRES;
        // Strict alternation can strand the wrong foot, so a settling player may repeat one.
        const inRhythm = time - lastStart >= interval && (foot === next || speed < 1);
        if (!inRhythm && !stranded && !lastChance) continue;
        // Landing ahead of the body centres the stance under the hips halfway through it.
        const aim = lastStep && strike ? strike.timeSeconds
          : Math.min(this.endSeconds, landing + interval - swing / 2);
        const stance = this.neutralFoot(foot, aim);
        const to = { ...within(stance, this.bodyAt(landing), MAX_LANDING_REACH_METRES), yaw: stance.yaw };
        if (distance(from, to) < STEP_TRIGGER_METRES &&
          Math.abs(wrapAngle(to.yaw - from.yaw)) < STEP_TRIGGER_RADIANS) continue;
        tracks[foot].steps.push({ start: time, end: landing, from, to });
        previous = foot;
        lastStart = time;
        if (!lastChance) break;
      }
    }
    return tracks;
  }
}

function planWaypoints(input: RallyPlanInput, servedAt: number): Waypoint[] {
  const { start, endSeconds, strikes, opponentContacts, recovery, finish } = input;
  const opening = strikes[0];
  const play = Number.isFinite(servedAt) ? Math.max(start.timeSeconds, servedAt) : start.timeSeconds;
  // The engine parks every returner on the centre mark; a real one lines up within reach of the serve.
  const ready = opening
    ? within(start, opening, reachable(opening.timeSeconds - play) * OPENING_REACH_SHARE) : start;
  const points: Waypoint[] = [{ x: ready.x, z: ready.z, timeSeconds: start.timeSeconds }];
  if (play > start.timeSeconds) points.push({ x: ready.x, z: ready.z, timeSeconds: play });
  for (let i = 0; i <= strikes.length; i++) {
    const previous = points[points.length - 1]!;
    const strike = strikes[i];
    const until = strike?.timeSeconds ?? endSeconds;
    const target = strike ?? finish;
    const split = opponentContacts.find((time) =>
      time > previous.timeSeconds + MIN_LEG_SECONDS && time < until - MIN_LEG_SECONDS);
    if (split !== undefined) {
      let ready: GroundPoint = {
        x: previous.x + (recovery.x - previous.x) * RECOVERY_SHARE,
        z: previous.z + (recovery.z - previous.z) * RECOVERY_SHARE,
      };
      // Reading the next ball early is what keeps a wide retrieve within human speed.
      if (target) ready = within(ready, target, reachable(until - split));
      ready = within(ready, previous, reachable(split - previous.timeSeconds));
      points.push({ x: ready.x, z: ready.z, timeSeconds: split });
    }
    const from = points[points.length - 1]!;
    if (strike) {
      const point = { x: strike.x, z: strike.z, timeSeconds: strike.timeSeconds };
      if (strike.timeSeconds > from.timeSeconds) points.push(point);
      else points[points.length - 1] = point;
    } else if (finish && endSeconds > from.timeSeconds + MIN_LEG_SECONDS) {
      const { x, z } = within(finish, from, reachable(endSeconds - from.timeSeconds));
      points.push({ x, z, timeSeconds: endSeconds });
    }
  }
  return points;
}

function pushOff(step: Step): number {
  return PUSH_OFF_RADIANS * Math.min(1, distance(step.from, step.to) / 0.8);
}

function reachable(seconds: number): number {
  return MAX_SPEED_MPS * seconds / MIN_JERK_PEAK;
}

function within(point: GroundPoint, centre: GroundPoint, radius: number): GroundPoint {
  const length = distance(point, centre);
  if (length <= radius) return point;
  const share = radius / length;
  return { x: centre.x + (point.x - centre.x) * share, z: centre.z + (point.z - centre.z) * share };
}

function distance(a: GroundPoint, b: GroundPoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function smooth(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

function minimumJerk(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * u * (10 + u * (6 * u - 15));
}
