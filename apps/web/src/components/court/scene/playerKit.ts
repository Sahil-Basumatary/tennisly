import type { PlayerLook, Rgb } from "@/lib/player-looks";
import { type AbstractMesh, Color3, PBRMaterial } from "@babylonjs/core";

/** Material ids are stamped by vendor-assets/athlete_body.py. The racket keeps its own. */
const PREFIX = "tennisly_";
const HAIR = "hair_";

export function applyPlayerLook(meshes: readonly AbstractMesh[], look: PlayerLook): void {
  for (const mesh of meshes) {
    const material = mesh.material;
    if (!(material instanceof PBRMaterial) || !material.name.startsWith(PREFIX)) continue;
    const part = material.name.slice(PREFIX.length);
    if (!isWorn(part, look)) {
      mesh.setEnabled(false);
      continue;
    }
    const colour = colourOf(part, look);
    if (colour) material.albedoColor = Color3.FromInts(...colour).toLinearSpace();
    if (part.startsWith(HAIR) || part === "brows" || part === "lashes") {
      // Blended strands sort against each other and flicker as the head turns.
      material.transparencyMode = PBRMaterial.MATERIAL_ALPHATEST;
      material.alphaCutOff = 0.4;
    }
  }
}

function isWorn(part: string, look: PlayerLook): boolean {
  if (part.startsWith(HAIR)) return part === `${HAIR}${look.hair}`;
  if (part === "headband" || part === "visor") return part === look.headwear;
  if (part.startsWith("wristband")) return look.wristbands;
  return true;
}

function colourOf(part: string, look: PlayerLook): Rgb | null {
  if (part.startsWith(HAIR) || part === "brows") return look.hairColour;
  if (part === "top") return look.top;
  if (part === "bottom" || part === "undershorts") return look.bottom;
  if (part === "headband" || part === "visor" || part.startsWith("wristband")) return look.trim;
  return null;
}
