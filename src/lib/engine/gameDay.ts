/**
 * Game-day ratings: what a player actually brings to a game, as opposed to
 * what his card says. Two things move it today:
 *
 *  - Scheme fit. A player who suits his coordinator's scheme plays above his
 *    ratings, one who doesn't plays below them (the same +2 / -1 the player
 *    card has always shown, which until now only moved the betting line).
 *  - Morale. A happy player gets a small lift; an unhappy one drags.
 *
 * `gameDayRoster` is applied wherever a game roster is built, before any of
 * the three engines (quick sim, Watch Live, Live Coach) sees the players. It
 * returns per-game copies: saved ratings are never touched, and stats are
 * keyed by id so they still land on the real player.
 */

import type { Player, Team } from '@/types';
import { calculateSchemeFit, type SchemeFit } from './coaching';

export interface GameDayEffect {
  fit: SchemeFit;
  /** Rating points from scheme fit. */
  fitPoints: number;
  /** Rating points from morale. */
  moralePoints: number;
  /** Net points added to every rating for the game. */
  total: number;
}

/** Rating points from a player's mood (0-100). */
export function moralePoints(mood: number | undefined): number {
  const m = mood ?? 70;
  if (m >= 85) return 1;
  if (m >= 40) return 0;
  if (m >= 25) return -2;
  return -4;
}

export function fitPoints(fit: SchemeFit): number {
  return fit === 'great' ? 2 : fit === 'poor' ? -1 : 0;
}

/** What `player` gains or loses in a game for `team`. */
export function gameDayEffect(player: Player, team: Team | null | undefined): GameDayEffect {
  const fit: SchemeFit = team ? calculateSchemeFit(player, team) : 'neutral';
  const f = fitPoints(fit);
  const m = moralePoints(player.mood);
  return { fit, fitPoints: f, moralePoints: m, total: f + m };
}

const RATING_KEYS = [
  'overall', 'speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching',
  'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking',
] as const;

/** A copy of the player with every rating shifted by his game-day effect. */
export function withGameDayRatings(player: Player, team: Team | null | undefined): Player {
  const { total } = gameDayEffect(player, team);
  if (total === 0) return player;
  const ratings = { ...player.ratings };
  for (const key of RATING_KEYS) {
    ratings[key] = Math.round(Math.max(20, Math.min(99, ratings[key] + total)));
  }
  return { ...player, ratings };
}

/** A team's roster as it will actually play this game. */
export function gameDayRoster(team: Team | null | undefined, roster: Player[]): Player[] {
  return roster.map(p => withGameDayRatings(p, team));
}

/** "+2 scheme fit, -2 morale" for a player card; empty when nothing applies. */
export function gameDaySummary(effect: GameDayEffect): string {
  const parts: string[] = [];
  const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  if (effect.fitPoints) parts.push(`${signed(effect.fitPoints)} scheme fit`);
  if (effect.moralePoints) parts.push(`${signed(effect.moralePoints)} morale`);
  return parts.join(', ');
}
