import { beforeEach, expect, it } from "vitest";
import { usePlayback } from "./playback";

beforeEach(() => {
  usePlayback.setState(usePlayback.getInitialState());
});

it("marks even a sub-frame scrub without treating playback ticks as seeks", () => {
  const playback = usePlayback.getState();
  playback.setDuration(2);
  const revision = usePlayback.getState().seekRevision;
  playback.seek(0.01);
  expect(usePlayback.getState().seekRevision).toBe(revision + 1);
  playback.play();
  playback.tick(0.02);
  expect(usePlayback.getState().timeSeconds).toBeCloseTo(0.03);
  expect(usePlayback.getState().seekRevision).toBe(revision + 1);
});

it("resets the player pose revision when replacing a replay at time zero", () => {
  const playback = usePlayback.getState();
  playback.setDuration(2);
  const revision = usePlayback.getState().seekRevision;
  playback.setDuration(3);
  expect(usePlayback.getState().timeSeconds).toBe(0);
  expect(usePlayback.getState().seekRevision).toBe(revision + 1);
});
