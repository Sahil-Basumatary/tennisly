import { expect, it } from "vitest";
import { RallyMotionPlan } from "./playerMotionPlan";

const FRAME = 1 / 120;
const plan = new RallyMotionPlan({
  start: { timeSeconds: 0, x: 0, z: -11.5 },
  endSeconds: 7,
  strikes: [
    { timeSeconds: 1.2, x: 2.6, z: -12.7, lead: 0 },
    { timeSeconds: 3.4, x: -3.2, z: -12.7, lead: 1 },
    { timeSeconds: 5.6, x: 2.9, z: -12.4 },
  ],
  opponentContacts: [0.4, 2.3, 4.5, 6.6],
  recovery: { x: 0, z: -12.6 },
  heading: 0,
});

function times(): number[] {
  return Array.from({ length: Math.floor(7 / FRAME) }, (_, i) => i * FRAME);
}

it("never moves a planted shoe", () => {
  for (const foot of [0, 1] as const) {
    let planted = 0;
    for (const time of times()) {
      const a = plan.footAt(foot, time);
      const b = plan.footAt(foot, time + FRAME);
      if (!a.planted || !b.planted) continue;
      planted++;
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBe(0);
    }
    expect(planted).toBeGreaterThan(200);
  }
});

it("reaches every contact on time at a human speed and acceleration", () => {
  expect(plan.bodyAt(1.2)).toEqual({ x: 2.6, z: -12.7 });
  expect(plan.bodyAt(3.4)).toEqual({ x: -3.2, z: -12.7 });
  expect(plan.bodyAt(5.6)).toEqual({ x: 2.9, z: -12.4 });
  for (const time of times()) {
    expect(plan.speedAt(time)).toBeLessThan(6.5);
    expect(Math.abs(plan.speedAt(time + FRAME) - plan.speedAt(time)) / FRAME).toBeLessThan(25);
  }
});

it("keeps both feet within reach of the hips", () => {
  for (const time of times()) {
    const body = plan.bodyAt(time);
    for (const foot of [0, 1] as const) {
      const { x, z, planted } = plan.footAt(foot, time);
      expect(Math.hypot(x - body.x, z - body.z)).toBeLessThan(planted ? 0.62 : 0.9);
    }
  }
});

it("opens the hips for a wide run and squares up again for the strike", () => {
  const headings = times().map((time) => Math.abs(plan.strideHeadingAt(time)));
  expect(Math.max(...headings)).toBeGreaterThan(0.8);
  for (const contact of [1.2, 3.4, 5.6]) expect(plan.strideHeadingAt(contact)).toBeCloseTo(0, 5);
});

it("sets both feet before the ball is struck, with the stroke's lead foot nearer the net", () => {
  for (const [contact, lead] of [[1.2, 0], [3.4, 1]] as const) {
    const feet = [plan.footAt(0, contact), plan.footAt(1, contact)] as const;
    expect(feet.every((foot) => foot.planted)).toBe(true);
    expect(feet[lead].z).toBeGreaterThan(feet[lead === 0 ? 1 : 0].z + 0.1);
  }
});

it("moves each shoe without jumps, at a cadence a person can run", () => {
  for (const foot of [0, 1] as const) {
    let landings = 0;
    for (const time of times()) {
      const a = plan.footAt(foot, time);
      const b = plan.footAt(foot, time + FRAME);
      if (!a.planted && b.planted) landings++;
      expect(Math.hypot(b.x - a.x, b.z - a.z, b.lift - a.lift)).toBeLessThan(0.2);
      expect(Math.abs(b.pitch - a.pitch)).toBeLessThan(0.15);
    }
    expect(landings / 7).toBeLessThan(2.8);
  }
});

it("starts a returner within human reach of a wide serve", () => {
  const wide = new RallyMotionPlan({
    start: { timeSeconds: 0, x: 0, z: -11 },
    endSeconds: 0.9,
    strikes: [{ timeSeconds: 0.67, x: 5, z: -12.7 }],
    opponentContacts: [0],
    recovery: { x: 0, z: -12.6 },
    heading: 0,
  });
  expect(wide.bodyAt(0.67)).toEqual({ x: 5, z: -12.7 });
  for (let time = 0; time < 0.9; time += FRAME) expect(wide.speedAt(time)).toBeLessThan(6.5);
});

it("keeps the chest to the net on the run and turns no faster than a person", () => {
  for (const time of times()) {
    expect(Math.abs(plan.bodyHeadingAt(time))).toBeLessThan(0.45);
    expect(Math.abs(plan.bodyHeadingAt(time + FRAME) - plan.bodyHeadingAt(time)) / FRAME).toBeLessThan(3.5);
  }
  for (const contact of [1.2, 3.4, 5.6]) expect(plan.bodyHeadingAt(contact)).toBeCloseTo(0, 5);
});
