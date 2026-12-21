/**
 * Celebration cards over a real simulated season and postseason.
 *
 * One league is simmed day by day, then replayed with every team in turn as
 * the user's team. That checks the things fixtures cannot: that no day ever
 * shows more than one regular-season card, that nothing fires twice, and that
 * every clinch the detector announced was true when the season ended.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { simNextDay } from '../../apps/bs-basketball/src/lib/sim/runSimDay';
import { getBracket, initializePlayoffs, isRegularSeasonComplete, seedConferences, simPlayoffDay } from '../../apps/bs-basketball/src/lib/playoffs';
import { isStreakMilestone } from '../../apps/bs-basketball/src/lib/moments/detect';
import { planCelebration, seenMoments } from '../../apps/bs-basketball/src/lib/moments/celebrate';
import type { HoopsMoment, SimScope } from '../../apps/bs-basketball/src/lib/moments/types';

type League = ReturnType<typeof createNewBasketballLeague>;

/** The regular season, one league per simmed day (index 0 = before opening night). */
let days: League[] = [];
/** The postseason, one league per playoff day (index 0 = bracket just seeded). */
let playoffDays: League[] = [];

beforeAll(() => {
  let league = createNewBasketballLeague({ rngSeed: 'moments-season' });
  days = [league];
  for (let guard = 0; guard < 400 && !isRegularSeasonComplete(league); guard++) {
    const r = simNextDay(league);
    if (!r) break;
    league = r.league as League;
    days.push(league);
  }
  league = initializePlayoffs(league) as League;
  playoffDays = [league];
  for (let guard = 0; guard < 200; guard++) {
    const r = simPlayoffDay(league);
    if (!r) break;
    league = r.league as League;
    playoffDays.push(league);
    if (getBracket(league)?.complete) break;
  }
}, 120_000);

/** Replay `steps` as `teamId`, `stride` days per sim action, carrying the save's seen list forward. */
function replay(steps: League[], teamId: string, stride: number, scope: SimScope): { shown: HoopsMoment[][]; seen: readonly string[] } {
  const as = (l: League, seen: readonly string[]) => ({ ...l, userTeamId: teamId, ...(seen.length ? { seenMoments: [...seen] } : {}) }) as League;
  let seen: readonly string[] = [];
  const shown: HoopsMoment[][] = [];
  for (let i = 0; i + 1 < steps.length; i += stride) {
    const to = Math.min(steps.length - 1, i + stride);
    const plan = planCelebration(as(steps[i], seen), as(steps[to], seen), scope);
    seen = seenMoments(plan.league);
    shown.push(plan.cards);
  }
  return { shown, seen };
}

