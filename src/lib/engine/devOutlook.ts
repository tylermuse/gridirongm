import type { Player } from '@/types';
import { developPlayers } from './development';

/**
 * Rating outlook for the free-agent Scout report.
 *
 * Runs the real offseason development roll (`developPlayers`) many times on a
 * copy of the player and reports the spread, so the projection is exactly as
 * good as the engine's own odds: age curve, position, potential, boom/bust
 * profile, league progression settings and the signing team's position coach.
 */

export interface DevOutlook {
  /** 10th / 90th percentile OVR change after one offseason. */
  low: number;
  high: number;
  /** Typical (median) OVR after one and three offseasons. */
  nextOvr: number;
  threeYearOvr: number;
  trend: 'rising' | 'steady' | 'declining' | 'cliff';
  /** Chance (0–1) he retires within three offseasons. */
  retireRisk: number;
}

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[idx];
}

export function projectDevelopment(
  player: Player,
  opts: { progressionMult?: number; regressionMult?: number; coachMult?: number; runs?: number } = {},
): DevOutlook {
  const runs = opts.runs ?? 300;
  const progressionMult = opts.progressionMult ?? 1;
  const regressionMult = opts.regressionMult ?? 1;
  const coach = new Map<string, number>([[player.id, opts.coachMult ?? 1]]);
  const startOvr = player.ratings.overall;

  const year1: number[] = [];
  const year3: number[] = [];
  let retired = 0;

  for (let i = 0; i < runs; i++) {
    // teamId must be non-null: the engine only rolls retirement for rostered
    // players, and the question is what happens if you sign him.
    let p: Player = { ...player, teamId: player.teamId ?? '__outlook', ratingHistory: [] };
    let didRetire = false;
    for (let year = 1; year <= 3; year++) {
      p = developPlayers(
        [{ ...p, age: p.age + 1, experience: p.experience + 1 }],
        0, progressionMult, regressionMult, coach,
      )[0];
      if (p.retired) { didRetire = true; break; }
      if (year === 1) year1.push(p.ratings.overall - startOvr);
    }
    if (didRetire) retired++;
    else year3.push(p.ratings.overall);
  }

  year1.sort((a, b) => a - b);
  year3.sort((a, b) => a - b);
  const median1 = year1.length ? percentile(year1, 0.5) : 0;
  const mean1 = year1.length ? year1.reduce((s, v) => s + v, 0) / year1.length : 0;
  const threeYearOvr = year3.length ? percentile(year3, 0.5) : startOvr + median1;
  const drop3 = threeYearOvr - startOvr;

  const trend: DevOutlook['trend'] =
    mean1 >= 1.5 ? 'rising'
    : mean1 <= -3 || drop3 <= -8 ? 'cliff'
    : mean1 <= -1 || drop3 <= -3 ? 'declining'
    : 'steady';

  return {
    low: percentile(year1, 0.1),
    high: percentile(year1, 0.9),
    nextOvr: startOvr + median1,
    threeYearOvr,
    trend,
    retireRisk: retired / runs,
  };
}
