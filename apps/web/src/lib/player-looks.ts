import { KIT_RGB, type KitSide } from "@/lib/kit-colours";

export type PlayerGender = "male" | "female";
export type HairStyle = "ponytail" | "braid" | "bun" | "short" | "crop" | "swept";
export type Rgb = readonly [number, number, number];
export type PlayerLook = {
  hair: HairStyle;
  hairColour: Rgb;
  headwear: "none" | "headband" | "visor";
  wristbands: boolean;
  top: Rgb;
  bottom: Rgb;
  trim: Rgb;
  heightMetres?: number;
};

const WHITE: Rgb = [240, 240, 238];
const NAVY: Rgb = [24, 32, 62];
const CORAL: Rgb = [206, 62, 58];
const BROWN: Rgb = [92, 62, 42];
const LIGHT_BROWN: Rgb = [138, 100, 66];
const HAIR_COLOURS: readonly Rgb[] = [BROWN, LIGHT_BROWN, [46, 34, 28], [176, 138, 88]];
const HAIR_STYLES: Record<PlayerGender, readonly HairStyle[]> = {
  female: ["ponytail", "braid", "bun"],
  male: ["short", "crop", "swept"],
};

/** Styled from public match photos: build, hair and kit only. Faces and sponsor marks need the player's consent. */
const STYLED: Record<string, PlayerLook> = {
  "nikola bartunkova": {
    hair: "ponytail", hairColour: BROWN, headwear: "headband", wristbands: true,
    top: WHITE, bottom: NAVY, trim: NAVY, heightMetres: 1.84,
  },
  "tatjana maria": {
    hair: "bun", hairColour: LIGHT_BROWN, headwear: "visor", wristbands: true,
    top: CORAL, bottom: WHITE, trim: WHITE, heightMetres: 1.72,
  },
};

export function playerLook(name: string | undefined, gender: PlayerGender, side: KitSide): PlayerLook {
  const key = foldPlayerName(name ?? "");
  const styled = STYLED[key];
  if (styled && HAIR_STYLES[gender].includes(styled.hair)) return styled;
  // Hashing the name keeps an unstyled player looking the same from one match to the next.
  const seed = [...(key || side)].reduce((hash, letter) => (hash * 31 + letter.charCodeAt(0)) >>> 0, 7);
  const styles = HAIR_STYLES[gender];
  return {
    hair: styles[seed % styles.length]!,
    hairColour: HAIR_COLOURS[(seed >>> 4) % HAIR_COLOURS.length]!,
    headwear: (["none", "headband", "visor"] as const)[(seed >>> 8) % 3]!,
    wristbands: ((seed >>> 12) & 1) === 1,
    top: KIT_RGB[side],
    bottom: side === "home" ? NAVY : WHITE,
    trim: WHITE,
  };
}

export function foldPlayerName(name: string): string {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}
