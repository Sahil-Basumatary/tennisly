import { describe, expect, it } from "vitest";
import { strokeBlend } from "./PlayerAnimator";
import { movementDirection, strideToward } from "./playerLocomotion";

describe("directional replay footwork", () => {
  it("uses the athlete's own right, not the camera's right", () => {
    expect(movementDirection({ x: 2, z: 0 }, 0)).toBe("shuffle_right");
    expect(movementDirection({ x: 2, z: 0 }, Math.PI)).toBe("shuffle_left");
    expect(movementDirection({ x: 0, z: 2 }, Math.PI)).toBe("recover_back");
    expect(movementDirection({ x: 0, z: -2 }, Math.PI)).toBe("run_forward");
  });

  it("never opens away from the stroke it is running to", () => {
    expect(strideToward("shuffle_right", "backhand")).toBe("run_forward");
    expect(strideToward("shuffle_left", "forehand")).toBe("run_forward");
    expect(strideToward("shuffle_right", "forehand")).toBe("shuffle_right");
    expect(strideToward("shuffle_left", null)).toBe("shuffle_left");
  });

  it("owns the contact pose and hands back to the run without a snap", () => {
    const blend = (secondsFromContact: number) => strokeBlend({ clip: "forehand", secondsFromContact });
    for (const time of [-0.38, 0, 0.28]) expect(blend(time)).toBe(1);
    for (const time of [-0.86, 0.76]) expect(blend(time)).toBe(0);
    for (let time = -0.9; time < 0.8; time += 1 / 60) {
      expect(Math.abs(blend(time + 1 / 60) - blend(time))).toBeLessThan(0.1);
    }
  });
});
