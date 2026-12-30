import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { describe, expect, it } from "vitest";
import { blinkAt, effortAt } from "./playerFace";
import { SwaySpring } from "./playerSway";

const TUNING = { stiffness: 85, damping: 5, maxMetres: 0.13 };
const FRAME = 1 / 60;

function run(spring: SwaySpring, seconds: number, speedAt: (time: number) => number): number[] {
  const offsets: number[] = [];
  let x = 0;
  for (let time = 0; time < seconds; time += FRAME) {
    x += speedAt(time) * FRAME;
    spring.update(new Vector3(x, 1.5, 0), FRAME);
    offsets.push(spring.offset.x);
  }
  return offsets;
}

describe("SwaySpring", () => {
  it("trails a player who sets off, swings through when they stop, then settles", () => {
    const offsets = run(new SwaySpring(TUNING), 5, (time) => (time > 0.2 && time < 1 ? 5 : 0));
    expect(Math.min(...offsets)).toBeLessThan(-0.05);
    expect(Math.max(...offsets)).toBeGreaterThan(0.05);
    expect(Math.abs(offsets.at(-1)!)).toBeLessThan(0.002);
  });

  it("never stretches past its limit", () => {
    const offsets = run(new SwaySpring(TUNING), 2, (time) => (Math.floor(time * 10) % 2 ? 40 : -40));
    expect(Math.max(...offsets.map(Math.abs))).toBeLessThanOrEqual(TUNING.maxMetres);
  });

  it("ignores a cut to another part of the match", () => {
    const spring = new SwaySpring(TUNING);
    spring.update(new Vector3(0, 1.5, 0), FRAME);
    spring.reset();
    spring.update(new Vector3(9, 1.5, 4), FRAME);
    expect(spring.offset.length()).toBe(0);
  });
});

describe("player face", () => {
  it("blinks briefly, a few times in a rally", () => {
    const samples = Array.from({ length: 60 * 34 }, (_, i) => blinkAt(i / 60, 3));
    const starts = samples.filter((value, i) => value > 0 && !samples[i - 1]).length;
    expect(starts).toBeGreaterThanOrEqual(9);
    expect(starts).toBeLessThanOrEqual(10);
    expect(samples.filter((value) => value > 0).length / samples.length).toBeLessThan(0.06);
  });

  it("strains at contact and relaxes between shots", () => {
    expect(effortAt(0)).toBe(1);
    expect(effortAt(-1)).toBe(0);
    expect(effortAt(0.6)).toBe(0);
    expect(effortAt(null)).toBe(0);
  });
});
