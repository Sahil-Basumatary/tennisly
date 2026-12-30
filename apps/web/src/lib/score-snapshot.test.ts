import { describe, expect, it } from "vitest";
import { gamesFor, scoreDuringTape, scoreFromSnapshot, type TapeScore } from "@/lib/score-snapshot";
import type { PointSummary } from "@/types/replay";

const fallback: TapeScore = {
  homeSets: [6],
  awaySets: [4],
  homeGames: 3,
  awayGames: 2,
  homePoints: "30",
  awayPoints: "15",
  server: "HOME",
};

describe("scoreFromSnapshot", () => {
  it("parses games, points, and serverId from the live ledger shape", () => {
    const parsed = scoreFromSnapshot(
      {
        games: [
          [6, 2],
          [4, 1],
        ],
        points: ["40", "AD"],
        serverId: "away-id",
      },
      fallback,
      "home-id",
      "away-id",
    );
    expect(parsed.homeSets).toEqual([6]);
    expect(parsed.awaySets).toEqual([4]);
    expect(parsed.homeGames).toBe(2);
    expect(parsed.awayGames).toBe(1);
    expect(parsed.homePoints).toBe("40");
    expect(parsed.awayPoints).toBe("AD");
    expect(parsed.server).toBe("AWAY");
  });

  it("keeps the last trusted board when the snapshot is junk", () => {
    expect(scoreFromSnapshot(undefined, fallback)).toEqual(fallback);
    expect(scoreFromSnapshot({ games: "nope" }, fallback)).toEqual(fallback);
    expect(scoreFromSnapshot(null, fallback)).toEqual(fallback);
  });
});

describe("gamesFor", () => {
  it("reads a three-set result player by player", () => {
    const games = [
      [7, 2, 3],
      [6, 6, 6],
    ];
    expect(gamesFor(games, "HOME")).toEqual([7, 2, 3]);
    expect(gamesFor(games, "AWAY")).toEqual([6, 6, 6]);
  });

  it("reads an unfinished first set", () => {
    expect(gamesFor([[0], [1]], "AWAY")).toEqual([1]);
    expect(gamesFor("nope", "AWAY")).toEqual([]);
  });
});

describe("scoreDuringTape", () => {
  const point = (sequence: number, serverId: string, points: string[]) =>
    ({ sequence, serverId, scoreSnapshot: { games: [[0], [0]], points } }) as unknown as PointSummary;
  const tape = [point(1, "home-id", ["0", "15"]), point(2, "home-id", ["15", "15"])];

  it("does not give away the point being played", () => {
    const board = scoreDuringTape(tape, 0, fallback, "home-id", "away-id");
    expect([board.homePoints, board.awayPoints]).toEqual(["0", "0"]);
    expect(board.homeSets).toEqual([]);
  });

  it("shows the result of the last finished point", () => {
    const during = scoreDuringTape(tape, 1, fallback, "home-id", "away-id");
    expect([during.homePoints, during.awayPoints]).toEqual(["0", "15"]);
    const after = scoreDuringTape(tape, 2, fallback, "home-id", "away-id");
    expect([after.homePoints, after.awayPoints]).toEqual(["15", "15"]);
  });
});
