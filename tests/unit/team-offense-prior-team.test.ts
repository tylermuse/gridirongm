/**
 * Team passing/rushing totals leave out what a player did for a previous club.
 *
 * Player report (in-game, 2026-12-19, real-roster MIN start): the Vikings' offense totals included the yards their
 * new quarterback threw for his old team. A league that picks up the real season gives each player his whole season
 * line; team totals summed those lines by current roster, so a traded player's old yards moved with him.
 */
import { describe, it, expect } from 'vitest';
import { priorTeamYardsFromGames, teamOffenseYards, yardsForCurrentTeam } from '@/lib/engine/teamOffense';
import { buildMatchupMetrics } from '@/lib/engine/matchupRanks';
import { computeShowStatLine } from '@/lib/spotlight/teamStats';
import type { Player, Team } from '@/types';

const player = (id: string, teamId: string | null, passYards: number, rushYards: number, prior?: Player['priorTeamYards']): Player =>
  ({ id, teamId, stats: { passYards, rushYards }, priorTeamYards: prior }) as unknown as Player;
const team = (id: string, wins: number, losses: number): Team =>
  ({ id, record: { wins, losses, ties: 0, pointsFor: 100, pointsAgainst: 100, streak: 0 } }) as unknown as Team;

describe('priorTeamYardsFromGames', () => {
  const games = [
    // QB's two games for ATL before the trade, then one for MIN.
    { homeTeamId: 'ATL', awayTeamId: 'NO', playerStats: { qb: { passYards: 250, rushYards: 5 }, rb: { rushYards: 80 } } },
    { homeTeamId: 'TB', awayTeamId: 'ATL', playerStats: { qb: { passYards: 300 }, lb: { tackles: 9 } as never } },
    { homeTeamId: 'MIN', awayTeamId: 'GB', playerStats: { qb: { passYards: 210, rushYards: 12 }, wr: { receivingYards: 90 } as never } },
  ];
  const teams = new Map<string, string | null>([['qb', 'MIN'], ['rb', 'ATL'], ['lb', 'DAL'], ['wr', 'MIN'], ['fa', null]]);

  it('counts only the games his current team did not play in', () => {
    const prior = priorTeamYardsFromGames(games, teams);
    expect(prior.get('qb')).toEqual({ passYards: 550, rushYards: 5 });
    expect(prior.has('rb')).toBe(false);   // still with the club he played for
    expect(prior.has('lb')).toBe(false);   // moved, but no passing or rushing yards to carry
    expect(prior.has('wr')).toBe(false);
  });
});

describe('team totals', () => {
  const players = [
    player('qb', 'MIN', 760, 17, { passYards: 550, rushYards: 5 }),
    player('rb', 'MIN', 0, 400),
    player('old-qb', 'ATL', 900, 30),
    player('fa', null, 500, 500),
  ];

  it('a player counts for his current team only with the yards he put up there', () => {
    expect(yardsForCurrentTeam(players[0])).toEqual({ passYards: 210, rushYards: 12 });
    expect(yardsForCurrentTeam(players[1])).toEqual({ passYards: 0, rushYards: 400 });
    const totals = teamOffenseYards(players);
    expect(totals.get('MIN')).toEqual({ passYards: 210, rushYards: 412 });
    expect(totals.get('ATL')).toEqual({ passYards: 900, rushYards: 30 });
    expect(totals.size).toBe(2);
  });

  it('never goes negative on a stale marker', () => {
    expect(yardsForCurrentTeam(player('x', 'MIN', 10, 0, { passYards: 400, rushYards: 50 }))).toEqual({ passYards: 0, rushYards: 0 });
  });

  it('the matchup card and the show stat line use the same totals', () => {
    const teams = [team('MIN', 1, 0), team('ATL', 2, 0)];
    const pass = buildMatchupMetrics(players).find(m => m.key === 'passypg')!;
    expect(pass.value(teams[0])).toBe(210);
    expect(pass.value(teams[1])).toBe(450);
    const line = computeShowStatLine(teams[0], teams, players)!;
    expect(line.stats.find(s => s.key === 'pass')!.value).toBe('210');
    expect(line.stats.find(s => s.key === 'rush')!.value).toBe('412');
  });
});
