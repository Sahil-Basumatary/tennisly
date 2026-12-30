import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { statSync } from "node:fs";
import sharp from "sharp";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node optimise_stadium.mjs <in.glb> <out.glb>");
  process.exit(1);
}

const MAX_TEXTURE = 2048;
const NAVY = "#0b1530";
// Pixel rows of the vendor's placeholder text, measured on the 2048px atlases.
const BOARDS = {
  MI_Banners: [
    { top: 1108, height: 90, repeat: 8, background: NAVY },
    { top: 1920, height: 128, repeat: 4, background: NAVY },
  ],
  MI_AdvertisingBanner: [{ top: 1928, height: 120, repeat: 5, background: "#000000" }],
};

function strip({ height, repeat, background }) {
  const cell = MAX_TEXTURE / repeat;
  const size = Math.round(height * 0.5);
  const words = Array.from(
    { length: repeat },
    (_, i) =>
      `<text x="${(i + 0.5) * cell}" y="${height / 2 + size * 0.36}" text-anchor="middle">TENNISLY</text>`,
  ).join("");
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MAX_TEXTURE}" height="${height}">` +
      `<rect width="100%" height="100%" fill="${background}"/>` +
      `<g fill="#ffffff" font-family="Helvetica Neue, Arial, sans-serif" font-weight="700" ` +
      `font-size="${size}" letter-spacing="${size * 0.16}">${words}</g></svg>`,
  );
}

async function repaint(texture, boards) {
  const layers = await Promise.all(
    boards.map(async (board) => ({
      // The atlas is stored upside down.
      input: await sharp(strip(board)).flip().png().toBuffer(),
      top: board.top,
      left: 0,
    })),
  );
  const image = await sharp(texture.getImage())
    .resize(MAX_TEXTURE, MAX_TEXTURE)
    .composite(layers)
    .png()
    .toBuffer();
  texture.setImage(image).setMimeType("image/png");
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const document = await io.read(input);
const painted = new Set();
for (const material of document.getRoot().listMaterials()) {
  const boards = BOARDS[material.getName()];
  if (!boards) continue;
  for (const texture of [material.getBaseColorTexture(), material.getEmissiveTexture()]) {
    if (!texture || painted.has(texture)) continue;
    painted.add(texture);
    await repaint(texture, boards);
  }
}
await document.transform(
  dedup(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [MAX_TEXTURE, MAX_TEXTURE], quality: 82 }),
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.0004 }),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level: "high" }),
);
await io.write(output, document);
const megabytes = (path) => (statSync(path).size / 1e6).toFixed(1);
console.log(`${megabytes(input)} MB -> ${megabytes(output)} MB, ${painted.size} boards repainted`);
