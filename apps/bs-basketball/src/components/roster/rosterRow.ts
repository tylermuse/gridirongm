/** What the roster list, side panel and lineup board all show about one player. */

import type { BasketballPlayer, BasketballStats } from '@bs/sport-basketball';
import type { SchemeFit } from '@/lib/coaching/coaches';
import type { InjuryStatus } from '@/components/roster/RosterCells';
import type { Mood, MoodFactor } from '@/lib/roster/mood';
import { lastSeasonLog, lineEfficiency } from '@/lib/stats/statLine';
import { releasePreview } from '@/lib/roster/release';

export interface RosterRow {
  p: BasketballPlayer;
  /** PG to C, 6th to 10th, or "Out". */
  spot: string;
  starter: boolean;
  /** Projected minutes next game: 0 when hurt, suspended or out of the rotation. */
  min: number;
  /** The slot he covers while its starter is out. */
  fillIn: string | null;
  injury: InjuryStatus | null;
  suspendedGames: number;
  /** His deal is up and the re-sign window is open. */
  pending: boolean;
  tradeRequest: string | null;
  fit: SchemeFit | null;
  mood: Mood;
  factors: MoodFactor[];
  line: SeasonLine | null;
}

export interface SeasonLine { gp: number; pts: number; reb: number; ast: number; per: number; /** Set when he has not played this season. */ from?: number }

export const fullName = (p: BasketballPlayer) => `${p.firstName} ${p.lastName}`;
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0');

/** This season per game, or the last season he played when he has no games yet. */
export function seasonLine(p: BasketballPlayer, s: BasketballStats): SeasonLine | null {
  const gp = s.gamesPlayed;
  if (gp > 0) {
    // Simplified efficiency (NBA "EFF" per game), shown as PER.
    const eff = s.points + s.totalRebounds + s.assists + s.steals + s.blocks
      - (s.fieldGoalsAttempted - s.fieldGoalsMade) - (s.freeThrowsAttempted - s.freeThrowsMade) - s.turnovers;
    return { gp, pts: s.points / gp, reb: s.totalRebounds / gp, ast: s.assists / gp, per: eff / gp };
  }
  const last = lastSeasonLog(p);
  return last ? { gp: last.gamesPlayed, pts: last.ppg, reb: last.rpg, ast: last.apg, per: lineEfficiency(last), from: last.season } : null;
}

export const lineText = (l: SeasonLine | null) => (l ? `${l.pts.toFixed(1)} / ${l.reb.toFixed(1)} / ${l.ast.toFixed(1)}` : 'No stats yet');
export const seasonTag = (season: number) => `'${String(season).slice(2)}`;

/** Rating change since last season; 0 when unknown. */
export function ratingChange(p: BasketballPlayer): number {
  const prev = p.sportData.prevRatings?.overall;
  return prev == null ? 0 : p.ratings.overall - prev;
}

/** What releasing him does: this season's saving, and the guaranteed money that stays on the cap over all seasons. */
export function releaseCost(p: BasketballPlayer, season: number): { saves: number; owed: number; years: number } {
  const r = releasePreview(p, season);
  const y = p.contract?.years.find(c => c.season === season);
  return { saves: Math.max(0, (y ? y.baseSalary + y.proratedBonus : 0) - r.waiveThisYear), owed: r.remainingGuaranteed, years: r.years };
}

export const fitText = (fit: SchemeFit) => {
  const word = fit.tier[0].toUpperCase() + fit.tier.slice(1);
  return fit.delta ? `${word}, ${signed(fit.delta)}` : word;
};
export const fitClass = (fit: SchemeFit) => (fit.tier === 'great' || fit.tier === 'good' ? 'text-green-600' : fit.tier === 'poor' ? 'text-red-600' : 'text-[var(--text-sec)]');

/** How he joined his team, with a fallback for saves from before that was tracked. */
export function acquiredLabel(p: BasketballPlayer): string {
  const sd = p.sportData;
  const when = sd.acquiredSeason ? ` (${sd.acquiredSeason})` : '';
  switch (sd.acquiredVia) {
    case 'draft': return `Draft #${sd.draftPick ?? '?'}${sd.draftYear ? ` (${sd.draftYear})` : ''}`;
    case 'free-agency': return `Free Agent${when}`;
    case 'trade': return `Trade${when}`;
    case 'expansion': return `Expansion Draft${when}`;
    case 'initial': return sd.draftPick ? `Draft #${sd.draftPick}` : 'Original';
    default: return sd.draftPick ? `Draft #${sd.draftPick}` : sd.draftRound ? 'Drafted' : '—';
  }
}

/** Short red/amber notes under a name. */
export function notes(r: RosterRow): string[] {
  return [
    ...(r.pending ? ['Re-sign him or he leaves'] : []),
    ...(r.suspendedGames > 0 ? [`Suspended, ${r.suspendedGames} ${r.suspendedGames === 1 ? 'game' : 'games'}`] : []),
    ...(r.injury ? [`${r.injury.bodyPart[0].toUpperCase()}${r.injury.bodyPart.slice(1)}, ${r.injury.daysLeft == null ? 'out for the season' : `${r.injury.daysLeft}d`}`] : []),
    ...(r.fillIn ? [`Filling in at ${r.fillIn}`] : []),
    ...(r.tradeRequest ? [r.tradeRequest] : []),
  ];
}
