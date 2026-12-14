import { describe, it, expect } from 'vitest';
import { farewellSummary, farewellsFor, playedForTeam } from '@/lib/engine/farewell';

const ZERO = {
  gamesPlayed: 0, passYards: 0, passTDs: 0, interceptions: 0, rushYards: 0, rushTDs: 0, receptions: 0,
  receivingYards: 0, receivingTDs: 0, sacks: 0, tackles: 0, tacklesForLoss: 0, defensiveINTs: 0,
  passDeflections: 0, forcedFumbles: 0, fieldGoalsMade: 0, fieldGoalAttempts: 0,
};
type Stats = Partial<typeof ZERO>;
const SEASON = 2030;
const yr = (season: number, teamId: string, stats: Stats) => ({ season, teamId, stats: { ...ZERO, gamesPlayed: 17, ...stats } });

interface Opts {
  pos?: string; team?: string | null; log?: ReturnType<typeof yr>[]; stats?: Stats; exp?: number; jersey?: number;
  draftTeam?: string; via?: string; awards?: { award: string; season: number }[]; retired?: boolean;
}
function player(id: string, o: Opts = {}) {
  return {
    id, firstName: id, lastName: 'Player', position: o.pos ?? 'RB', teamId: o.team === undefined ? 'U' : o.team,
    age: 34, experience: o.exp ?? (o.log?.length ?? 0), retired: !!o.retired, ratings: { overall: 75 },
    stats: { ...ZERO, ...o.stats }, seasonLog: o.log ?? [], awards: o.awards ?? [], jerseyNumber: o.jersey ?? 22,
    draftTeamId: o.draftTeam, acquiredVia: o.via, seasonTeamId: undefined,
  };
}
const state = (players: ReturnType<typeof player>[], extra: { champions?: { season: number; teamId: string }[]; retiredNumbers?: { number: number }[] } = {}) => ({
  season: SEASON, players, champions: extra.champions ?? [],
  teams: [{ id: 'U', name: 'Bears', retiredNumbers: extra.retiredNumbers ?? [] }, { id: 'X', name: 'Lions' }],
}) as never;

const five = [2025, 2026, 2027, 2028, 2029].map(s => yr(s, 'U', { rushYards: 1000 + (s === 2027 ? 600 : 0), rushTDs: 8 }));

