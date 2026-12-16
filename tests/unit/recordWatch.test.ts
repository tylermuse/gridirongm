import { describe, it, expect } from 'vitest';
import {
  breakDetail, breakHeadline, chaseLine, isMomentWorthy, momentBreaks, recordBreaks, recordChases, topChases,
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

const find = (state: RecordWatchState, scope: string, category = 'passYards') =>
  recordChases(state).find(c => c.scope === scope && c.category === category);

describe('recordChases', () => {
  // The old franchise great: 4,500 yards in 2020 for U.
  const legend = player('Legend', null, {}, { retired: true, log: [{ season: 2019, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4400 } }, { season: 2020, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4500 } }, { season: 2021, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4300 } }] });

  it('finds a franchise single-season record within reach', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 });
    const c = find(league([legend, qb]), 'league-season')!;
    expect(c).toMatchObject({ playerId: 'Ace', current: 3900, target: 4500, holderName: 'Legend Player', needed: 601, gamesLeft: 4, status: 'in-reach' });
    expect(c.needPerGame).toBeCloseTo(601 / 4);
    expect(chaseLine(c)).toBe("601 yds to pass Player's league single-season record");
  });

  it('reports the franchise record separately only when it is a different mark', () => {
    const rival = player('Rival', 'X', {}, { log: [{ season: 2025, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5800 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 });
    const state = league([legend, rival, qb]);
    expect(find(state, 'league-season')).toBeUndefined(); // 5,800 is out of reach
    expect(find(state, 'franchise-season')).toMatchObject({ target: 4500, holderName: 'Legend Player' });
    expect(chaseLine(find(state, 'franchise-season')!)).toBe("601 yds to pass Player's franchise single-season record");
  });

  it('says "next game" when one typical game clears it', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 15, passYards: 4416 });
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

  it('has no records to chase in a league with no finished season, only round numbers', () => {
    const leader = player('Cpu', 'X', { gamesPlayed: 13, passYards: 3000 });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 }, { career: { passYards: 9700 } });
    const chases = recordChases(league([leader, qb]));
    expect(chases.map(c => c.scope)).toEqual(['career-milestone']);
  });

  it('does not treat a season in progress as a record', () => {
    const cpu = player('Cpu', 'X', { gamesPlayed: 13, passYards: 4000 });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 });
    expect(find(league([legend, cpu, qb]), 'league-season')).toMatchObject({ target: 4500 });
  });

  it('never reports a CPU player', () => {
    const cpu = player('Cpu', 'X', { gamesPlayed: 13, passYards: 4400 });
    expect(recordChases(league([legend, cpu]))).toEqual([]);
  });

  it('is empty for a spectator, outside the season, and with no user team', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 });
    expect(recordChases(league([legend, qb], 4, { isSpectator: true }))).toEqual([]);
    expect(recordChases(league([legend, qb], 4, { phase: 'draft' as never }))).toEqual([]);
    expect(recordChases(league([legend, qb], 4, { userTeamId: null as never }))).toEqual([]);
  });

  it('marks a record broken once he is past it, with no games left needed', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 16, passYards: 4600 });
    const c = find(league([legend, qb], 1), 'league-season')!;
    expect(c).toMatchObject({ status: 'broken', needed: 0 });
    expect(chaseLine(c)).toBe('New league single-season record: 4,600 passing yards');
    expect(breakHeadline(c)).toBe('Ace Player sets the league single-season record for passing yards');
    expect(breakDetail(c)).toBe("He passed Legend Player's 4,500 and is at 4,600 passing yards.");
  });

  it('tying a record does not break it', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 17, passYards: 4500 });
    expect(find(league([legend, qb], 0), 'league-season')).toBeUndefined();
  });

  it('lets a player chase his own earlier season', () => {
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3900 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4700 } }] });
    const c = find(league([legend, qb]), 'league-season')!;
    expect(c).toMatchObject({ target: 4700, holderName: 'Ace Player' });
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
    const c = find(league([great, qb]), 'franchise-career')!;
    expect(c).toMatchObject({ current: 11600, target: 12000, needed: 401, status: 'in-reach' });
    // League career: he was already past everyone when the season started, so it is not this season's story.
    expect(find(league([great, qb]), 'league-career')).toBeUndefined();
  });

  it('waits for three finished seasons before it calls anything a career record', () => {
    const other = player('Other', 'X', { gamesPlayed: 13, passYards: 3000 }, { log: [{ season: 2029, teamId: 'X', stats: { gamesPlayed: 17, passYards: 4100 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3600 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 3200 } }] });
    const scopes = recordChases(league([other, qb])).map(c => c.scope);
    expect(scopes).not.toContain('league-career');
    expect(scopes).not.toContain('franchise-career');
  });

  it('skips a career record he already held when the season started', () => {
    const great = player('Great', null, {}, { retired: true, log: [{ season: 2017, teamId: 'U', stats: { gamesPlayed: 17, passYards: 1000 } }, { season: 2018, teamId: 'U', stats: { gamesPlayed: 17, passYards: 1000 } }, { season: 2019, teamId: 'U', stats: { gamesPlayed: 17, passYards: 3000 } }] });
    const qb = player('Ace', 'U', { gamesPlayed: 13, passYards: 3600 }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 6000 } }] });
    const chases = recordChases(league([great, qb]));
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
    const old = player('Old', null, {}, { retired: true, log: [{ season: 2020, teamId: 'U', stats: { gamesPlayed: 17, sacks: 15 } }] });
    const rusher = player('Edge', 'U', { gamesPlayed: 13, sacks: 13.5 });
    expect(find(league([old, rusher]), 'league-season', 'sacks')).toMatchObject({ needed: 2, status: 'in-reach' });
    const tied = player('Edge', 'U', { gamesPlayed: 13, sacks: 14.5 });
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
  const legend = player('Legend', null, {}, { retired: true, log: [{ season: 2019, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4400 } }, { season: 2020, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4500 } }, { season: 2021, teamId: 'U', stats: { gamesPlayed: 17, passYards: 4300 } }] });
  const at = (yards: number, games: number, left: number) => league([legend, player('Ace', 'U', { gamesPlayed: games, passYards: yards })], left);

  it('fires in the week the record falls, and only then', () => {
    const before = at(4450, 15, 2);
    const broke = at(4700, 16, 1);
    const after = at(4950, 17, 0);
    expect(recordBreaks(at(4200, 14, 3), before)).toEqual([]);
    expect(recordBreaks(before, broke).map(c => c.scope)).toEqual(['league-season']);
    expect(recordBreaks(broke, after)).toEqual([]);
  });

  it('tells one story when two marks fall together', () => {
    const rival = player('Rival', 'X', {}, { log: [{ season: 2025, teamId: 'X', stats: { gamesPlayed: 17, passYards: 4600 } }] });
    const state = (yards: number, games: number, left: number) => league([legend, rival, player('Ace', 'U', { gamesPlayed: games, passYards: yards })], left);
    const breaks = recordBreaks(state(4450, 15, 2), state(4800, 16, 1));
    expect(breaks).toHaveLength(1);
    expect(breaks[0].scope).toBe('league-season');
  });

  it('is silent across a season change or a different team', () => {
    const before = at(4450, 15, 2);
    expect(recordBreaks({ ...before, season: 2029 }, at(4700, 16, 1))).toEqual([]);
    expect(recordBreaks({ ...before, userTeamId: 'X' }, at(4700, 16, 1))).toEqual([]);
  });
});

