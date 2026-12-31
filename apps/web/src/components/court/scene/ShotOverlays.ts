import { landingIsIn, serviceBoxCentre } from "@/lib/court-bounds";
import {
  SERVICE_LINE_FROM_NET_METRES,
  SINGLES_HALF_WIDTH_METRES,
} from "@/lib/court-geometry";
import { toBabylon } from "@/lib/replay-space";
import { buildShotPaths, fadeAfter, revealedSegments, type ShotPath } from "@/lib/shot-path";
import type { ReplayFrame, ShotSummary } from "@/types/replay";
import {
  Color3,
  Mesh,
  MeshBuilder,
  type Scene,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";

const ARC_RADIUS = 0.022;
const LANDING_RADIUS = 0.2;
const ARC_FADE_SECONDS = 0.45;
const LANDING_FADE_SECONDS = 1.4;
const BACKGROUND_ARC = 0.22;
const BACKGROUND_LANDING = 0.4;

type ShotVisual = {
  path: ShotPath;
  arc: Mesh;
  indicesPerSegment: number;
  landing: Mesh;
  serveBox: Mesh | null;
};

type OverlayMaterials = {
  arc: StandardMaterial;
  landingIn: StandardMaterial;
  landingOut: StandardMaterial;
  serveBox: StandardMaterial;
};

export type ShotOverlayVisibility = {
  allShots: boolean;
  arcs: boolean;
  landings: boolean;
  serveBox: boolean;
};

/**
 * Broadcast-style shot overlays. Meshes are built on demand: a match has close to a thousand shots
 * and the default view only ever shows the one in play.
 */
export class ShotOverlays {
  readonly root: Mesh;
  private readonly paths: Map<number, ShotPath>;
  private readonly visuals = new Map<number, ShotVisual>();
  private readonly shown = new Set<ShotVisual>();
  private readonly materials: OverlayMaterials;
  private visibility: ShotOverlayVisibility = {
    allShots: false,
    arcs: true,
    landings: true,
    serveBox: true,
  };

  constructor(
    private readonly scene: Scene,
    shots: ShotSummary[],
    frames: ReplayFrame[],
  ) {
    this.root = new Mesh("shotOverlays", scene);
    this.paths = buildShotPaths(frames, shots);
    this.materials = buildMaterials(scene);
  }

  update(timeSeconds: number, shotIndex: number): void {
    const { allShots, arcs, landings, serveBox } = this.visibility;
    if (!allShots) {
      for (const visual of this.shown) hide(visual);
      this.shown.clear();
    }
    const current = this.visualFor(shotIndex);
    const previous = this.visualFor(shotIndex - 1);
    if (previous && current && previous.path.shot.pointSequence === current.path.shot.pointSequence) {
      const floor = allShots ? BACKGROUND_ARC : 0;
      const landingFloor = allShots ? BACKGROUND_LANDING : 0;
      show(previous.arc, arcs, Math.max(floor, fadeAfter(timeSeconds, current.path.times[0], ARC_FADE_SECONDS)));
      reveal(previous, previous.path.points.length - 1);
      show(
        previous.landing,
        landings,
        Math.max(landingFloor, fadeAfter(timeSeconds, previous.path.bounceSeconds, LANDING_FADE_SECONDS)),
      );
      previous.serveBox?.setEnabled(false);
      this.shown.add(previous);
    }
    if (current) {
      const segments = revealedSegments(current.path, timeSeconds);
      reveal(current, segments);
      show(current.arc, arcs && segments > 0, 1);
      show(current.landing, landings && timeSeconds >= current.path.bounceSeconds, 1);
      current.serveBox?.setEnabled(serveBox);
      this.shown.add(current);
    }
  }

  setVisibility(flags: ShotOverlayVisibility): void {
    this.visibility = { ...flags };
    for (const visual of this.visuals.values()) hide(visual);
    this.shown.clear();
    if (!flags.allShots) return;
    for (const shotIndex of this.paths.keys()) {
      const visual = this.visualFor(shotIndex);
      if (!visual) continue;
      reveal(visual, visual.path.points.length - 1);
      show(visual.arc, flags.arcs, BACKGROUND_ARC);
      show(visual.landing, flags.landings, BACKGROUND_LANDING);
    }
  }

  dispose(): void {
    this.root.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
  }

  private visualFor(shotIndex: number): ShotVisual | null {
    const built = this.visuals.get(shotIndex);
    if (built) return built;
    const path = this.paths.get(shotIndex);
    if (!path) return null;
    const visual = buildShotVisual(this.scene, this.root, path, this.materials);
    this.visuals.set(shotIndex, visual);
    return visual;
  }
}

function show(mesh: Mesh, enabled: boolean, opacity: number): void {
  mesh.setEnabled(enabled && opacity > 0.01);
  mesh.visibility = opacity;
}

function hide(visual: ShotVisual): void {
  visual.arc.setEnabled(false);
  visual.landing.setEnabled(false);
  visual.serveBox?.setEnabled(false);
}

function reveal(visual: ShotVisual, segments: number): void {
  visual.arc.subMeshes[0].indexCount = segments * visual.indicesPerSegment;
}

function overlayMaterial(scene: Scene, name: string, colour: Color3, alpha: number): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.disableLighting = true;
  material.emissiveColor = colour;
  material.alpha = alpha;
  material.backFaceCulling = false;
  return material;
}

