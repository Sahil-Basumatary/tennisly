import type { PlayerGender } from "@/lib/player-looks";
import type { MatchStatus, ScoreCard } from "@/types/scores";
import type { Surface } from "@/types/replay";

export type ScoreboardFilter =
  | "all"
  | "mens_singles"
  | "womens_singles"
  | "mens_doubles"
  | "womens_doubles";

export type ScoreboardGroup = {
  tournamentId: string;
  tournamentName: string;
  location: string;
  matches: ScoreCard[];
};

export type ScoreboardDay = {
  dateLabel: string;
  filters: { id: ScoreboardFilter; label: string }[];
  groups: ScoreboardGroup[];
};

export type PlayerRow = {
  id: string;
  rank: number;
  name: string;
  photoUrl?: string | null;
  country: string;
  points: number;
  href: string;
};

export type PlayersBoard = {
  tour: "atp" | "wta";
  updatedAt: string;
  rows: PlayerRow[];
  total?: number;
  page?: number;
  size?: number;
};

export type StandingRow = {
  position: number;
  player: string;
  photoUrl?: string | null;
  points: number;
};

export type FixtureRow = {
  id: string;
  status: MatchStatus;
  startLabel: string;
  round: string;
  home: string;
  away: string;
  homePhotoUrl?: string | null;
  awayPhotoUrl?: string | null;
  href: string;
};

export type TournamentBoard = {
  name: string;
  surface: string;
  location: string;
  standingsLabel?: string;
  standings: StandingRow[];
  fixtures: FixtureRow[];
};

export type PlayerProfile = {
  id: string;
  name: string;
  photoUrl?: string | null;
  country: string;
  tour: "atp" | "wta";
  rank: number | null;
  points: number | null;
  gender?: string;
  matches: ScoreCard[];
};

export type PlayerProfileResult =
  | { status: "ok"; player: PlayerProfile }
  | { status: "missing" }
  | { status: "unavailable" };

export type MatchCentrePlayer = {
  id: string;
  name: string;
  photoUrl?: string | null;
  gender?: PlayerGender;
  country: string;
  seed?: number;
};

export type MatchCentrePanel = {
  id: string;
  status: MatchStatus;
  tournament: string;
  round: string;
  court: string;
  surface: Surface;
  home: MatchCentrePlayer;
  away: MatchCentrePlayer;
  score: {
    homeSets: number[];
    awaySets: number[];
    homeGames: number;
    awayGames: number;
    homePoints: string;
    awayPoints: string;
    server: "HOME" | "AWAY";
  };
  stats: { label: string; home: string; away: string }[];
};
