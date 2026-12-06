import { describe, expect, it } from 'vitest';
import snapshot from '@/lib/data/predictions/nfl-latest.json';
import {
  decodePicks,
  encodePicks,
  gameKey,
  recordWithPicks,
  runPlayoffMachine,
  type MachineGame,
  type MachineTeam,
  type Picks,
} from '@/lib/predictions/playoffMachine';

const teams: MachineTeam[] = snapshot.teams.map((t) => ({
  abbrev: t.abbrev, city: t.city, name: t.name, conference: t.conference, division: t.division, rating: t.rating,
}));
const games = snapshot.games as MachineGame[];
const remaining = games.filter((g) => !g.done);

describe('playoff machine', () => {
  it('with no picks, matches the published /predictions odds closely', () => {
    const res = runPlayoffMachine(teams, games, {}, 6000);
    const byAbbrev = new Map(res.teams.map((t) => [t.abbrev, t]));
    let worst = 0;
    for (const t of snapshot.teams) {
      const r = byAbbrev.get(t.abbrev)!;
      worst = Math.max(worst, Math.abs(r.playoffs - t.playoffs));
      expect(Math.abs(r.projectedWins - t.projectedWins)).toBeLessThan(0.3);
    }
    // Different seed + playoff ratings (see module doc), so allow sampling noise.
    expect(worst).toBeLessThan(4);
  });

  it('each conference fills exactly 7 seeds per sim', () => {
    const res = runPlayoffMachine(teams, games, {}, 500);
    for (const c of ['AFC', 'NFC']) {
      const sum = res.teams
        .filter((t) => teams.find((x) => x.abbrev === t.abbrev)!.conference === c)
        .reduce((s, t) => s + t.playoffs, 0);
      expect(sum).toBeCloseTo(700, 0);
    }
  });

  it('picking every remaining game for a bubble team raises its odds; losing them all lowers them', () => {
    const base = runPlayoffMachine(teams, games, {}, 2000);
    const bubble = [...base.teams].sort((a, b) => Math.abs(a.playoffs - 50) - Math.abs(b.playoffs - 50))[0];
    const winAll: Picks = {};
    const loseAll: Picks = {};
    for (const g of remaining) {
      if (g.home !== bubble.abbrev && g.away !== bubble.abbrev) continue;
      winAll[gameKey(g)] = bubble.abbrev;
      loseAll[gameKey(g)] = g.home === bubble.abbrev ? g.away : g.home;
    }
    const up = runPlayoffMachine(teams, games, winAll, 2000).teams.find((t) => t.abbrev === bubble.abbrev)!;
    const down = runPlayoffMachine(teams, games, loseAll, 2000).teams.find((t) => t.abbrev === bubble.abbrev)!;
    expect(up.playoffs).toBeGreaterThan(bubble.playoffs + 15);
    expect(down.playoffs).toBeLessThan(bubble.playoffs - 15);
    const rec = recordWithPicks(bubble.abbrev, games, winAll);
    expect(rec.picked).toBeGreaterThan(0);
    expect(up.projectedWins).toBeCloseTo(rec.w + rec.t * 0, 5);
  });

  it('round-trips picks through a share link and ignores junk tokens', () => {
    const picks: Picks = {};
    remaining.slice(0, 12).forEach((g, i) => { picks[gameKey(g)] = i % 2 ? g.home : g.away; });
    const encoded = encodePicks(games, picks);
    expect(decodePicks(games, encoded)).toEqual(picks);
    expect(decodePicks(games, `${encoded}.99XXX.garbage.1KC`)).toEqual(picks);
  });
});

describe('projectSeason (bracket view)', () => {
  it('gives every team 17 games, 7 seeds per conference with 4 division winners on top', async () => {
    const { projectSeason } = await import('@/lib/predictions/playoffMachine');
    const p = projectSeason(teams, games, {});
    for (const t of p.teams.values()) expect(t.w + t.l + t.t).toBe(17);
    for (const c of ['AFC', 'NFC']) {
      expect(p.seeds[c]).toHaveLength(7);
      expect(p.rest[c]).toHaveLength(9);
      expect(p.seeds[c].slice(0, 4).every((a) => p.teams.get(a)!.divRank === 1)).toBe(true);
      expect(p.seeds[c].slice(4).every((a) => p.teams.get(a)!.divRank !== 1)).toBe(true);
    }
  });

  it('a pick flips the projected result of that game', async () => {
    const { projectSeason } = await import('@/lib/predictions/playoffMachine');
    const g = remaining[0];
    const fav = (g.homeWinProb ?? 0.5) >= 0.5 ? g.home : g.away;
    const dog = fav === g.home ? g.away : g.home;
    const base = projectSeason(teams, games, {});
    const flipped = projectSeason(teams, games, { [gameKey(g)]: dog });
    expect(flipped.teams.get(dog)!.w).toBe(base.teams.get(dog)!.w + 1);
    expect(flipped.teams.get(fav)!.l).toBe(base.teams.get(fav)!.l + 1);
  });
});

