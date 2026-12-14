import { describe, it, expect } from 'vitest';
import { arcContext, playerArcs, retirementChance, teamArcs, type ArcState } from '@/lib/engine/playerArcs';

const ZERO = {
  gamesPlayed: 0, passYards: 0, passTDs: 0, interceptions: 0, rushYards: 0, rushTDs: 0, receptions: 0,
  receivingYards: 0, receivingTDs: 0, sacks: 0, tackles: 0, tacklesForLoss: 0, defensiveINTs: 0,
  passDeflections: 0, forcedFumbles: 0, fieldGoalsMade: 0, fieldGoalAttempts: 0,
};
type Stats = Partial<typeof ZERO>;
const SEASON = 2030;

interface Opts {
  pos?: string; team?: string; age?: number; ovr?: number; exp?: number; stats?: Stats;
  last?: Stats; before?: Stats; lastOvr?: number; yearsLeft?: number; salary?: number;
  awards?: { award: string; season: number }[]; injury?: boolean; retired?: boolean; draftYear?: number;
}
function player(id: string, o: Opts = {}) {
  const log = [
    ...(o.before ? [{ season: SEASON - 2, teamId: o.team ?? 'U', stats: { ...ZERO, ...o.before } }] : []),
    ...(o.last ? [{ season: SEASON - 1, teamId: o.team ?? 'U', stats: { ...ZERO, ...o.last } }] : []),
  ];
  return {
    id, firstName: id, lastName: 'Player', position: o.pos ?? 'WR', teamId: o.team === undefined ? 'U' : o.team,
    age: o.age ?? 27, experience: o.exp ?? 5, potential: o.ovr ?? 75, retired: !!o.retired,
    ratings: { overall: o.ovr ?? 75 }, stats: { ...ZERO, ...o.stats }, seasonLog: log,
    ratingHistory: o.lastOvr != null ? [{ season: SEASON - 1, overall: o.lastOvr }] : [],
    contract: { salary: o.salary ?? 2, yearsLeft: o.yearsLeft ?? 3 }, awards: o.awards ?? [],
    injury: o.injury ? { type: 'Knee', weeksLeft: 2 } : null, draftYear: o.draftYear ?? SEASON - (o.exp ?? 5),
  };
}

/** Receivers at descending production, so ranks are easy to place a player in. */
const field = (n: number, team = 'X') => Array.from({ length: n }, (_, i) =>
  player(`F${i}`, { team, stats: { gamesPlayed: 10, receptions: 50, receivingYards: 900 - i * 15 }, last: { gamesPlayed: 17, receptions: 80, receivingYards: 1500 - i * 20 } }));

function league(players: ReturnType<typeof player>[], starters: string[] = [], phase = 'regular'): ArcState {
  const chart: Record<string, string[]> = {};
  for (const id of starters) {
    const p = players.find(x => x.id === id)!;
    (chart[p.position] ??= []).unshift(id);
  }
  return { season: SEASON, phase, players, teams: [{ id: 'U', salaryCap: 300, depthChart: chart }, { id: 'X', salaryCap: 300, depthChart: {} }] } as never;
}
const kinds = (state: ArcState, id: string) => playerArcs(state.players.find(p => p.id === id)!, state).map(a => a.kind);

describe('breakout', () => {
  it('tags a young player in the top 10 at his position after finishing outside the top 32', () => {
    const kid = player('Kid', { age: 23, exp: 2, stats: { gamesPlayed: 10, receptions: 70, receivingYards: 1000 }, last: { gamesPlayed: 12, receptions: 20, receivingYards: 200 } });
    const state = league([...field(40), kid]);
    const arcs = playerArcs(kid as never, state);
    expect(arcs.map(a => a.kind)).toEqual(['breakout']);
    expect(arcs[0].detail).toBe('1st among WRs this season after finishing 41st last year.');
  });

  it('tags a +6 overall jump', () => {
    const kid = player('Kid', { age: 24, pos: 'OL', ovr: 78, lastOvr: 71, stats: { gamesPlayed: 10 } });
    const arcs = playerArcs(kid as never, league([kid]));
    expect(arcs[0]).toMatchObject({ kind: 'breakout', detail: 'Up 7 overall since last season, to 78.' });
  });

  it('is not for veterans, small jumps, or players who were already good', () => {
    const old = player('Old', { age: 29, ovr: 80, lastOvr: 70, stats: { gamesPlayed: 10 } });
    const small = player('Small', { age: 23, ovr: 75, lastOvr: 71, stats: { gamesPlayed: 10 } });
    const already = player('Already', { age: 23, stats: { gamesPlayed: 10, receptions: 70, receivingYards: 1000 }, last: { gamesPlayed: 17, receptions: 100, receivingYards: 1800 } });
    const state = league([...field(40), old, small, already]);
    expect(kinds(state, 'Old')).toEqual([]);
    expect(kinds(state, 'Small')).toEqual([]);
    expect(kinds(state, 'Already')).toEqual([]);
  });

  it('needs a few games first', () => {
    const kid = player('Kid', { age: 23, ovr: 80, lastOvr: 70, stats: { gamesPlayed: 2 } });
    expect(kinds(league([kid]), 'Kid')).toEqual([]);
  });
});

