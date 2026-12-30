import { BALL_RADIUS_METRES } from "@/lib/court-geometry";
import { toBabylon, type InterpolatedPose } from "@/lib/replay-space";
import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  type Scene,
  type ShadowGenerator,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { BallTrail } from "./BallTrail";
import { playerLook, type PlayerGender } from "@/lib/player-looks";
import { loadPlayer, type LoadedPlayer } from "./loadPlayer";
import { strikeWeight, TorsoTilt } from "./playerAlignment";
import { LegSolver } from "./playerLegs";
import { movementDirection, strideToward } from "./playerLocomotion";
import type { FootIndex, RallyMotionPlan } from "./playerMotionPlan";
import {
  PlayerAnimator,
  SWING_FOLLOW_SECONDS,
  SWING_LEAD_SECONDS,
  type SwingPhase,
} from "./PlayerAnimator";
import { RallyPlans } from "./rallyPlans";
import type { SwingCue } from "./swingCues";
import type { ReplayFrame } from "@/types/replay";

type ActiveSwing = SwingPhase & { contact: SwingCue["contact"] };
type Athlete = {
  side: "home" | "away";
  player: LoadedPlayer;
  animator: PlayerAnimator;
  legs: LegSolver[];
  tilt: TorsoTilt;
  hips: Vector3;
  contactShadows: Mesh[];
  swing: ActiveSwing | null;
  plan: RallyMotionPlan | null;
};

/** Knees stay bent between shots; the mocap hips sit too high for planted shoes. */
const READY_CROUCH_METRES = 0.1;
const STRIDE_BOB = 0.2;
const STROKE_READ_SECONDS = 1.3;
const MAX_STRIKE_CROUCH_METRES = 0.28;
const MAX_CROUCH_METRES = 0.36;
/** Lift below which a shoe starts to take the body's weight. */
const WEIGHT_TRANSFER_METRES = 0.12;
/** Lift at which a shoe stops darkening the court beneath it. */
const CONTACT_SHADOW_FADE_METRES = 0.16;

export type ReplayActorsOptions = {
  homeGender?: PlayerGender;
  awayGender?: PlayerGender;
  homeName?: string;
  awayName?: string;
  shadows?: ShadowGenerator;
};

export class ReplayActors {
  readonly root: Mesh;
  private readonly ball: Mesh;
  private readonly ballShadow: Mesh;
  private readonly trail: BallTrail;
  private home: LoadedPlayer | null = null;
  private away: LoadedPlayer | null = null;
  private athletes: Athlete[] = [];
  private prevTime: number | null = null;
  private lastSeekRevision = -1;
  private timeSeconds = 0;
  private readonly stringsWorld = new Vector3();
  private cues: SwingCue[] = [];
  private frames: ReplayFrame[] = [];
  private plans: RallyPlans | null = null;
  private ready = false;
  private disposed = false;
  private readonly homeGender: PlayerGender;
  private readonly awayGender: PlayerGender;
  private readonly names: { home?: string; away?: string };
  private readonly shadows: ShadowGenerator | null;

