/**
 * Free agency opens with the whole pool on it (BS Hoops).
 *
 * "Sign Free Agents" (the click that rolls the league into the preseason FA
 * window) used to run two rounds of AI signings before the Free Agency page had
 * ever been shown. About 45 of the best 50 free agents — usually including the
 * player the user had just let walk — were gone from a market nobody had seen,
 * so free agency looked bare on day 0 ("I let him walk but he's not here").
 *
 * Now the click signs nobody. Rivals still compete: a round of AI signings
 * follows every skipped day and every user signing, and the AI finishes its
 * shopping when the season tips off — from "Start the Season" or from any other
 * button that plays the first game (Watch Live and the sim actions used to skip
 * that pass entirely).
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';

// The store reports sims to analytics; keep the test offline.
vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn(), flushEvents: vi.fn() }));

import { createNewBasketballLeague } from '@/../apps/bs-basketball/src/lib/league/createLeague';
import { simNextDay } from '@/../apps/bs-basketball/src/lib/sim/runSimDay';
import { initializePlayoffs, simPlayoffDay, getBracket, isRegularSeasonComplete } from '@/../apps/bs-basketball/src/lib/playoffs';
import { enterOffseason } from '@/../apps/bs-basketball/src/lib/season';
import { autoPickUntilUser } from '@/../apps/bs-basketball/src/lib/draft';
import {
  FA_DAYS,
  TIP_OFF_AI_ROUNDS,
  closePreseasonWindow,
  freeAgentPool,
  getFaDay,
  getMaxRoster,
  isPreseasonWindowOpen,
  isSeasonUnderway,
  releasePlayer,
  runAiFreeAgency,
} from '@/../apps/bs-basketball/src/lib/freeAgency';
import { applyWalk } from '@/../apps/bs-basketball/src/lib/roster/release';
import { setGodMode } from '@/../apps/bs-basketball/src/lib/godMode/godMode';
import { getTransactions } from '@/../apps/bs-basketball/src/lib/transactions';
import { useLeagueStore } from '@/../apps/bs-basketball/src/lib/store/leagueStore';
import type { BasketballLeagueState } from '@/../apps/bs-basketball/src/lib/persistence/db';
import type { BasketballPlayer, BasketballTeam } from '@bs/sport-basketball';

type L = ReturnType<typeof createNewBasketballLeague>;

const store = () => useLeagueStore.getState();
const live = () => store().league as unknown as L;
const load = (l: L) => useLeagueStore.setState({ league: l as unknown as BasketballLeagueState, error: null, loading: false });

const userTeam = (l: L) => l.teams.find(t => t.id === l.userTeamId) as BasketballTeam;
const player = (l: L, id: string) => l.players[id as keyof typeof l.players] as BasketballPlayer;
const aiTeams = (l: L) => l.teams.filter(t => t.id !== l.userTeamId);
const gamesPlayed = (l: L) => l.games.filter(g => g.status === 'played').length;

/** AI free-agent signings logged for the league's current season. */
const signingsThisSeason = (l: L) =>
  getTransactions(l).filter(t => t.kind === 'signing' && t.season === l.currentSeason).length;

/** Rostered players who joined their team off this season's free-agent market. */
const signedOffThePool = (l: L) =>
  l.teams.flatMap(t => t.playerIds).filter(id => {
    const sd = player(l, id).sportData as { acquiredVia?: string; acquiredSeason?: number };
    return sd.acquiredVia === 'free-agency' && sd.acquiredSeason === l.currentSeason;
  });

function completeSeason(seed: string): L {
  let l = createNewBasketballLeague({ rngSeed: seed });
  l = { ...l, userTeamId: l.teams[0].id };
  let g = 0;
  while (!isRegularSeasonComplete(l) && g++ < 400) { const r = simNextDay(l); if (!r) break; l = r.league; }
  l = initializePlayoffs(l); g = 0;
  while (!getBracket(l)!.complete && g++ < 200) { const r = simPlayoffDay(l); if (!r) break; l = r.league; }
  return l;
}

