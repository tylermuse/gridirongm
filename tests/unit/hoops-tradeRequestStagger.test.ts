/**
 * Staggered trade requests (Hoops parity PR 4).
 *
 * Seen live: a league created by mid-season import on day 53 had ten players
 * file a trade request on day 61. Every discontent clock started on the same
 * day and every player used the same threshold. Each player now waits a few
 * extra days of his own (a hash of his id, nothing stored) and at most two
 * requests are filed league-wide per day.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { convertBbgmLeague } from '../../apps/bs-basketball/src/lib/data/leagueImport';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { leagueFromImport } from '../../apps/bs-basketball/src/lib/league/fromImport';
import {
  ANGRY_FILE_DAYS, DISCONTENT_FILE_DAYS, MAX_FILE_STAGGER_DAYS, MAX_NEW_REQUESTS_PER_DAY,
  fileStaggerDays, fileThresholdDays, refreshTradeRequests,
} from '../../apps/bs-basketball/src/lib/roster/tradeRequests';
import { playerMood } from '../../apps/bs-basketball/src/lib/roster/mood';
import { contractYearsLeft } from '../../apps/bs-basketball/src/lib/roster/playerActions';
import { effectiveStarterIds } from '../../apps/bs-basketball/src/lib/roster/role';
import { simNextDay } from '../../apps/bs-basketball/src/lib/sim/runSimDay';
import type { BasketballPlayer, BasketballTeam } from '@bs/sport-basketball';

type League = ReturnType<typeof createNewBasketballLeague>;

const ROSTER = resolve(__dirname, '../../apps/bs-basketball/public/rosters/BBGM_NBA_Roster_2026_Updated.json');

const playersOf = (league: League) => Object.values(league.players as Record<string, BasketballPlayer>);
const filedOn = (league: League, day: number) =>
  playersOf(league).filter(p => p.sportData.tradeRequest?.stage === 'requested' && p.sportData.tradeRequest.requestedOn === day);
const requestRumorsOn = (league: League, day: number) =>
  ((league.sportData as { tradeRumors?: { id: string; day: number }[] }).tradeRumors ?? [])
    .filter(r => r.id.startsWith('req-') && r.day === day);

/**
 * A generated league with fixed player ids (`p-0`, `p-1`, ...) and `teamCount`
 * teams made of 85-rated players, so every non-starter on those teams is Angry.
 * Generated ids carry a timestamp, which would move the stagger run to run.
 */
function angryLeague(seed: string, teamCount: number): League {
  const base = createNewBasketballLeague({ rngSeed: seed });
  const rename = new Map(Object.keys(base.players).map((id, i) => [id, `p-${i}`]));
  const stars = new Set(base.teams.slice(0, teamCount).flatMap(t => t.playerIds as string[]));
  const players: Record<string, BasketballPlayer> = {};
  for (const [id, p] of Object.entries(base.players as Record<string, BasketballPlayer>)) {
    const newId = rename.get(id)!;
    players[newId] = {
      ...p,
      id: newId as BasketballPlayer['id'],
      ratings: stars.has(id) ? { ...p.ratings, overall: 85 } : p.ratings,
    };
  }
  return {
    ...base,
    players,
    teams: base.teams.map(t => ({ ...t, playerIds: t.playerIds.map(id => rename.get(id)!) })),
    freeAgentIds: base.freeAgentIds.map(id => rename.get(id) ?? id),
  } as League;
}

/** Every rostered player's mood label, read the way the daily pass reads it. */
function moodLabels(league: League): Map<string, string> {
  const players = league.players as Record<string, BasketballPlayer>;
  const out = new Map<string, string>();
  for (const team of league.teams as BasketballTeam[]) {
    const roster = team.playerIds.map(id => players[id]).filter(Boolean);
    const starters = effectiveStarterIds(league, team, roster);
    const byTalent = [...roster].sort((a, b) => b.ratings.overall - a.ratings.overall);
    byTalent.forEach((p, talentRank) => {
      out.set(p.id, playerMood({
        player: p, team, talentRank, isStarter: starters.has(p.id), yearsLeft: contractYearsLeft(p, league.currentSeason),
      }).label);
    });
  }
  return out;
}

