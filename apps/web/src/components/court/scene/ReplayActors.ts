import { BALL_RADIUS_METRES } from "@/lib/court-geometry";
import { tossAt } from "@/lib/serve-toss";
import { fromBabylon, toBabylon, type BabylonVec3, type InterpolatedPose } from "@/lib/replay-space";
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
import type { FootIndex, FootSample, RallyMotionPlan } from "./playerMotionPlan";
import {
  PlayerAnimator,
  SWING_FOLLOW_SECONDS,
  swingLead,
  type SwingPhase,
} from "./PlayerAnimator";
import { ballInHand, TOSS_SECONDS } from "./playerStroke";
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
  tossSeconds: number;
};

/** Knees stay bent between shots; the mocap hips sit too high for planted shoes. */
const READY_CROUCH_METRES = 0.1;
const STRIDE_BOB = 0.2;
const STROKE_READ_SECONDS = 1.3;
const MAX_STRIKE_CROUCH_METRES = 0.28;
const MAX_CROUCH_METRES = 0.36;
/** Servers leave the court to meet a ball the standing reach cannot. */
const MAX_LEAP_METRES = 0.25;
const LEAP_TOE_POINT = 3;
const DROP_SAMPLES = 5;
const DROP_WINDOW_SECONDS = 0.15;
/** Drop the hips can skip because the heel peels up to cover it. */
const HEEL_SLACK_METRES = 0.05;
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
  private deltaSeconds = 0;
  private seeked = false;
  private readonly stringsWorld = new Vector3();
  private cues: SwingCue[] = [];
  private frames: ReplayFrame[] = [];
  private plans: RallyPlans | null = null;
  private ballPlaced = false;
  private tossing = false;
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
    this.placeBall(toBabylon(pose.ball));
    this.tossing = Boolean(this.frames[pose.frameIndex]?.leadIn);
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
    this.deltaSeconds = deltaReplaySeconds;
    this.seeked = seeked;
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
    if (this.ready) {
      for (const athlete of this.athletes) {
        this.alignPlayer(athlete);
        this.holdBall(athlete);
        athlete.player.sway.update(this.deltaSeconds, this.seeked);
        athlete.player.face.update(this.timeSeconds, athlete.swing?.secondsFromContact ?? null);
      }
    }
    // The hand settles the ball last, and the trail must not see where it was before that.
    if (this.tossing) this.trail.reset();
    else if (this.ballPlaced) this.trail.update(this.ball.position);
  };

  private placeBall({ x, y, z }: BabylonVec3): void {
    this.ballPlaced = true;
    this.ball.position.set(x, y, z);
    this.ballShadow.position.set(x, 0.012, z);
    // Contact shadows tighten and darken as the ball nears the surface.
    const height = Math.max(0, y);
    this.ballShadow.scaling.setAll(0.55 + Math.min(height, 6) * 0.14);
    this.ballShadow.visibility = Math.max(0.12, 0.75 - height * 0.09);
  }

  private holdBall({ player, swing, tossSeconds, plan }: Athlete): void {
    const { tossHand, strokes, root } = player;
    const release = strokes.serve?.release;
    if (!plan || swing?.clip !== "serve" || swing.secondsFromContact >= 0 || !tossHand || !release) return;
    const toContact = -swing.secondsFromContact;
    const held = ballInHand(tossHand);
    if (toContact >= tossSeconds) {
      this.placeBall(held);
      return;
    }
    // Measured from the clip rather than the live hand, so scrubbing into the toss lands on the same arc.
    root.computeWorldMatrix(true);
    const from = Vector3.TransformCoordinates(release, root.getWorldMatrix());
    from.y = release.y + player.footOffsetY - READY_CROUCH_METRES;
    this.placeBall(toBabylon(tossAt(fromBabylon(from), swing.contact, tossSeconds, toContact)));
  }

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
    const leap = profile && swing?.clip === "serve"
      ? Math.max(0, Math.min(MAX_LEAP_METRES, swing.contact.z - profile.strings.y - player.footOffsetY)) : 0;
    root.position.y += leap * weight;
    const feet = legs.map((_, i) => plan.footAt(i as FootIndex, this.timeSeconds));
    // Hips sink as they pass over the supporting leg; held level, even perfect footwork looks like gliding.
    root.position.y -= STRIDE_BOB * Math.max(0, ...feet.map((foot) => foot.lift));
    const crouch = player.footOffsetY - root.position.y;
    // An airborne shoe can trail out of reach, so it pulls on the hips only as it nears the court.
    const drop = this.easedDrop(legs, plan, feet);
    // Once the legs are straight the shoes have to leave the court for the hips to keep rising.
    const airborne = leap > 0 ? Math.min(drop, MAX_LEAP_METRES * weight) : 0;
    root.position.y -= Math.min(drop - airborne, Math.max(0, MAX_CROUCH_METRES - crouch));
    if (profile && swing && player.spine && weight > 0) {
      // Aim from the contact pose, not the live one, or the body chases the racket through its follow-through.
      Vector3.TransformCoordinatesToRef(profile.strings, root.computeWorldMatrix(true), this.stringsWorld);
      // Past contact the aim sinks with the hips. Held at ball height, an upright serve lurches to keep reaching it.
      const contactY = player.footOffsetY + leap
        - Math.max(0, Math.min(MAX_STRIKE_CROUCH_METRES, profile.strings.y + player.footOffsetY - swing.contact.z));
      const sunk = (contactY - root.position.y) * (1 - weight ** 6);
      tilt.apply(player.spine, this.stringsWorld, swing.contact.z - sunk, weight);
      // The planned stance already meets the ball, so only the lean itself needs cancelling.
      root.position.subtractInPlace(tilt.shift);
    }
    for (const [i, leg] of legs.entries()) {
      const ground = feet[i]!;
      const foot = airborne > 0
        ? { ...ground, lift: ground.lift + airborne, pitch: ground.pitch + airborne * LEAP_TOE_POINT } : ground;
      leg.place(foot);
      const shadow = contactShadows[i]!;
      shadow.position.set(foot.x + Math.sin(foot.yaw) * 0.07, 0.012, foot.z + Math.cos(foot.yaw) * 0.07);
      shadow.rotation.y = foot.yaw;
      shadow.visibility = 0.8 * Math.max(0, 1 - foot.lift / CONTACT_SHADOW_FADE_METRES);
      shadow.setEnabled(true);
    }
  }

  /** Averages the drop over the strides around now, because a hip that reacts only on landing jolts. */
  private easedDrop(legs: readonly LegSolver[], plan: RallyMotionPlan, feet: readonly FootSample[]): number {
    const needed = (samples: readonly FootSample[]) =>
      Math.max(0, ...legs.map((leg, i) => leg.requiredDrop(samples[i]!) * weightOn(samples[i]!.lift)));
    const body = plan.bodyAt(this.timeSeconds);
    let sum = 0;
    let total = 0;
    for (let i = -DROP_SAMPLES; i <= DROP_SAMPLES; i++) {
      const time = this.timeSeconds + i / DROP_SAMPLES * DROP_WINDOW_SECONDS;
      const weight = 1 + Math.cos(Math.PI * i / (DROP_SAMPLES + 1));
      const there = plan.bodyAt(time);
      sum += weight * needed(legs.map((_, foot) => {
        const sample = plan.footAt(foot as FootIndex, time);
        return { ...sample, x: sample.x - there.x + body.x, z: sample.z - there.z + body.z };
      }));
      total += weight;
    }
    return Math.max(sum / total, needed(feet) - HEEL_SLACK_METRES);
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
      if (cue.timeSeconds > timeSeconds + swingLead("serve")) break;
      if (cue.side !== side || cue.pointSequence !== pointSequence) continue;
      const offset = timeSeconds - cue.timeSeconds;
      if (offset < -swingLead(cue.clip) || offset > SWING_FOLLOW_SECONDS) continue;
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
    tossSeconds: TOSS_SECONDS[gender],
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
