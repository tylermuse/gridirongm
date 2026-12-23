/**
 * Hoops parity PR 5: honest team stats in an imported real season.
 *
 * A real-season league opens with the real results so far as SCORES ONLY (no
 * box scores). Points for/against are on the record and cover every game; the
 * rebound / assist / steal / block / shooting numbers come from box scores and
 * must be divided by the games that have one, not by every game played.
 *
 * The fixture goes through the real import path: sim a league to get a set of
 * believable results, feed those in as a season-in-progress (scores only),
 * then sim a week on top.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { BasketballStats, BasketballTeam } from '@bs/sport-basketball';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { applySeasonInProgress } from '../../apps/bs-basketball/src/lib/league/importSeason';
import type { ImportedSeasonInProgress } from '../../apps/bs-basketball/src/lib/data/leagueImport';
import { simThroughDay } from '../../apps/bs-basketball/src/lib/sim/simRange';
import { teamLeaders, teamStatRanks } from '../../apps/bs-basketball/src/lib/dashboard/leaders';
import { teamStatLine } from '../../apps/bs-basketball/src/lib/dashboard/summary';
import { scoringLeaders } from '../../apps/bs-basketball/src/lib/dashboard/editorial';
import { regularSeasonStatsByPlayer } from '../../apps/bs-basketball/src/lib/stats/seasonStats';
import { regularSeasonStatsByTeam } from '../../apps/bs-basketball/src/lib/stats/teamSeasonStats';
import { computeLeagueStatRanks } from '../../apps/bs-basketball/src/lib/stats/leagueRank';
import { selectAllStars } from '../../apps/bs-basketball/src/lib/allStar/allStar';
import { computeShowStatLine } from '../../apps/bs-basketball/src/lib/videoShow/teamStats';
import { showTeam } from '../../apps/bs-basketball/src/lib/videoShow/adapters';
import type { ShowPlayer, ShowTeam } from '../../apps/bs-basketball/src/lib/videoShow/types';
import {
  STATS_START_COPY, averageStatGames, hasBoxScore, leagueStatBasis, sinceDayNote, teamStatBasis,
} from '../../apps/bs-basketball/src/lib/stats/statBasis';

type League = ReturnType<typeof createNewBasketballLeague>;

/** The day the "real" results run through: about 20 games a team. */
const REAL_THROUGH = 45;
/** Then one simmed week on top: about 3 games a team. */
const SIM_THROUGH = REAL_THROUGH + 7;

const recordGames = (t: BasketballTeam) => t.record.wins + t.record.losses + (t.record.otherResults ?? 0);
const teamsOf = (l: League) => l.teams as BasketballTeam[];

/** A team's box-score total for one stat, summed over its current roster. */
function rosterTotal(l: League, t: BasketballTeam, pick: (s: BasketballStats) => number): number {
  const stats = regularSeasonStatsByPlayer(l);
  let tot = 0;
  for (const id of t.playerIds) { const s = stats.get(id as never); if (s) tot += pick(s); }
  return tot;
}

let fresh: League;
/** A normal league: every played game has a box score. */
let normal: League;
/** Day one of a real season: ~20 score-only games a team, nothing simmed. */
let dayOne: League;
/** The same league after one simmed week: ~20 score-only + ~3 box-score games
 *  a team. The generated schedule is uneven, so a team can go the week without
 *  a game: that team stays "pending" while the rest are "partial". */
let afterWeek: League;

beforeAll(() => {
  fresh = createNewBasketballLeague({ rngSeed: 'honest-team-stats' });
  normal = simThroughDay(fresh, REAL_THROUGH).league;
  const sip: ImportedSeasonInProgress = {
    games: normal.games.map(g => ({
      day: (g.sportData as { dayOfSeason: number }).dayOfSeason,
      date: g.date ?? null,
      homeTeamId: g.homeTeamId,
      awayTeamId: g.awayTeamId,
      finalScore: g.status === 'played' && g.finalScore ? { home: g.finalScore.home, away: g.finalScore.away } : null,
    })),
  };
  dayOne = applySeasonInProgress(fresh, sip);
  afterWeek = simThroughDay(dayOne, SIM_THROUGH).league;
}, 120_000);