/** Move the calendar to `day` and run the daily trade-request pass. */
const advanceTo = (league: League, day: number): League =>
  refreshTradeRequests({ ...league, currentTick: day } as League) as League;

describe('per-player filing stagger', () => {
  it('is a fixed 0-14 day offset for a given player id', () => {
    expect(MAX_FILE_STAGGER_DAYS).toBe(14);
    expect(fileStaggerDays('player-0')).toBe(12);
    expect(fileStaggerDays('player-1')).toBe(14);
    expect(fileStaggerDays('player-41')).toBe(6);
    expect(fileStaggerDays('player-42')).toBe(13);
    expect(fileStaggerDays('player-450')).toBe(12);
    expect(fileStaggerDays('bball-p-1797803811089-0')).toBe(0);
    // Same id, same answer.
    expect(fileStaggerDays('player-41')).toBe(fileStaggerDays('player-41'));
  });

  it('stays in range and uses every offset across a league of ids', () => {
    const counts = new Array<number>(MAX_FILE_STAGGER_DAYS + 1).fill(0);
    for (let i = 0; i < 600; i++) {
      const d = fileStaggerDays(`player-${i}`);
      expect(Number.isInteger(d)).toBe(true);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(MAX_FILE_STAGGER_DAYS);
      counts[d]++;
    }
    // 600 ids over 15 offsets is 40 each if even. None empty, none hogging.
    for (const c of counts) {
      expect(c).toBeGreaterThanOrEqual(20);
      expect(c).toBeLessThanOrEqual(60);
    }
  });

  it('adds the offset to the old fixed thresholds', () => {
    expect(fileThresholdDays('player-41', 'Angry')).toBe(ANGRY_FILE_DAYS + 6);
    expect(fileThresholdDays('player-41', 'Unhappy')).toBe(DISCONTENT_FILE_DAYS + 6);
    expect(fileThresholdDays('player-41', 'Restless')).toBe(DISCONTENT_FILE_DAYS + 6);
  });
});

