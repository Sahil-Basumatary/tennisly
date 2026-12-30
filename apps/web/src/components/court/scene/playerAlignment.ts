import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";

const CONTACT_LEAD_SECONDS = 0.55;
const CONTACT_RELEASE_SECONDS = 0.27;
const MAX_TORSO_TILT_RADIANS = Math.PI / 10;

export function strikeWeight(secondsFromContact: number): number {
  const span = secondsFromContact < 0 ? CONTACT_LEAD_SECONDS : CONTACT_RELEASE_SECONDS;
  const t = Math.max(0, 1 - Math.abs(secondsFromContact) / span);
  return t * t * (3 - 2 * t);
}

export class TorsoTilt {
  private readonly original = Quaternion.Identity();
  private readonly rotation = Quaternion.Identity();
  private readonly parentInverse = Matrix.Identity();
  private readonly radial = new Vector3();
  private readonly up = new Vector3();
  private joint: TransformNode | null = null;
  /** Ground offset the tilt gives the strings, so the stance can cancel it. */
  readonly shift = new Vector3();

  apply(spine: TransformNode, strings: Vector3, targetY: number, weight: number): void {
    this.shift.setAll(0);
    if (!spine.parent || !spine.rotationQuaternion || weight <= 0) return;
    const pivot = spine.computeWorldMatrix(true).getTranslation();
    const rise = strings.y - pivot.y;
    this.radial.set(strings.x - pivot.x, 0, strings.z - pivot.z);
    const reach = this.radial.length();
    if (reach < 0.05) return;
    const t = (targetY - pivot.y) / Math.hypot(reach, rise);
    const angle = Math.asin(Math.max(-1, Math.min(1, t))) - Math.atan2(rise, reach);
    const tilt = Math.max(-MAX_TORSO_TILT_RADIANS, Math.min(MAX_TORSO_TILT_RADIANS, angle)) * weight;
    if (Math.abs(tilt) < 0.001) return;
    const tilted = Math.hypot(reach, rise) * Math.cos(Math.atan2(rise, reach) + tilt);
    this.radial.scaleToRef(tilted / reach - 1, this.shift);

    spine.parent.getWorldMatrix().invertToRef(this.parentInverse);
    Vector3.TransformNormalToRef(this.radial, this.parentInverse, this.radial);
    Vector3.TransformNormalToRef(Vector3.UpReadOnly, this.parentInverse, this.up);
    Vector3.CrossToRef(this.radial, this.up, this.radial);
    Quaternion.RotationAxisToRef(this.radial.normalize(), tilt, this.rotation);
    this.original.copyFrom(spine.rotationQuaternion);
    this.rotation.multiplyToRef(this.original, spine.rotationQuaternion);
    this.joint = spine;
  }

  reset(): void {
    this.joint?.rotationQuaternion?.copyFrom(this.original);
    this.joint = null;
  }
}

