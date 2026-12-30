import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import type { FootSample } from "./playerMotionPlan";

/** Shoe proportions of the shared avatar mesh, before the rig is scaled. */
const ANKLE_HEIGHT = 0.087;
const ANKLE_TO_BALL = 0.155;
/** A fully locked knee flickers between solutions, so stop just short of it. */
const MAX_EXTENSION = 0.985;
const HEEL_BLEND_METRES = 0.1;
const LANDING_HEEL_RADIANS = 0.45;
const MAX_HEEL_RISE_RADIANS = 0.9;
const EPSILON = 1e-5;

export type Leg = {
  thigh: TransformNode;
  shin: TransformNode;
  foot: TransformNode;
  /** Bind orientation of each joint relative to its own bone direction. */
  bind: { thigh: Matrix; shin: Matrix; foot: Matrix; thighLength: number };
};

/** Must run before any clip is sampled: the bind pose is the only one with flat, forward-facing soles. */
export function getPlayerLeg(joints: readonly TransformNode[], side: "L" | "R"): Leg | undefined {
  const thigh = joints.find((node) => node.name === `${side}Thigh`);
  const shin = joints.find((node) => node.name === `${side}Shin`);
  const foot = joints.find((node) => node.name === `${side}Foot`);
  if (!thigh?.rotationQuaternion || !shin?.rotationQuaternion || !foot?.rotationQuaternion ||
    !thigh.parent || shin.parent !== thigh || foot.parent !== shin) return;
  const footWorld = foot.computeWorldMatrix(true);
  const hip = thigh.getWorldMatrix().getTranslation();
  const knee = shin.getWorldMatrix().getTranslation();
  const ankle = footWorld.getTranslation();
  const forward = Vector3.Forward();
  const relative = (joint: TransformNode, from: Vector3, to: Vector3) => orientation(joint)
    .multiply(Matrix.Transpose(boneBasis(from, to, forward, new Matrix())));
  return {
    thigh, shin, foot,
    bind: {
      thigh: relative(thigh, hip, knee),
      shin: relative(shin, knee, ankle),
      foot: orientation(foot),
      thighLength: Vector3.Distance(hip, knee),
    },
  };
}

export class LegSolver {
  private readonly basis = Matrix.Identity();
  private readonly desired = Matrix.Identity();
  private readonly inverse = Matrix.Identity();
  private readonly turn = Matrix.Identity();
  private readonly hip = new Vector3();
  private readonly knee = new Vector3();
  private readonly ankle = new Vector3();
  private readonly axis = new Vector3();
  private readonly pole = new Vector3();
  private readonly originals = [Quaternion.Identity(), Quaternion.Identity(), Quaternion.Identity()];
  private modified = false;
  private upper = 0;
  private lower = 0;

  constructor(private readonly leg: Leg) {}

  /** How far the hips must sink for this leg to reach its shoe. */
  requiredDrop(target: FootSample): number {
    this.measure(target);
    const reach = (this.upper + this.lower) * MAX_EXTENSION;
    const across = Math.hypot(this.hip.x - this.ankle.x, this.hip.z - this.ankle.z);
    return this.hip.y - this.ankle.y - Math.sqrt(Math.max(0, reach * reach - across * across));
  }

  place(target: FootSample): void {
    const { thigh, shin, foot, bind } = this.leg;
    const pitch = this.reachingPitch(target);
    this.ankle.subtractToRef(this.hip, this.axis);
    const distance = this.axis.length();
    if (distance < EPSILON) return;
    this.axis.scaleInPlace(1 / distance);
    const { upper, lower } = this;
    const reach = Math.max(Math.abs(upper - lower) + EPSILON, Math.min((upper + lower) * MAX_EXTENSION, distance));
    this.axis.scaleToRef(reach, this.ankle);
    this.ankle.addInPlace(this.hip);
    this.pole.set(Math.sin(target.yaw), 0, Math.cos(target.yaw));
    const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
    const overlap = Vector3.Dot(this.pole, this.axis);
    this.knee.copyFrom(this.pole);
    this.knee.x -= this.axis.x * overlap;
    this.knee.y -= this.axis.y * overlap;
    this.knee.z -= this.axis.z * overlap;
    this.knee.normalize().scaleInPlace(bend);
    this.knee.x += this.hip.x + this.axis.x * along;
    this.knee.y += this.hip.y + this.axis.y * along;
    this.knee.z += this.hip.z + this.axis.z * along;

    this.originals[0]!.copyFrom(thigh.rotationQuaternion!);
    this.originals[1]!.copyFrom(shin.rotationQuaternion!);
    this.originals[2]!.copyFrom(foot.rotationQuaternion!);
    this.modified = true;
    bind.thigh.multiplyToRef(boneBasis(this.hip, this.knee, this.pole, this.basis), this.desired);
    this.orient(thigh);
    bind.shin.multiplyToRef(boneBasis(this.knee, this.ankle, this.pole, this.basis), this.desired);
    this.orient(shin);
    Matrix.RotationYawPitchRollToRef(target.yaw, pitch, 0, this.turn);
    bind.foot.multiplyToRef(this.turn, this.desired);
    this.orient(foot);
    foot.computeWorldMatrix(true);
  }

