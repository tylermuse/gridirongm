/**
 * "By the Numbers" streak callout (Hoops parity PR 4).
 *
 * Seen live: "L4 Skid" on a team with a winning record. The run is counted
 * back from the team's latest game, over real imported results and simulated
 * games alike, so these pin that it is current, that undated games cannot make
 * an old run look current, and that one loss is not called a skid.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { byTheNumbers, currentRun } from '../../apps/bs-basketball/src/lib/dashboard/editorial';
import { convertBbgmLeague } from '../../apps/bs-basketball/src/lib/data/leagueImport';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { leagueFromImport } from '../../apps/bs-basketball/src/lib/league/fromImport';
import { simNextDay } from '../../apps/bs-basketball/src/lib/sim/runSimDay';
import type { BasketballTeam } from '@bs/sport-basketball';

type League = ReturnType<typeof createNewBasketballLeague>;

const ROSTER = resolve(__dirname, '../../apps/bs-basketball/public/rosters/BBGM_NBA_Roster_2026_Updated.json');
const dayOf = (g: { sportData?: unknown }) => (g.sportData as { dayOfSeason?: number } | undefined)?.dayOfSeason ?? 0;

/** The run at the end of `record.streak` (oldest first, last ten results). */
function trailing(streak: string[]): { won: boolean; length: number } {
  const last = streak[streak.length - 1];
  let length = 0;
  for (let i = streak.length - 1; i >= 0 && streak[i] === last; i--) length++;
  return { won: last === 'W', length };
}

/**
 * Give a team's first games, in calendar order, the listed results. `dated:
 * false` strips the day from each, as older saves did to played games.
 */
function playOut(league: League, team: BasketballTeam, results: ('W' | 'L')[], dated = true): { league: League; team: BasketballTeam } {
  const mine = league.games
    .filter(g => g.homeTeamId === team.id || g.awayTeamId === team.id)
    .sort((a, b) => dayOf(a) - dayOf(b))
    .slice(0, results.length);
  const resultById = new Map(mine.map((g, i) => [g.id, results[i]]));
  const games = league.games.map(g => {
    const r = resultById.get(g.id);
    if (!r) return g;
    const homeWon = (g.homeTeamId === team.id) === (r === 'W');
    return {
      ...g,
      status: 'played' as const,
      finalScore: { home: homeWon ? 110 : 100, away: homeWon ? 100 : 110 },
      sportData: dated ? g.sportData : {},
    };
  });
  const wins = results.filter(r => r === 'W').length;
  const updated = { ...team, record: { ...team.record, wins, losses: results.length - wins, streak: results.slice(-10) } };
  return {
    league: { ...league, games, teams: league.teams.map(t => (t.id === team.id ? updated : t)) } as League,
    team: updated,
  };
}

describe('current run', () => {
  it('matches every team\'s real form at import and stays current as simulated games are added', () => {
    let league = leagueFromImport(convertBbgmLeague(JSON.parse(readFileSync(ROSTER, 'utf8'))));
    const check = () => {
      for (const t of league.teams as BasketballTeam[]) {
        const want = trailing(t.record.streak);
        if (want.length >= 10) continue; // the stored window only holds ten
        expect(currentRun(league, t)).toEqual(want);
      }
    };
    check(); // score-only real results
    for (let i = 0; i < 10; i++) {
      league = simNextDay(league)!.league;
      check(); // real results plus simulated games
    }
  });

  it('counts back from the latest game even when played games carry no day', () => {
    const fresh = createNewBasketballLeague({ rngSeed: 'run-undated' });
    const team = fresh.teams[0] as BasketballTeam;
    // Won the first six, then lost the last two.
    const results: ('W' | 'L')[] = ['W', 'W', 'W', 'W', 'W', 'W', 'L', 'L'];
    const undated = playOut(fresh, team, results, false);
    expect(currentRun(undated.league, undated.team)).toEqual({ won: false, length: 2 });
    const dated = playOut(fresh, team, results, true);
    expect(currentRun(dated.league, dated.team)).toEqual({ won: false, length: 2 });
  });

  it('is null before the team has played', () => {
    const fresh = createNewBasketballLeague({ rngSeed: 'run-empty' });
    expect(currentRun(fresh, fresh.teams[0] as BasketballTeam)).toBeNull();
  });
});

describe('By the Numbers streak callout', () => {
  it('does not call a single loss a skid', () => {
    const fresh = createNewBasketballLeague({ rngSeed: 'run-one-loss' });
    const { league, team } = playOut(fresh, fresh.teams[0] as BasketballTeam, ['W', 'W', 'W', 'L']);
    const first = byTheNumbers(league, team)[0];
    expect(first).toEqual({ value: 'L1', label: 'Lost last game' });
  });

  it('shows a real skid with the season record beside it', () => {
    const fresh = createNewBasketballLeague({ rngSeed: 'run-skid' });
    const results: ('W' | 'L')[] = [...Array(11).fill('W'), 'L', 'L', 'W', 'L', 'L', 'L', 'L'];
    const { league, team } = playOut(fresh, fresh.teams[0] as BasketballTeam, results);
    expect(byTheNumbers(league, team)[0]).toEqual({ value: 'L4', label: 'Skid', note: '12-6 overall' });
  });

  it('labels wins the same way', () => {
    const fresh = createNewBasketballLeague({ rngSeed: 'run-wins' });
    const one = playOut(fresh, fresh.teams[0] as BasketballTeam, ['L', 'W']);
    expect(byTheNumbers(one.league, one.team)[0]).toEqual({ value: 'W1', label: 'Won last game' });
    const three = playOut(fresh, fresh.teams[0] as BasketballTeam, ['L', 'W', 'W', 'W']);
    expect(byTheNumbers(three.league, three.team)[0]).toEqual({ value: 'W3', label: 'Win streak', note: '3-1 overall' });
  });
});
