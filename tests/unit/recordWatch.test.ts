import { describe, it, expect } from 'vitest';
import {
  breakDetail, breakHeadline, chaseLine, realMark, recordBreaks, recordChases, topChases, REAL_SEASON_MARKS,
  type RecordWatchState,
} from '@/lib/engine/recordWatch';
import { detectMoments } from '@/lib/engine/moments';

const ZERO = {
  gamesPlayed: 0, passYards: 0, passTDs: 0, rushYards: 0, rushTDs: 0, receivingYards: 0, receivingTDs: 0,
  sacks: 0, tackles: 0, tacklesForLoss: 0, defensiveINTs: 0, passDeflections: 0,
};
type Stats = Partial<typeof ZERO>;

function player(id: string, teamId: string | null, stats: Stats, opts: { log?: { season: number; teamId: string; stats: Stats }[]; career?: Stats; retired?: boolean } = {}) {
  const log = (opts.log ?? []).map(l => ({ ...l, stats: { ...ZERO, ...l.stats } }));
  const career = { ...ZERO };
  for (const l of [...log.map(l => l.stats), { ...ZERO, ...stats }]) {
    for (const k of Object.keys(ZERO) as (keyof typeof ZERO)[]) career[k] += l[k];
  }
  return {
    id, firstName: id, lastName: 'Player', position: 'QB', teamId, retired: !!opts.retired,
    stats: { ...ZERO, ...stats }, careerStats: { ...career, ...(opts.career ?? {}) }, seasonLog: log,
  };
}

/** `left` unplayed regular-season games for the user's team U. */
function league(players: ReturnType<typeof player>[], left = 4, extra: Partial<RecordWatchState> = {}): RecordWatchState {
  const schedule = Array.from({ length: 17 }, (_, i) => ({
    id: `g${i}`, season: 2030, week: i + 1, homeTeamId: 'U', awayTeamId: 'X', played: i < 17 - left,
  }));
  return { season: 2030, phase: 'regular', userTeamId: 'U', players, schedule, ...extra } as never;
}

/**
 * The old franchise great: five seasons for U, the best 5,600 yards in 2020.
 * That is over the real record (5,477), so it is the league's own record, and
 * five finished seasons is enough history for a franchise record book.
 */
const LEGEND = player('Legend', null, {}, { retired: true, log: [5300, 5200, 5500, 5600, 5400].map((passYards, i) => ({ season: 2017 + i, teamId: 'U', stats: { gamesPlayed: 17, passYards } })) });
/** A journeyman whose log makes the save ten seasons deep, enough for career records. */
const DEPTH = player('Depth', 'X', {}, { log: Array.from({ length: 10 }, (_, i) => ({ season: 2005 + i, teamId: 'X', stats: { gamesPlayed: 17, passYards: 100 } })) });

const find = (state: RecordWatchState, scope: string, category = 'passYards') =>
  recordChases(state).find(c => c.scope === scope && c.category === category);