describe('stat basis', () => {
  it('a 0-0 team has no basis and a normal league is "full"', () => {
    for (const t of teamsOf(fresh)) {
      expect(teamStatBasis(fresh, t.id)).toEqual({ kind: 'none', statGames: 0, scoreOnlyGames: 0, sinceDay: null });
    }
    const basis = leagueStatBasis(normal);
    expect(basis.scoreOnlyGames.size).toBe(0);
    for (const t of teamsOf(normal)) {
      const b = teamStatBasis(normal, t.id, basis);
      expect(b.kind).toBe('full');
      expect(b.statGames).toBe(recordGames(t));
      expect(b.sinceDay).toBeNull();
      expect(sinceDayNote(b)).toBeNull();
    }
  });

  it('imported results are score-only: played, on the record, no box score', () => {
    const played = dayOne.games.filter(g => g.status === 'played');
    expect(played.length).toBeGreaterThan(250);
    expect(played.some(hasBoxScore)).toBe(false);
    for (const t of teamsOf(dayOne)) {
      expect(recordGames(t)).toBeGreaterThanOrEqual(15);
      expect(teamStatBasis(dayOne, t.id)).toEqual({
        kind: 'pending', statGames: 0, scoreOnlyGames: recordGames(t), sinceDay: null,
      });
    }
    expect(leagueStatBasis(dayOne).firstStatDay).toBeNull();
    expect(averageStatGames(dayOne)).toBe(0);
  });

  it('after a simmed week the basis is the simmed games, since the first simmed day', () => {
    const basis = leagueStatBasis(afterWeek);
    expect(basis.firstStatDay).toBeGreaterThan(REAL_THROUGH);
    expect(basis.firstStatDay).toBeLessThanOrEqual(REAL_THROUGH + 2);
    let partial = 0;
    for (const t of teamsOf(afterWeek)) {
      const b = teamStatBasis(afterWeek, t.id, basis);
      if (b.statGames === 0) {
        // No game this week: still nothing to show, and no "since" note.
        expect(b).toEqual({ kind: 'pending', statGames: 0, scoreOnlyGames: recordGames(t), sinceDay: null });
        expect(sinceDayNote(b)).toBeNull();
        continue;
      }
      partial++;
      expect(b.kind).toBe('partial');
      expect(b.statGames).toBeLessThanOrEqual(5);
      expect(b.scoreOnlyGames).toBeGreaterThanOrEqual(15);
      expect(b.statGames + b.scoreOnlyGames).toBe(recordGames(t));
      expect(b.sinceDay).toBe(basis.firstStatDay);
      expect(sinceDayNote(b)).toBe(`Since day ${basis.firstStatDay}`);
    }
    expect(partial).toBeGreaterThanOrEqual(25);
    const avg = averageStatGames(afterWeek, basis);
    expect(avg).toBeGreaterThan(2);
    expect(avg).toBeLessThan(5);
  });
});