describe('refreshTradeRequests over 30 days', () => {
  it('never files more than two a day, never early, and longest-overdue first', () => {
    // 3 teams of stars: 30 Angry non-starters whose clocks all start on day 1.
    let league = advanceTo(angryLeague('stagger-cap', 3), 1);
    const cohort = playersOf(league).filter(p => p.sportData.tradeRequest?.stage === 'unhappy');
    expect(cohort.length).toBeGreaterThanOrEqual(30);
    expect(filedOn(league, 1)).toHaveLength(0);
    // Nothing here changes a mood (no games, no moves), so read them once.
    const labels = moodLabels(league);
    expect(cohort.filter(p => labels.get(p.id) === 'Angry').length).toBeGreaterThanOrEqual(30);

    let total = 0;
    const filingDays = new Set<number>();
    for (let day = 2; day <= 31; day++) {
      const before = league;
      league = advanceTo(league, day);
      const filed = filedOn(league, day);
      expect(filed.length).toBeLessThanOrEqual(MAX_NEW_REQUESTS_PER_DAY);
      // Each filing seeds exactly one rumor, so the rumor mill is capped too.
      expect(requestRumorsOn(league, day)).toHaveLength(filed.length);
      total += filed.length;
      if (filed.length) filingDays.add(day);

      const overdue = (p: BasketballPlayer) => {
        const r = (before.players as Record<string, BasketballPlayer>)[p.id].sportData.tradeRequest!;
        return day - r.since - fileThresholdDays(p.id, labels.get(p.id)!);
      };
      // Nobody files before his own threshold.
      for (const p of filed) expect(overdue(p)).toBeGreaterThanOrEqual(0);
      // Anyone left waiting is no further overdue than those who filed.
      if (filed.length === MAX_NEW_REQUESTS_PER_DAY) {
        const leastOverdueFiler = Math.min(...filed.map(overdue));
        const waiting = playersOf(league).filter(p => p.sportData.tradeRequest?.stage === 'unhappy' && overdue(p) >= 0);
        for (const p of waiting) expect(overdue(p)).toBeLessThanOrEqual(leastOverdueFiler);
      }
    }
    // With one fixed threshold all 30 would have filed on day 8. Staggered and
    // capped, they are spread over many days.
    expect(total).toBeGreaterThan(MAX_NEW_REQUESTS_PER_DAY);
    expect(filingDays.size).toBeGreaterThanOrEqual(10);
  });

  it('nobody waits forever: the whole queue files within its bounded wait', () => {
    let league = advanceTo(angryLeague('stagger-drain', 2), 1);
    const cohort = playersOf(league).filter(p => p.sportData.tradeRequest?.stage === 'unhappy').map(p => p.id);
    expect(cohort.length).toBeGreaterThanOrEqual(20);
    // Everyone is due by day 1 + 10 + 14; after that the queue drains two a day.
    const lastDay = 1 + DISCONTENT_FILE_DAYS + MAX_FILE_STAGGER_DAYS + Math.ceil(cohort.length / MAX_NEW_REQUESTS_PER_DAY);
    for (let day = 2; day <= lastDay; day++) {
      league = advanceTo(league, day);
      expect(filedOn(league, day).length).toBeLessThanOrEqual(MAX_NEW_REQUESTS_PER_DAY);
    }
    const players = league.players as Record<string, BasketballPlayer>;
    for (const id of cohort) expect(players[id].sportData.tradeRequest?.stage).toBe('requested');
  });

  it('is deterministic: the same league files the same players on the same days', () => {
    // One league, run twice: league generation itself is not seeded end to end.
    const start = angryLeague('stagger-repeat', 3);
    const run = () => {
      let league = advanceTo(start, 1);
      const log: string[] = [];
      for (let day = 2; day <= 31; day++) {
        league = advanceTo(league, day);
        log.push(`${day}:${filedOn(league, day).map(p => p.id).sort().join(',')}`);
      }
      return log;
    };
    expect(run()).toEqual(run());
  });

  it('counts requests already dated today against the cap', () => {
    let league = advanceTo(angryLeague('stagger-same-day', 3), 1);
    // Far enough on that the whole cohort is overdue.
    const day = 1 + ANGRY_FILE_DAYS + MAX_FILE_STAGGER_DAYS + 1;
    league = advanceTo(league, day);
    expect(filedOn(league, day)).toHaveLength(MAX_NEW_REQUESTS_PER_DAY);
    // A second pass over the same day files nobody else.
    const again = advanceTo(league, day);
    expect(filedOn(again, day).map(p => p.id).sort()).toEqual(filedOn(league, day).map(p => p.id).sort());
    expect(requestRumorsOn(again, day)).toHaveLength(MAX_NEW_REQUESTS_PER_DAY);
  });
});

describe('fresh real-season league, 30 simulated days', () => {
  it('no day has more than two new trade requests', () => {
    let league = leagueFromImport(convertBbgmLeague(JSON.parse(readFileSync(ROSTER, 'utf8')))) as League;
    const denver = (league.teams as BasketballTeam[]).find(t => t.city === 'Denver');
    league = { ...league, userTeamId: denver?.id ?? league.teams[0].id } as League;

    const perDay: number[] = [];
    const rumorsPerDay = new Map<number, number>();
    for (let i = 0; i < 30; i++) {
      const step = simNextDay(league)!;
      league = step.league as League;
      perDay.push(filedOn(league, step.day).length);
    }
    for (const r of (league.sportData as { tradeRumors?: { id: string; day: number }[] }).tradeRumors ?? []) {
      if (r.id.startsWith('req-')) rumorsPerDay.set(r.day, (rumorsPerDay.get(r.day) ?? 0) + 1);
    }

    expect(Math.max(...perDay)).toBeLessThanOrEqual(MAX_NEW_REQUESTS_PER_DAY);
    expect(Math.max(0, ...rumorsPerDay.values())).toBeLessThanOrEqual(MAX_NEW_REQUESTS_PER_DAY);
    // Requests still happen: the loop is slowed, not switched off.
    expect(perDay.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  }, 120_000);
});
