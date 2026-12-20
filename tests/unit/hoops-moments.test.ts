/**
 * BS Hoops celebration cards: detection, the strict clinch maths, the per-sim
 * limits, seen-tracking and the queue. Fixture leagues are built by hand so
 * each case says exactly what happened.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  detectChampion, detectClinches, detectMoments, detectSeriesWins, detectStreaks, isStreakMilestone,
} from '../../apps/bs-basketball/src/lib/moments/detect';
import { limitMoments } from '../../apps/bs-basketball/src/lib/moments/limit';
import { celebrateSim, planCelebration, seenMoments } from '../../apps/bs-basketball/src/lib/moments/celebrate';
import { momentsEnabled } from '../../apps/bs-basketball/src/lib/moments/flag';
import { useMomentQueue } from '../../apps/bs-basketball/src/lib/moments/queue';
import type { HoopsMoment } from '../../apps/bs-basketball/src/lib/moments/types';
import { clinchedSpots, conferenceOutlook } from '../../apps/bs-basketball/src/lib/standings/clinchedSpots';
import type { PlayoffBracket, PlayoffSeries } from '../../apps/bs-basketball/src/lib/playoffs/types';

type League = Parameters<typeof detectMoments>[0];
type Game = League['games'][number];

const SEASON = 2027;
const U = 'U';

/* ─── Fixture league ─── */

interface Line { w: number; l: number; left: number; real?: boolean }

function team(id: string, conference: string) {
  return {
    id, city: `${id} City`, name: `${id}s`, abbreviation: id, primaryColor: '#123456', secondaryColor: '#ffffff',
    record: { wins: 0, losses: 0, otherResults: 0, pointsFor: 0, pointsAgainst: 0, streak: [] },
    sportData: { conference, division: 'D' },
  };
}

/**
 * A league where each listed team has exactly the given record, built from
 * games against one team in the other conference (which nobody is seeded
 * against). Game n of a team is on day n: wins first, then losses, then the
 * games still to play.
 */
function leagueOf(lines: Record<string, Line>, conference = 'Eastern', extra: Partial<League> = {}): League {
  const games: Game[] = [];
  for (const [id, line] of Object.entries(lines)) {
    for (let n = 1; n <= line.w + line.l + line.left; n++) {
      const played = n <= line.w + line.l;
      const won = n <= line.w;
      games.push({
        id: `${id}-g${n}`, season: SEASON, competitionId: 'primary', date: '', homeTeamId: id, awayTeamId: 'FILL',
        status: played ? 'played' : 'scheduled',
        finalScore: played ? (won ? { home: 110, away: 100 } : { home: 100, away: 110 }) : null,
        boxScores: {},
        sportData: played && line.real ? { dayOfSeason: n, realResult: true } : { dayOfSeason: n },
      } as unknown as Game);
    }
  }
  return {
    id: 'L1', currentSeason: SEASON, currentPhase: 'regular_season', currentTick: 1, userTeamId: U,
    teams: [...Object.keys(lines).map(id => team(id, conference)), team('FILL', conference === 'Eastern' ? 'Western' : 'Eastern')],
    games, players: {}, sportData: {},
    ...extra,
  } as unknown as League;
}

/** The same league after `id` plays its next `n` scheduled games, all wins or all losses. */
function play(league: League, id: string, n: number, result: 'W' | 'L' = 'W'): League {
  let left = n;
  const games = league.games.map(g => {
    if (left === 0 || g.status !== 'scheduled' || g.homeTeamId !== id) return g;
    left -= 1;
    return { ...g, status: 'played', finalScore: result === 'W' ? { home: 110, away: 100 } : { home: 100, away: 110 } } as Game;
  });
  return { ...league, games };
}

/** Eleven East rivals: R1-R5 far ahead, R6-R11 at the given line. */
function east(user: Line, chasers: Line, leaders: Line = { w: 55, l: 5, left: 22 }): Record<string, Line> {
  const out: Record<string, Line> = { [U]: user };
  for (let i = 1; i <= 5; i++) out[`R${i}`] = leaders;
  for (let i = 6; i <= 11; i++) out[`R${i}`] = chasers;
  return out;
}

const kinds = (ms: HoopsMoment[]) => ms.map(m => m.id);

/* ─── Clinch maths ─── */