function buildMaterials(scene: Scene): OverlayMaterials {
  return {
    arc: overlayMaterial(scene, "shotArcMat", new Color3(0.98, 0.93, 0.62), 0.6),
    landingIn: overlayMaterial(scene, "shotLandingInMat", new Color3(0.93, 0.96, 0.9), 0.6),
    landingOut: overlayMaterial(scene, "shotLandingOutMat", new Color3(0.92, 0.22, 0.16), 0.75),
    serveBox: overlayMaterial(scene, "serveBoxMat", new Color3(0.35, 0.62, 0.95), 0.14),
  };
}

function buildShotVisual(
  scene: Scene,
  parent: Mesh,
  path: ShotPath,
  materials: OverlayMaterials,
): ShotVisual {
  const { shot } = path;
  const arc = MeshBuilder.CreateTube(
    `shotArc_${shot.shotIndex}`,
    {
      path: path.points.map((point) => {
        const p = toBabylon(point);
        return new Vector3(p.x, p.y, p.z);
      }),
      radius: ARC_RADIUS,
      tessellation: 6,
    },
    scene,
  );
  const land = toBabylon(shot.landing);
  const landing = MeshBuilder.CreateDisc(
    `shotLanding_${shot.shotIndex}`,
    { radius: LANDING_RADIUS, tessellation: 28 },
    scene,
  );
  landing.position.set(land.x, 0.03, land.z);
  landing.rotation.x = Math.PI / 2;
  landing.material = landingIsIn(shot.shotType, shot.landing, shot.hitter)
    ? materials.landingIn
    : materials.landingOut;
  arc.material = materials.arc;
  // A partly drawn line has no bounds of its own, and Babylon throws when it sorts one.
  arc.subMeshes[0].setBoundingInfo(arc.getBoundingInfo());
  const serveBox = shot.shotType.includes("SERVE") ? buildServeBox(scene, shot, materials.serveBox) : null;
  for (const mesh of [arc, landing, serveBox]) {
    if (!mesh) continue;
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.setEnabled(false);
  }
  return {
    path,
    arc,
    indicesPerSegment: arc.getTotalIndices() / (path.points.length - 1),
    landing,
    serveBox,
  };
}

function buildServeBox(scene: Scene, shot: ShotSummary, material: StandardMaterial): Mesh | null {
  const centre = serviceBoxCentre(shot.landing, shot.hitter);
  if (!centre) return null;
  const c = toBabylon(centre);
  const box = MeshBuilder.CreateGround(
    `serveBox_${shot.shotIndex}`,
    { width: SINGLES_HALF_WIDTH_METRES, height: SERVICE_LINE_FROM_NET_METRES },
    scene,
  );
  box.position.set(c.x, 0.025, c.z);
  box.material = material;
  return box;
}
