import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer.js";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase.js";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

/** Heights are in the rig's bind space. Nothing above `root` moves, and `tip` moves the full amount. */
export type SwayTuning = {
  bone: "Neck" | "Hip";
  root: number;
  tip: number;
  stiffness: number;
  damping: number;
  maxMetres: number;
  /** Share of an inward push that survives, so fabric is not driven through the leg beneath it. */
  inward: number;
};

const SWAY: Record<string, SwayTuning> = {
  hair_ponytail: { bone: "Neck", root: 0.86, tip: 0.57, stiffness: 85, damping: 5, maxMetres: 0.13, inward: 1 },
  hair_braid: { bone: "Neck", root: 0.84, tip: 0.31, stiffness: 60, damping: 4.5, maxMetres: 0.15, inward: 1 },
  bottom: { bone: "Hip", root: 0.1, tip: -0.1, stiffness: 190, damping: 11, maxMetres: 0.07, inward: 0.2 },
};
const SHORTS_HEM = -0.2;
const STEP_SECONDS = 1 / 120;
/** A longer gap is a skipped frame or a cut, and integrating through it would fling the cloth. */
const MAX_STEP_SECONDS = 0.1;

export class SwaySpring {
  private readonly position = new Vector3();
  private readonly velocity = new Vector3();
  private readonly lastAnchor = new Vector3();
  private readonly anchor = new Vector3();
  private readonly anchorVelocity = new Vector3();
  private settled = false;
  readonly offset = new Vector3();

  constructor(private readonly tuning: Pick<SwayTuning, "stiffness" | "damping" | "maxMetres">) {}

  reset(): void {
    this.settled = false;
    this.offset.setAll(0);
  }

  update(anchor: Vector3, deltaSeconds: number): void {
    if (!this.settled || deltaSeconds > MAX_STEP_SECONDS) {
      this.position.copyFrom(anchor);
      this.lastAnchor.copyFrom(anchor);
      this.velocity.setAll(0);
      this.offset.setAll(0);
      this.settled = true;
      return;
    }
    if (deltaSeconds <= 0) return;
    const steps = Math.ceil(deltaSeconds / STEP_SECONDS);
    const step = deltaSeconds / steps;
    const { stiffness, damping, maxMetres } = this.tuning;
    anchor.subtractToRef(this.lastAnchor, this.anchorVelocity).scaleInPlace(1 / deltaSeconds);
    for (let i = 1; i <= steps; i++) {
      Vector3.LerpToRef(this.lastAnchor, anchor, i / steps, this.anchor);
      for (const axis of ["x", "y", "z"] as const) {
        const pull = (this.anchor[axis] - this.position[axis]) * stiffness
          + (this.anchorVelocity[axis] - this.velocity[axis]) * damping;
        this.velocity[axis] += pull * step;
        this.position[axis] += this.velocity[axis] * step;
      }
    }
    this.lastAnchor.copyFrom(anchor);
    this.position.subtractToRef(anchor, this.offset);
    const length = this.offset.length();
    if (length > 1e-6) this.offset.scaleInPlace(maxMetres * Math.tanh(length / maxMetres) / length);
  }
}

class SwayPlugin extends MaterialPluginBase {
  readonly offset = new Vector3();

  constructor(material: PBRMaterial, private readonly tuning: SwayTuning) {
    super(material, "PlayerSway", 200, { PLAYER_SWAY: false });
    this._enable(true);
  }

  override getClassName(): string {
    return "PlayerSwayPlugin";
  }

  override prepareDefines(defines: Record<string, unknown>): void {
    defines.PLAYER_SWAY = true;
  }

  override getUniforms() {
    return {
      ubo: [{ name: "swayOffset", size: 3, type: "vec3" }, { name: "swayShape", size: 3, type: "vec3" }],
      vertex: "uniform vec3 swayOffset;\nuniform vec3 swayShape;",
    };
  }

  override bindForSubMesh(uniforms: UniformBuffer): void {
    const { root, tip, inward } = this.tuning;
    uniforms.updateVector3("swayOffset", this.offset);
    uniforms.updateFloat3("swayShape", root, tip, inward);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_POSITION: `
        float swayShare = clamp((swayShape.x - positionUpdated.y) / (swayShape.x - swayShape.y), 0.0, 1.0);
        vec2 swayOut = normalize(positionUpdated.xz + vec2(1e-5));
        float swayPush = dot(swayOffset.xz, swayOut);
        vec3 swayMove = swayOffset;
        swayMove.xz -= swayOut * min(swayPush, 0.0) * (1.0 - swayShape.z);
        positionUpdated += swayMove * swayShare * swayShare;
      `,
    };
  }
}

type Swaying = { spring: SwaySpring; plugin: SwayPlugin; joint: TransformNode; bind: Matrix; tip: Vector3 };

/** Hair and skirts trail the body. The capture has no bones for either, so a spring bends them in the shader. */
export class PlayerSway {
  private readonly parts: Swaying[] = [];
  private readonly skin = new Matrix();
  private readonly anchor = new Vector3();

  constructor(meshes: readonly AbstractMesh[]) {
    for (const mesh of meshes) {
      const { material, skeleton } = mesh;
      if (!(material instanceof PBRMaterial) || !skeleton || !mesh.isEnabled(false)) continue;
      const tuning = SWAY[material.name.replace("tennisly_", "")];
      const bone = tuning && skeleton.bones.find(({ name }) => name === tuning.bone);
      const joint = bone?.getTransformNode();
      // Shorts share the skirt's material name but sit against the leg.
      if (!tuning || !bone || !joint || (tuning.bone === "Hip" && !isSkirt(mesh))) continue;
      this.parts.push({
        spring: new SwaySpring(tuning),
        plugin: new SwayPlugin(material, tuning),
        joint,
        bind: bone.getAbsoluteInverseBindMatrix(),
        tip: new Vector3(0, tuning.tip, tuning.bone === "Neck" ? -0.12 : 0),
      });
    }
  }

  update(deltaSeconds: number, seeked: boolean): void {
    for (const { spring, plugin, joint, bind, tip } of this.parts) {
      if (seeked) spring.reset();
      bind.multiplyToRef(joint.computeWorldMatrix(true), this.skin);
      Vector3.TransformCoordinatesToRef(tip, this.skin, this.anchor);
      spring.update(this.anchor, deltaSeconds);
      this.skin.invert();
      Vector3.TransformNormalToRef(spring.offset, this.skin, plugin.offset);
    }
  }
}

function isSkirt(mesh: AbstractMesh): boolean {
  const points = mesh.getVerticesData(VertexBuffer.PositionKind) ?? [];
  // The bounding box is no help here, because it is already posed and scaled.
  for (let y = 1; y < points.length; y += 3) if (points[y]! < SHORTS_HEM) return false;
  return points.length > 0;
}