describe('clinchedSpots: guaranteed finish', () => {
  // Chasers at 27-33 with 22 left can reach 49 wins at most.
  const chasers = { w: 27, l: 33, left: 22 };

  it('clinches a top-6 spot when only five rivals can still reach the team', () => {
    const league = leagueOf(east({ w: 50, l: 10, left: 22 }, chasers));
    expect(conferenceOutlook(league, U)).toMatchObject({ worstRank: 6, size: 12, wins: 50, losses: 10, remaining: 22 });
    expect(clinchedSpots(league, U)).toEqual({ playIn: true, playoff: true, topSeed: false });
  });

  it('does not clinch one win short: a rival that can only tie still counts', () => {
    // 49 wins, and six chasers can reach 49. A tie is a tiebreaker, not a clinch.
    const league = leagueOf(east({ w: 49, l: 11, left: 22 }, chasers));
    expect(conferenceOutlook(league, U)?.worstRank).toBe(12);
    expect(clinchedSpots(league, U)).toEqual({ playIn: false, playoff: false, topSeed: false });
  });

  it('a play-in spot is a top-10 finish', () => {
    // Leaders plus four chasers who can pass: worst case 10th.
    const lines = east({ w: 50, l: 10, left: 22 }, chasers);
    for (const id of ['R6', 'R7', 'R8', 'R9']) lines[id] = { w: 40, l: 20, left: 22 };
    const league = leagueOf(lines);
    expect(conferenceOutlook(league, U)?.worstRank).toBe(10);
    expect(clinchedSpots(league, U)).toEqual({ playIn: true, playoff: false, topSeed: false });
    // One more rival in reach and even the play-in is not safe.
    const eleventh = leagueOf({ ...lines, R10: { w: 40, l: 20, left: 22 } });
    expect(clinchedSpots(eleventh, U).playIn).toBe(false);
  });

  it('the top seed needs every rival out of reach', () => {
    const out = { w: 30, l: 30, left: 22 }; // 52 at best
    expect(clinchedSpots(leagueOf(east({ w: 53, l: 7, left: 22 }, out, out)), U).topSeed).toBe(true);
    expect(clinchedSpots(leagueOf(east({ w: 52, l: 8, left: 22 }, out, out)), U).topSeed).toBe(false);
  });

  it('compares win percentage when teams play different numbers of games', () => {
    // 20-0 with 10 left is a floor of .667. A rival at 15-0 with 5 left can
    // only reach 20 wins, but 20-0 is 1.000: it can still finish ahead.
    const lines: Record<string, Line> = { [U]: { w: 20, l: 0, left: 10 } };
    for (let i = 1; i <= 11; i++) lines[`R${i}`] = { w: 0, l: 20, left: 10 };
    expect(clinchedSpots(leagueOf(lines), U).topSeed).toBe(true);
    lines.R1 = { w: 15, l: 0, left: 4 }; // 19 wins at best, but .950 at best
    expect(clinchedSpots(leagueOf(lines), U).topSeed).toBe(false);
  });

  it('nothing is clinched before a game is played, or in a conference too small for it to mean anything', () => {
    const fresh: Record<string, Line> = {};
    for (const id of [U, 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']) fresh[id] = { w: 0, l: 0, left: 82 };
    expect(clinchedSpots(leagueOf(fresh), U)).toEqual({ playIn: false, playoff: false, topSeed: false });

    // Eight teams: everyone is "top 10". That is not a clinch.
    const small: Record<string, Line> = { [U]: { w: 60, l: 0, left: 22 } };
    for (let i = 1; i <= 7; i++) small[`R${i}`] = { w: 0, l: 60, left: 22 };
    expect(clinchedSpots(leagueOf(small), U)).toEqual({ playIn: false, playoff: true, topSeed: true });

    // No schedule at all (the offseason).
    expect(clinchedSpots({ ...leagueOf(fresh), games: [] } as League, U)).toEqual({ playIn: false, playoff: false, topSeed: false });
  });

  it('once the season is over the real seeding decides, ties and all', () => {
    // U and R1 both finish 50-32. Nothing separates them but the last
    // tiebreaker, so only one of them is the top seed, and it is whoever the
    // bracket's own seeding puts first.
    const lines: Record<string, Line> = { [U]: { w: 50, l: 32, left: 0 }, R1: { w: 50, l: 32, left: 0 } };
    for (let i = 2; i <= 11; i++) lines[`R${i}`] = { w: 20, l: 62, left: 0 };
    const league = leagueOf(lines);
    const ranks = [conferenceOutlook(league, U)!.worstRank, conferenceOutlook(league, 'R1')!.worstRank].sort();
    expect(ranks).toEqual([1, 2]);
    expect(clinchedSpots(league, U).playoff).toBe(true);
    // Last place of twelve is outside the top 10.
    expect(conferenceOutlook(leagueOf({ ...lines, R11: { w: 1, l: 81, left: 0 } }), 'R11')?.worstRank).toBe(12);
  });

  it('can look at the season as it stood on an earlier day', () => {
    // Everyone has played 60; the user's 50th win comes on day 61.
    const league = play(leagueOf(east({ w: 49, l: 11, left: 22 }, chasers)), U, 1);
    expect(clinchedSpots(league, U).playoff).toBe(true);
    expect(clinchedSpots(league, U, 61).playoff).toBe(true);
    // As of day 60 it had 49 wins: not yet clear of the chasers' 49.
    expect(clinchedSpots(league, U, 60).playoff).toBe(false);
    expect(conferenceOutlook(league, U, 60)).toMatchObject({ wins: 49, losses: 11, remaining: 22 });
  });

  it('is null-safe for a team that is not in the league', () => {
    expect(conferenceOutlook(leagueOf(east({ w: 1, l: 0, left: 1 }, chasers)), 'NOPE')).toBeNull();
  });
});

/* ─── Clinch detection ─── */

describe('detectClinches', () => {
  const chasers = { w: 27, l: 33, left: 22 };
  const oneShort = () => leagueOf(east({ w: 49, l: 11, left: 22 }, chasers));

  it('fires the day the clinching game is simmed', () => {
    const before = oneShort();
    const after = play(before, U, 1);
    const ms = detectClinches(before, after);
    expect(kinds(ms)).toEqual([`clinch-playin-${SEASON}`, `clinch-playoff-${SEASON}`]);
    expect(ms[1]).toMatchObject({ kind: 'clinch', clinchLevel: 'playoff', day: 61, playoff: false, teamId: U, confetti: true });
    expect(ms[1].headline).toBe('CLINCHED: PLAYOFF BOUND');
    expect(ms[1].detail).toContain('top-6 seed in the East');
    expect(ms[1].note).toBe('50-11. 21 games left.');
  });

  it('does not fire one game short', () => {
    const before = leagueOf(east({ w: 48, l: 12, left: 22 }, chasers));
    expect(detectClinches(before, play(before, U, 1))).toEqual([]);
  });

  it('does not fire on a loss that changes nothing', () => {
    const before = oneShort();
    expect(detectClinches(before, play(before, U, 1, 'L'))).toEqual([]);
  });

  it('fires when rivals lose on a day the team did not play', () => {
    let after = oneShort();
    for (let i = 6; i <= 11; i++) after = play(after, `R${i}`, 1, 'L'); // chasers now reach 48 at best
    const ms = detectClinches(oneShort(), after);
    expect(kinds(ms)).toContain(`clinch-playoff-${SEASON}`);
    expect(ms.find(m => m.clinchLevel === 'playoff')?.note).toBe('49-11. 22 games left.');
  });

  it('does not fire for a clinch the league already had (a load, an import, a second sim)', () => {
    const clinched = play(oneShort(), U, 1);
    expect(detectClinches(clinched, clinched)).toEqual([]);
    expect(detectClinches(clinched, { ...clinched })).toEqual([]);
    expect(detectClinches(clinched, play(clinched, U, 3))).toEqual([]);
  });

  it('puts each clinch on the day of the batch it was reached', () => {
    // Leaders at 40-20 reach 62 at best: the playoff spot comes with win 50
    // (day 61), the top seed with win 63 (day 74).
    const before = leagueOf(east({ w: 49, l: 11, left: 22 }, chasers, { w: 40, l: 20, left: 22 }));
    const ms = detectClinches(before, play(before, U, 22));
    expect(ms.map(m => [m.clinchLevel, m.day])).toEqual([['playIn', 61], ['playoff', 61], ['topSeed', 74]]);
    expect(ms[2].headline).toBe('CLINCHED THE TOP SEED');
    expect(ms[2].note).toBe('63-11. 8 games left.');
    // Reached on the last day of the schedule, there is nothing left to play.
    const late = leagueOf(east({ w: 59, l: 22, left: 1 }, { w: 30, l: 51, left: 1 }, { w: 58, l: 22, left: 2 }));
    expect(detectClinches(late, play(late, U, 1)).find(m => m.clinchLevel === 'topSeed')).toBeUndefined();
    const last = leagueOf(east({ w: 60, l: 21, left: 1 }, { w: 30, l: 51, left: 1 }, { w: 58, l: 22, left: 2 }));
    expect(detectClinches(last, play(last, U, 1)).find(m => m.clinchLevel === 'topSeed')?.note).toBe('61-21. Regular season complete.');
  });

  it('needs the same save, season and team on both sides', () => {
    const before = oneShort();
    const after = play(before, U, 1);
    expect(detectClinches({ ...before, userTeamId: 'R1' } as League, after)).toEqual([]);
    expect(detectClinches({ ...before, currentSeason: SEASON - 1 } as League, after)).toEqual([]);
    expect(detectClinches({ ...before, id: 'other' } as League, after)).toEqual([]);
    expect(detectClinches({ ...before, userTeamId: null } as League, { ...after, userTeamId: null } as League)).toEqual([]);
  });
});

/* ─── Win streaks ─── */

describe('detectStreaks', () => {
  const others: Record<string, Line> = { A: { w: 1, l: 1, left: 80 } };

  it('7, then every 3 more', () => {
    expect([5, 6, 7, 8, 9, 10, 11, 12, 13, 16].filter(isStreakMilestone)).toEqual([7, 10, 13, 16]);
  });

  it('fires when the seventh straight win is simmed', () => {
    const before = leagueOf({ [U]: { w: 6, l: 0, left: 76 }, ...others });
    const ms = detectStreaks(before, play(before, U, 1));
    expect(kinds(ms)).toEqual([`streak-7-${SEASON}-d7`]);
    expect(ms[0]).toMatchObject({ kind: 'streak', streak: 7, day: 7, playoff: false, headline: '7 STRAIGHT WINS', note: '7-0 on the season.' });
  });

  it('does not fire at 6, 8 or 9, and a loss starts the count again', () => {
    const six = leagueOf({ [U]: { w: 5, l: 0, left: 77 }, ...others });
    expect(detectStreaks(six, play(six, U, 1))).toEqual([]);
    const seven = leagueOf({ [U]: { w: 7, l: 0, left: 75 }, ...others });
    expect(detectStreaks(seven, play(seven, U, 2))).toEqual([]);
    const lost = play(play(leagueOf({ [U]: { w: 6, l: 0, left: 76 }, ...others }), U, 1, 'L'), U, 5);
    expect(detectStreaks(lost, play(lost, U, 1))).toEqual([]);
  });

  it('does not fire again for a milestone already reached before this sim', () => {
    const at7 = leagueOf({ [U]: { w: 7, l: 0, left: 75 }, ...others });
    expect(detectStreaks(at7, at7)).toEqual([]);
    expect(detectStreaks(at7, play(at7, 'A', 1))).toEqual([]);
  });

  it('a multi-day sim reports each milestone it passed', () => {
    const before = leagueOf({ [U]: { w: 5, l: 0, left: 77 }, ...others });
    expect(kinds(detectStreaks(before, play(before, U, 8)))).toEqual([`streak-7-${SEASON}-d7`, `streak-10-${SEASON}-d10`, `streak-13-${SEASON}-d13`]);
  });

  it('never fires for a streak that came in with imported real results', () => {
    // Opened mid-season on a real 6-game winning streak; the first simmed game is a win.
    const imported = leagueOf({ [U]: { w: 6, l: 0, left: 76, real: true }, ...others });
    expect(detectStreaks(imported, play(imported, U, 1))).toEqual([]);
    // Even a real streak that was already past a milestone stays quiet,
    const real9 = leagueOf({ [U]: { w: 9, l: 0, left: 73, real: true }, ...others });
    expect(detectStreaks(real9, play(real9, U, 1))).toEqual([]);
    // and the count starts from the first simulated game: six more wins is not seven,
    const six = play(real9, U, 6);
    expect(detectStreaks(real9, six)).toEqual([]);
    // the seventh simulated win is.
    expect(kinds(detectStreaks(six, play(six, U, 1)))).toEqual([`streak-7-${SEASON}-d16`]);
  });
});

/* ─── Playoffs ─── */

/** Team ids are branded strings in the real types; fixtures use plain ones. */
type SeriesOver = { [K in keyof PlayoffSeries]?: PlayoffSeries[K] extends string | null ? string | null : PlayoffSeries[K] };

function series(id: string, round: number, roundName: string, over: SeriesOver = {}): PlayoffSeries {
  return {
    id, round, roundName, conference: 'Eastern', teamA: null, teamB: null, seedA: null, seedB: null,
    winsA: 0, winsB: 0, winnerTeamId: null, gameIds: [], next: null, ...over,
  } as unknown as PlayoffSeries;
}

function withBracket(parts: { playIn?: PlayoffSeries[]; rounds: PlayoffSeries[][]; championTeamId?: string | null }, games: Game[] = []): League {
  const bracket = {
    season: SEASON, playIn: parts.playIn ?? [], rounds: parts.rounds, seeds: { Eastern: [], Western: [] }, seedInfo: {},
    dayIndex: 5, championTeamId: parts.championTeamId ?? null, runnerUpTeamId: null, complete: !!parts.championTeamId,
  } as unknown as PlayoffBracket;
  const base = leagueOf({ [U]: { w: 1, l: 0, left: 0 }, X: { w: 0, l: 1, left: 0 }, Y: { w: 0, l: 1, left: 0 } });
  return { ...base, currentPhase: 'playoffs', games: [...base.games, ...games], sportData: { playoffs: bracket } } as League;
}

describe('detectSeriesWins', () => {
  const r1 = (winsA: number, done: boolean, over: SeriesOver = {}) => series('E-R1-2', 1, 'First Round', {
    teamA: U, teamB: 'X', winsA, winsB: 2, winnerTeamId: done ? U : null, next: { seriesId: 'E-SF-A', slot: 'B' }, ...over,
  });
  const sf = (a: string | null, b: string | null) => series('E-SF-A', 2, 'Conference Semis', { teamA: a, teamB: b });
  const rounds = (first: PlayoffSeries, semi: PlayoffSeries) => [[first], [semi], [], [series('FINALS', 4, 'Finals', { conference: 'Finals' })]];

  it('fires with the series score and the next opponent', () => {
    const before = withBracket({ rounds: rounds(r1(3, false), sf('Y', null)) });
    const after = withBracket({ rounds: rounds(r1(4, true), sf('Y', U)) });
    const ms = detectSeriesWins(before, after);
    expect(kinds(ms)).toEqual([`series-E-R1-2-${SEASON}`]);
    expect(ms[0]).toMatchObject({ kind: 'seriesWin', playoff: true, label: 'Series win', headline: 'ON TO THE CONFERENCE SEMIS' });
    expect(ms[0].detail).toBe('The U City Us beat the X City Xs 4-2 in the First Round.');
    expect(ms[0].note).toBe('Next: Conference Semis vs the Y City Ys.');
  });

  it('says so when the next opponent is not decided yet', () => {
    const before = withBracket({ rounds: rounds(r1(3, false), sf(null, null)) });
    const after = withBracket({ rounds: rounds(r1(4, true), sf(null, U)) });
    expect(detectSeriesWins(before, after)[0].note).toBe('Next: Conference Semis. Opponent to be decided.');
  });

  it('does not fire for a series still going, one the opponent won, or one already won', () => {
    const live = withBracket({ rounds: rounds(r1(3, false), sf(null, null)) });
    expect(detectSeriesWins(live, live)).toEqual([]);
    const lostIt = withBracket({ rounds: rounds(r1(3, false, { winsB: 4, winnerTeamId: 'X' }), sf(null, 'X')) });
    expect(detectSeriesWins(live, lostIt)).toEqual([]);
    const won = withBracket({ rounds: rounds(r1(4, true), sf(null, U)) });
    expect(detectSeriesWins(won, won)).toEqual([]);
  });

  it('does not fire when the bracket was not there before the sim', () => {
    const noBracket = leagueOf({ [U]: { w: 1, l: 0, left: 0 } });
    const won = withBracket({ rounds: rounds(r1(4, true), sf(null, U)) });
    expect(detectSeriesWins(noBracket, won)).toEqual([]);
  });

  it('a play-in win names the seed, the score and the first-round opponent', () => {
    const game = {
      id: 'pi-1', season: SEASON, homeTeamId: 'X', awayTeamId: U, status: 'played', finalScore: { home: 101, away: 108 },
      boxScores: {}, sportData: { isPlayoff: true },
    } as unknown as Game;
    const pi = (done: boolean) => series('E-PI-A', 0, '7/8 · winner is #7', {
      teamA: 'X', teamB: U, winsB: done ? 1 : 0, winnerTeamId: done ? U : null, gameIds: done ? ['pi-1'] : [],
      next: { seriesId: 'E-R1-4', slot: 'B' }, winsNeeded: 1, feedsSeed: 7,
    });
    const first = (b: string | null) => series('E-R1-4', 1, 'First Round', { teamA: 'Y', teamB: b });
    const before = withBracket({ playIn: [pi(false)], rounds: [[first(null)], [], [], []] });
    const after = withBracket({ playIn: [pi(true)], rounds: [[first(U)], [], [], []] }, [game]);
    const ms = detectSeriesWins(before, after);
    expect(ms[0]).toMatchObject({ id: `series-E-PI-A-${SEASON}`, label: 'Play-in win', headline: 'PLAY-IN WIN: THE 7 SEED', playoff: true });
    expect(ms[0].detail).toBe('The U City Us beat the X City Xs 108-101 and are in the playoffs as the 7 seed.');
    expect(ms[0].note).toBe('Next: First Round vs the Y City Ys.');
  });

  it('the 9/10 play-in win is not a seed yet', () => {
    const pi = (done: boolean) => series('E-PI-B', 0, '9/10 · loser out', {
      teamA: U, teamB: 'X', winsA: done ? 1 : 0, winnerTeamId: done ? U : null, next: { seriesId: 'E-PI-C', slot: 'B' }, winsNeeded: 1,
    });
    const last = (b: string | null) => series('E-PI-C', 0, '8 seed · winner in', { teamA: 'Y', teamB: b, winsNeeded: 1, feedsSeed: 8 });
    const before = withBracket({ playIn: [pi(false), last(null)], rounds: [[], [], [], []] });
    const after = withBracket({ playIn: [pi(true), last(U)], rounds: [[], [], [], []] });
    const m = detectSeriesWins(before, after)[0];
    expect(m.headline).toBe('PLAY-IN WIN: STILL ALIVE');
    expect(m.note).toBe('Next: 8-seed game vs the Y City Ys.');
  });
});

describe('detectChampion', () => {
  const finals = (done: boolean) => series('FINALS', 4, 'Finals', {
    conference: 'Finals', teamA: 'X', teamB: U, winsA: 3, winsB: done ? 4 : 3, winnerTeamId: done ? U : null,
  });
  const before = withBracket({ rounds: [[], [], [], [finals(false)]] });
  const after = withBracket({ rounds: [[], [], [], [finals(true)]], championTeamId: U });

  it('fires once, as the title and not as a series win', () => {
    const ms = detectMoments(before, after);
    expect(kinds(ms)).toEqual([`champion-${SEASON}`]);
    expect(ms[0]).toMatchObject({ kind: 'champion', playoff: true, headline: `${SEASON} CHAMPIONS`, confetti: true });
    expect(ms[0].detail).toBe('The U City Us beat the X City Xs 4-3 in the Finals.');
  });

  it('does not fire for another team, or again once it has happened', () => {
    expect(detectChampion(before, withBracket({ rounds: [[], [], [], [finals(false)]], championTeamId: 'X' }))).toEqual([]);
    expect(detectChampion(after, after)).toEqual([]);
    expect(detectChampion(after, { ...after })).toEqual([]);
  });
});

/* ─── Limits ─── */

function mk(id: string, over: Partial<HoopsMoment> = {}): HoopsMoment {
  return {
    id, kind: 'streak', season: SEASON, day: 1, playoff: false, teamId: U, label: 'Win streak',
    headline: id, detail: '', short: id, ...over,
  };
}
const streak = (n: number, day: number) => mk(`streak-${n}`, { streak: n, day, short: `Won ${n} in a row` });
const clinch = (level: 'playIn' | 'playoff' | 'topSeed', day: number) =>
  mk(`clinch-${level}`, { kind: 'clinch', clinchLevel: level, day, confetti: true, short: `Clinched ${level}` });
const seriesWin = (id: string, day: number) => mk(id, { kind: 'seriesWin', playoff: true, day });
const champ = mk('champion', { kind: 'champion', playoff: true, day: 1100, confetti: true });

describe('limitMoments', () => {
  it('one regular-season card for a one-day sim: the clinch beats the streak', () => {
    expect(kinds(limitMoments([streak(7, 61), clinch('playoff', 61)], 'day'))).toEqual(['clinch-playoff']);
    expect(kinds(limitMoments([streak(7, 61)], 'day'))).toEqual(['streak-7']);
    expect(limitMoments([], 'day')).toEqual([]);
  });

  it('only the highest clinch from one sim', () => {
    expect(kinds(limitMoments([clinch('playIn', 61), clinch('playoff', 61)], 'day'))).toEqual(['clinch-playoff']);
    expect(kinds(limitMoments([clinch('playIn', 60), clinch('playoff', 62), clinch('topSeed', 64)], 'week'))).toEqual(['clinch-topSeed']);
  });

  it('never two from the same day, and at most three for a week, in the order they happened', () => {
    const week = [streak(7, 60), clinch('playoff', 60), streak(10, 63), streak(13, 66), streak(16, 69)];
    const out = limitMoments(week, 'week');
    expect(kinds(out)).toEqual(['clinch-playoff', 'streak-13', 'streak-16']);
    expect(new Set(out.map(m => m.day)).size).toBe(out.length);
    expect(out).toHaveLength(3);
  });

  it('a long sim shows one summary card listing the clinch and the best streak', () => {
    const season = [streak(7, 20), streak(10, 23), clinch('playIn', 120), clinch('playoff', 131), streak(7, 140), clinch('topSeed', 160), streak(13, 160)];
    const out = limitMoments(season, 'long');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'summary', playoff: false, confetti: true, id: `summary-${SEASON}-d160` });
    expect(out[0].lines).toEqual(['Clinched topSeed', 'Won 13 in a row']);
  });

  it('a long sim with a single milestone shows that card, still just one', () => {
    expect(kinds(limitMoments([streak(7, 20)], 'long'))).toEqual(['streak-7']);
    expect(kinds(limitMoments([streak(7, 20), streak(10, 30)], 'long'))).toEqual(['streak-10']);
    expect(limitMoments([], 'long')).toEqual([]);
  });

  it('playoff moments are never dropped, whatever the scope', () => {
    const playoffs = [seriesWin('s-pi', 1000), seriesWin('s-r1', 1010), seriesWin('s-r2', 1020), seriesWin('s-r3', 1030), champ];
    for (const scope of ['day', 'week', 'long'] as const) {
      expect(kinds(limitMoments(playoffs, scope))).toEqual(['s-pi', 's-r1', 's-r2', 's-r3', 'champion']);
    }
    // Alongside regular-season moments the ration applies only to those.
    expect(kinds(limitMoments([streak(7, 1), streak(10, 4), ...playoffs], 'day'))).toEqual(['streak-10', 's-pi', 's-r1', 's-r2', 's-r3', 'champion']);
    expect(limitMoments([streak(7, 1), clinch('playoff', 4), ...playoffs], 'long').map(m => m.kind))
      .toEqual(['summary', 'seriesWin', 'seriesWin', 'seriesWin', 'seriesWin', 'champion']);
  });
});

