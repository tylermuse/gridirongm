/**
 * What a game produces and how teams line up to play it: the result of a game,
 * its scoring plays and betting line, scheme names and QB tiers.
 *
 * Moved here unchanged from src/types/index.ts (which re-exports this folder)
 * because the sim modules in ../sim read and return them.
 */
import type { PlayerStats } from './football';

export type QBTier = 'Elite' | 'Franchise' | 'Bridge' | 'Game Manager' | 'Backup' | 'Camp Arm';

export type OffensiveScheme = 'spread' | 'west_coast' | 'power_run' | 'air_raid' | 'rpo';
export type DefensiveScheme = 'cover_3' | 'man_press' | 'tampa_2' | 'blitz_34' | 'zone_blitz';

export interface ScoringPlay {
  /** Which quarter (1-4, 5 for OT) */
  quarter: number;
  /** Time remaining in the quarter (e.g. "12:34") */
  timeLeft?: string;
  /** Team that scored */
  teamId: string;
  /** Points scored on this play */
  points: number;
  /** Description of the scoring play */
  description: string;
  /** Running score after this play: [away, home] */
  score: [number, number];
}

export interface BettingLine {
  spread: number;        // negative = home favored
  overUnder: number;
  homeML: number;        // e.g. -175
  awayML: number;        // e.g. +155
}

export interface GameResult {
  id: string;
  week: number;
  season: number;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  played: boolean;
  playerStats: Record<string, Partial<PlayerStats>>;
  /** Scoring play log for box score display */
  scoringPlays?: ScoringPlay[];
  bettingLine?: BettingLine;
  /** ATS result after game played */
  spreadCover?: 'home' | 'away' | 'push';
  /** Whether total went over the O/U */
  overHit?: boolean;
}