describe('rookie of the year race', () => {
  it('tags the top three rookies for each award, and not the fourth', () => {
    const rookies = [900, 800, 700, 600].map((yds, i) => player(`R${i}`, { exp: 0, age: 22, draftYear: SEASON, stats: { gamesPlayed: 10, receptions: 50, receivingYards: yds } }));
    const state = league(rookies);
    expect(playerArcs(rookies[0] as never, state)[0]).toMatchObject({ kind: 'royRace', detail: 'Leading the Offensive Rookie of the Year race.' });
    expect(playerArcs(rookies[2] as never, state)[0].detail).toBe('3rd in the Offensive Rookie of the Year race.');
    expect(kinds(state, 'R3')).toEqual([]);
  });
});

describe('contract year', () => {
  it('tags a starter in the last year of his deal, with the expected ask', () => {
    const wr = player('Wr', { yearsLeft: 1, stats: { gamesPlayed: 10 } });
    const arcs = playerArcs(wr as never, league([wr], ['Wr']));
    expect(arcs[0].kind).toBe('contractYear');
    expect(arcs[0].detail).toMatch(/^Final year of his deal\. Expect him to ask for about \$[\d.]+M a year\.$/);
  });

  it('skips cheap backups, longer deals, and the offseason', () => {
    const backup = player('Backup', { yearsLeft: 1 });
    const long = player('Long', { yearsLeft: 2 });
    const paid = player('Paid', { yearsLeft: 1, salary: 12 });
    expect(kinds(league([backup, long, paid], ['Long']), 'Backup')).toEqual([]);
    expect(kinds(league([backup, long, paid], ['Long']), 'Long')).toEqual([]);
    expect(kinds(league([backup, long, paid], ['Long']), 'Paid')).toEqual(['contractYear']);
    expect(kinds(league([paid], [], 'draft'), 'Paid')).toEqual([]);
  });
});

describe('comeback', () => {
  const back = { stats: { gamesPlayed: 8 }, last: { gamesPlayed: 5 }, before: { gamesPlayed: 16 } };
  it('tags a starter who missed 6+ games last season and was a regular before it', () => {
    const p = player('Back', back);
    expect(playerArcs(p as never, league([p], ['Back']))[0]).toMatchObject({ kind: 'comeback', detail: 'Missed 12 games last season and is back starting.' });
  });
  it('is not for a backup, a player still hurt, or a career reserve', () => {
    const p = player('Back', back);
    expect(kinds(league([p]), 'Back')).toEqual([]);
    const hurt = player('Hurt', { ...back, injury: true });
    expect(kinds(league([hurt], ['Hurt']), 'Hurt')).toEqual([]);
    const reserve = player('Reserve', { ...back, before: { gamesPlayed: 4 } });
    expect(kinds(league([reserve], ['Reserve']), 'Reserve')).toEqual([]);
  });
});

describe('last ride', () => {
  it('uses the rollover retirement odds', () => {
    expect(retirementChance({ age: 36, position: 'QB' } as never)).toBe(0);
    expect(retirementChance({ age: 37, position: 'QB' } as never)).toBeCloseTo(0.15);
    expect(retirementChance({ age: 33, position: 'RB' } as never)).toBeCloseTo(0.44);
    expect(retirementChance({ age: 45, position: 'K' } as never)).toBeCloseTo(0.75);
  });
  it('tags a player old enough to retire, with the odds', () => {
    const vet = player('Vet', { pos: 'RB', age: 32 });
    expect(playerArcs(vet as never, league([vet]))[0]).toMatchObject({ kind: 'lastRide', detail: '32 years old. About a 32% chance this is his last season.' });
    expect(kinds(league([player('Young', { pos: 'RB', age: 30 })]), 'Young')).toEqual([]);
  });
});

