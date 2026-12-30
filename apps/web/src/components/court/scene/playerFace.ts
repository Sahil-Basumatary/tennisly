import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import type { MorphTarget } from "@babylonjs/core/Morph/morphTarget.js";

const BLINK_EVERY_SECONDS = 3.4;
const BLINK_SECONDS = 0.16;
const EFFORT_LEAD_SECONDS = 0.3;
const EFFORT_FOLLOW_SECONDS = 0.45;
/** Nobody blinks through the hit, and the grimace already narrows the eyes. */
const EYES_ON_BALL_SECONDS = 0.6;

/** Pure in time, so a scrubbed frame shows the same face as a played one. */
export function blinkAt(timeSeconds: number, seed: number): number {
  const beat = Math.floor(timeSeconds / BLINK_EVERY_SECONDS);
  const jitter = Math.abs(Math.sin((beat + 1) * 12.9898 + seed * 78.233)) * (BLINK_EVERY_SECONDS - BLINK_SECONDS);
  const phase = (timeSeconds - beat * BLINK_EVERY_SECONDS - jitter) / BLINK_SECONDS;
  return phase <= 0 || phase >= 1 ? 0 : Math.sin(Math.PI * phase);
}

export function effortAt(secondsFromContact: number | null): number {
  if (secondsFromContact === null) return 0;
  const span = secondsFromContact < 0 ? EFFORT_LEAD_SECONDS : EFFORT_FOLLOW_SECONDS;
  const t = Math.max(0, 1 - Math.abs(secondsFromContact) / span);
  return t * t * (3 - 2 * t);
}

export class PlayerFace {
  private readonly blinks: MorphTarget[] = [];
  private readonly efforts: MorphTarget[] = [];

  constructor(meshes: readonly AbstractMesh[], private readonly seed: number) {
    for (const { morphTargetManager: morphs } of meshes) {
      // Babylon recompiles the shader when the active count changes, and the skin vanishes until it is ready.
      if (morphs) morphs.optimizeInfluencers = false;
      for (let i = 0; morphs && i < morphs.numTargets; i++) {
        const target = morphs.getTarget(i);
        if (target.name === "blink") this.blinks.push(target);
        if (target.name === "effort") this.efforts.push(target);
      }
    }
  }

  update(timeSeconds: number, secondsFromContact: number | null): void {
    const watching = secondsFromContact !== null && Math.abs(secondsFromContact) < EYES_ON_BALL_SECONDS;
    const blink = watching ? 0 : blinkAt(timeSeconds, this.seed);
    const effort = effortAt(secondsFromContact);
    for (const target of this.blinks) target.influence = blink;
    for (const target of this.efforts) target.influence = effort;
  }
}