/* ─── Seen-tracking on the league ─── */

describe('planCelebration and the seen list', () => {
  const chasers = { w: 27, l: 33, left: 22 };
  const before = leagueOf(east({ w: 49, l: 11, left: 22 }, chasers));
  const after = play(before, U, 1);

  it('a league without the field has seen nothing, and gains the field only when there is something to remember', () => {
    expect('seenMoments' in after).toBe(false);
    expect(seenMoments(after)).toEqual([]);
    const quiet = planCelebration(before, play(before, U, 1, 'L'), 'day');
    expect(quiet.league).not.toHaveProperty('seenMoments');
    expect(quiet.cards).toEqual([]);

    const plan = planCelebration(before, after, 'day');
    expect(kinds(plan.cards)).toEqual([`clinch-playoff-${SEASON}`]);
    // Shown or folded away, everything found is remembered.
    expect(seenMoments(plan.league)).toEqual([`clinch-playin-${SEASON}`, `clinch-playoff-${SEASON}`]);
    expect(after).not.toHaveProperty('seenMoments'); // the input is not mutated
  });

  it('a moment the save has seen never fires again, also after a reload', () => {
    const plan = planCelebration(before, after, 'day');
    const reloaded = JSON.parse(JSON.stringify(plan.league)) as League;
    expect(seenMoments(reloaded)).toHaveLength(2);
    // The same change replayed against the saved league: nothing new.
    const again = planCelebration(before, reloaded, 'day');
    expect(again.cards).toEqual([]);
    expect(again.league).toBe(reloaded);
  });

  it('keeps what the save had seen and survives junk in the field', () => {
    const withOld = { ...after, seenMoments: ['streak-7-2026-d40'] } as League;
    expect(seenMoments(planCelebration(before, withOld, 'day').league)).toEqual(['streak-7-2026-d40', `clinch-playin-${SEASON}`, `clinch-playoff-${SEASON}`]);
    const junk = { ...after, seenMoments: 'nope' } as unknown as League;
    expect(seenMoments(junk)).toEqual([]);
    expect(planCelebration(before, junk, 'day').cards).toHaveLength(1);
  });

  it('caps the list at 200, dropping the oldest', () => {
    const full = { ...after, seenMoments: Array.from({ length: 200 }, (_, i) => `old-${i}`) } as League;
    const seen = seenMoments(planCelebration(before, full, 'day').league);
    expect(seen).toHaveLength(200);
    expect(seen[0]).toBe('old-2');
    expect(seen.slice(-2)).toEqual([`clinch-playin-${SEASON}`, `clinch-playoff-${SEASON}`]);
  });
});

