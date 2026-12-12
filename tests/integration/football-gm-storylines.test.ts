import { describe, it, expect } from 'vitest';
import { buildGmStorylines } from '@/lib/engine/gmStorylines';
import { generateTeamSpotlight } from '@/lib/engine/debate';
import { emptyStats, type Player, type PlayerStats, type PlayoffMatchup, type SeasonSummary, type Team } from '@/types';

const stats = (s: Partial<PlayerStats>): PlayerStats => ({ ...emptyStats(), ...s });

function player(p: Partial<Player> & { id: string }): Player {
  return {
    firstName: p.id, lastName: 'Smith', position: 'QB', age: 24, experience: 1,
    ratings: { overall: 70 }, potential: 80, ratingHistory: [],
    stats: stats({}), careerStats: stats({}),
    contract: { salary: 5, yearsLeft: 3, guaranteed: 0 },
    teamId: 'DAL', draftYear: null, draftPick: null, retired: false, injury: null, onIR: false, mood: 70,
    ...p,
  } as unknown as Player;
}

const summary = (season: number, wins: number, losses: number, result: SeasonSummary['userPlayoffResult']): SeasonSummary =>
  ({ season, userTeamId: 'DAL', userRecord: { wins, losses }, userPlayoffResult: result } as unknown as SeasonSummary);

// 2028, the playoffs: Dallas is in the championship game. The GM drafted
// QB Rook 4th overall in 2027; they went 6-11 and missed the playoffs that
// year. They also paid a free-agent receiver $30M who isn't starting.
const qb = player({
  id: 'rook', lastName: 'Rook', draftYear: 2027, draftPick: 4, draftRound: 1, acquiredVia: 'draft', draftTeamId: 'DAL',
  ratings: { overall: 78 } as Player['ratings'], potential: 90,
  stats: stats({ gamesPlayed: 17, passYards: 4100, passTDs: 31, interceptions: 8 }),
  seasonLog: [{ season: 2027, teamId: 'DAL', stats: stats({ gamesPlayed: 15, passYards: 2900, passTDs: 14, interceptions: 15 }) }],
});
const wr = player({
  id: 'pricey', lastName: 'Pricey', position: 'WR', age: 30, acquiredVia: 'free-agency', acquiredSeason: 2027,
  ratings: { overall: 66 } as Player['ratings'], potential: 66,
  contract: { salary: 30, yearsLeft: 3, guaranteed: 20 },
  stats: stats({ gamesPlayed: 17, receptions: 31, receivingYards: 380, receivingTDs: 1 }),
});
const edge = player({
  id: 'edge', lastName: 'Edge', position: 'DL', age: 27, ratings: { overall: 84 } as Player['ratings'],
  contract: { salary: 12, yearsLeft: 1, guaranteed: 0 }, stats: stats({ gamesPlayed: 17, sacks: 14, tackles: 50 }),
});
const team = {
  id: 'DAL', city: 'Dallas', name: 'Stars', conference: 'NC',
  record: { wins: 13, losses: 4, ties: 0, pointsFor: 480, pointsAgainst: 330, streak: 4 },
  salaryCap: 300, totalPayroll: 290, roster: [], draftPicks: [], deadCap: [], franchiseTagUsed: false,
  depthChart: { QB: ['rook'], WR: ['a', 'b', 'c', 'pricey'], DL: ['edge'] },
} as unknown as Team;
// Big contracts that run past this season (the cap crunch).
const vets = [0, 1, 2, 3, 4, 5].map(i => player({ id: `vet${i}`, position: 'OL', contract: { salary: 40, yearsLeft: 3, guaranteed: 0 } }));
const roster = [qb, wr, edge, ...vets];
const bracket = [
  { id: 'wc', round: 1, homeTeamId: 'DAL', awayTeamId: 'X', winnerId: 'DAL' },
  { id: 'div', round: 2, homeTeamId: 'DAL', awayTeamId: 'Y', winnerId: 'DAL' },
  { id: 'conf', round: 3, homeTeamId: 'DAL', awayTeamId: 'Z', winnerId: 'DAL' },
  { id: 'championship', round: 4, homeTeamId: 'DAL', awayTeamId: 'W', winnerId: null },
] as unknown as PlayoffMatchup[];
const input = {
  team, roster, allTeams: Array.from({ length: 32 }, () => team), season: 2028, phase: 'playoffs', week: 18,
  seasonHistory: [summary(2026, 5, 12, 'missed'), summary(2027, 6, 11, 'missed')],
  playoffBracket: bracket,
};

describe('GM storylines', () => {
  const lines = buildGmStorylines(input);
  const byKind = (k: string) => lines.find(l => l.kind === k);

  it('tells the drafted QB\'s arc: 4th overall, missed the playoffs as a rookie, title game in year two', () => {
    const draft = byKind('draft')!;
    const text = draft.facts.join(' ');
    expect(text).toContain('second season');
    expect(text).toContain('4th overall');
    expect(text).toContain('went 6-11 and missed the playoffs');
    expect(text).toContain('Now, in year 2, he has them in the Championship game');
    expect(text).toContain('As a rookie in 2027: 2,900 passing yards');
  });

  it('calls this the deepest run of the GM\'s tenure and the end of a drought', () => {
    const text = byKind('franchise')!.facts.join(' ');
    expect(text).toContain('first time in this GM\'s 3 seasons the team has reached the Championship game');
    expect(text).toContain('missed the playoffs 2 straight years');
  });

  it('flags the healthy, overpaid signing who isn\'t starting', () => {
    const fa = byKind('freeAgency')!;
    expect(fa.headline).toBe('Is Pricey Worth It?');
    expect(fa.facts.join(' ')).toContain("isn't starting at WR");
    expect(fa.facts.join(' ')).toContain('still owed $30M a year for 2 more seasons');
  });

  it('looks ahead to the cap: who is up for a deal and whether they can keep him', () => {
    const cap = byKind('cap')!;
    expect(cap.headline).toBe('The Cap Crunch');
    const text = cap.facts.join(' ');
    expect(text).toContain('DL edge Edge (84 OVR');
    expect(text).toMatch(/can't afford to keep him|room for about/);
    expect(text).toContain('Pricey ($30M)');
  });

  it('never invents history: no prior seasons, no franchise arc', () => {
    const none = buildGmStorylines({ ...input, seasonHistory: [] });
    expect(none.find(l => l.kind === 'franchise')).toBeUndefined();
    expect(none.find(l => l.kind === 'draft')!.facts.join(' ')).not.toContain('rookie year the team');
  });

  it('skips seasons the GM ran a different team', () => {
    const other = { ...summary(2027, 2, 15, 'missed'), userTeamId: 'NYG' } as SeasonSummary;
    const l = buildGmStorylines({ ...input, seasonHistory: [summary(2026, 5, 12, 'missed'), other] });
    expect(l.find(x => x.kind === 'franchise')?.facts.join(' ') ?? '').not.toContain('2-15');
  });

  it('puts the top storyline second in the template Spotlight', () => {
    const topics = generateTeamSpotlight(team, roster, input.allTeams, roster, 2028, 18, {
      phase: 'playoffs', playoffBracket: bracket, seasonHistory: input.seasonHistory,
    });
    expect(topics[1].headline).toBe(lines[0].headline);
    expect(topics[1].exchanges[0].speakerId).toBe('stats');
  });
});
