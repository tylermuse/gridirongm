/** Real production counts toward a real player's rating: the build step that ranks it, and what a new league does with it. */
import { describe, expect, it } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { formRoll, unprovenShares } from '@/../apps/bs-college-football/src/lib/league/form';
import { createRng, gaussian } from '@/../apps/bs-college-football/src/lib/league/random';
import type { Position } from '@bs/sport-football/types';
import { addProduction, productionPoints } from '../../scripts/college/add-production.mjs';

const roster = rosterJson as unknown as RosterFile;
const STARTERS: Partial<Record<Position, number>> = { QB: 1, RB: 2, WR: 3, TE: 1, DL: 4, LB: 3, CB: 3, S: 2, K: 1, P: 1 };

describe('add-production', () => {
  // Names here are invented; stat rows follow CFBD's shape.
  const stat = (playerId: string, category: string, statType: string, value: number) => ({ playerId, category, statType, stat: String(value) });
  const row = (first: string, last: string, jersey: number) => [first, last, 'WR', 'JR', 72, 190, 'OH', 3, jersey];
  const input = {
    programs: [{ id: 'fxst', school: 'Fixture State' }],
    roster: { season: 2026, fields: Array(9).fill('x'), programs: { fxst: [row('Al', 'One', 1), row('Bo', 'Two', 2), row('Cy', 'Three', 3), row('Di', 'Same', 4), row('Di', 'Same', 5)] } },
    apiRoster: [['1', 'Al', 'One', 1], ['2', 'Bo', 'Two', 2], ['3', 'Cy', 'Three', 3], ['4', 'Di', 'Same', 4], ['5', 'Di', 'Same', 5]]
      .map(([id, firstName, lastName, jersey]) => ({ id, firstName, lastName, jersey, team: 'Fixture State' })),
    statsNow: [stat('1', 'receiving', 'YDS', 900), stat('2', 'receiving', 'YDS', 100), stat('5', 'receiving', 'YDS', 500)],
    statsBefore: [stat('2', 'receiving', 'YDS', 2000)],
  };

  it('ranks this season against a discounted last one, and leaves the other columns alone', () => {
    const rows = addProduction(input).roster.programs.fxst;
    expect(rows.map((r: unknown[]) => r.slice(0, 9))).toEqual(input.roster.programs.fxst);
    // Bo's big year last season still puts him first; Cy and the first Di have nothing on record.
    expect(rows[1][9]).toBeGreaterThan(rows[0][9]);
    expect(rows[0][9]).toBeGreaterThan(rows[4][9]);
    expect(rows[2]).toHaveLength(9);
    expect(rows[3]).toHaveLength(9);
  });

  it('scores each position on its own stats', () => {
    expect(productionPoints('QB', { 'passing.YDS': 3000, 'passing.TD': 20, 'passing.INT': 10 })).toBe(2950);
    expect(productionPoints('LB', { 'defensive.TOT': 80, 'defensive.SACKS': 5 })).toBe(100);
    expect(productionPoints('OL', { 'defensive.TOT': 3 })).toBe(0);
  });
});

describe('real players in a new league', () => {
  it('starts most of the country\'s top producers and cuts almost none', () => {
    const league = createLeague({ seed: 7, userProgramId: 'osu', roster });
    const players = new Map(league.players.map(p => [p.id, p]));
    const charts = new Map(league.programs.map(p => [p.id, p.depthChart]));
    const rows = Object.entries(roster.programs).flatMap(([program, list]) => list.map(r => ({ program, r })));
    let start = 0, cut = 0, n = 0;
    for (const position of Object.keys(STARTERS) as Position[]) {
      const top = rows.filter(x => x.r[2] === position && x.r[9] !== undefined).sort((a, b) => b.r[9]! - a.r[9]!).slice(0, 40);
      for (const { program, r } of top) {
        n++;
        const at = charts.get(program)![position].findIndex(id => { const p = players.get(id)!; return p.firstName === r[0] && p.lastName === r[1]; });
        if (at < 0) cut++; else if (at < STARTERS[position]!) start++;
      }
    }
    expect(n).toBe(400);
    // Without production: about 145 start and 55 are cut.
    expect(start).toBeGreaterThan(340);
    expect(cut).toBeLessThan(5);
  });

  it('rates a real star about the same in every league', () => {
    // The best receiver by production, at one of the best programs.
    const [program, best] = Object.entries(roster.programs).flatMap(([id, list]) => list.map(r => [id, r] as const)).filter(([, r]) => r[2] === 'WR' && r[9] !== undefined).sort((a, b) => b[1][9]! - a[1][9]!)[0];
    const ovrs = [1, 2, 3].map(seed => createLeague({ seed, userProgramId: 'osu', roster }).players.find(p => p.teamId === program && p.firstName === best[0] && p.lastName === best[1])!.ratings.overall);
    expect(Math.max(...ovrs) - Math.min(...ovrs)).toBeLessThanOrEqual(3);
    expect(Math.min(...ovrs)).toBeGreaterThanOrEqual(75);
  });

  it('keeps the bell curve the plain roll had', () => {
    const rng = createRng(1), shares = unprovenShares(roster.programs), rolls: number[] = [];
    expect(shares.OL).toBe(1);
    for (const list of Object.values(roster.programs)) for (const r of list) rolls.push(formRoll(gaussian(rng, 0, 1), r[9], shares[r[2] as Position]!));
    const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    expect(Math.sqrt(rolls.reduce((a, b) => a + (b - mean) ** 2, 0) / rolls.length)).toBeCloseTo(1, 1);
  });
});