  constructor(private readonly scene: Scene, options: ReplayActorsOptions = {}) {
    this.homeGender = options.homeGender ?? "male";
    this.awayGender = options.awayGender ?? "male";
    this.names = { home: options.homeName, away: options.awayName };
    this.shadows = options.shadows ?? null;
    this.root = new Mesh("replayActors", scene);

    // Felt ball reads as a matte dielectric under ACES; emissive fakes the
    // stadium-light rim that broadcast cameras always pick up on a live ball.
    const ballMat = new PBRMaterial("ballMat", scene);
    ballMat.albedoColor = new Color3(0.85, 0.88, 0.16);
    ballMat.emissiveColor = new Color3(0.16, 0.17, 0.02);
    ballMat.metallic = 0;
    ballMat.roughness = 0.85;
    this.ball = MeshBuilder.CreateSphere(
      "ball",
      { diameter: BALL_RADIUS_METRES * 2, segments: 20 },
      scene,
    );
    this.ball.material = ballMat;
    this.ball.parent = this.root;
    this.ball.isPickable = false;

    const shadowMat = new StandardMaterial("ballShadowMat", scene);
    shadowMat.diffuseTexture = createSoftShadowTexture(scene);
    shadowMat.opacityTexture = shadowMat.diffuseTexture;
    shadowMat.disableLighting = true;
    shadowMat.emissiveColor = Color3.Black();
    shadowMat.specularColor = Color3.Black();
    this.ballShadow = MeshBuilder.CreatePlane(
      "ballShadow",
      { size: BALL_RADIUS_METRES * 9 },
      scene,
    );
    this.ballShadow.rotation.x = Math.PI / 2;
    this.ballShadow.material = shadowMat;
    this.ballShadow.parent = this.root;
    this.ballShadow.isPickable = false;

    this.trail = new BallTrail(scene, this.root);

    scene.onAfterAnimationsObservable.add(this.alignPlayers);
    void this.loadAthletes(scene);
  }

  private async loadAthletes(scene: Scene): Promise<void> {
    try {
      this.home = await this.loadAthlete(scene, this.homeGender, "home");
      this.away = await this.loadAthlete(scene, this.awayGender, "away");
      if (!this.home || !this.away) return;
      this.athletes = [
        createAthlete("home", this.home, this.homeGender, this.createContactShadows("home")),
        createAthlete("away", this.away, this.awayGender, this.createContactShadows("away")),
      ];
      // Babylon holds back a scene's first animation tick while any asset is loading. The stadium takes
      // seconds, during which weighted poses pile up unprocessed and then collapse the rig in one frame.
      this.scene.resetLastAnimationTimeFrame();
      this.ready = true;
    } catch (err) {
      if (process.env.NODE_ENV === "development") {
        console.warn("[court] player models failed to load", err);
      }
    }
  }

  private async loadAthlete(scene: Scene, gender: PlayerGender, side: "home" | "away"): Promise<LoadedPlayer | null> {
    if (this.disposed) return null;
    const player = await loadPlayer(scene, gender, `${side}Player`, playerLook(this.names[side], gender, side));
    if (this.disposed) {
      for (const clip of Object.values(player.clips)) clip?.dispose();
      player.root.dispose();
      return null;
    }
    player.root.parent = this.root;
    player.root.setEnabled(false);
    for (const mesh of player.root.getChildMeshes(false)) {
      if (mesh.getTotalVertices() === 0) continue;
      this.shadows?.addShadowCaster(mesh, false);
      mesh.receiveShadows = true;
    }
    return player;
  }

  /** The sun map is too coarse to darken the last centimetre under a sole, which reads as hovering. */
  private createContactShadows(side: "home" | "away"): Mesh[] {
    return ["L", "R"].map((foot) => {
      const shadow = MeshBuilder.CreatePlane(`${side}ContactShadow${foot}`, { width: 0.2, height: 0.42 }, this.scene);
      shadow.rotation.x = Math.PI / 2;
      shadow.material = this.ballShadow.material;
      shadow.parent = this.root;
      shadow.isPickable = false;
      shadow.setEnabled(false);
      return shadow;
    });
  }

  setReplay(frames: ReplayFrame[], cues: SwingCue[]): void {
    this.frames = frames;
    this.cues = cues;
    this.plans = null;
  }