describe('team stats card numbers (teamStatLine + teamStatRanks)', () => {
  it('~20 score-only games + ~3 box-score games: per-game numbers use the ~3', () => {
    const basis = leagueStatBasis(afterWeek);
    const teams = teamsOf(afterWeek).filter(t => (basis.statGames.get(t.id) ?? 0) > 0);
    expect(teams.length).toBeGreaterThanOrEqual(25);
    let rpgSum = 0, apgSum = 0;
    for (const t of teams) {
      const line = teamStatLine(afterWeek, t);
      const ranks = teamStatRanks(afterWeek, t);
      const gp = recordGames(t);
      const boxGames = line.statGames;
      expect(boxGames).toBe(basis.statGames.get(t.id));

      // Scoring is real for every game and keeps the full-season divisor.
      expect(line.gamesPlayed).toBe(gp);
      expect(line.ppg).toBeCloseTo(t.record.pointsFor / gp, 10);
      expect(line.oppPpg).toBeCloseTo(t.record.pointsAgainst / gp, 10);
      expect(line.basis.kind).toBe('partial');
      expect(ranks.statGames).toBe(boxGames);
      expect(boxGames).toBeLessThan(gp);

      // Box-score stats divide by the games that have a box score.
      const reb = rosterTotal(afterWeek, t, s => s.totalRebounds);
      const ast = rosterTotal(afterWeek, t, s => s.assists);
      const stl = rosterTotal(afterWeek, t, s => s.steals);
      const blk = rosterTotal(afterWeek, t, s => s.blocks);
      expect(ranks.rpg.value).toBeCloseTo(reb / boxGames, 10);
      expect(ranks.apg.value).toBeCloseTo(ast / boxGames, 10);
      expect(ranks.spg.value).toBeCloseTo(stl / boxGames, 10);
      expect(ranks.bpg.value).toBeCloseTo(blk / boxGames, 10);

      // The old divisor (every game played) gave "RPG 5.4": nowhere near real.
      expect(reb / gp).toBeLessThan(15);
      // Believable basketball for one team over a handful of games.
      expect(ranks.rpg.value).toBeGreaterThan(28);
      expect(ranks.rpg.value).toBeLessThan(62);
      expect(ranks.apg.value).toBeGreaterThan(13);
      expect(ranks.apg.value).toBeLessThan(40);
      rpgSum += ranks.rpg.value;
      apgSum += ranks.apg.value;

      for (const r of [ranks.rpg, ranks.apg, ranks.spg, ranks.bpg]) {
        expect(r.of).toBe(teams.length);
        expect(r.rank).toBeGreaterThanOrEqual(1);
        expect(r.rank).toBeLessThanOrEqual(r.of);
      }
      // Scoring ranks still run across the whole league.
      for (const r of [ranks.ppg, ranks.oppPpg, ranks.diff]) {
        expect(r.of).toBe(afterWeek.teams.length);
        expect(r.rank).toBeGreaterThanOrEqual(1);
      }
    }
    // The spec's acceptance band, on the league average.
    expect(rpgSum / teams.length).toBeGreaterThan(35);
    expect(rpgSum / teams.length).toBeLessThan(55);
    expect(apgSum / teams.length).toBeGreaterThan(18);
    expect(apgSum / teams.length).toBeLessThan(35);
  });

  it('ranks compare each team on its own box-score games', () => {
    const basis = leagueStatBasis(afterWeek);
    const teams = teamsOf(afterWeek).filter(t => (basis.statGames.get(t.id) ?? 0) > 0);
    const byRpg = teams
      .map(t => ({ t, v: rosterTotal(afterWeek, t, s => s.totalRebounds) / teamStatBasis(afterWeek, t.id).statGames }))
      .sort((a, b) => b.v - a.v);
    expect(teamStatRanks(afterWeek, byRpg[0].t).rpg.rank).toBe(1);
    expect(teamStatRanks(afterWeek, byRpg[byRpg.length - 1].t).rpg.rank).toBe(teams.length);
    // A team with more games on the record does not rank lower for it.
    const ranks = byRpg.map(x => teamStatRanks(afterWeek, x.t).rpg.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));

    // A team with no box-score games yet is left out, not ranked last on 0.0.
    for (const t of teamsOf(afterWeek).filter(x => (basis.statGames.get(x.id) ?? 0) === 0)) {
      expect(teamStatRanks(afterWeek, t).rpg).toEqual({ value: 0, rank: 0, of: teams.length });
    }
  });

  it('only score-only games: scoring is shown, box-score stats are unranked, leaders are empty', () => {
    expect(STATS_START_COPY).toBe('Stats start with your first game.');
    for (const t of teamsOf(dayOne)) {
      const line = teamStatLine(dayOne, t);
      const ranks = teamStatRanks(dayOne, t);
      expect(line.gamesPlayed).toBeGreaterThanOrEqual(15);
      expect(line.ppg).toBeGreaterThan(80);
      expect(line.statGames).toBe(0);
      expect(line.basis.kind).toBe('pending');
      expect(line.fgPct).toBeNull();
      expect(line.leader).toBeNull();
      expect(ranks.ppg.rank).toBeGreaterThanOrEqual(1);
      for (const r of [ranks.rpg, ranks.apg, ranks.spg, ranks.bpg]) {
        expect(r).toEqual({ value: 0, rank: 0, of: 0 });
      }
      expect(teamLeaders(dayOne, t)).toEqual([]);
    }
    expect(scoringLeaders(dayOne, 5)).toEqual([]);
  });

  it('a normal league (all box scores) is unchanged', () => {
    const teams = teamsOf(normal);
    for (const t of teams) {
      const gp = recordGames(t);
      const line = teamStatLine(normal, t);
      const ranks = teamStatRanks(normal, t);
      expect(line.statGames).toBe(gp);
      expect(line.basis.kind).toBe('full');
      expect(line.basis.sinceDay).toBeNull();
      // Exactly the old formula: roster totals over every game played.
      expect(ranks.rpg.value).toBe(rosterTotal(normal, t, s => s.totalRebounds) / gp);
      expect(ranks.apg.value).toBe(rosterTotal(normal, t, s => s.assists) / gp);
      expect(ranks.spg.value).toBe(rosterTotal(normal, t, s => s.steals) / gp);
      expect(ranks.bpg.value).toBe(rosterTotal(normal, t, s => s.blocks) / gp);
      expect(ranks.rpg.of).toBe(teams.length);
      // And the old rank: position among all 30 by that same number.
      const all = teams.map(x => rosterTotal(normal, x, s => s.totalRebounds) / recordGames(x)).sort((a, b) => b - a);
      expect(ranks.rpg.rank).toBe(all.indexOf(ranks.rpg.value) + 1);
    }
  });
});