  restorePose(): void {
    if (!this.modified) return;
    const { thigh, shin, foot } = this.leg;
    thigh.rotationQuaternion!.copyFrom(this.originals[0]!);
    shin.rotationQuaternion!.copyFrom(this.originals[1]!);
    foot.rotationQuaternion!.copyFrom(this.originals[2]!);
    this.modified = false;
  }

  /** A stretched leg rises onto its toes before the shoe is allowed to leave its mark. */
  private reachingPitch(target: FootSample): number {
    this.measure(target);
    const reach = (this.upper + this.lower) * MAX_EXTENSION;
    const flat = Vector3.Distance(this.hip, this.ankle);
    // Eased in over the last of the drop, or the heel snaps up on the frame the shoe lands.
    const landing = target.planted ? 1 : Math.max(0, 1 - target.lift / HEEL_BLEND_METRES);
    if (landing === 0 || flat <= reach) return target.pitch;
    let low = target.pitch;
    const limit = target.planted ? MAX_HEEL_RISE_RADIANS : target.pitch + LANDING_HEEL_RADIANS * landing;
    let high = Math.max(low, Math.min(MAX_HEEL_RISE_RADIANS, limit));
    for (let i = 0; i < 10; i++) {
      const pitch = (low + high) / 2;
      this.measure({ ...target, pitch });
      if (Vector3.Distance(this.hip, this.ankle) > reach) low = pitch;
      else high = pitch;
    }
    this.measure({ ...target, pitch: high });
    if (Vector3.Distance(this.hip, this.ankle) < flat) return high;
    // On a leg stretched out ahead, lifting the heel only takes the ankle further away.
    this.measure(target);
    return target.pitch;
  }

  private measure({ x, z, lift, yaw, pitch }: FootSample): void {
    const { thigh, shin, foot, bind } = this.leg;
    foot.computeWorldMatrix(true).getTranslationToRef(this.ankle);
    shin.getWorldMatrix().getTranslationToRef(this.knee);
    thigh.getWorldMatrix().getTranslationToRef(this.hip);
    this.upper = Vector3.Distance(this.hip, this.knee);
    this.lower = Vector3.Distance(this.knee, this.ankle);
    const scale = this.upper / bind.thighLength;
    const height = ANKLE_HEIGHT * scale;
    const ball = ANKLE_TO_BALL * scale;
    // Pitching about the ball of the foot lets the heel peel off without the toe moving.
    const forward = ball - ball * Math.cos(pitch) + height * Math.sin(pitch);
    this.ankle.set(
      x + Math.sin(yaw) * forward,
      lift + ball * Math.sin(pitch) + height * Math.cos(pitch),
      z + Math.cos(yaw) * forward,
    );
  }

  private orient(joint: TransformNode): void {
    joint.parent!.computeWorldMatrix(true).invertToRef(this.inverse);
    this.desired.multiplyToRef(this.inverse, this.turn);
    this.turn.decompose(undefined, joint.rotationQuaternion!);
  }
}

function orientation(joint: TransformNode): Matrix {
  const result = joint.getWorldMatrix().clone();
  result.setTranslationFromFloats(0, 0, 0);
  return result;
}

function boneBasis(from: Vector3, to: Vector3, forward: Vector3, result: Matrix): Matrix {
  const up = from.subtract(to).normalize();
  const right = Vector3.Cross(up, forward).normalize();
  Matrix.FromXYZAxesToRef(right, up, Vector3.Cross(right, up), result);
  return result;
}