describe('farewellSummary', () => {
  it('sums his time with the team and picks his best season', () => {
    const p = player('Back', { log: five, stats: { gamesPlayed: 10, rushYards: 400, rushTDs: 2 } });
    const s = farewellSummary(state([p]), 'Back', 'U')!;
    expect(s).toMatchObject({ seasons: 6, firstSeason: 2025, lastSeason: 2030, games: 95, jerseyNumber: 22, lineIsPartial: false });
    expect(s.careerLine).toBe('6,000 rushing yards, 42 TDs');
    expect(s.bestSeason).toEqual({ season: 2027, line: '1,600 rushing yards, 8 TDs' });
    expect(s.qualifies).toBe(true);
    expect(s.reasons[0]).toBe('6 seasons with the Bears');
  });

  it('leaves out seasons he played somewhere else', () => {
    const p = player('Back', { log: [yr(2027, 'X', { rushYards: 2000 }), yr(2028, 'U', { rushYards: 900 }), yr(2029, 'U', { rushYards: 800 })] });
    const s = farewellSummary(state([p]), 'Back', 'U')!;
    expect(s).toMatchObject({ seasons: 2, games: 34, careerLine: '1,700 rushing yards, 0 TDs' });
    expect(s.qualifies).toBe(false);
  });

  it('counts a career-long draft pick by his experience, and says the line is partial', () => {
    const p = player('Lifer', { log: [yr(2029, 'U', { rushYards: 700 })], exp: 11, draftTeam: 'U', via: 'initial', stats: { gamesPlayed: 12, rushYards: 300 } });
    const s = farewellSummary(state([p]), 'Lifer', 'U')!;
    expect(s).toMatchObject({ seasons: 12, games: 29, lineIsPartial: true, qualifies: true });
  });

  it('does not count experience for a player who arrived by trade or free agency', () => {
    const p = player('Vet', { log: [yr(2029, 'U', { rushYards: 700 })], exp: 11, draftTeam: 'X', via: 'free-agency' });
    expect(farewellSummary(state([p]), 'Vet', 'U')).toMatchObject({ seasons: 1, qualifies: false });
  });

  it('a title counts when he played a real part in it', () => {
    const starter = player('Starter', { log: [yr(2029, 'U', { rushYards: 900 })] });
    const bench = player('Bench', { log: [yr(2029, 'U', { gamesPlayed: 3, rushYards: 20 })] });
    const st = state([starter, bench], { champions: [{ season: 2029, teamId: 'U' }, { season: 2028, teamId: 'X' }] });
    expect(farewellSummary(st, 'Starter', 'U')).toMatchObject({ rings: [2029], qualifies: true, reasons: ['2029 champion'] });
    expect(farewellSummary(st, 'Bench', 'U')).toMatchObject({ rings: [], qualifies: false });
  });

  it('an MVP with the team counts; one won elsewhere does not', () => {
    const here = player('Here', { log: [yr(2029, 'U', { rushYards: 1900 })], awards: [{ award: 'MVP', season: 2029 }] });
    const there = player('There', { log: [yr(2028, 'X', { rushYards: 1900 }), yr(2029, 'U', { rushYards: 500 })], awards: [{ award: 'MVP', season: 2028 }] });
    const st = state([here, there]);
    expect(farewellSummary(st, 'Here', 'U')).toMatchObject({ qualifies: true, reasons: ['League MVP'] });
    expect(farewellSummary(st, 'There', 'U')).toMatchObject({ qualifies: false, awards: [] });
  });

  it('a franchise board spot counts only after three seasons with the team', () => {
    const three = player('Three', { log: [2027, 2028, 2029].map(s => yr(s, 'U', { rushYards: 1200 })) });
    const one = player('One', { log: [yr(2029, 'U', { rushYards: 1500 })] });
    const st = state([three, one]);
    const s = farewellSummary(st, 'Three', 'U')!;
    expect(s.boards.find(b => b.label === 'Rushing Yards')).toMatchObject({ rank: 1, value: 3600 });
    expect(s.reasons).toEqual(['Franchise leader in rushing yards']);
    expect(farewellSummary(st, 'One', 'U')).toMatchObject({ qualifies: false });
    expect(farewellSummary(st, 'One', 'U')!.boards.length).toBeGreaterThan(0);
  });

  it('knows when the number is already retired, and returns null for a stranger', () => {
    const p = player('Back', { log: five });
    expect(farewellSummary(state([p], { retiredNumbers: [{ number: 22 }] }), 'Back', 'U')!.numberRetired).toBe(true);
    expect(farewellSummary(state([p]), 'Back', 'U')!.numberRetired).toBe(false);
    expect(farewellSummary(state([player('Other', { team: 'X' })]), 'Other', 'U')).toBeNull();
    expect(farewellSummary(state([p]), 'Nobody', 'U')).toBeNull();
  });
});

describe('playedForTeam', () => {
  it('is true for a current player, a past season, or a draft pick', () => {
    expect(playedForTeam(player('A') as never, 'U', SEASON)).toBe(true);
    expect(playedForTeam(player('B', { team: null, log: [yr(2027, 'U', {})] }) as never, 'U', SEASON)).toBe(true);
    expect(playedForTeam(player('C', { team: 'X', draftTeam: 'U' }) as never, 'U', SEASON)).toBe(true);
    expect(playedForTeam(player('D', { team: 'X' }) as never, 'U', SEASON)).toBe(false);
  });
});

describe('farewellsFor', () => {
  it('queues only the franchise greats who retired off the user team, longest-serving first', () => {
    const great = player('Great', { log: five });
    const lifer = player('Lifer', { log: [yr(2029, 'U', {})], exp: 12, draftTeam: 'U', via: 'draft' });
    const role = player('Role', { log: [yr(2029, 'U', { rushYards: 100 })] });
    const cpu = player('Cpu', { team: 'X', log: five.map(l => ({ ...l, teamId: 'X' })) });
    const stays = player('Stays', { log: five });
    const before = [great, lifer, role, cpu, stays];
    // Retirement can clear the team; the queue goes by who was on the team before it.
    const after = state(before.map(p => (['Great', 'Lifer', 'Role', 'Cpu'].includes(p.id) ? { ...p, retired: true, teamId: p.id === 'Great' ? null : p.teamId } : p)));
    expect(farewellsFor(before as never, after, ['Great', 'Lifer', 'Role', 'Cpu'], 'U')).toEqual(['Lifer', 'Great']);
    expect(farewellsFor(before as never, after, ['Great'], null)).toEqual([]);
  });
});