  apply(pose: InterpolatedPose, seekRevision: number): void {
    const ball = toBabylon(pose.ball);
    this.ball.position.set(ball.x, ball.y, ball.z);
    this.ballShadow.position.set(ball.x, 0.012, ball.z);
    // Contact shadows tighten and darken as the ball nears the surface.
    const height = Math.max(0, ball.y);
    this.ballShadow.scaling.setAll(0.55 + Math.min(height, 6) * 0.14);
    this.ballShadow.visibility = Math.max(0.12, 0.75 - height * 0.09);
    this.trail.update(this.ball.position);

    const [home, away] = this.athletes;
    if (!this.ready || !home || !away) return;
    this.plans ??= new RallyPlans(this.frames, this.cues, {
      home: { strokes: home.player.strokes, hips: home.hips },
      away: { strokes: away.player.strokes, hips: away.hips },
    });
    const seeked = this.prevTime === null || seekRevision !== this.lastSeekRevision ||
      pose.timeSeconds < this.prevTime;
    const deltaReplaySeconds = this.prevTime === null || seeked ? 0 : pose.timeSeconds - this.prevTime;
    this.prevTime = pose.timeSeconds;
    this.lastSeekRevision = seekRevision;
    this.timeSeconds = pose.timeSeconds;
    for (const athlete of this.athletes) {
      const { side, player, hips } = athlete;
      athlete.tilt.reset();
      for (const leg of athlete.legs) leg.restorePose();
      const plan = this.plans.get(pose.pointSequence, side) ?? null;
      athlete.plan = plan;
      if (!plan) continue;
      const heading = plan.bodyHeadingAt(pose.timeSeconds);
      const velocity = plan.velocityAt(pose.timeSeconds);
      const body = plan.bodyAt(pose.timeSeconds);
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      player.root.rotation.y = heading;
      player.root.position.set(
        body.x - (hips.x * cos + hips.z * sin), player.footOffsetY, body.z - (hips.z * cos - hips.x * sin),
      );
      athlete.swing = this.swingAt(pose.timeSeconds, pose.pointSequence, side);
      athlete.animator.update({
        swing: athlete.swing,
        groundSpeedMps: Math.hypot(velocity.x, velocity.z),
        direction: strideToward(
          movementDirection(velocity, heading), this.nextStroke(pose.timeSeconds, pose.pointSequence, side),
        ),
        deltaReplaySeconds,
        seeked,
      });
      player.root.setEnabled(true);
    }
  }

  private readonly alignPlayers = (): void => {
    if (!this.ready) return;
    for (const athlete of this.athletes) this.alignPlayer(athlete);
  };

  private alignPlayer({ player, legs, tilt, swing, plan, contactShadows }: Athlete): void {
    if (!plan || !player.root.isEnabled()) return;
    const { root } = player;
    const profile = swing && player.strokes[swing.clip];
    const weight = profile && swing ? strikeWeight(swing.secondsFromContact) : 0;
    root.position.y = player.footOffsetY - READY_CROUCH_METRES * (1 - weight);
    if (profile && swing && weight > 0) {
      // Low balls are met by bending the knees first; the torso only covers what is left.
      const excess = profile.strings.y + player.footOffsetY - swing.contact.z;
      root.position.y -= Math.max(0, Math.min(MAX_STRIKE_CROUCH_METRES, excess)) * weight;
    }
    const feet = legs.map((_, i) => plan.footAt(i as FootIndex, this.timeSeconds));
    // Hips sink as they pass over the supporting leg; held level, even perfect footwork looks like gliding.
    root.position.y -= STRIDE_BOB * Math.max(0, ...feet.map((foot) => foot.lift));
    const crouch = player.footOffsetY - root.position.y;
    // An airborne shoe can trail out of reach, so it pulls on the hips only as it nears the court.
    const drop = Math.max(0, ...legs.map((leg, i) => leg.requiredDrop(feet[i]!) * weightOn(feet[i]!.lift)));
    root.position.y -= Math.min(drop, Math.max(0, MAX_CROUCH_METRES - crouch));
    if (profile && swing && player.spine && weight > 0) {
      // Aim from the contact pose, not the live one, or the body chases the racket through its follow-through.
      Vector3.TransformCoordinatesToRef(profile.strings, root.computeWorldMatrix(true), this.stringsWorld);
      // Past contact the aim sinks with the hips. Held at ball height, an upright serve lurches to keep reaching it.
      const contactY = player.footOffsetY
        - Math.max(0, Math.min(MAX_STRIKE_CROUCH_METRES, profile.strings.y + player.footOffsetY - swing.contact.z));
      const sunk = (contactY - root.position.y) * (1 - weight ** 6);
      tilt.apply(player.spine, this.stringsWorld, swing.contact.z - sunk, weight);
      // The planned stance already meets the ball, so only the lean itself needs cancelling.
      root.position.subtractInPlace(tilt.shift);
    }
    for (const [i, leg] of legs.entries()) {
      const foot = feet[i]!;
      leg.place(foot);
      const shadow = contactShadows[i]!;
      shadow.position.set(foot.x + Math.sin(foot.yaw) * 0.07, 0.012, foot.z + Math.cos(foot.yaw) * 0.07);
      shadow.rotation.y = foot.yaw;
      shadow.visibility = 0.8 * Math.max(0, 1 - foot.lift / CONTACT_SHADOW_FADE_METRES);
      shadow.setEnabled(true);
    }
  }

