import type { AbstractMesh, AnimationGroup } from "@babylonjs/core";

type VerticalBounds = { minY: number; maxY: number };

export function calibratePlayerGround(
  meshes: readonly AbstractMesh[],
  idle: AnimationGroup | undefined,
  targetHeight: number,
): { scale: number; footOffsetY: number } {
  const body = meshes.filter((mesh) => mesh.skeleton && mesh.getTotalVertices() > 0);
  if (!body.length) return { scale: 1, footOffsetY: 0 };
  const samples: VerticalBounds[] = [];
  if (idle) {
    idle.start(false);
    try {
      // Sample the ready stance instead of the opening pose, which can be airborne.
      for (const phase of [0.4, 0.5, 0.6, 0.7, 0.8]) {
        idle.goToFrame(idle.from + (idle.to - idle.from) * phase);
        samples.push(measurePose(body));
      }
    } finally {
      idle.stop();
    }
  } else {
    samples.push(measurePose(body));
  }
  const poses = samples.filter(({ minY, maxY }) => Number.isFinite(maxY) && maxY - minY > 0.01);
  if (!poses.length) return { scale: 1, footOffsetY: 0 };
  const floor = poses.map(({ minY }) => minY).sort((a, b) => a - b)[Math.floor(poses.length / 2)]!;
  const height = Math.max(...poses.map(({ maxY }) => maxY)) - floor;
  const scale = targetHeight / height;
  return { scale, footOffsetY: -floor * scale };
}

function measurePose(meshes: readonly AbstractMesh[]): VerticalBounds {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const mesh of meshes) {
    const world = mesh.computeWorldMatrix(true).m;
    mesh.skeleton?.prepare(true);
    const positions = mesh.getPositionData(true);
    if (!positions) continue;
    for (let i = 0; i < positions.length; i += 3) {
      const y = positions[i]! * world[1]! + positions[i + 1]! * world[5]!
        + positions[i + 2]! * world[9]! + world[13]!;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minY, maxY };
}
