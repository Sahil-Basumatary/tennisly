/** Licensed models never enter Git, so production points this at the bucket that holds them. */
const MODELS_BASE = (process.env.NEXT_PUBLIC_MODELS_URL || "/models").replace(/\/+$/, "");

export const MESHOPT_DECODER_URL = "/vendor/meshopt_decoder.js";

export function modelUrl(path: string): string {
  return `${MODELS_BASE}/${path}`;
}

let probe: Promise<boolean> | null = null;

export function courtModelsAvailable(): Promise<boolean> {
  probe ??= Promise.all(
    ["players/player_male.glb", "players/player_female.glb"].map((path) =>
      fetch(modelUrl(path), { method: "HEAD" }).then((response) => response.ok),
    ),
  )
    .then((found) => found.every(Boolean))
    .catch(() => false);
  return probe;
}