  private nextStroke(timeSeconds: number, pointSequence: number, side: "home" | "away"): SwingCue["clip"] | null {
    for (const cue of this.cues) {
      if (cue.timeSeconds > timeSeconds + STROKE_READ_SECONDS) break;
      if (cue.timeSeconds > timeSeconds && cue.side === side && cue.pointSequence === pointSequence) return cue.clip;
    }
    return null;
  }

  /** Nearest cue for this side whose stroke window covers the current time. */
  private swingAt(timeSeconds: number, pointSequence: number, side: "home" | "away"): ActiveSwing | null {
    let best: ActiveSwing | null = null;
    let bestDistance = Infinity;
    for (const cue of this.cues) {
      if (cue.timeSeconds > timeSeconds + SWING_LEAD_SECONDS) break;
      if (cue.side !== side || cue.pointSequence !== pointSequence) continue;
      const offset = timeSeconds - cue.timeSeconds;
      if (offset < -SWING_LEAD_SECONDS || offset > SWING_FOLLOW_SECONDS) continue;
      const distance = Math.abs(offset);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { clip: cue.clip, secondsFromContact: offset, contact: cue.contact };
      }
    }
    return best;
  }

  dispose(): void {
    this.disposed = true;
    this.scene.onAfterAnimationsObservable.removeCallback(this.alignPlayers);
    for (const { animator } of this.athletes) animator.dispose();
    this.trail.dispose();
    this.root.dispose();
  }
}

function weightOn(lift: number): number {
  const t = Math.max(0, 1 - lift / WEIGHT_TRANSFER_METRES);
  return t * t * (3 - 2 * t);
}

function createAthlete(
  side: "home" | "away", player: LoadedPlayer, gender: PlayerGender, contactShadows: Mesh[],
): Athlete {
  const hips = player.legs[0]?.thigh.parent;
  return {
    side,
    player,
    animator: new PlayerAnimator(player.clips, player.strokes, gender),
    legs: player.legs.map((leg) => new LegSolver(leg)),
    tilt: new TorsoTilt(),
    hips: hips ? hips.computeWorldMatrix(true).getTranslation().subtract(player.root.getAbsolutePosition()) : Vector3.Zero(),
    contactShadows,
    swing: null,
    plan: null,
  };
}

/**
 * Radial falloff disc — a hard-edged disc reads as a sticker, while broadcast
 * ball shadows are soft penumbras from stadium floodlight arrays.
 */
function createSoftShadowTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const texture = new DynamicTexture("ballShadowTex", { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, "rgba(0,0,0,0.9)");
  gradient.addColorStop(0.45, "rgba(0,0,0,0.45)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  texture.hasAlpha = true;
  texture.update();
  return texture;
}