describe('recordChases', () => {
  const legend = LEGEND;

  it('never chases or announces pass deflections', () => {
    const cb = player('Corner', 'U', { gamesPlayed: 13, passDeflections: 40 });
    const before = league([cb], 4);
    expect(recordChases(before).filter(c => c.category === 'passDeflections')).toEqual([]);
    const after = league([player('Corner', 'U', { gamesPlayed: 14, passDeflections: 60 })], 3);
    expect(recordBreaks(before, after)).toEqual([]);
  });

  it("finds the league's own record within reach once it is over the real one", () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 5000 });
    const c = find(league([legend, qb]), 'league-season')!;
    expect(c.real).toBeUndefined();
    expect(c).toMatchObject({ playerId: 'Ace', current: 5000, target: 5600, holderName: 'Legend Player', needed: 601, gamesLeft: 4, status: 'in-reach' });
    expect(c.needPerGame).toBeCloseTo(601 / 4);
    expect(chaseLine(c)).toBe("601 yds to pass Player's league single-season record");
  });

  it('reports the franchise record separately only when it is a different mark', () => {
    const rival = player('Rival', 'X', {}, { log: [{ season: 2025, teamId: 'X', stats: { gamesPlayed: 17, passYards: 7500 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 5000 });
    const state = league([legend, rival, qb]);
    expect(find(state, 'league-season')).toBeUndefined(); // 7,500 is out of reach
    expect(find(state, 'franchise-season')).toMatchObject({ target: 5600, holderName: 'Legend Player' });
    expect(chaseLine(find(state, 'franchise-season')!)).toBe("601 yds to pass Player's franchise single-season record");
  });

  it('says "next game" when one typical game clears it', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 15, passYards: 5516 });
    expect(find(league([legend, qb], 2), 'league-season')).toMatchObject({ needed: 85, status: 'next-game' });
  });

  it('leaves out a chase that needs more than 1.3x his pace', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3000 }); // needs 375 a game, averages 231
    expect(find(league([legend, qb]), 'league-season')).toBeUndefined();
  });

  it('needs a few games before it trusts a pace', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 2, passYards: 900 });
    expect(recordChases(league([legend, qb], 15)).filter(c => c.scope.endsWith('season'))).toEqual([]);
  });

  it('chases the real NFL record from the first season, by the holder\'s full name and year', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 4900 });
    const c = find(league([qb]), 'league-season')!;
    expect(c).toMatchObject({ target: 5477, holderName: 'Peyton Manning', real: true, markYear: 2013, needed: 578, status: 'in-reach' });
    expect(chaseLine(c)).toBe("578 yds to pass Peyton Manning's NFL single-season record (2013)");
  });

  it('does not call last season\'s leader a record', () => {
    // 4,784 led the league last year. Passing it is not history: the record is still 5,477.
    const leader = player('Leader', 'X', { gamesPlayed: 11, passYards: 2500 }, { log: [{ season: 2029, teamId: 'X', stats: { gamesPlayed: 17, passYards: 4784 } }] });
    const mine = player('Old', 'U', { gamesPlayed: 11, passYards: 100 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4000 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 11, passYards: 3000 });
    const chases = recordChases(league([leader, mine, qb], 6)).filter(c => c.playerId === 'Ace');
    expect(chases).toEqual([]); // 2,478 short of Manning with six games left, and one season is no franchise record book
  });

  it('names a broken real record as the NFL record', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 16, passYards: 5480 });
    const c = find(league([qb], 1), 'league-season')!;
    expect(c).toMatchObject({ status: 'broken', real: true });
    expect(chaseLine(c)).toBe('New NFL single-season record: 5,480 passing yards');
    expect(breakHeadline(c)).toBe('Ace Player sets the NFL single-season record for passing yards');
    expect(breakDetail(c)).toBe("He passed Peyton Manning's 5,477 and is at 5,480 passing yards.");
  });

  it('uses the record that stood in the league\'s own year', () => {
    expect(realMark(REAL_SEASON_MARKS.passYards, 1994)).toMatchObject({ value: 5084, name: 'Dan Marino' });
    expect(realMark(REAL_SEASON_MARKS.passYards, 2013)).toMatchObject({ value: 5476, name: 'Drew Brees' });
    expect(realMark(REAL_SEASON_MARKS.passDeflections, 1994)).toBeUndefined();
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 4600 });
    expect(find(league([qb], 4, { season: 1994 }), 'league-season')).toBeUndefined(); // schedule is 2030's: no games left
    const state = league([qb]);
    const in1994 = { ...state, season: 1994, schedule: state.schedule.map(g => ({ ...g, season: 1994 })) };
    expect(find(in1994, 'league-season')).toMatchObject({ target: 5084, holderName: 'Dan Marino', markYear: 1984 });
  });

  it('has only round numbers to chase when nobody is near a record', () => {
    const leader = player('Cpu', 'X', { gamesPlayed: 13, passYards: 3000 });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 }, { career: { passYards: 9700 } });
    const chases = recordChases(league([leader, qb]));
    expect(chases.map(c => c.scope)).toEqual(['career-milestone']);
  });

  it('does not treat a season in progress as a record', () => {
    const cpu = player('Cpu', 'X', { gamesPlayed: 13, passYards: 5900 });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 5000 });
    expect(find(league([legend, cpu, qb]), 'league-season')).toMatchObject({ target: 5600 });
  });

  it('never reports a CPU player', () => {
    const cpu = player('Cpu', 'X', { gamesPlayed: 13, passYards: 5500 });
    expect(recordChases(league([legend, cpu]))).toEqual([]);
  });

  it('is empty for a spectator, outside the season, and with no user team', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 });
    expect(recordChases(league([legend, qb], 4, { isSpectator: true }))).toEqual([]);
    expect(recordChases(league([legend, qb], 4, { phase: 'draft' as never }))).toEqual([]);
    expect(recordChases(league([legend, qb], 4, { userTeamId: null as never }))).toEqual([]);
  });

  it('marks a record broken once he is past it, with no games left needed', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 16, passYards: 5700 });
    const c = find(league([legend, qb], 1), 'league-season')!;
    expect(c).toMatchObject({ status: 'broken', needed: 0 });
    expect(chaseLine(c)).toBe('New league single-season record: 5,700 passing yards');
    expect(breakHeadline(c)).toBe('Ace Player sets the league single-season record for passing yards');
    expect(breakDetail(c)).toBe("He passed Legend Player's 5,600 and is at 5,700 passing yards.");
  });

  it('tying a record does not break it', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 17, passYards: 5600 });
    expect(find(league([legend, qb], 0), 'league-season')).toBeUndefined();
  });

  it('lets a player chase his own earlier season', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 5000 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 5800 } }] });
    const c = find(league([legend, qb]), 'league-season')!;
    expect(c).toMatchObject({ target: 5800, holderName: 'Ace Player' });
    expect(chaseLine(c)).toBe('801 yds to pass his own league single-season record');
  });

  it('chases a franchise career record with only his seasons for the team', () => {
    const great = player('Great', null, {}, { retired: true, log: [{ season: 2017, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4000 } }, { season: 2018, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4000 } }, { season: 2019, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4000 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3600 }, {
      log: [
        { season: 2028, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5000 } },
        { season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 8000 } },
      ],
    });
    const c = find(league([great, qb, DEPTH]), 'franchise-career')!;
    expect(c).toMatchObject({ current: 11600, target: 12000, needed: 401, status: 'in-reach' });
    // League career: the real record (Brady's 89,214) is a long way off.
    expect(find(league([great, qb, DEPTH]), 'league-career')).toBeUndefined();
    // Without ten seasons of history the save has no career record book of its own.
    expect(find(league([great, qb]), 'franchise-career')).toBeUndefined();
  });

  it('waits for ten finished seasons before it calls anything a career record', () => {
    const other = player('Other', 'X', { gamesPlayed: 13, passYards: 3000 }, { log: [{ season: 2029, teamId: 'X', stats: { gamesPlayed: 17, passYards: 4100 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3600 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 3200 } }] });
    const scopes = recordChases(league([other, qb])).map(c => c.scope);
    expect(scopes).not.toContain('league-career');
    expect(scopes).not.toContain('franchise-career');
  });

  it('skips a career record he already held when the season started', () => {
    const great = player('Great', null, {}, { retired: true, log: [{ season: 2017, teamId: 'U', stats: { gamesPlayed: 17, passYards: 1000 } }, { season: 2018, teamId: 'U', stats: { gamesPlayed: 17, passYards: 1000 } }, { season: 2019, teamId: 'U', stats: { gamesPlayed: 17, passYards: 3000 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3600 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 6000 } }] });
    const chases = recordChases(league([great, qb, DEPTH]));
    expect(chases.filter(c => c.scope === 'franchise-career' || c.scope === 'league-career')).toEqual([]);
  });

  it('finds the next round career number and the ones crossed this season', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3600 }, { log: [{ season: 2029, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5800 } }] });
    const chase = find(league([qb]), 'career-milestone')!;
    expect(chase).toMatchObject({ current: 9400, target: 10000, needed: 600, status: 'in-reach' });
    expect(chaseLine(chase)).toBe('600 yds to 10,000 career passing yards');

    const past = player('Ace', 'U', { gamesPlayed: 15, passYards: 4300 }, { log: [{ season: 2029, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5800 } }] });
    const broken = recordChases(league([past], 2)).find(c => c.scope === 'career-milestone' && c.status === 'broken')!;
    expect(broken).toMatchObject({ target: 10000, current: 10100 });
    expect(chaseLine(broken)).toBe('Reached 10,000 career passing yards');
    expect(breakHeadline(broken)).toBe('Ace Player reaches 10,000 career passing yards');
  });

  it('passes a sack record by a half', () => {
    const old = player('Old', null, {}, { retired: true, log: [{ season: 2020, teamId: 'U', stats: { gamesPlayed: 17, sacks: 24 } }] });
    const rusher = player('Edge', 'U', { gamesPlayed: 13, sacks: 22.5 });
    expect(find(league([old, rusher]), 'league-season', 'sacks')).toMatchObject({ needed: 2, status: 'in-reach' });
    const tied = player('Edge', 'U', { gamesPlayed: 13, sacks: 23.5 });
    const c = find(league([old, tied]), 'league-season', 'sacks')!;
    expect(c.needed).toBe(1);
    expect(chaseLine(c)).toBe("1 sack to pass Player's league single-season record");
  });
});

