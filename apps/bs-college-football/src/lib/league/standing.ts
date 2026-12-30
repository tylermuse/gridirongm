/**
 * Where a rating stands in the country.
 *
 * College ratings run lower than the pros': the best player in a league is
 * about 80, and 75 is already among the best 1%. A bare number hides that, so
 * pages show a player's standing next to it. Worked out from the league as it
 * is now and never stored.
 */
import type { CollegePlayer } from './types';

export interface Standing {
  /** "Top 3%" of everyone on a roster, by overall. 1 to 100; ties share the better place. */
  topPercent: number;
  /** Place among players at his position, 1 the best; ties share. */
  positionRank: number;
  positionCount: number;
}
export interface RatingScale {
  /** The overall the best 1% and best 10% of rostered players start at, and the overall of the middle player. */
  top1: number;
  top10: number;
  median: number;
  best: number;
  count: number;
  /** A player's standing; undefined if he is not on a roster. */
  of: (player: Pick<CollegePlayer, 'id'>) => Standing | undefined;
}

/** The whole league's scale, and each rostered player's place on it. One pass over the players. */
export function ratingScale(players: CollegePlayer[]): RatingScale {
  const rostered = players.filter(p => p.teamId);
  const sorted = [...rostered].sort((a, b) => b.ratings.overall - a.ratings.overall);
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]?.ratings.overall ?? 0;
  const standing = new Map<string, Standing>();
  // Players with the same overall share the place of the first of them.
  const better = new Map<number, number>();
  sorted.forEach((p, i) => { if (!better.has(p.ratings.overall)) better.set(p.ratings.overall, i); });
  const byPosition = new Map<string, CollegePlayer[]>();
  for (const p of sorted) { const list = byPosition.get(p.position); if (list) list.push(p); else byPosition.set(p.position, [p]); }
  for (const list of byPosition.values()) {
    let rank = 1;
    list.forEach((p, i) => {
      if (i > 0 && p.ratings.overall < list[i - 1].ratings.overall) rank = i + 1;
      const ahead = better.get(p.ratings.overall)!;
      standing.set(p.id, { topPercent: Math.min(100, Math.max(1, Math.ceil(((ahead + 1) / sorted.length) * 100))), positionRank: rank, positionCount: list.length });
    });
  }
  return { top1: at(0.01), top10: at(0.1), median: at(0.5), best: sorted[0]?.ratings.overall ?? 0, count: sorted.length, of: player => standing.get(player.id) };
}

/** "Top 1% in the country" down to the top half; nothing below that, where the position rank says more. */
export const standingLabel = (s: Standing): string | null => (s.topPercent <= 50 ? `Top ${s.topPercent}% in the country` : null);
