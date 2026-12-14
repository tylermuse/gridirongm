import { describe, it, expect, beforeEach } from 'vitest';
import type { Moment } from '@/lib/engine/moments';
import {
  buildCards, filterBySetting, momentsForChange, useMomentQueue, watchedGameId,
} from '@/lib/engine/momentQueue';

function m(id: string, over: Partial<Moment> = {}): Moment {
  return {
    id, kind: 'upset', size: 'medium', tone: 'win', season: 2026, week: 5,
    headline: id, detail: '', also: [], ...over,
  };
}

describe('buildCards', () => {
  it('gives each moment its own card up to 3', () => {
    const cards = buildCards([m('a'), m('b'), m('c')]);
    expect(cards.map(c => c.type)).toEqual(['moment', 'moment', 'moment']);
  });

  it('folds everything past the top 2 into one "also" card', () => {
    const cards = buildCards([m('a'), m('b'), m('c'), m('d'), m('e')]);
    expect(cards).toHaveLength(3);
    expect(cards[2]).toMatchObject({ type: 'also' });
    expect(cards[2].type === 'also' && cards[2].moments.map(x => x.id)).toEqual(['c', 'd', 'e']);
  });

  it('puts the biggest first across a multi-week sim, then by week', () => {
    const cards = buildCards([
      m('rivalry-w3', { size: 'small', week: 3 }),
      m('walkoff-w6', { size: 'big', week: 6 }),
      m('comeback-w4', { size: 'big', week: 4 }),
    ]);
    expect(cards.map(c => c.type === 'moment' && c.moment.id)).toEqual(['comeback-w4', 'walkoff-w6', 'rivalry-w3']);
  });

  it('keeps only the highest clinch from a long sim', () => {
    const cards = buildCards([
      m('clinch:playoff', { kind: 'clinch', size: 'big', week: 15.5, clinchLevel: 'playoff' }),
      m('clinch:division', { kind: 'clinch', size: 'big', week: 16.5, clinchLevel: 'division' }),
      m('clinch:top', { kind: 'clinch', size: 'big', week: 17.5, clinchLevel: 'topSeed' }),
      m('streak', { kind: 'streak', week: 16 }),
    ]);
    expect(cards.map(c => c.type === 'moment' && c.moment.id)).toEqual(['clinch:top', 'streak']);
  });
});

describe('filterBySetting', () => {
  const all = [m('s', { size: 'small' }), m('m', { size: 'medium' }), m('b', { size: 'big' }), m('h', { size: 'huge' })];
  it('lets everything through when on', () => expect(filterBySetting(all, 'on')).toHaveLength(4));
  it('keeps big and huge on "big only"', () => expect(filterBySetting(all, 'big').map(x => x.id)).toEqual(['b', 'h']));
  it('keeps nothing when off', () => expect(filterBySetting(all, 'off')).toEqual([]));
});

describe('watchedGameId', () => {
  it('reads the game from a game page URL', () => {
    expect(watchedGameId('/game/2026-w6-g3')).toBe('2026-w6-g3');
    expect(watchedGameId('/game/ac%2Dwc%2D1')).toBe('ac-wc-1');
  });
  it('is null everywhere else', () => {
    expect(watchedGameId('/')).toBeNull();
    expect(watchedGameId('/playoffs')).toBeNull();
    expect(watchedGameId('/games')).toBeNull();
  });
});

/* A two-team league is enough for a walk-off. */
const teams = ['U', 'O'].map(id => ({
  id, city: id, name: id, abbreviation: id, conference: 'AC', division: id === 'U' ? 'North' : 'South',
  record: { wins: 5, losses: 5, ties: 0, pointsFor: 0, pointsAgainst: 0, streak: 0, divisionWins: 0, divisionLosses: 0, homeWins: 0, homeLosses: 0 },
}));
const unplayed = { id: 'g1', week: 6, season: 2026, homeTeamId: 'U', awayTeamId: 'O', homeScore: 0, awayScore: 0, played: false, playerStats: {} };
const walkoff = {
  ...unplayed, played: true, homeScore: 3,
  scoringPlays: [{ quarter: 4, timeLeft: '0:02', teamId: 'U', points: 3, description: 'FG', score: [0, 3] as [number, number] }],
};
type S = Parameters<typeof momentsForChange>[0];
const base = { season: 2026, userTeamId: 'U', teams, players: [], playoffBracket: null, playoffSeeds: null, champions: [] } as unknown as S;
const before = { ...base, schedule: [unplayed] } as S;
const after = (settings?: S['leagueSettings']) => ({ ...base, schedule: [walkoff], leagueSettings: settings }) as S;