describe('free agency opens with the whole pool on it', () => {
  /** Offseason, draft done, the user's expiring players let walk: one click from FA. */
  let reSign: L;
  /** The best player the user let walk. */
  let walkedId: string;
  /** The league as the Free Agency page first shows it (day 0). */
  let day0: L;
  let poolBeforeClick: string[];

  beforeAll(async () => {
    let l = completeSeason('fa-open-market');
    // Put the user's best young player on an expiring deal, so the re-sign
    // window always has a decision in it (whether anyone's contract happens to
    // run out after one generated season is down to luck).
    const star = userTeam(l).playerIds
      .map(id => player(l, id))
      .filter(p => p.age <= 26 && (p.contract?.years.some(y => y.season === l.currentSeason) ?? false))
      .sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
    expect(star).toBeDefined();
    const expiring: BasketballPlayer = {
      ...star,
      contract: { ...star.contract!, years: star.contract!.years.filter(y => y.season <= l.currentSeason) },
    };
    l = { ...l, players: { ...l.players, [star.id]: expiring } };
    l = enterOffseason(l);
    // Auto-pick the whole draft (null never matches a pick).
    const uid = l.userTeamId;
    l = { ...autoPickUntilUser({ ...l, userTeamId: null }, null), userTeamId: uid };

    // Re-sign window: "Let All Walk", then trim to the roster limit.
    const pending = ((l.sportData as { pendingResign?: string[] }).pendingResign ?? [])
      .filter(id => userTeam(l).playerIds.includes(id as never));
    expect(pending).toContain(star.id);
    walkedId = star.id;
    for (const id of pending) l = applyWalk(l, id);
    while (userTeam(l).playerIds.length > getMaxRoster(l)) {
      const worst = [...userTeam(l).playerIds].sort((a, b) => player(l, a).ratings.overall - player(l, b).ratings.overall)[0];
      l = releasePlayer(l, worst);
    }
    reSign = l;
    poolBeforeClick = [...l.freeAgentIds];
    expect(poolBeforeClick).toContain(walkedId);

    // "Sign Free Agents": the real store action behind the button.
    load(reSign);
    const season = await store().startNextSeason();
    expect(store().error).toBeNull();
    expect(season).toBe(reSign.currentSeason + 1);
    day0 = live();
  }, 120_000);

  it('the click that opens free agency signs nobody', () => {
    expect(day0.currentPhase).toBe('preseason');
    expect(getFaDay(day0)).toBe(0);
    expect(isPreseasonWindowOpen(day0)).toBe(true);

    expect(signingsThisSeason(day0)).toBe(0);
    expect(signedOffThePool(day0)).toEqual([]);
    // Nobody who was a free agent before the click has been taken off the market.
    const pool = new Set<string>(day0.freeAgentIds);
    expect(poolBeforeClick.filter(id => !pool.has(id))).toEqual([]);
  });

  it('a player the user let walk is on the market when it opens', () => {
    expect(day0.freeAgentIds).toContain(walkedId);
    expect(player(day0, walkedId).rosterSlot).toBeNull();
    expect(freeAgentPool(day0).some(f => f.player.id === walkedId)).toBe(true);
  });

  it('rival teams start signing as soon as a day passes', async () => {
    load(day0);
    const signed = await store().advanceFreeAgency(1);
    const day1 = live();
    expect(getFaDay(day1)).toBe(1);
    expect(signed).toBeGreaterThan(0);
    expect(signingsThisSeason(day1)).toBe(signed);
    // The user's team is never touched by the AI market.
    expect(userTeam(day1).playerIds).toEqual(userTeam(day0).playerIds);
  });

  it('tipping off from day 0 stocks rival rosters as fully as the early rounds did', () => {
    const closed = closePreseasonWindow(day0);
    expect(closed.signings.length).toBeGreaterThan(0);
    expect(isSeasonUnderway(closed.league)).toBe(true);
    expect(getFaDay(closed.league)).toBe(FA_DAYS);
    expect(isPreseasonWindowOpen(closed.league)).toBe(false);
    // Before, a user who went straight to "Start the Season" got two early
    // rounds plus the tip-off rounds. Rivals run out of moves well inside the
    // tip-off rounds alone, so the two extra rounds sign nobody: the league is
    // no weaker on opening night without them.
    const withEarlyRounds = runAiFreeAgency(day0, { rounds: 2 + TIP_OFF_AI_ROUNDS });
    expect(withEarlyRounds.signings.map(s => s.playerId)).toEqual(closed.signings.map(s => s.playerId));
    // The pass never touches the user's roster and never mutates its input.
    expect(userTeam(closed.league as L).playerIds).toEqual(userTeam(day0).playerIds);
    expect(getFaDay(day0)).toBe(0);
  });

  it('the window is only open in the preseason', () => {
    expect(isPreseasonWindowOpen(reSign)).toBe(false); // offseason: last season's games are on the books
    expect(isPreseasonWindowOpen(day0)).toBe(true);
  });

  it('"Start the Season" closes the window without playing a game', async () => {
    load(day0);
    expect(await store().beginRegularSeason()).toBe(true);
    const l = live();
    expect(isSeasonUnderway(l)).toBe(true);
    expect(getFaDay(l)).toBe(FA_DAYS);
    expect(gamesPlayed(l)).toBe(0);
    expect(signingsThisSeason(l)).toBeGreaterThan(0);
  });

  // Watch Live is offered in the preseason, and the sim actions can be reached
  // there too. Each used to go straight to the games, skipping the AI's tip-off
  // signings, so the best free agents stayed on the market all season.
  const firstGamePaths: [string, () => Promise<unknown>][] = [
    ['Watch Live', () => store().watchNextUserGame()],
    ['Sim Day', () => store().simDay()],
    ['Sim Week', () => store().simRange('week')],
    ['Sim next game', () => store().simNextUserGame()],
    ['God Mode forced result', async () => ((await store().forceUserGame(true)) ? true : null)],
  ];
  it.each(firstGamePaths)('%s from day 0 closes the window before the first game', async (label, play) => {
    load(label.startsWith('God Mode') ? (setGodMode(day0, true) as L) : day0);
    expect(await play()).not.toBeNull();
    const l = live();
    expect(store().error).toBeNull();
    expect(gamesPlayed(l)).toBeGreaterThan(0);
    expect(isSeasonUnderway(l)).toBe(true);
    expect(getFaDay(l)).toBe(FA_DAYS);
    expect(signingsThisSeason(l)).toBeGreaterThan(0);
    // Every rival had a legal roster to play that first game with.
    for (const t of aiTeams(l)) expect(t.playerIds.length).toBeGreaterThanOrEqual(13);
  });

  it('a later sim does not reopen or re-run the window', async () => {
    load(day0);
    await store().simDay();
    const afterFirst = live();
    const signed = signingsThisSeason(afterFirst);
    await store().simDay();
    const afterSecond = live();
    expect(isPreseasonWindowOpen(afterSecond)).toBe(false);
    expect(getFaDay(afterSecond)).toBe(FA_DAYS);
    expect(signingsThisSeason(afterSecond)).toBe(signed);
  });
});
