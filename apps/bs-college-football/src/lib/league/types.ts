/**
 * The college league's data model (BUILD-SPEC section 6).
 *
 * Everything here is plain data: it is what the Dexie tables hold and what the
 * cloud snapshot serializes. Modules under lib/league use relative imports
 * only, so the root test suite can load them.
 */
import type { PersonalityTrait, PlayerRatings, PlayerStats, Position, SubPosition } from '@bs/sport-football/types';

export type ClassYear = 'FR' | 'SO' | 'JR' | 'SR';
export const CLASS_YEARS: readonly ClassYear[] = ['FR', 'SO', 'JR', 'SR'];

/** Satisfies SimPlayer from @bs/sport-football, so the game engines take it as is. */
export interface CollegePlayer {
  /** Short and league-local (decision 12). Never leaves this save. */
  id: string;
  firstName: string;
  lastName: string;
  position: Position;
  subPosition?: SubPosition;
  age: number;
  ratings: PlayerRatings;
  potential: number;
  /** Program id, or null once he has left. */
  teamId: string | null;
  classYear: ClassYear;
  /** Seasons of competition already used. */
  seasonsPlayed: number;
  homeState: string;
  /** Recruiting rank as a prospect. Never changes. */
  stars: 2 | 3 | 4 | 5;
  injury: { type: string; weeksLeft: number } | null;
  /** 0-100. Drives portal entry later. */
  mood: number;
  personality?: PersonalityTrait;
  discipline?: number;
  /** This season's NIL allocation, in $K. */
  nil?: number;
  jerseyNumber?: number;
  height?: string;
  weight?: number;
  awards?: { award: string; season: number }[];
  /** True for a player from the real roster file, false or absent for a generated one. */
  real?: boolean;
  /** uuid, minted the first time he is exported in a draft class (section 9). */
  exportId?: string;
}

/** A program inside a league. Identity strings are copied from the programs data file so a league survives a later rename there. */
export interface Program {
  id: string;
  school: string;
  nickname: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  conference: string;
  state: string;
  /** 0-100. Moves slowly with results. */
  prestige: number;
  /** One list of player ids per position, best first. The sim is handed the dressed two-deep cut from this (decision 13). */
  depthChart: Record<Position, string[]>;
  baseFormation: '3-4' | '4-3' | 'Nickel';
}

/** One row per program per season. Kept apart from Program so a week of games does not rewrite depth charts. */
export interface Standing {
  programId: string;
  season: number;
  wins: number;
  losses: number;
  conferenceWins: number;
  conferenceLosses: number;
  pointsFor: number;
  pointsAgainst: number;
}

/** Only non-zero stat fields are stored. */
export type PlayerSeasonStats = { playerId: string; season: number; teamId: string } & Partial<PlayerStats>;

/** One scheduled game. */
export interface Game {
  id: string;
  season: number;
  /** 1 to REGULAR_SEASON_WEEKS. */
  week: number;
  homeId: string;
  awayId: string;
  /** Counts in the conference standings. */
  conference: boolean;
  /** A rivalry game (lib/data/rivalries.json). */
  rivalry?: boolean;
  played: boolean;
  homeScore: number;
  awayScore: number;
}

export type LeaguePhase = 'preseason' | 'regular' | 'postseason' | 'offseason';

export interface LeagueMeta {
  id: string;
  name: string;
  /** Season year, e.g. 2026 means the 2026 season. */
  season: number;
  week: number;
  phase: LeaguePhase;
  /** The program the player coaches. */
  userProgramId: string;
  /** Seed the league was created from. */
  seed: number;
  /** Next value for the short-id counter. */
  nextId: number;
  /** Where the starting rosters came from. */
  rosterSource: 'real' | 'generated';
  rosterLimit: number;
  createdAt: number;
  updatedAt: number;
  /** Bumped when the stored shape changes, so old saves can be migrated. */
  schemaVersion: number;
}

/** A whole league in memory: what creation returns and what a snapshot holds. */
export interface LeagueState {
  meta: LeagueMeta;
  programs: Program[];
  standings: Standing[];
  players: CollegePlayer[];
  playerSeasonStats: PlayerSeasonStats[];
  games: Game[];
}

/**
 * A change to a league, as rows. Every engine function returns one of these:
 * the store applies it to the league in memory (patch.ts) and hands the same
 * object to saveChanges (db.ts), so memory and disk cannot drift apart.
 * Anything left out is not touched.
 */
export interface LeaguePatch {
  meta?: LeagueMeta;
  /** Rows to add or replace, matched by their key. */
  programs?: Program[];
  standings?: Standing[];
  players?: CollegePlayer[];
  playerSeasonStats?: PlayerSeasonStats[];
  games?: Game[];
  /** Ids of players to remove for good (graduated, cut). Their stat rows stay. */
  deletePlayers?: string[];
}

/**
 * 2: `redshirted` removed from players. The NCAA replaced redshirts with five
 *    seasons in five years in June 2026 (docs/college/NEXT-BUILD.md).
 * 3: leagues have a schedule (`games`). An older league is given one when loaded.
 */
export const SCHEMA_VERSION = 3;
export const DEFAULT_ROSTER_LIMIT = 85;

/** Players per position on a full 85-man roster. */
export const ROSTER_QUOTA: Record<Position, number> = {
  QB: 5, RB: 6, WR: 11, TE: 5, OL: 15, DL: 12, LB: 10, CB: 10, S: 7, K: 2, P: 2,
};

/** 12 games in 14 weeks, so every program has two open weeks. */
export const REGULAR_SEASON_WEEKS = 14;
export const GAMES_PER_PROGRAM = 12;
