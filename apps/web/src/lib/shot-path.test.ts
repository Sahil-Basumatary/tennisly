import { describe, expect, it } from "vitest";
import { buildShotPaths, fadeAfter, revealedSegments } from "@/lib/shot-path";
import type { ReplayFrame, ShotSummary } from "@/types/replay";

const heights = [1, 1.6, 1.2, 0, 0.5, 0.9];
const frames = heights.map(
  (z, i) =>
    ({ timeSeconds: 10 + i * 0.1, shotIndex: 3, ball: { x: 0, y: -10 + i * 5, z } }) as ReplayFrame,
);
const shot = { shotIndex: 3, landing: { x: 0, y: 5.2, z: 0 } } as ShotSummary;

describe("shot paths", () => {
  it("follow the ball and stop at the first bounce", () => {
    const path = buildShotPaths(frames, [shot]).get(3)!;
    expect(path.points.map((p) => p.z)).toEqual([1, 1.6, 1.2, 0]);
    expect(path.bounceSeconds).toBeCloseTo(10.3);
  });

  it("only reveal what the ball has already flown", () => {
    const path = buildShotPaths(frames, [shot]).get(3)!;
    expect(revealedSegments(path, 9)).toBe(0);
    expect(revealedSegments(path, 10.15)).toBe(1);
    expect(revealedSegments(path, 99)).toBe(3);
  });

  it("skip shots that have no frames", () => {
    expect(buildShotPaths([], [shot]).size).toBe(0);
  });

  it("fade from full to nothing", () => {
    expect(fadeAfter(1, 2, 1)).toBe(1);
    expect(fadeAfter(2.5, 2, 1)).toBeCloseTo(0.5);
    expect(fadeAfter(9, 2, 1)).toBe(0);
  });
});