describe('ties and tiebreakers', () => {
  const mk = (abbrev: string, division: string, rating = 0): MachineTeam => ({
    abbrev, city: abbrev, name: abbrev, conference: division.slice(0, 3), division, rating,
  });
  const played = (week: number, away: string, home: string, awayPts: number, homePts: number): MachineGame => ({
    week, date: '2026-09-13T17:00Z', home, away, neutral: false, done: true, homePts, awayPts, homeWinProb: null,
  });

  it('a picked tie adds to both teams\' tie column and survives a share link', async () => {
    const { TIE, projectSeason, encodeScenario, decodeScenario } = await import('@/lib/predictions/playoffMachine');
    const g = remaining[0];
    const picks: Picks = { ...{}, [gameKey(g)]: TIE };
    const base = projectSeason(teams, games, {});
    const p = projectSeason(teams, games, picks);
    expect(p.teams.get(g.home)!.t).toBe(base.teams.get(g.home)!.t + 1);
    expect(p.teams.get(g.away)!.t).toBe(base.teams.get(g.away)!.t + 1);
    for (const t of p.teams.values()) expect(t.w + t.l + t.t).toBe(17);
    expect(recordWithPicks(g.home, games, picks).t).toBe(recordWithPicks(g.home, games, {}).t + 1);

    for (const base of ['favorites', 'none'] as const) {
      const start: Picks = base === 'favorites' ? { ...(await import('@/lib/predictions/playoffMachine')).favoritePicks(games), ...picks } : picks;
      const enc = encodeScenario(games, start, base);
      expect(enc.t).toBe(`${g.week}${g.home}`);
      expect(decodeScenario(games, enc.p, enc.u, enc.t)).toEqual(start);
    }

    // The sim counts it as half a win for each side.
    const sim = runPlayoffMachine(teams, games, { ...picks }, 200);
    expect(sim.teams.every((t) => Number.isFinite(t.playoffs))).toBe(true);
  });

  it('breaks a two-team division tie on head-to-head and records why', async () => {
    const { projectSeason } = await import('@/lib/predictions/playoffMachine');
    // A and B both finish 2-1; A beat B. B has the better rating, which must not matter.
    const ts = [mk('AAA', 'AFC East', -5), mk('BBB', 'AFC East', 9), mk('CCC', 'AFC East'), mk('DDD', 'AFC East')];
    const gs = [
      played(1, 'AAA', 'BBB', 20, 10), played(2, 'AAA', 'CCC', 20, 10), played(3, 'DDD', 'AAA', 20, 10),
      played(2, 'BBB', 'DDD', 20, 10), played(3, 'BBB', 'CCC', 20, 10), played(1, 'CCC', 'DDD', 20, 10),
    ];
    const p = projectSeason(ts, gs, {});
    expect(p.divisions['AFC East'][0]).toBe('AAA');
    expect(p.ties.find((t) => t.kind === 'division' && t.winner === 'AAA')).toMatchObject({ losers: ['BBB'], step: 'h2h' });
  });

  it('falls through to conference record when wild-card clubs never met', async () => {
    const { projectSeason } = await import('@/lib/predictions/playoffMachine');
    // Two divisions. XXX and YYY (different divisions, never met) both go 2-1;
    // XXX's wins are in conference, one of YYY's is against the NFC.
    const ts = [
      mk('TOP', 'AFC East'), mk('XXX', 'AFC East'), mk('LOW', 'AFC East'),
      mk('WIN', 'AFC West'), mk('YYY', 'AFC West'), mk('BAD', 'AFC West'),
      mk('NFC', 'NFC East'),
    ];
    const gs = [
      played(1, 'XXX', 'LOW', 20, 10), played(2, 'XXX', 'BAD', 20, 10), played(3, 'XXX', 'TOP', 10, 20),
      played(1, 'YYY', 'BAD', 20, 10), played(2, 'YYY', 'NFC', 20, 10), played(3, 'YYY', 'WIN', 10, 20),
      played(4, 'TOP', 'LOW', 20, 10), played(4, 'WIN', 'BAD', 20, 10),
    ];
    const p = projectSeason(ts, gs, {});
    const note = p.ties.find((t) => t.kind === 'seed' && t.winner === 'XXX');
    expect(note).toMatchObject({ losers: ['YYY'], step: 'conference' });
    expect(p.teams.get('XXX')!.confRank).toBeLessThan(p.teams.get('YYY')!.confRank);
  });
});

