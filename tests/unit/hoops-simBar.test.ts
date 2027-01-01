/**
 * BS Hoops phone thumb bar: the regular season's third sim button.
 *
 *   - "Sim to Trade Deadline" is offered only while it would sim something.
 *     `currentTick` is the last day played, so on deadline day itself the old
 *     `currentTick <= deadline` check left a dead option in the menu.
 *   - The thumb bar holds the primary, its first alternative and one long sim:
 *     "To Deadline" while the deadline is ahead, "Sim Season" after it
 *     (football's phone labels). Other phases keep two buttons.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import { simNextDay } from '@/../apps/bs-basketball/src/lib/sim/runSimDay';
import { simThroughDay, scheduledDaysThrough } from '@/../apps/bs-basketball/src/lib/sim/simRange';
import { getTradeDeadlineDay } from '@/../apps/bs-basketball/src/lib/rules/leagueRules';
import { getAllStarDay } from '@/../apps/bs-basketball/src/lib/allStar/allStar';
import { releasePlayer } from '@/../apps/bs-basketball/src/lib/freeAgency';
import { nextAction, thumbBarActions, type ActionKey, type NextAction } from '@/../apps/bs-basketball/src/lib/ui/nextAction';

type League = ReturnType<typeof createNewBasketballLeague>;

/** The shell's `visible` list: primary first, then the secondaries. */
function visibleOf(a: NextAction) {
  return [
    { key: a.primary, label: a.label, short: undefined as string | undefined },
    ...(a.secondary ?? []).map(s => ({ key: s.key, label: s.label, short: s.short })),
  ];
}
const keysOf = (league: League): ActionKey[] => visibleOf(nextAction(league)).map(a => a.key);
/** What the thumb bar prints, left to right. */
const barOf = (league: League): string[] => thumbBarActions(visibleOf(nextAction(league))).map(a => a.short ?? a.label);

const withDeadline = (league: League, day: number): League => ({
  ...league,
  sportData: { ...(league.sportData ?? {}), commissionerSettings: { tradeDeadlineDay: day } },
});

/** Last day with a regular-season game at or before `day`. */
function lastGameDayThrough(league: League, day: number): number {
  let last = 0;
  for (const g of league.games) {
    const d = (g.sportData as { dayOfSeason?: number } | undefined)?.dayOfSeason;
    if (typeof d === 'number' && d <= day && d > last) last = d;
  }
  return last;
}

