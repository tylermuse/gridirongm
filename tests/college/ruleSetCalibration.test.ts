/**
 * Holds COLLEGE_RULES to the calibration targets in docs/college/BUILD-SPEC.md
 * section 10, on a seeded league, and holds NFL_RULES to being the default.
 *
 * To retune: change COLLEGE_RULES, run with COLLEGE_CALIBRATION_REPORT=1 to
 * print the measured table, and move a band here only with a reason.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { simulateGame } from '@bs/sport-football/sim/simulate';
import { COLLEGE_RULES, NFL_RULES, type RuleSet } from '@bs/sport-football/sim/ruleSet';
import type { GameResult } from '@bs/sport-football/types';
import { buildLeague, seed, shuffle, unseed, weekPairs, type Program } from './_league';

afterEach(() => unseed());

const play = (home: Program, away: Program, week: number, rules?: RuleSet): GameResult => simulateGame(
  { id: 'g', week, season: 2027, homeTeamId: home.id, awayTeamId: away.id, homeScore: 0, awayScore: 0, played: false, playerStats: {} },
  home.dressed, away.dressed, 0, 0, 0, false, false, undefined, home.depthChart, away.depthChart, rules,
);

interface Report {
  games: number; pointsPerTeam: number; homeMargin: number; homeWinPct: number; ties: number;
  marginPerOvrPoint: number; sixtyPlusPct: number; fiftyPlusPct: number; shutoutPct: number;
  /** favorite's win rate for games whose rating gap implies about this spread */
  favoriteWinPct: Record<'by7' | 'by14' | 'by21', number>;
  top5VsBottom20Margin: number; top5LossPctToMid20: number;
}

export function measure(rules: RuleSet, seasons = 6): Report {
  seed(20261201);
  const league = buildLeague();
  const recs: { gap: number; home: number; away: number }[] = [];
  for (let s = 0; s < seasons; s++) for (let week = 1; week <= 12; week++) for (const [h, a] of weekPairs(league, week)) {
    const g = play(h, a, week, rules);
    recs.push({ gap: h.starterOvr - a.starterOvr, home: g.homeScore, away: g.awayScore });
  }
  const n = recs.length;
  let pts = 0, hm = 0, hw = 0, ties = 0, sixty = 0, fifty = 0, shut = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const r of recs) {
    const y = r.home - r.away;
    pts += r.home + r.away; hm += y; if (y > 0) hw++; if (y === 0) ties++;
    for (const sc of [r.home, r.away]) { if (sc >= 60) sixty++; if (sc >= 50) fifty++; if (sc === 0) shut++; }
    sx += r.gap; sy += y; sxx += r.gap * r.gap; sxy += r.gap * y;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  // a favorite "by X" is a game whose rating gap, times the measured points per rating point, is within 2 points of X
  const fav = (spread: number) => {
    const g = recs.filter(r => Math.abs(Math.abs(r.gap) * slope - spread) <= 2);
    return g.filter(r => (r.gap > 0) === (r.home > r.away) && r.home !== r.away).length / g.length;
  };
  const ranked = [...league].sort((a, b) => b.starterOvr - a.starterOvr);
  const top = ranked.slice(0, 5), bottom = ranked.slice(-20), mid = ranked.slice(59, 79);
  const series = (others: Program[]) => {
    let margin = 0, losses = 0, k = 0;
    for (let rep = 0; rep < 6; rep++) for (const t of top) for (const o of shuffle(others)) {
      const home = Math.random() < 0.5;
      const g = home ? play(t, o, 5, rules) : play(o, t, 5, rules);
      const d = home ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;
      margin += d; if (d < 0) losses++; k++;
    }
    return { margin: margin / k, lossPct: losses / k };
  };
  const vsBottom = series(bottom), vsMid = series(mid);
  return {
    games: n, pointsPerTeam: pts / (2 * n), homeMargin: hm / n, homeWinPct: hw / n, ties,
    marginPerOvrPoint: slope, sixtyPlusPct: sixty / (2 * n), fiftyPlusPct: fifty / (2 * n), shutoutPct: shut / (2 * n),
    favoriteWinPct: { by7: fav(7), by14: fav(14), by21: fav(21) },
    top5VsBottom20Margin: vsBottom.margin, top5LossPctToMid20: vsMid.lossPct,
  };
}
export const round = (r: Report) => JSON.parse(JSON.stringify(r, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));

describe('RuleSet', () => {
  it('NFL_RULES is what simulateGame uses when no rules are passed', () => {
    const run = (rules?: RuleSet) => {
      seed(77);
      const league = buildLeague().slice(0, 12);
      return Array.from({ length: 60 }, (_, i) => play(league[i % 12], league[(i * 5 + 1) % 12], 1 + (i % 20), rules));
    };
    expect(run(NFL_RULES)).toEqual(run());
  });

  it('COLLEGE_RULES meets the section 10 calibration targets on a seeded league', () => {
    const r = measure(COLLEGE_RULES);
    if (process.env.COLLEGE_CALIBRATION_REPORT) console.log('COLLEGE', round(r), '\nNFL rules, same league', round(measure(NFL_RULES)));
    expect(r.ties).toBe(0);
    expect(r.pointsPerTeam).toBeGreaterThan(26);
    expect(r.pointsPerTeam).toBeLessThan(29);
    expect(r.homeMargin).toBeGreaterThan(2);
    expect(r.homeMargin).toBeLessThan(3.4);
    expect(r.favoriteWinPct.by7).toBeGreaterThan(0.65);
    expect(r.favoriteWinPct.by7).toBeLessThan(0.75);
    expect(r.favoriteWinPct.by14).toBeGreaterThan(0.80);
    expect(r.favoriteWinPct.by14).toBeLessThan(0.90);
    expect(r.favoriteWinPct.by21).toBeGreaterThan(0.90);
    // The best teams win like the best teams (step 10c).
    expect(r.top5VsBottom20Margin).toBeGreaterThan(32);
    expect(r.top5VsBottom20Margin).toBeLessThan(38);
    expect(r.top5LossPctToMid20).toBeGreaterThan(0.015);
    expect(r.top5LossPctToMid20).toBeLessThan(0.065);
  });
});