describe('momentsForChange', () => {
  it('finds the moment in a sim', () => {
    expect(momentsForChange(before, after(), '/').map(x => x.kind)).toEqual(['walkoff']);
  });
  it('does nothing when no result changed', () => {
    const s = after();
    expect(momentsForChange(s, { ...s }, '/')).toEqual([]);
  });
  it('does nothing when a league is created or loaded', () => {
    expect(momentsForChange({ ...base, schedule: [] } as S, after(), '/')).toEqual([]);
    expect(momentsForChange({ ...before, userTeamId: '' } as S, after(), '/')).toEqual([]);
  });
  it('respects the Celebrations setting', () => {
    expect(momentsForChange(before, after({ celebrations: 'off' }), '/')).toEqual([]);
    expect(momentsForChange(before, after({ celebrations: 'big' }), '/')).toHaveLength(1);
  });
  it('leaves the game being watched to the game page', () => {
    expect(momentsForChange(before, after(), '/game/g1')).toEqual([]);
    expect(momentsForChange(before, after(), '/game/other')).toHaveLength(1);
  });
});

describe('a title won in a game the player watched', () => {
  const final = { ...walkoff, id: 'championship', week: 99 };
  const bracket = [{ id: 'championship', round: 4, conference: 'Championship', homeTeamId: 'U', awayTeamId: 'O', homeSeed: 1, awaySeed: 1, homeScore: 3, awayScore: 0, winnerId: 'U' }];
  const prev = { ...base, schedule: [unplayed], playoffBracket: bracket } as unknown as S;
  const next = { ...base, schedule: [unplayed, final], playoffBracket: bracket, champions: [{ season: 2026, teamId: 'U' }] } as unknown as S;

  it('still gets the champion screen, marked as watched', () => {
    const ms = momentsForChange(prev, next, '/game/championship');
    expect(ms.map(x => x.kind)).toEqual(['champion']);
    expect(ms[0].watched).toBe(true);
  });
  it('is not marked watched when it was simmed', () => {
    expect(momentsForChange(prev, next, '/playoffs')[0].watched).toBeUndefined();
  });
});

describe('replaying the champion screen', () => {
  beforeEach(() => useMomentQueue.setState({ pending: [], run: null }));
  it('starts a one-card run flagged as a replay', () => {
    useMomentQueue.getState().replayChampion(2026);
    const run = useMomentQueue.getState().run!;
    expect(run.cards).toHaveLength(1);
    expect(run.cards[0]).toMatchObject({ type: 'moment', moment: { kind: 'champion', replay: true, season: 2026 } });
  });
  it('does not interrupt a run that is playing', () => {
    useMomentQueue.getState().push([m('a')]);
    useMomentQueue.getState().startRun();
    useMomentQueue.getState().replayChampion(2026);
    expect(useMomentQueue.getState().run!.cards[0]).toMatchObject({ moment: { id: 'a' } });
  });
});

describe('the queue', () => {
  beforeEach(() => useMomentQueue.setState({ pending: [], run: null }));
  const q = () => useMomentQueue.getState();

  it('collects across several updates, drops repeats, and plays as one run', () => {
    q().push([m('a')]);
    q().push([m('a'), m('b')]);
    expect(q().pending.map(x => x.id)).toEqual(['a', 'b']);
    q().startRun();
    expect(q().pending).toEqual([]);
    expect(q().run).toMatchObject({ index: 0 });
    expect(q().run!.cards).toHaveLength(2);
  });

  it('holds new moments until the current run ends', () => {
    q().push([m('a')]);
    q().startRun();
    q().push([m('b')]);
    q().startRun();
    expect(q().run!.cards).toHaveLength(1);
    q().advance();
    expect(q().run).toBeNull();
    expect(q().pending.map(x => x.id)).toEqual(['b']);
  });

  it('skip all ends the run and drops what was waiting', () => {
    q().push([m('a'), m('b')]);
    q().startRun();
    q().push([m('c')]);
    q().skipAll();
    expect(q().run).toBeNull();
    expect(q().pending).toEqual([]);
  });
});