describe('detectMoments: record', () => {
  const base = { teams: [{ id: 'U', name: 'Us', record: { wins: 0, losses: 0, ties: 0 } }], playoffBracket: null, playoffSeeds: null, champions: [] };
  /** A retired great with `seasons` finished seasons for `teamId`, the best of them 4,500 yards. */
  const great = (seasons: number, teamId = 'U') => player('Legend', null, {}, {
    retired: true,
    log: Array.from({ length: seasons }, (_, i) => ({ season: 2029 - i, teamId, stats: { gamesPlayed: 17, passYards: i === 0 ? 4500 : 4300 } })),
  });
  const sim = (legends: ReturnType<typeof player>[]) => {
    const at = (yards: number) => ({ ...league([...legends, player('Ace', 'U', { gamesPlayed: 15, passYards: yards })], 2), ...base });
    return { prev: at(4450), next: at(4700) };
  };
  const records = (prev: unknown, next: unknown) => detectMoments(prev as never, next as never).filter(m => m.kind === 'record');

  it('adds a big record moment when a record with real history falls in the sim', () => {
    const { prev, next } = sim([great(5)]);
    const moments = records(prev, next);
    expect(moments).toHaveLength(1);
    expect(moments[0]).toMatchObject({ size: 'big', tone: 'win', playerId: 'Ace', headline: 'Ace Player sets the league single-season record for passing yards' });
    expect(records(next, next)).toEqual([]);
  });

  it('keeps a record in a young league out of the moments, but still reports the break', () => {
    const { prev, next } = sim([great(4)]);
    expect(records(prev, next)).toEqual([]);
    expect(recordBreaks(prev, next).map(c => c.scope)).toEqual(['league-season']);
  });

  it('holds a franchise single-season record to ten seasons of history', () => {
    // The league mark (5,000) is out of reach, so only the franchise mark falls.
    const rival = player('Rival', 'X', {}, { log: [{ season: 2028, teamId: 'X', stats: { gamesPlayed: 17, passYards: 5000 } }] });
    const young = sim([great(9), rival]);
    expect(recordBreaks(young.prev, young.next).map(c => c.scope)).toEqual(['franchise-season']);
    expect(records(young.prev, young.next)).toEqual([]);
    const old = sim([great(10), rival]);
    expect(records(old.prev, old.next)).toHaveLength(1);
  });

  it('still shows a round career number when the record broken with it is too young for a moment', () => {
    const vet = (yards: number) => player('Ace', 'U', { gamesPlayed: 15, passYards: yards }, { log: [{ season: 2029, teamId: 'U', stats: { gamesPlayed: 17, passYards: 5400 } }] });
    const at = (yards: number) => ({ ...league([great(2), vet(yards)], 2), ...base });
    const breaks = momentBreaks(at(4450), at(4700));
    expect(breaks.map(c => c.scope)).toEqual(['career-milestone']);
    expect(breaks.every(isMomentWorthy)).toBe(true);
  });
});