describe('player lines and qualification rules', () => {
  it('team leaders and their league ranks come from the simmed games only', () => {
    const ranks = computeLeagueStatRanks(afterWeek);
    const stats = regularSeasonStatsByPlayer(afterWeek);
    // Every ranked player is measured on his own box-score games.
    let maxGp = 0;
    for (const s of stats.values()) maxGp = Math.max(maxGp, s.gamesPlayed);
    expect(maxGp).toBeLessThanOrEqual(5);
    expect(ranks.of).toBeGreaterThan(100);

    const t = teamsOf(afterWeek)[0];
    const leaders = teamLeaders(afterWeek, t);
    expect(leaders.map(l => l.category)).toEqual(['Points', 'Rebounds', 'Assists', 'Defense']);
    const pts = leaders[0];
    const own = stats.get(pts.player.id as never)!;
    expect(pts.value).toBeCloseTo(own.points / own.gamesPlayed, 10);
    if (pts.rank != null) {
      // The rank is his place among qualified players by the same per-game number.
      const gpMin = Math.max(1, Math.floor(maxGp * 0.4));
      const better = [...stats.values()].filter(s => s.gamesPlayed >= gpMin && s.points / s.gamesPlayed > pts.value).length;
      expect(pts.rank).toBe(better + 1);
      expect(pts.of).toBe(ranks.of);
    }
  });

  it('scoring leaders and All-Star picks qualify against box-score games, not the record', () => {
    // Against the record (~24 games) nobody with 3 games would qualify.
    expect(scoringLeaders(afterWeek, 5).length).toBe(5);
    const stars = selectAllStars(afterWeek, SIM_THROUGH);
    expect(stars.east.length).toBeGreaterThan(0);
    expect(stars.west.length).toBeGreaterThan(0);
    // Normal league: still fills.
    expect(scoringLeaders(normal, 5).length).toBe(5);
    expect(selectAllStars(normal, REAL_THROUGH).east.length).toBeGreaterThan(0);
  });

  it('/stats team table: box-score columns use the box-score games', () => {
    const agg = regularSeasonStatsByTeam(afterWeek);
    const basis = leagueStatBasis(afterWeek);
    for (const t of teamsOf(afterWeek)) {
      expect(agg.get(t.id)!.gp).toBe(basis.statGames.get(t.id) ?? 0);
      expect(agg.get(t.id)!.gp).toBeLessThan(recordGames(t));
    }
  });
});

describe('show stat line (computeShowStatLine)', () => {
  const mk = (id: string, wins: number, losses: number, statGames?: number): ShowTeam => ({
    id, abbreviation: id.toUpperCase(), city: id, name: id, conference: 'East', division: 'A',
    record: { wins, losses, pointsFor: 110 * (wins + losses), pointsAgainst: 108 * (wins + losses) },
    ...(statGames != null ? { statGames } : {}),
  });
  const player = (id: string, teamId: string, reb: number, ast: number): ShowPlayer => ({
    id, firstName: 'A', lastName: id, teamId, position: 'C', age: 25, potential: 80, ratings: { overall: 80 },
    stats: {
      gamesPlayed: 3, minutes: 90, points: 60, totalRebounds: reb, assists: ast, steals: 3, blocks: 3, turnovers: 6,
      fieldGoalsMade: 24, fieldGoalsAttempted: 50, threePointsMade: 6, threePointsAttempted: 15,
      freeThrowsMade: 6, freeThrowsAttempted: 8,
    },
  } as ShowPlayer);
  const value = (line: ReturnType<typeof computeShowStatLine>, key: string) => line?.stats.find(s => s.key === key)?.value;

  it('divides rebounds and assists by statGames when the show knows them', () => {
    const a = mk('a', 20, 4, 3), b = mk('b', 12, 12, 3);
    const players = [player('p1', 'a', 135, 78), player('p2', 'b', 120, 66)];
    const line = computeShowStatLine(a, [a, b], players);
    expect(value(line, 'reb')).toBe('45.0');
    expect(value(line, 'ast')).toBe('26.0');
    expect(value(line, 'ppg')).toBe('110.0');
    expect(line!.stats.find(s => s.key === 'reb')!.rank).toBe(1);
  });

  it('falls back to the record when statGames is absent (older callers)', () => {
    const a = mk('a', 2, 1), b = mk('b', 1, 2);
    const line = computeShowStatLine(a, [a, b], [player('p1', 'a', 135, 78), player('p2', 'b', 120, 66)]);
    expect(value(line, 'reb')).toBe('45.0');
  });

  it('leaves the box-score tiles out while the team has no box-score games', () => {
    const a = mk('a', 14, 10, 0), b = mk('b', 12, 12, 0);
    const line = computeShowStatLine(a, [a, b], []);
    expect(line!.record).toBe('14-10');
    expect(line!.stats.map(s => s.key)).toEqual(['ppg', 'pag']);
  });

  it('the league adapter passes the box-score game count through', () => {
    const t = teamsOf(afterWeek)[0];
    const n = leagueStatBasis(afterWeek).statGames.get(t.id) ?? 0;
    expect(showTeam(t, n).statGames).toBe(n);
    expect(showTeam(t).statGames).toBeUndefined();
  });
});