describe('slump', () => {
  const star = { stats: { gamesPlayed: 10, receptions: 30, receivingYards: 350 }, last: { gamesPlayed: 17, receptions: 110, receivingYards: 1700, receivingTDs: 12 } };
  it('tags a proven star producing well under last season', () => {
    const p = player('Star', { ...star, awards: [{ award: 'All-League 1st Team', season: SEASON - 1 }] });
    const arcs = playerArcs(p as never, league([p]));
    expect(arcs[0].kind).toBe('slump');
    expect(arcs[0].detail).toMatch(/^Producing \d+% of what he did per game last season\.$/);
  });
  it('counts a top-5 finish last season as proven', () => {
    const p = player('Star', star);
    expect(kinds(league([...field(40), p]), 'Star')).toEqual(['slump']);
  });
  it('is not for a role player having a quiet year, or a star still producing', () => {
    const role = player('Role', { stats: { gamesPlayed: 10, receptions: 10, receivingYards: 100 }, last: { gamesPlayed: 17, receptions: 40, receivingYards: 500 } });
    const fine = player('Fine', { stats: { gamesPlayed: 10, receptions: 60, receivingYards: 950, receivingTDs: 7 }, last: star.last, awards: [{ award: 'MVP', season: SEASON - 1 }] });
    const state = league([...field(40), role, fine]);
    expect(kinds(state, 'Role')).toEqual([]);
    expect(kinds(state, 'Fine')).toEqual([]);
  });
});

describe('teamArcs', () => {
  it('lists only that team, biggest story first, and skips retired players and free agents', () => {
    const vet = player('Vet', { pos: 'RB', age: 33 });
    const paid = player('Paid', { yearsLeft: 1, salary: 12 });
    const cpu = player('Cpu', { team: 'X', pos: 'RB', age: 33 });
    const gone = player('Gone', { pos: 'RB', age: 33, retired: true });
    const fa = player('Fa', { team: null as never, pos: 'RB', age: 33 });
    const plain = player('Plain');
    const state = league([paid, vet, cpu, gone, fa, plain]);
    expect(teamArcs(state, 'U').map(e => e.player.id)).toEqual(['Vet', 'Paid']);
    expect(playerArcs(gone as never, state)).toEqual([]);
    expect(playerArcs(fa as never, state)).toEqual([]);
  });

  it('gives the same answer with a shared context', () => {
    const vet = player('Vet', { pos: 'RB', age: 33, yearsLeft: 1, salary: 9 });
    const state = league([vet]);
    expect(playerArcs(vet as never, state, arcContext(state)).map(a => a.kind)).toEqual(['lastRide', 'contractYear']);
  });
});

describe('arcs in the Spotlight storylines and the recap', () => {
  const vet = player('Vet', { pos: 'RB', age: 33, stats: { gamesPlayed: 10, rushYards: 700, rushTDs: 5 } });
  const state = league([vet, player('Plain')]);
  const team = { id: 'U', city: 'Us', name: 'Team', salaryCap: 300, totalPayroll: 200, depthChart: {}, record: { wins: 5, losses: 5, ties: 0, streak: 0 } };

  it('adds a player storyline when the league is passed in, and none without it', async () => {
    const { buildGmStorylines } = await import('@/lib/engine/gmStorylines');
    const input = { team, roster: state.players.filter(p => p.teamId === 'U'), allTeams: [team], season: SEASON, phase: 'regular', week: 10 };
    const withLeague = buildGmStorylines({ ...input, allPlayers: state.players } as never).filter(s => s.kind === 'player');
    expect(withLeague).toHaveLength(1);
    expect(withLeague[0]).toMatchObject({ headline: 'Vet Player: Last Ride', playerIds: ['Vet'] });
    expect(withLeague[0].facts[0]).toContain('chance this is his last season');
    expect(buildGmStorylines(input as never).filter(s => s.kind === 'player')).toEqual([]);
    expect(buildGmStorylines({ ...input, allPlayers: state.players, phase: 'draft' } as never).filter(s => s.kind === 'player')).toEqual([]);
  });

  it('adds one arc segment to the recap for the user team only', async () => {
    const { generateWeeklyRecap } = await import('@/lib/engine/recap');
    const game = { id: 'g', season: SEASON, week: 10, played: true, homeTeamId: 'U', awayTeamId: 'X', homeScore: 20, awayScore: 17, playerStats: {}, scoringPlays: [] };
    const teams = [team, { ...team, id: 'X', name: 'Them' }];
    const arcSegs = (userTeamId?: string) => generateWeeklyRecap([game] as never, teams as never, state.players as never, SEASON, 10, [], userTeamId)
      .segments.filter(s => s.title === 'Vet Player: Last Ride');
    expect(arcSegs('U')).toHaveLength(1);
    expect(arcSegs('U')[0]).toMatchObject({ type: 'milestone', playerIds: ['Vet'] });
    expect(arcSegs()).toEqual([]);
    expect(arcSegs('X')).toEqual([]);
  });
});