describe('a simulated regular season', () => {
  it('plays to the end', () => {
    expect(days.length).toBeGreaterThan(100);
    expect(isRegularSeasonComplete(days[days.length - 1])).toBe(true);
  });

  it('sim day: never more than one regular-season card, never the same moment twice', () => {
    for (const team of days[0].teams) {
      const { shown, seen } = replay(days, team.id, 1, 'day');
      for (const cards of shown) expect(cards.filter(c => !c.playoff).length).toBeLessThanOrEqual(1);
      expect(new Set(seen).size).toBe(seen.length);
      const ids = shown.flat().map(c => c.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('sim week: at most three cards, each from a different day', () => {
    for (const team of days[0].teams) {
      for (const cards of replay(days, team.id, 7, 'week').shown) {
        expect(cards.length).toBeLessThanOrEqual(3);
        expect(new Set(cards.map(c => c.day)).size).toBe(cards.length);
        expect(cards.every(c => c.kind !== 'summary')).toBe(true);
      }
    }
  });

  it('sim rest of season: at most one card', () => {
    let summaries = 0;
    for (const team of days[0].teams) {
      const { shown } = replay(days, team.id, days.length, 'long');
      expect(shown).toHaveLength(1);
      expect(shown[0].length).toBeLessThanOrEqual(1);
      if (shown[0][0]?.kind === 'summary') {
        summaries += 1;
        expect(shown[0][0].lines!.length).toBeGreaterThan(1);
      }
    }
    // A whole season always gives somebody both a clinch and a streak.
    expect(summaries).toBeGreaterThan(0);
  });

  it('every clinch announced during the season was true at the end, and nobody who earned one was missed', () => {
    const final = days[days.length - 1];
    const season = final.currentSeason;
    const { Eastern, Western } = seedConferences(final);
    const top = (n: number) => new Set([...Eastern.slice(0, n), ...Western.slice(0, n)]);
    const fired = { playin: new Set<string>(), playoff: new Set<string>(), topseed: new Set<string>() };
    const earlyDays: number[] = [];
    for (const team of final.teams) {
      const { seen, shown } = replay(days, team.id, 1, 'day');
      for (const level of ['playin', 'playoff', 'topseed'] as const) {
        if (seen.includes(`clinch-${level}-${season}`)) fired[level].add(team.id);
      }
      for (const c of shown.flat()) if (c.kind === 'clinch') earlyDays.push(c.day);
    }
    // Sound: nothing announced that did not hold. Complete: the final day
    // settles every spot, so by then each team has heard about its own.
    expect([...fired.playin].sort()).toEqual([...top(10)].sort());
    expect([...fired.playoff].sort()).toEqual([...top(6)].sort());
    expect([...fired.topseed].sort()).toEqual([...top(1)].sort());
    // And the strict maths does find clinches before the final day.
    const lastDay = Math.max(...final.games.map(g => (g.sportData as { dayOfSeason?: number }).dayOfSeason ?? 0));
    expect(earlyDays.some(d => d < lastDay)).toBe(true);
  });

  it('streak cards match the win streaks in the results', () => {
    const final = days[days.length - 1];
    const day = (g: League['games'][number]) => (g.sportData as { dayOfSeason?: number }).dayOfSeason ?? 0;
    let total = 0;
    for (const team of final.teams) {
      const expected: string[] = [];
      let run = 0;
      const mine = final.games.filter(g => g.homeTeamId === team.id || g.awayTeamId === team.id).sort((a, b) => day(a) - day(b));
      for (const g of mine) {
        const won = (g.homeTeamId === team.id) === (g.finalScore!.home > g.finalScore!.away);
        run = won ? run + 1 : 0;
        if (isStreakMilestone(run)) expected.push(`streak-${run}-${final.currentSeason}-d${day(g)}`);
      }
      const { seen } = replay(days, team.id, 1, 'day');
      expect(seen.filter(id => id.startsWith('streak-')).sort()).toEqual(expected.sort());
      total += expected.length;
    }
    expect(total).toBeGreaterThan(0);
  });
});

describe('a simulated postseason', () => {
  it('each series win and the title fire once, for the team that won', () => {
    const final = playoffDays[playoffDays.length - 1];
    const bracket = getBracket(final)!;
    expect(bracket.complete).toBe(true);
    const decided = [...(bracket.playIn ?? []), ...bracket.rounds.flat()].filter(s => s.winnerTeamId && s.round < 4);

    const champions: string[] = [];
    let seriesCards = 0;
    for (const team of final.teams) {
      // Day by day and all at once must agree: playoff moments are never rationed.
      const daily = replay(playoffDays, team.id, 1, 'day').shown.flat();
      const allAtOnce = replay(playoffDays, team.id, playoffDays.length, 'long').shown.flat();
      expect(allAtOnce.map(c => c.id)).toEqual(daily.map(c => c.id));
      expect(daily.every(c => c.playoff)).toBe(true);

      const won = decided.filter(s => s.winnerTeamId === team.id).map(s => `series-${s.id}-${bracket.season}`);
      expect(daily.filter(c => c.kind === 'seriesWin').map(c => c.id).sort()).toEqual(won.sort());
      seriesCards += won.length;
      if (daily.some(c => c.kind === 'champion')) {
        champions.push(team.id);
        // The title comes last.
        expect(daily[daily.length - 1].kind).toBe('champion');
      }
    }
    expect(champions).toEqual([bracket.championTeamId]);
    expect(seriesCards).toBe(decided.length);
  });
});
