/**
 * Big Moments for BS Hoops: detection.
 *
 * Compares the league before and after one sim action and returns what the
 * user's team just did that is worth a card: won the title, won a playoff
 * series or a play-in game, clinched something, or hit a win-streak milestone.
 *
 * Pure: no store, no randomness, no DOM. Everything is found from the two
 * league objects, so the store runs this once after a sim batch finishes and
 * the sim itself never waits on it.
 *
 * Only things that happened in this batch count. A league that is loaded or
 * imported with a clinch or a streak already in place fires nothing, because
 * "before" already had it.
 */

import type { BaseGameResult, BaseLeagueState } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats, BasketballTeam } from '@bs/sport-basketball';
import { getBracket } from '../playoffs/bracket';
import type { PlayoffBracket, PlayoffSeries } from '../playoffs/types';
import { conferenceOutlook, spotsFromOutlook } from '../standings/clinchedSpots';
import type { ClinchLevel, HoopsMoment } from './types';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;
type GameResult = BaseGameResult<BasketballStats>;

/** A win streak is a moment at 7, then every 3 more: 10, 13, 16... */
export const STREAK_FIRST = 7;
export const STREAK_STEP = 3;

/** Playoff moments sort after every regular-season day (1-170). */
const PLAYOFF_DAY_BASE = 1000;

const CLINCH_LEVELS: ClinchLevel[] = ['playIn', 'playoff', 'topSeed'];

interface GameData { dayOfSeason?: number; isPlayoff?: boolean; realResult?: boolean }

function data(g: GameResult): GameData {
  return (g.sportData as GameData | undefined) ?? {};
}

function dayOf(g: GameResult): number {
  const d = data(g).dayOfSeason;
  return typeof d === 'number' ? d : 0;
}

function isPlayedRegular(g: GameResult): boolean {
  return g.status === 'played' && !!g.finalScore && !data(g).isPlayoff;
}

function teamOf(league: LeagueState, id: string | null | undefined): BasketballTeam | undefined {
  return id ? (league.teams as BasketballTeam[]).find(t => t.id === id) : undefined;
}

function fullName(t: BasketballTeam | undefined): string {
  return t ? `${t.city} ${t.name}`.trim() : 'your team';
}

/** "the East", "the West", or the conference's own name in a custom league. */
function conferenceLabel(conference: string): string {
  if (conference === 'Eastern') return 'the East';
  if (conference === 'Western') return 'the West';
  return `the ${conference}`;
}

/** The user's team, when both leagues are the same save in the same season. */
function sameSeasonUser(before: LeagueState, after: LeagueState): string | null {
  const uid = after.userTeamId;
  if (!uid || before.userTeamId !== uid) return null;
  if (before.id !== after.id || before.currentSeason !== after.currentSeason) return null;
  return uid;
}

/** Regular-season games played in `after` that were not played in `before`. */
function newlyPlayedRegular(before: LeagueState, after: LeagueState): GameResult[] {
  const had = new Set<string>();
  for (const g of before.games) if (g.status === 'played') had.add(g.id);
  return (after.games as GameResult[]).filter(g => isPlayedRegular(g) && !had.has(g.id));
}

/* ─── Clinch ─── */

const CLINCH_COPY: Record<ClinchLevel, { headline: string; short: (conf: string) => string; detail: (team: string, conf: string) => string }> = {
  playIn: {
    headline: 'CLINCHED A PLAY-IN SPOT',
    short: () => 'Clinched a play-in spot',
    detail: (team, conf) => `The ${team} are guaranteed a top-10 finish in ${conf}: a play-in game at worst.`,
  },
  playoff: {
    headline: 'CLINCHED: PLAYOFF BOUND',
    short: () => 'Clinched a playoff spot',
    detail: (team, conf) => `The ${team} have locked up a top-6 seed in ${conf}. No play-in needed.`,
  },
  topSeed: {
    headline: 'CLINCHED THE TOP SEED',
    short: conf => `Clinched the top seed in ${conf}`,
    detail: (team, conf) => `The ${team} will be the No. 1 seed in ${conf}, with home court through the conference finals.`,
  },
};

const CLINCH_ID: Record<ClinchLevel, string> = { playIn: 'playin', playoff: 'playoff', topSeed: 'topseed' };

/**
 * Clinches the user's team reached in this batch: a play-in spot (top 10), a
 * playoff spot (top 6), the top seed. One moment per level newly reached; the
 * limiter keeps the highest.
 */
