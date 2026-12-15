import { describe, it, expect } from 'vitest';
import {
  hofCase, hofBallot, inductClass, hofWait, isYourGuy,
  HOF_THRESHOLD, HOF_CLASS_MAX, HOF_WAIT, HOF_BALLOT_SEASONS,
} from '@/lib/engine/hallOfFame';

const ZERO = {
  gamesPlayed: 0, passYards: 0, passTDs: 0, interceptions: 0, rushYards: 0, rushTDs: 0, receptions: 0,
  receivingYards: 0, receivingTDs: 0, sacks: 0, tackles: 0, tacklesForLoss: 0, defensiveINTs: 0,
  passDeflections: 0, forcedFumbles: 0, fieldGoalsMade: 0, fieldGoalAttempts: 0,
};
type Stats = Partial<typeof ZERO>;
const yr = (season: number, teamId: string, stats: Stats) => ({ season, teamId, stats: { ...ZERO, gamesPlayed: 17, ...stats } });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

interface Opts {
  pos?: string; log?: ReturnType<typeof yr>[]; exp?: number; retired?: boolean;
  draftTeam?: string; awards?: { award: string; season: number }[];
}
function player(id: string, o: Opts = {}) {
  return {
    id, firstName: id, lastName: 'Player', position: o.pos ?? 'RB', teamId: null, age: 36,
    experience: o.exp ?? Math.max(0, (o.log?.length ?? 0) - 1), retired: o.retired ?? true, ratings: { overall: 70 },
    stats: { ...ZERO }, seasonLog: o.log ?? [], awards: o.awards ?? [], draftTeamId: o.draftTeam,
  } as never;
}
const league = (season: number, players: unknown[], extra: { champions?: { season: number; teamId: string }[]; played?: number; hallOfFame?: unknown[] } = {}) => ({
  season, players, champions: extra.champions ?? [], hallOfFame: extra.hallOfFame ?? [],
  seasonHistory: Array.from({ length: extra.played ?? 12 }, (_, i) => ({ season: season - i })),
}) as never;

/** A 1,400-yard, 11-touchdown season: a strong starter's year. */
const strong = (season: number, team = 'U') => yr(season, team, { rushYards: 1400, rushTDs: 11, receptions: 30, receivingYards: 250 });
const scrub = (season: number, team = 'U') => yr(season, team, { rushYards: 150, rushTDs: 1 });

describe('hofCase', () => {
  it('is null for a player the save has no season for', () => {
    expect(hofCase(player('Ghost'), [])).toBeNull();
  });

  it('gives a strong starter about ten points a season', () => {
    const c = hofCase(player('Back', { log: range(2020, 2029).map(s => strong(s)) }), [])!;
    expect(c.seasons).toBe(10);
    expect(c.preSaveSeasons).toBe(0);
    expect(c.score).toBeGreaterThanOrEqual(80);
    expect(c.score).toBeLessThanOrEqual(130);
    expect(c.lastSeason).toBe(2029);
  });

  it('keeps a career backup far from the bar', () => {
    const c = hofCase(player('Sub', { log: range(2020, 2029).map(s => scrub(s)) }), [])!;
    expect(c.score).toBeLessThan(HOF_THRESHOLD / 2);
  });

  it('caps a single monster season', () => {
    const c = hofCase(player('Flash', { log: [yr(2029, 'U', { rushYards: 9000, rushTDs: 90 })] }), [])!;
    expect(c.score).toBeLessThanOrEqual(20);
  });

  it('adds awards and titles', () => {
    const log = range(2024, 2029).map(s => strong(s));
    const plain = hofCase(player('A', { log }), [])!;
    const decorated = hofCase(
      player('A', { log, awards: [{ award: 'MVP', season: 2026 }, { award: 'All-League 1st Team', season: 2026 }, { award: 'All-League 2nd Team', season: 2027 }] }),
      [{ season: 2027, teamId: 'U' }, { season: 2028, teamId: 'X' }],
    )!;
    expect(decorated.score).toBe(plain.score + 25 + 10 + 5 + 4);
    expect(decorated.titles).toEqual([2027]);
    expect(decorated.highlights.slice(0, 3)).toEqual(['MVP', 'Champion', '2× All-League']);
  });

  it('does not count a title he barely played in', () => {
    const log = [strong(2028), yr(2029, 'U', { gamesPlayed: 3, rushYards: 80 })];
    expect(hofCase(player('A', { log }), [{ season: 2029, teamId: 'U' }])!.titles).toEqual([]);
  });

  it('gives part credit for seasons from before the save', () => {
    const log = [strong(2028), strong(2029)];
    const rookie = hofCase(player('New', { log, exp: 1 }), [])!;
    const vet = hofCase(player('Old', { log, exp: 11 }), [])!;
    expect(rookie.preSaveSeasons).toBe(0);
    expect(vet.preSaveSeasons).toBe(10);
    // Ten more seasons at three quarters of his average: 2 + 7.5 seasons' worth.
    expect(vet.score / rookie.score).toBeGreaterThan(4.4);
    expect(vet.score / rookie.score).toBeLessThan(5);
    expect(vet.highlights[vet.highlights.length - 1]).toBe('12 seasons');
  });

  it('lists his teams in the order he played for them and sums his line', () => {
    const c = hofCase(player('Back', { log: [strong(2027, 'X'), strong(2028, 'U'), strong(2029, 'X')] }), [])!;
    expect(c.teams).toEqual(['X', 'U']);
    expect(c.highlights).toContain('4,200 rushing yards, 33 TDs');
  });
});