describe('hoops thumb bar: third sim button', () => {
  let early: League;        // one day played: break and deadline both ahead
  let afterBreak: League;   // past the All-Star break, deadline still ahead
  let eve: League;          // one game day left before the deadline
  let onDeadline: League;   // every game through deadline day played
  let pastDeadline: League; // one day past the deadline
  let over: League;         // regular season complete
  let deadline: number;
  let allStar: number;

  beforeAll(() => {
    const fresh = createNewBasketballLeague({ rngSeed: 'thumb-bar' });
    deadline = getTradeDeadlineDay(fresh);
    allStar = getAllStarDay(fresh) ?? 0;
    early = simNextDay(fresh)!.league;
    afterBreak = simThroughDay(early, allStar + 1).league;
    eve = simThroughDay(afterBreak, lastGameDayThrough(fresh, deadline) - 1).league;
    onDeadline = simThroughDay(eve, deadline).league;
    pastDeadline = simNextDay(onDeadline)!.league;
    over = simThroughDay(pastDeadline, null).league;
  }, 120_000);

  it('stock calendar puts the break before the deadline', () => {
    expect(allStar).toBeGreaterThan(0);
    expect(allStar).toBeLessThan(deadline);
  });

  it('before the break: To Deadline is the third button, the break stays in the menu', () => {
    expect(keysOf(early)).toEqual(['simDay', 'simWeek', 'simAllStar', 'simDeadline', 'simSeason']);
    expect(barOf(early)).toEqual(['Sim Day', 'Sim Week', 'To Deadline']);
  });

  it('after the break, deadline ahead: still To Deadline', () => {
    expect(keysOf(afterBreak)).toEqual(['simDay', 'simWeek', 'simDeadline', 'simSeason']);
    expect(barOf(afterBreak)).toEqual(['Sim Day', 'Sim Week', 'To Deadline']);
  });

  it('one game day before the deadline: To Deadline still has a day to sim', () => {
    expect(scheduledDaysThrough(eve, deadline)).toBe(1);
    expect(barOf(eve)).toEqual(['Sim Day', 'Sim Week', 'To Deadline']);
    expect(simThroughDay(eve, deadline).gamesSimmed).toBeGreaterThan(0);
  });

  it('on deadline day: nothing left to sim to, so the button is Sim Season', () => {
    // Trades are still open (the window shuts on the next simmed day)...
    expect(onDeadline.currentTick).toBeLessThanOrEqual(deadline);
    // ...but a deadline sim would do nothing, so it is no longer offered.
    expect(simThroughDay(onDeadline, deadline).gamesSimmed).toBe(0);
    expect(keysOf(onDeadline)).toEqual(['simDay', 'simWeek', 'simSeason']);
    expect(barOf(onDeadline)).toEqual(['Sim Day', 'Sim Week', 'Sim Season']);
  });

  it('past the deadline: Sim Season', () => {
    expect(pastDeadline.currentTick).toBeGreaterThan(deadline);
    expect(keysOf(pastDeadline)).toEqual(['simDay', 'simWeek', 'simSeason']);
    expect(barOf(pastDeadline)).toEqual(['Sim Day', 'Sim Week', 'Sim Season']);
  });

  it('regular season over: one button, Start Playoffs', () => {
    expect(barOf(over)).toEqual(['Start Playoffs']);
  });

  it('a deadline moved ahead of the break still takes the third slot', () => {
    const moved = withDeadline(early, 40);
    expect(getTradeDeadlineDay(moved)).toBe(40);
    expect(keysOf(moved)).toEqual(['simDay', 'simWeek', 'simDeadline', 'simAllStar', 'simSeason']);
    expect(barOf(moved)).toEqual(['Sim Day', 'Sim Week', 'To Deadline']);
    // Once that deadline is behind, the break is in the menu and the bar reads Sim Season.
    const passed = simThroughDay(moved, 41).league;
    expect(keysOf(passed)).toEqual(['simDay', 'simWeek', 'simAllStar', 'simSeason']);
    expect(barOf(passed)).toEqual(['Sim Day', 'Sim Week', 'Sim Season']);
  });

  it('other phases keep the primary and its first alternative only', () => {
    const keys = (ks: ActionKey[]) => ks.map(key => ({ key }));
    const bar = (ks: ActionKey[]) => thumbBarActions(keys(ks)).map(a => a.key);
    expect(bar(['simPlayoffDay', 'simPlayoffRound', 'simAllPlayoffs'])).toEqual(['simPlayoffDay', 'simPlayoffRound']);
    expect(bar(['simDraftToUser', 'simDraftPick', 'simDraftAll', 'goDraft'])).toEqual(['simDraftToUser', 'simDraftPick']);
    expect(bar(['goReSign', 'startNextSeason'])).toEqual(['goReSign', 'startNextSeason']);
    expect(bar(['enterOffseason'])).toEqual(['enterOffseason']);
    expect(bar([])).toEqual([]);
  });

  it('never repeats a button, even when the long sim is already in the first two', () => {
    // The pre-team picker hides the primary, so a long sim can sit second.
    const bar = thumbBarActions([{ key: 'simWeek' as ActionKey }, { key: 'simDeadline' as ActionKey }, { key: 'simSeason' as ActionKey }]);
    expect(bar.map(a => a.key)).toEqual(['simWeek', 'simDeadline']);
  });
});

describe('a brand-new league', () => {
  it('stays in the regular season when a player is released before the first game', () => {
    const league = createNewBasketballLeague();
    const team = league.teams[0];
    const before = nextAction({ ...league, userTeamId: team.id });
    const after = nextAction(releasePlayer({ ...league, userTeamId: team.id }, team.playerIds[14]));
    expect(before.phaseLabel).toContain('Regular Season');
    expect(after).toEqual(before);
  });
});
