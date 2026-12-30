import { foldPlayerName } from "@/lib/player-looks";
import { proxiedCommonsSrc } from "@/lib/commons-photo";

export type Portrait = {
  photoUrl: string | null;
  /** Centre of the face as a share of the photo, and how far to zoom in on it. */
  face: { x: number; y: number; zoom: number };
  credit: string;
};

const COMMONS = "https://upload.wikimedia.org/wikipedia/commons/thumb";

/** Pinned rather than looked up, because a crop and a credit only hold for one exact photo. */
const PORTRAITS: Record<string, Portrait> = {
  "nikola bartunkova": {
    photoUrl: proxiedCommonsSrc(`${COMMONS}/d/d1/Nikola_Bart%C5%AF%C5%88kov%C3%A1_Birmingham_2026_%28cropped%29.jpg/330px-Nikola_Bart%C5%AF%C5%88kov%C3%A1_Birmingham_2026_%28cropped%29.jpg`),
    face: { x: 0.69, y: 0.2, zoom: 3.2 },
    credit: "Daniel Cooper, CC BY-SA 4.0",
  },
  "tatjana maria": {
    photoUrl: proxiedCommonsSrc(`${COMMONS}/5/57/Maria_WM17_%289%29_%2836050715511%29.jpg/330px-Maria_WM17_%289%29_%2836050715511%29.jpg`),
    face: { x: 0.35, y: 0.17, zoom: 2.4 },
    credit: "si.robi, CC BY-SA 2.0",
  },
};

export function playerPortrait(name: string): Portrait | null {
  return PORTRAITS[foldPlayerName(name)] ?? null;
}

export function photoCredits(players: readonly { name: string; photoUrl?: string | null }[]): string | null {
  const credits = players.flatMap((player) =>
    playerPortrait(player.name)?.credit ?? (player.photoUrl ? "Wikimedia Commons" : []));
  return credits.length > 0 ? `Photos: ${[...new Set(credits)].join("; ")}.` : null;
}