export function detectClinches(before: LeagueState, after: LeagueState): HoopsMoment[] {
  const uid = sameSeasonUser(before, after);
  if (!uid) return [];
  // Once the bracket exists the regular season is history.
  if (getBracket(before)) return [];
  const fresh = newlyPlayedRegular(before, after);
  if (!fresh.length) return [];

  const had = spotsFromOutlook(conferenceOutlook(before, uid));
  const outlook = conferenceOutlook(after, uid);
  const has = spotsFromOutlook(outlook);
  const levels = CLINCH_LEVELS.filter(l => has[l] && !had[l]);
  if (!outlook || !levels.length) return [];

  // Which day of the batch each one was reached on, by replaying the batch a
  // day at a time. The last day is the league as it stands, already computed.
  const days = [...new Set(fresh.map(dayOf))].sort((a, b) => a - b);
  const lastDay = days[days.length - 1];
  const reachedOn = new Map<ClinchLevel, { day: number; wins: number; losses: number; remaining: number }>();
  for (const day of days) {
    const o = day === lastDay ? outlook : conferenceOutlook(after, uid, day);
    const spots = spotsFromOutlook(o);
    for (const l of levels) {
      if (o && spots[l] && !reachedOn.has(l)) reachedOn.set(l, { day, wins: o.wins, losses: o.losses, remaining: o.remaining });
    }
    if (reachedOn.size === levels.length) break;
  }

  const team = teamOf(after, uid);
  const conf = conferenceLabel(outlook.conference);
  return levels.map(level => {
    const at = reachedOn.get(level) ?? { day: lastDay, wins: outlook.wins, losses: outlook.losses, remaining: outlook.remaining };
    const copy = CLINCH_COPY[level];
    const left = at.remaining === 0 ? 'Regular season complete.' : `${at.remaining} ${at.remaining === 1 ? 'game' : 'games'} left.`;
    return {
      id: `clinch-${CLINCH_ID[level]}-${after.currentSeason}`,
      kind: 'clinch',
      season: after.currentSeason,
      day: at.day,
      playoff: false,
      teamId: uid,
      label: 'Clinched',
      headline: copy.headline,
      detail: copy.detail(fullName(team), conf),
      note: `${at.wins}-${at.losses}. ${left}`,
      short: copy.short(conf),
      clinchLevel: level,
      confetti: true,
    };
  });
}

/* ─── Win streak ─── */

export function isStreakMilestone(n: number): boolean {
  return n >= STREAK_FIRST && (n - STREAK_FIRST) % STREAK_STEP === 0;
}

/**
 * Win-streak milestones reached in this batch, from games this league
 * simulated. A mid-season import carries real results (flagged `realResult`,
 * see lib/league/importSeason.ts): those end the count rather than add to it,
 * so a streak that was already running in the real season never fires, and a
 * streak here is always one the player watched happen.
 */
export function detectStreaks(before: LeagueState, after: LeagueState): HoopsMoment[] {
  const uid = sameSeasonUser(before, after);
  if (!uid) return [];
  const had = new Set<string>();
  for (const g of before.games) if (g.status === 'played') had.add(g.id);

  const mine = (after.games as GameResult[])
    .filter(g => isPlayedRegular(g) && (g.homeTeamId === uid || g.awayTeamId === uid))
    .sort((a, b) => dayOf(a) - dayOf(b));

  const team = teamOf(after, uid);
  const out: HoopsMoment[] = [];
  let run = 0;
  let wins = 0;
  let losses = 0;
  for (const g of mine) {
    const userHome = g.homeTeamId === uid;
    const won = userHome ? g.finalScore!.home > g.finalScore!.away : g.finalScore!.away > g.finalScore!.home;
    if (won) wins += 1; else losses += 1;
    run = won && !data(g).realResult ? run + 1 : 0;
    if (had.has(g.id) || !isStreakMilestone(run)) continue;
    out.push({
      id: `streak-${run}-${after.currentSeason}-d${dayOf(g)}`,
      kind: 'streak',
      season: after.currentSeason,
      day: dayOf(g),
      playoff: false,
      teamId: uid,
      label: 'Win streak',
      headline: `${run} STRAIGHT WINS`,
      detail: `The ${fullName(team)} have won ${run} in a row.`,
      note: `${wins}-${losses} on the season.`,
      short: `Won ${run} in a row`,
      streak: run,
    });
  }
  return out;
}

/* ─── Playoffs ─── */

function allSeries(bracket: PlayoffBracket): PlayoffSeries[] {
  return [...(bracket.playIn ?? []), ...bracket.rounds.flat()];
}

/** The playoff brackets of both leagues, when they are the same postseason. */
function brackets(before: LeagueState, after: LeagueState): { was: PlayoffBracket; now: PlayoffBracket } | null {
  const was = getBracket(before);
  const now = getBracket(after);
  // No bracket before means nothing in it was simmed by this action.
  if (!was || !now || was.season !== now.season) return null;
  return { was, now };
}

function seriesScore(s: PlayoffSeries, uid: string): { mine: number; theirs: number; opponentId: string | null } {
  const userIsA = s.teamA === uid;
  return {
    mine: userIsA ? s.winsA : s.winsB,
    theirs: userIsA ? s.winsB : s.winsA,
    opponentId: userIsA ? s.teamB : s.teamA,
  };
}

