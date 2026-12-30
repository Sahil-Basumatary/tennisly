import type { ReplayFrame, Vector3 } from "@/types/replay";
import { lerpVector3 } from "@/lib/replay-space";

export const SERVE_LEAD_SECONDS = 2.2;
const LEAD_FRAME_SECONDS = 1 / 20;
const TOSS_SECONDS = 0.9;
const HAND_HEIGHT_METRES = 1.1;
const RELEASE_HEIGHT_METRES = 1.9;
const GRAVITY = 9.81;

/** A thrown ball that leaves the hand at `release` and drops onto the strings at `contact`. */
export function tossAt(release: Vector3, contact: Vector3, flightSeconds: number, secondsToContact: number): Vector3 {
  const elapsed = flightSeconds - secondsToContact;
  const point = lerpVector3(release, contact, elapsed / flightSeconds);
  return { ...point, z: point.z + GRAVITY * elapsed * secondsToContact / 2 };
}

/** The engine starts each point at the hit, so the wind-up before a serve has to be put back in. */
export function withServeLeads(frames: ReplayFrame[]): ReplayFrame[] {
  const result: ReplayFrame[] = [];
  let shift = 0;
  let previous: ReplayFrame | undefined;
  for (const frame of frames) {
    const opens = previous?.pointSequence !== frame.pointSequence || previous.shotIndex !== frame.shotIndex;
    if (opens && frame.shotType.includes("SERVE") && !frame.leadIn) {
      result.push(...leadFrames(frame, frame.timeSeconds + shift));
      shift += SERVE_LEAD_SECONDS;
    }
    result.push(shift > 0 ? { ...frame, timeSeconds: frame.timeSeconds + shift } : frame);
    previous = frame;
  }
  return result;
}

function leadFrames(contact: ReplayFrame, startSeconds: number): ReplayFrame[] {
  const hand = { ...contact.ball, z: HAND_HEIGHT_METRES };
  const release = { ...contact.ball, z: RELEASE_HEIGHT_METRES };
  return Array.from({ length: Math.round(SERVE_LEAD_SECONDS / LEAD_FRAME_SECONDS) }, (_, i) => {
    const elapsed = i * LEAD_FRAME_SECONDS;
    const toContact = SERVE_LEAD_SECONDS - elapsed;
    const lift = 1 - (toContact - TOSS_SECONDS) / 0.4;
    const ball = toContact > TOSS_SECONDS
      ? lerpVector3(hand, release, lift)
      : tossAt(release, contact.ball, TOSS_SECONDS, toContact);
    return { ...contact, timeSeconds: startSeconds + elapsed, ball, leadIn: true };
  });
}
