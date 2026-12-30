import type { PointSummary } from "@/types/replay";

export type TapeScore = {
  homeSets: number[];
  awaySets: number[];
  homeGames: number;
  awayGames: number;
  homePoints: string;
  awayPoints: string;
  server: "HOME" | "AWAY";
};

/** The feed groups games by player, not by set: [[7, 2, 3], [6, 6, 6]] is 7-6 2-6 3-6. */
export function gamesFor(games: unknown, side: "HOME" | "AWAY"): number[] {
  if (!Array.isArray(games)) return [];
  const line: unknown = games[side === "HOME" ? 0 : 1];
  if (!Array.isArray(line)) return [];
  return line.map(Number).filter(Number.isFinite);
}

function pointLabel(score: Record<string, unknown>, side: "HOME" | "AWAY"): string | null {
  const game = (score.game ?? {}) as Record<string, unknown>;
  const fromGame = game[side];
  if (typeof fromGame === "string" && fromGame.length > 0) return fromGame;
  const points = score.points;
  if (!Array.isArray(points) || points.length < 2) return null;
  const raw = points[side === "HOME" ? 0 : 1];
  if (typeof raw === "string" && raw.length > 0) return raw;
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  return null;
}

function serverFromSnapshot(
  snap: Record<string, unknown>,
  fallback: "HOME" | "AWAY",
  homePlayerId?: string,
  awayPlayerId?: string,
): "HOME" | "AWAY" {
  const serverId = String(snap.serverId ?? "");
  if (awayPlayerId && serverId === awayPlayerId) return "AWAY";
  if (homePlayerId && serverId === homePlayerId) return "HOME";
  if (snap.server === 2 || snap.server === "AWAY") return "AWAY";
  if (snap.server === 1 || snap.server === "HOME") return "HOME";
  return fallback;
}

/** Point ledger snapshot → score bug. Missing fields keep the last trusted board. */
export function scoreFromSnapshot(
  snap: Record<string, unknown> | null | undefined,
  fallback: TapeScore,
  homePlayerId?: string,
  awayPlayerId?: string,
): TapeScore {
  if (!snap || typeof snap !== "object") return fallback;
  const homeLine = gamesFor(snap.games, "HOME");
  const awayLine = gamesFor(snap.games, "AWAY");
  const homePoints = pointLabel(snap, "HOME");
  const awayPoints = pointLabel(snap, "AWAY");
  if (homeLine.length === 0 && awayLine.length === 0 && homePoints === null && awayPoints === null) {
    return { ...fallback, server: serverFromSnapshot(snap, fallback.server, homePlayerId, awayPlayerId) };
  }
  const hasGames = homeLine.length > 0 || awayLine.length > 0;
  return {
    homeSets: hasGames ? homeLine.slice(0, -1) : fallback.homeSets,
    awaySets: hasGames ? awayLine.slice(0, -1) : fallback.awaySets,
    homeGames: hasGames ? (homeLine[homeLine.length - 1] ?? 0) : fallback.homeGames,
    awayGames: hasGames ? (awayLine[awayLine.length - 1] ?? 0) : fallback.awayGames,
    homePoints: homePoints ?? fallback.homePoints,
    awayPoints: awayPoints ?? fallback.awayPoints,
    server: serverFromSnapshot(snap, fallback.server, homePlayerId, awayPlayerId),
  };
}

/** Ledger snapshots are taken after a point, so the board holds the previous one until play ends. */
export function scoreDuringTape(
  points: PointSummary[],
  completedCount: number,
  fallback: TapeScore,
  homePlayerId?: string,
  awayPlayerId?: string,
): TapeScore {
  const current = points[completedCount];
  const previous = points[completedCount - 1];
  const opening = !previous && current?.sequence === 1;
  const board = opening
    ? { homeSets: [], awaySets: [], homeGames: 0, awayGames: 0, homePoints: "0", awayPoints: "0", server: fallback.server }
    : scoreFromSnapshot((previous ?? current)?.scoreSnapshot, fallback, homePlayerId, awayPlayerId);
  if (current && homePlayerId && current.serverId === homePlayerId) return { ...board, server: "HOME" };
  if (current && awayPlayerId && current.serverId === awayPlayerId) return { ...board, server: "AWAY" };
  return board;
}