/* ─── The queue and the flag ─── */

describe('celebrateSim', () => {
  const chasers = { w: 27, l: 33, left: 22 };
  const before = leagueOf(east({ w: 49, l: 11, left: 22 }, chasers));
  const after = play(before, U, 1);
  const q = () => useMomentQueue.getState();

  beforeEach(() => useMomentQueue.setState({ pending: [], run: null, awaitingLiveUntil: 0, liveOpen: 0 }));
  afterEach(() => vi.unstubAllEnvs());

  it('queues the cards and returns the league that remembers them', () => {
    const league = celebrateSim(before, after, 'day');
    expect(kinds(q().pending)).toEqual([`clinch-playoff-${SEASON}`]);
    expect(seenMoments(league)).toHaveLength(2);
    // The save now knows: simming on from it queues nothing more.
    celebrateSim(league, play(league, U, 1), 'day');
    expect(q().pending).toHaveLength(1);
  });

  it('a double-clicked sim (two runs from one snapshot) shows the card once', () => {
    celebrateSim(before, after, 'day');
    celebrateSim(before, after, 'day');
    expect(q().pending).toHaveLength(1);
    q().startRun();
    celebrateSim(before, after, 'day');
    expect(q().pending).toEqual([]);
    expect(q().run?.cards).toHaveLength(1);
  });

  it('plays one run at a time; skip all drops what is waiting', () => {
    q().push([mk('a'), mk('b')]);
    q().startRun();
    q().push([mk('c')]);
    q().startRun();
    expect(q().run).toMatchObject({ index: 0 });
    expect(q().run!.cards.map(c => c.id)).toEqual(['a', 'b']);
    q().advance();
    expect(q().run!.index).toBe(1);
    q().skipAll();
    expect(q().run).toBeNull();
    expect(q().pending).toEqual([]);
  });

  it('a watch action holds the cards for the live viewer', () => {
    celebrateSim(before, after, 'week', { live: true });
    expect(q().awaitingLiveUntil).toBeGreaterThan(Date.now());
    q().liveOpened();
    expect(q()).toMatchObject({ liveOpen: 1, awaitingLiveUntil: 0 });
    q().liveClosed();
    q().liveClosed();
    expect(q().liveOpen).toBe(0);
    expect(q().pending).toHaveLength(1);
  });

  it('is on outside production, off in production unless the flag is 1', () => {
    expect(momentsEnabled()).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_HOOPS_MOMENTS', '');
    expect(momentsEnabled()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_HOOPS_MOMENTS', '1');
    expect(momentsEnabled()).toBe(true);
  });

  it('with the flag off nothing is queued and nothing is written to the league', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_HOOPS_MOMENTS', '');
    const league = celebrateSim(before, after, 'day', { live: true });
    expect(league).toBe(after);
    expect(league).not.toHaveProperty('seenMoments');
    expect(q()).toMatchObject({ pending: [], awaitingLiveUntil: 0 });
  });

  it('never throws into a sim', () => {
    const broken = { ...after, games: null } as unknown as League;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(celebrateSim(before, broken, 'day')).toBe(broken);
    spy.mockRestore();
  });
});
