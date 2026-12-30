import type { ReplayFrame, ShotSummary, Vector3 } from "@/types/replay";

export type ShotPath = {
  shot: ShotSummary;
  points: Vector3[];
  times: number[];
  bounceSeconds: number;
};

/** Each shot's flight from contact to first bounce, taken from the frames the ball is drawn from. */
export function buildShotPaths(frames: ReplayFrame[], shots: ShotSummary[]): Map<number, ShotPath> {
  const flights = new Map<number, ReplayFrame[]>();
  for (const frame of frames) {
    if (frame.leadIn) continue;
    const flight = flights.get(frame.shotIndex);
    if (flight) flight.push(frame);
    else flights.set(frame.shotIndex, [frame]);
  }
  const paths = new Map<number, ShotPath>();
  for (const shot of shots) {
    const flight = flights.get(shot.shotIndex);
    if (!flight || flight.length < 2) continue;
    const bounce = Math.max(1, nearestFrame(flight, shot.landing));
    const run = flight.slice(0, bounce + 1);
    paths.set(shot.shotIndex, {
      shot,
      points: run.map((frame) => frame.ball),
      times: run.map((frame) => frame.timeSeconds),
      bounceSeconds: run[bounce].timeSeconds,
    });
  }
  return paths;
}

export function revealedSegments(path: ShotPath, timeSeconds: number): number {
  let low = 0;
  let high = path.times.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (path.times[mid] <= timeSeconds) low = mid + 1;
    else high = mid;
  }
  return Math.max(0, low - 1);
}

export function fadeAfter(timeSeconds: number, fromSeconds: number, durationSeconds: number): number {
  return Math.min(1, Math.max(0, 1 - (timeSeconds - fromSeconds) / durationSeconds));
}

function nearestFrame(flight: ReplayFrame[], landing: Vector3): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < flight.length; i++) {
    const { x, y, z } = flight[i].ball;
    const distance = (x - landing.x) ** 2 + (y - landing.y) ** 2 + (z - landing.z) ** 2;
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}