describe('hofWait', () => {
  it('is short in a young league and three seasons in an old one', () => {
    expect(hofWait(1)).toBe(1);
    expect(hofWait(3)).toBe(1);
    expect(hofWait(4)).toBe(2);
    expect(hofWait(6)).toBe(2);
    expect(hofWait(7)).toBe(HOF_WAIT);
  });
});

describe('hofBallot and inductClass', () => {
  const great = (id: string, last: number, extra: Opts = {}) =>
    player(id, { log: range(last - 11, last).map(s => strong(s)), awards: [{ award: 'MVP', season: last - 3 }], ...extra });

  it('makes a retired great wait three seasons', () => {
    const p = great('Legend', 2027);
    expect(inductClass(league(2029, [p]), 2030)).toEqual([]);
    const cls = inductClass(league(2030, [p]), 2031);
    expect(cls).toHaveLength(1);
    expect(cls[0]).toMatchObject({ playerId: 'Legend', name: 'Legend Player', position: 'RB', inductedSeason: 2031, teams: ['U'] });
    expect(cls[0].score).toBeGreaterThanOrEqual(HOF_THRESHOLD);
  });

  it('inducts after one season out while the league is young', () => {
    const p = great('Legend', 2027);
    expect(inductClass(league(2027, [p], { played: 2 }), 2028)).toEqual([]);
    expect(inductClass(league(2028, [p], { played: 3 }), 2029)).toHaveLength(1);
  });

  it('never inducts an active player, a player already in, or one under the bar', () => {
    const active = great('Active', 2026, { retired: false });
    const already = great('Already', 2026);
    const short = player('Short', { log: range(2022, 2026).map(s => strong(s)) });
    const state = league(2030, [active, already, short], { hallOfFame: [{ playerId: 'Already' }] });
    expect(hofBallot(state).map(c => c.playerId)).toEqual(['Short']);
    expect(inductClass(state, 2031)).toEqual([]);
  });

  it('takes the five best and leaves the rest on the ballot', () => {
    const players = range(1, 7).map(i => great(`P${i}`, 2026, { awards: range(1, i).map(n => ({ award: 'All-League 1st Team', season: 2015 + n })) }));
    const cls = inductClass(league(2030, players), 2031);
    expect(cls).toHaveLength(HOF_CLASS_MAX);
    expect(cls.map(e => e.playerId)).toEqual(['P7', 'P6', 'P5', 'P4', 'P3']);
    const next = inductClass(league(2031, players, { hallOfFame: cls }), 2032);
    expect(next.map(e => e.playerId)).toEqual(['P2', 'P1']);
  });

  it('drops a player from the ballot long after he retired', () => {
    const p = great('Old', 2010);
    expect(hofBallot(league(2010 + HOF_BALLOT_SEASONS, [p]))).toHaveLength(1);
    expect(hofBallot(league(2011 + HOF_BALLOT_SEASONS, [p]))).toHaveLength(0);
  });
});

describe('isYourGuy', () => {
  const entry = { playerId: 'A', name: 'A', position: 'RB', inductedSeason: 2031, teams: ['X'], score: 120, highlights: [] };
  it('is true for a player who played for the team or was drafted by it', () => {
    expect(isYourGuy(entry, undefined, 'X')).toBe(true);
    expect(isYourGuy(entry, player('A', { draftTeam: 'U' }), 'U')).toBe(true);
    expect(isYourGuy(entry, player('A', { draftTeam: 'Z' }), 'U')).toBe(false);
    expect(isYourGuy(entry, undefined, null)).toBe(false);
  });
});