/** Where a series winner goes: the round's name, and a "Next: ..." line with the opponent when it is known. */
function nextUp(league: LeagueState, bracket: PlayoffBracket, s: PlayoffSeries, uid: string): { round: string | null; note: string | undefined } {
  const next = s.next ? allSeries(bracket).find(x => x.id === s.next!.seriesId) : undefined;
  if (!next) return { round: null, note: undefined };
  const round = next.round === 0 ? '8-seed game' : next.roundName;
  const oppId = next.teamA === uid ? next.teamB : next.teamB === uid ? next.teamA : null;
  const opp = teamOf(league, oppId);
  return { round, note: opp ? `Next: ${round} vs the ${fullName(opp)}.` : `Next: ${round}. Opponent to be decided.` };
}

/**
 * Playoff series and play-in games the user's team won in this batch. The
 * Finals are left to `detectChampion`: one title, one card.
 */
export function detectSeriesWins(before: LeagueState, after: LeagueState): HoopsMoment[] {
  const uid = sameSeasonUser(before, after);
  const pair = uid ? brackets(before, after) : null;
  if (!uid || !pair) return [];
  const wonBefore = new Set(allSeries(pair.was).filter(s => s.winnerTeamId).map(s => s.id));
  const team = teamOf(after, uid);

  const out: HoopsMoment[] = [];
  for (const s of allSeries(pair.now)) {
    if (s.winnerTeamId !== uid || wonBefore.has(s.id) || s.round >= 4) continue;
    const { mine, theirs, opponentId } = seriesScore(s, uid);
    const opp = fullName(teamOf(after, opponentId));
    const next = nextUp(after, pair.now, s, uid);
    const base = {
      id: `series-${s.id}-${pair.now.season}`,
      kind: 'seriesWin' as const,
      season: pair.now.season,
      // Rounds in order, whatever day of the bracket each one ended on.
      day: PLAYOFF_DAY_BASE + s.round * 10 + (s.id.endsWith('PI-C') ? 1 : 0),
      playoff: true,
      teamId: uid,
      note: next.note,
    };
    if (s.round === 0) {
      // Play-in: one game. Its score reads better than "1-0".
      const game = (after.games as GameResult[]).find(g => g.id === s.gameIds[s.gameIds.length - 1]);
      const score = game?.finalScore
        ? (game.homeTeamId === uid ? `${game.finalScore.home}-${game.finalScore.away}` : `${game.finalScore.away}-${game.finalScore.home}`)
        : null;
      const seed = s.feedsSeed;
      out.push({
        ...base,
        label: 'Play-in win',
        headline: seed ? `PLAY-IN WIN: THE ${seed} SEED` : 'PLAY-IN WIN: STILL ALIVE',
        detail: `The ${fullName(team)} beat the ${opp}${score ? ` ${score}` : ''}${seed ? ` and are in the playoffs as the ${seed} seed.` : ' and play once more for the 8 seed.'}`,
        short: seed ? `Won the play-in for the ${seed} seed` : 'Won a play-in game',
      });
      continue;
    }
    out.push({
      ...base,
      label: 'Series win',
      headline: next.round ? `ON TO THE ${next.round.toUpperCase()}` : `${s.roundName.toUpperCase()} WON`,
      detail: `The ${fullName(team)} beat the ${opp} ${mine}-${theirs} in the ${s.roundName}.`,
      short: `Won the ${s.roundName} ${mine}-${theirs}`,
    });
  }
  return out.sort((a, b) => a.day - b.day);
}

/** The user's team won the title in this batch. */
export function detectChampion(before: LeagueState, after: LeagueState): HoopsMoment[] {
  const uid = sameSeasonUser(before, after);
  const pair = uid ? brackets(before, after) : null;
  if (!uid || !pair) return [];
  if (pair.now.championTeamId !== uid || pair.was.championTeamId === uid) return [];
  const finals = pair.now.rounds[3]?.[0];
  const score = finals ? seriesScore(finals, uid) : null;
  const team = fullName(teamOf(after, uid));
  const opp = score?.opponentId ? fullName(teamOf(after, score.opponentId)) : null;
  return [{
    id: `champion-${pair.now.season}`,
    kind: 'champion',
    season: pair.now.season,
    day: PLAYOFF_DAY_BASE + 100,
    playoff: true,
    teamId: uid,
    label: 'Champions',
    headline: `${pair.now.season} CHAMPIONS`,
    detail: score && opp
      ? `The ${team} beat the ${opp} ${score.mine}-${score.theirs} in the Finals.`
      : `The ${team} are the ${pair.now.season} champions.`,
    short: `Won the ${pair.now.season} title`,
    confetti: true,
  }];
}

/* ─── All of it ─── */

/** Every moment from one sim action, in the order it happened. Not limited: see ./limit.ts. */
export function detectMoments(before: LeagueState, after: LeagueState): HoopsMoment[] {
  if (before === after) return [];
  return [
    ...detectClinches(before, after),
    ...detectStreaks(before, after),
    ...detectSeriesWins(before, after),
    ...detectChampion(before, after),
  ].sort((a, b) => a.day - b.day);
}
