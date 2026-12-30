import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";

export type RacketGrip = {
  mesh: AbstractMesh;
  handle: Vector3;
  strings: Vector3;
};

/** Handle centre from the knuckles, in index-finger lengths. The curled fingers in athlete_body.py close round this spot. */
const HANDLE_TOWARDS_WRIST = 0.42;
const HANDLE_OUT_OF_PALM = 0.55;

export function attachPlayerRacket(
  meshes: readonly AbstractMesh[],
  joints: readonly TransformNode[],
): RacketGrip | undefined {
  const mesh = meshes.find((part) => /raquette|racket/i.test(part.name) && part.getTotalVertices() > 0);
  const hand = joints.find((node) => node.name === "RHand");
  const index = joints.find((node) => node.name === "RightFinger1");
  const pinky = joints.find((node) => node.name === "RightFinger4");
  const indexBend = joints.find((node) => node.name === "RightFinger11");
  if (!mesh || !hand || !index || !pinky || !indexBend) return undefined;

  const handWorld = hand.computeWorldMatrix(true);
  const inverse = handWorld.clone().invert();
  const local = (joint: TransformNode) =>
    Vector3.TransformCoordinates(joint.computeWorldMatrix(true).getTranslation(), inverse);
  const indexKnuckle = local(index);
  const pinkyKnuckle = local(pinky);
  const knuckles = Vector3.Center(indexKnuckle, pinkyKnuckle);
  const shaft = indexKnuckle.subtract(pinkyKnuckle).normalize();
  const finger = local(indexBend).subtract(indexKnuckle);
  const palmNormal = Vector3.Cross(shaft, finger).normalize();
  const grip = knuckles
    .subtract(finger.scale(HANDLE_TOWARDS_WRIST))
    .add(palmNormal.scale(finger.length() * HANDLE_OUT_OF_PALM));

  const meshScale = new Vector3();
  const handScale = new Vector3();
  mesh.computeWorldMatrix(true).decompose(meshScale);
  handWorld.decompose(handScale);
  const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
  const centerX = (minimum.x + maximum.x) / 2;
  const centerY = (minimum.y + maximum.y) / 2;
  const span = maximum.z - minimum.z;
  const handle = new Vector3(centerX, centerY, maximum.z - span * 0.085);
  const strings = new Vector3(centerX, centerY, minimum.z + span * 0.25);

  mesh.parent = hand;
  mesh.scaling.set(
    Math.abs(meshScale.x / handScale.x),
    Math.abs(meshScale.y / handScale.y),
    Math.abs(meshScale.z / handScale.z),
  );
  // The racket's head is on its negative Z axis; the grip runs from pinky to index.
  mesh.rotationQuaternion = Quaternion.FromLookDirectionLH(shaft, palmNormal);
  const handleOffset = handle.multiply(mesh.scaling).applyRotationQuaternion(mesh.rotationQuaternion);
  mesh.position.copyFrom(grip.subtract(handleOffset));
  return { mesh, handle, strings };
}
