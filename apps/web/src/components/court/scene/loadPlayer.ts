import { modelUrl } from "@/lib/model-assets";
import {
  type AbstractMesh,
  type AnimationGroup,
  ImportMeshAsync,
  type Scene,
  TransformNode,
} from "@babylonjs/core";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/index.js";
import type { PlayerGender, PlayerLook } from "@/lib/player-looks";
import { applyPlayerLook } from "./playerKit";
import { PlayerFace } from "./playerFace";
import { PlayerSway } from "./playerSway";
import { squareClipsToNet } from "./playerFacing";
import { calibratePlayerGround } from "./playerGround";
import { getPlayerLeg, type Leg } from "./playerLegs";
import { isMovementClip, type MovementClip } from "./playerLocomotion";
import { attachPlayerRacket, type RacketGrip } from "./playerRacket";
import { measureStrokeProfiles, type StrokeProfile, type SwingClip } from "./playerStroke";

export type PlayerClip =
  | MovementClip
  | "idle"
  | "jog"
  | "serve"
  | "forehand"
  | "backhand"
  | "smash";

export type LoadedPlayer = {
  root: TransformNode;
  clips: Partial<Record<PlayerClip, AnimationGroup>>;
  footOffsetY: number;
  racket?: RacketGrip;
  legs: readonly Leg[];
  spine?: TransformNode;
  tossHand?: TransformNode;
  sway: PlayerSway;
  face: PlayerFace;
  strokes: Partial<Record<SwingClip, StrokeProfile>>;
};

const MODEL_URLS: Record<PlayerGender, string> = {
  male: modelUrl("players/player_male.glb"),
  female: modelUrl("players/player_female.glb"),
};

const TARGET_HEIGHT_METRES: Record<PlayerGender, number> = {
  male: 1.85,
  female: 1.72,
};

export async function loadPlayer(
  scene: Scene,
  gender: PlayerGender,
  name: string,
  look: PlayerLook,
): Promise<LoadedPlayer> {
  const result = await ImportMeshAsync(MODEL_URLS[gender], scene, {
    pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } },
  });
  const rig =
    result.meshes.find((m) => !m.parent) ??
    result.meshes[0] ??
    (() => {
      throw new Error(`Player model missing root: ${gender}`);
    })();
  rig.name = `${name}Rig`;
  for (const mesh of result.meshes) {
    mesh.isPickable = false;
    // Culling tests the bind pose, so small parts such as shoes vanish while the player is in view.
    mesh.alwaysSelectAsActiveMesh = true;
  }

  const clips: Partial<Record<PlayerClip, AnimationGroup>> = {};
  for (const group of result.animationGroups) {
    const key = normalizeClipName(group.name);
    if (key) {
      group.loopAnimation = key === "idle" || key === "jog" || isMovementClip(key);
      clips[key] = group;
    }
  }

  const racket = attachPlayerRacket(result.meshes, result.transformNodes);
  const legs = (["L", "R"] as const).flatMap((side) => getPlayerLeg(result.transformNodes, side) ?? []);
  const tossHand = result.transformNodes.find((node) => node.name === "LHand");
  const spine = result.transformNodes.find((node) => node.name === "LowerSpine");
  const { scale, footOffsetY } = calibratePlayerGround(result.meshes.filter(isBody), clips.idle, look.heightMetres ?? TARGET_HEIGHT_METRES[gender]);
  rig.scaling.scaleInPlace(scale);
  squareClipsToNet(clips, legs);
  const strokes = measureStrokeProfiles(gender, clips, racket, tossHand);
  applyPlayerLook(result.meshes, look);
  // The glTF root owns its coordinate conversion quaternion; gameplay yaw belongs on its parent.
  const root = new TransformNode(name, scene);
  rig.parent = root;
  const sway = new PlayerSway(result.meshes);
  const face = new PlayerFace(result.meshes, name.length + (look.heightMetres ?? 0));
  return { root, clips, footOffsetY, racket, legs, spine, tossHand, strokes, sway, face };
}

/** Hair is left out, or a high bun would shrink the player wearing it. */
export function isBody(mesh: AbstractMesh): boolean {
  return /^athlete_(skin|shoes)$/.test(mesh.name);
}

function normalizeClipName(name: string): PlayerClip | null {
  const n = name.toLowerCase();
  if (isMovementClip(n)) return n;
  if (n.includes("idle")) return "idle";
  if (n.includes("jog") || n.includes("moving") || n.includes("run")) return "jog";
  if (n.includes("serve") || n.includes("service")) return "serve";
  if (n.includes("backhand")) return "backhand";
  if (n.includes("smash")) return "smash";
  if (n.includes("forehand") || n.includes("hit")) return "forehand";
  return null;
}