describe('topChases', () => {
  it('keeps one chase per player and stat, closest first', () => {
    const legend = player('Legend', null, {}, { retired: true, log: [{ season: 2020, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4500, passTDs: 30 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 15, passYards: 4416, passTDs: 26 }, { log: [{ season: 2029, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5300 } }] });
    const top = topChases(recordChases(league([legend, qb], 2)), 3);
    const keys = top.map(c => `${c.playerId}|${c.category}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(top[0].status).toBe('next-game');
  });
});

describe('recordBreaks', () => {
  const legend = LEGEND;
  const at = (yards: number, games: number, left: number) => league([legend, player('Ace', 'U', { gamesPlayed: games, passYards: yards })], left);

  it('fires in the week the record falls, and only then', () => {
    const before = at(5550, 15, 2);
    const broke = at(5800, 16, 1);
    const after = at(6050, 17, 0);
    expect(recordBreaks(at(5300, 14, 3), before)).toEqual([]);
    expect(recordBreaks(before, broke).map(c => c.scope)).toEqual(['league-season']);
    expect(recordBreaks(broke, after)).toEqual([]);
  });

  it('tells one story when two marks fall together', () => {
    const rival = player('Rival', 'X', {}, { log: [{ season: 2025, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5700 } }] });
    const state = (yards: number, games: number, left: number) => league([legend, rival, player('Ace', 'U', { gamesPlayed: games, passYards: yards })], left);
    const breaks = recordBreaks(state(5550, 15, 2), state(5900, 16, 1));
    expect(breaks).toHaveLength(1);
    expect(breaks[0].scope).toBe('league-season');
  });

  it('is silent across a season change or a different team', () => {
    const before = at(5550, 15, 2);
    expect(recordBreaks({ ...before, season: 2029 }, at(5800, 16, 1))).toEqual([]);
    expect(recordBreaks({ ...before, userTeamId: 'X' }, at(5800, 16, 1))).toEqual([]);
  });
});

describe('detectMoments: record', () => {
  it('adds a big record moment when a record falls in the sim', () => {
    const legend = LEGEND;
    const base = { teams: [{ id: 'U', name: 'Us', record: { wins: 0, losses: 0, ties: 0 } }], playoffBracket: null, playoffSeeds: null, champions: [] };
    const prev = { ...league([legend, player('Ace', 'U', { gamesPlayed: 15, passYards: 5550 })], 2), ...base };
    const next = { ...league([legend, player('Ace', 'U', { gamesPlayed: 15, passYards: 5800 })], 2), ...base };
    const moments = detectMoments(prev as never, next as never).filter(m => m.kind === 'record');
    expect(moments).toHaveLength(1);
    expect(moments[0]).toMatchObject({ size: 'big', tone: 'win', playerId: 'Ace', headline: 'Ace Player sets the league single-season record for passing yards' });
    expect(detectMoments(next as never, next as never).filter(m => m.kind === 'record')).toEqual([]);
  });
});
