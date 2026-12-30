import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  type AnimationGroup, FreeCamera, ImportMeshAsync, Matrix, NullEngine, Scene, Vector3,
} from "@babylonjs/core";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/index.js";
import { expect, it } from "vitest";
import { PlayerAnimator } from "./PlayerAnimator";
import { TorsoTilt } from "./playerAlignment";
import { squareClipsToNet } from "./playerFacing";
import { isBody } from "./loadPlayer";
import { calibratePlayerGround } from "./playerGround";
import { getPlayerLeg, LegSolver } from "./playerLegs";
import { isMovementClip } from "./playerLocomotion";
import { attachPlayerRacket } from "./playerRacket";
import { measureStrokeProfiles } from "./playerStroke";

for (const [gender, height, serveReach] of [
  ["female", 1.72, 2.6],
  // His serve capture bends the arm at contact, so it meets the ball lower than hers.
  ["male", 1.85, 2.44],
] as const) {
  const asset = new URL(`../../../../public/models/players/player_${gender}.glb`, import.meta.url);
  it.skipIf(!existsSync(asset))(`grounds the ${gender} avatar, mounts its racket and plants its shoes`,
    () => checkPlayerRig(asset, gender, height, serveReach));
}

async function checkPlayerRig(asset: URL, gender: "female" | "male", height: number, serveReach: number) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.activeCamera = new FreeCamera("camera", new Vector3(0, 0, -5), scene);
  try {
    const { meshes, animationGroups, transformNodes } = await ImportMeshAsync(await readFile(asset), scene, {
      pluginExtension: ".glb",
      pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE, skipMaterials: true } },
    });
    const idle = animationGroups.find((group) => group.name === "idle")!;
    const serve = animationGroups.find((group) => group.name === "serve")!;
    const backhand = animationGroups.find((group) => group.name === "backhand")!;
    const root = meshes[0]!;
    const body = meshes.filter(isBody);
    expect(body).toHaveLength(2);
    const racket = attachPlayerRacket(meshes, transformNodes)!;
    expect(racket.mesh.parent?.name).toBe("RHand");
    const { mesh, strings, handle } = racket;
    const shaft = Vector3.TransformNormal(strings.subtract(handle), mesh.computeWorldMatrix(true)).normalize();
    const index = transformNodes.find((node) => node.name === "RightFinger1")!;
    const pinky = transformNodes.find((node) => node.name === "RightFinger4")!;
    const fingerAxis = index.computeWorldMatrix(true).getTranslation()
      .subtract(pinky.computeWorldMatrix(true).getTranslation()).normalize();
    expect(Vector3.Dot(shaft, fingerAxis)).toBeGreaterThan(0.99);
    const legs = (["L", "R"] as const).map((side) => getPlayerLeg(transformNodes, side)!);
    const { scale, footOffsetY } = calibratePlayerGround(body, idle, height);
    expect(idle.isStarted).toBe(false);
    root.scaling.scaleInPlace(scale);
    squareClipsToNet(Object.fromEntries(animationGroups.map((group) => [group.name, group])), legs);
    const hipYaw = (group: AnimationGroup, phase: number) => {
      group.start(false);
      group.goToFrame(group.from + (group.to - group.from) * phase);
      const [left, right] = legs.map(({ thigh }) => thigh.computeWorldMatrix(true).getTranslation());
      group.stop();
      return Math.atan2(left!.z - right!.z, right!.x - left!.x);
    };
    // Nobody turns their back on the ball: whichever way they run, the chest stays on the net side.
    for (const group of animationGroups.filter(({ name }) => name === "idle" || isMovementClip(name))) {
      for (const phase of [0.4, 0.5, 0.6, 0.7, 0.8]) {
        const yaw = hipYaw(group, phase);
        expect(Math.abs(yaw)).toBeLessThan(group.name.startsWith("shuffle") ? 1.25 : 0.3);
        if (group.name === "shuffle_right") expect(yaw).toBeGreaterThan(0);
        if (group.name === "shuffle_left") expect(yaw).toBeLessThan(0.05);
      }
    }
    for (const group of animationGroups.filter(({ name }) => isMovementClip(name))) {
      const yaws = Array.from({ length: 20 }, (_, i) => hipYaw(group, i / 19));
      expect(Math.max(...yaws) - Math.min(...yaws)).toBeLessThan(0.3);
    }
    const strokes = measureStrokeProfiles(gender, { serve, backhand }, racket);
    const strike = strokes.serve!;
    expect(strike.strings.y + footOffsetY).toBeGreaterThan(serveReach);
    expect(strike.strings.y + footOffsetY).toBeLessThan(2.7);
    expect(serve.isStarted).toBe(false);
    root.position.y = footOffsetY;
    idle.start(false);
    idle.goToFrame(idle.from + (idle.to - idle.from) * 0.65);
    idle.pause();
    scene.render();
    const bounds = body.map((part) => {
      part.refreshBoundingInfo({ applySkeleton: true });
      return part.getBoundingInfo().boundingBox;
    });
    expect(Math.abs(Math.min(...bounds.map((box) => box.minimumWorld.y)))).toBeLessThan(0.06);
    expect(Math.max(...bounds.map((box) => box.maximumWorld.y))).toBeGreaterThan(height - 0.15);
    const handleWorld = Vector3.TransformCoordinates(handle, mesh.computeWorldMatrix(true));
    const handWorld = mesh.parent!.getWorldMatrix().getTranslation();
    expect(Vector3.Distance(handleWorld, handWorld)).toBeLessThan(0.2);

    const solvers = legs.map((leg) => new LegSolver(leg));
    const animated = legs.map(({ foot }) => foot.computeWorldMatrix(true).getTranslation());
    // The bind sole is flat, so a planted shoe must keep its toe and heel level with the court.
    const soleOf = (index: number) => {
      const inverse = Matrix.Invert(legs[index]!.bind.foot);
      const world = legs[index]!.foot.computeWorldMatrix(true);
      return [0.155, -0.03].map((along) => Vector3.TransformCoordinates(
        Vector3.TransformCoordinates(new Vector3(0, -0.087, along), inverse), world));
    };
    const stance = [-0.22, 0.22].map((x) => ({ x, z: 0.05, lift: 0, yaw: 0, pitch: 0, planted: true }));
    const place = (bodyX: number, pitch = 0) => {
      solvers.forEach((solver) => solver.restorePose());
      root.position.x = bodyX;
      root.position.y = footOffsetY - 0.12;
      solvers.forEach((solver, i) => solver.place({ ...stance[i]!, pitch }));
      return legs.map((_, i) => soleOf(i));
    };
    const planted = place(0);
    for (const [toe, heel] of planted) {
      expect(Math.abs(toe!.y)).toBeLessThan(0.004);
      expect(Math.abs(heel!.y)).toBeLessThan(0.004);
      expect(toe!.z).toBeGreaterThan(heel!.z);
    }
    for (const bodyX of [-0.15, 0.08, 0.2]) {
      place(bodyX).forEach((sole, i) => sole.forEach((point, end) => {
        expect(Vector3.Distance(point, planted[i]![end]!)).toBeLessThan(0.002);
      }));
    }
    place(0, 0.5).forEach(([toe, heel], i) => {
      expect(Vector3.Distance(toe!, planted[i]![0]!)).toBeLessThan(0.002);
      expect(heel!.y).toBeGreaterThan(0.06);
    });
    solvers.forEach((solver) => solver.restorePose());
    root.position.x = 0;
    root.position.y = footOffsetY + 0.08;
    solvers.forEach((solver, i) => solver.place(stance[i]!));
    legs.forEach((_, i) => expect(Vector3.Distance(soleOf(i)[0]!, planted[i]![0]!)).toBeLessThan(0.003));
    solvers.forEach((solver) => solver.restorePose());
    root.position.y = footOffsetY;
    legs.forEach(({ foot }, i) => {
      expect(Vector3.Distance(foot.computeWorldMatrix(true).getTranslation(), animated[i]!)).toBeLessThan(0.001);
    });
    idle.stop();

    const animator = new PlayerAnimator({ idle, serve, backhand }, strokes);
    const sample = (secondsFromContact: number, deltaReplaySeconds: number, seeked = false) => {
      animator.update({ swing: { clip: "backhand", secondsFromContact }, groundSpeedMps: 0, deltaReplaySeconds, seeked });
      scene.render();
      return Vector3.TransformCoordinates(strings, mesh.computeWorldMatrix(true))
        .subtract(root.position);
    };
    const before = sample(-0.2, 0, true);
    expect(Vector3.Distance(before, sample(-0.2, 0))).toBeLessThan(0.001);
    const contact = sample(0, 0.2);
    expect(Vector3.Distance(contact, strokes.backhand!.strings)).toBeLessThan(0.01);
    expect(Vector3.Distance(before, contact)).toBeGreaterThan(0.03);
    sample(0.2, 0.2);
    expect(Vector3.Distance(sample(0, 0, true), contact)).toBeLessThan(0.001);

    const spine = transformNodes.find((node) => node.name === "LowerSpine")!;
    const sole = transformNodes.find((node) => node.name === "LFoot")!;
    const settledFoot = sole.computeWorldMatrix(true).getTranslation();
    const impact = contact.add(root.position);
    const tilt = new TorsoTilt();
    for (const change of [-0.08, 0.08]) {
      tilt.apply(spine, impact, impact.y + change, 1);
      const adjusted = Vector3.TransformCoordinates(strings, mesh.computeWorldMatrix(true));
      expect(adjusted.y).toBeCloseTo(impact.y + change, 2);
      expect(Vector3.Distance(sole.computeWorldMatrix(true).getTranslation(), settledFoot)).toBeLessThan(0.001);
      tilt.reset();
      expect(Vector3.Distance(Vector3.TransformCoordinates(strings, mesh.computeWorldMatrix(true)), impact)).toBeLessThan(0.001);
    }
    animator.dispose();
    const directional = animationGroups.filter((group) => isMovementClip(group.name));
    if (directional.length > 0) {
      expect(directional.map((group) => group.name).sort()).toEqual([
        "recover_back", "run_forward", "shuffle_left", "shuffle_right",
      ]);
      for (const clip of directional) {
        clip.start(false);
        const sampleFeet = (frame: number) => {
          clip.goToFrame(frame);
          return legs.map(({ foot }) => foot.computeWorldMatrix(true).getTranslation());
        };
        const start = sampleFeet(clip.from);
        const interior = sampleFeet((clip.from + clip.to) / 2);
        const end = sampleFeet(clip.to);
        const travel = Math.max(...start.map((foot, i) => Vector3.Distance(foot, interior[i]!)));
        expect(travel).toBeGreaterThan(0.06);
        for (let i = 0; i < start.length; i++) expect(Vector3.Distance(start[i]!, end[i]!)).toBeLessThan(0.005);
        clip.stop();
      }
    }
  } finally {
    engine.dispose();
  }
}
