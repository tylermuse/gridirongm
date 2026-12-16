/**
 * Big Moments: detection.
 *
 * Compares the league before and after a sim and returns the things worth a
 * beat of celebration for the user's team: a walk-off, a comeback, an upset,
 * a clinch, a playoff win, a title, and the losses that hurt.
 *
 * Pure: no store, no randomness, no DOM. The queue UI reads what this returns.
 *
 * One game makes at most one moment. When a game qualifies for several kinds
 * (a walk-off that was also an upset over a rival), the biggest kind is the
 * moment and the others ride along in `also`, so one game never fills the
 * whole queue. A clinch is its own moment because it belongs to the season,
 * not to a game.
 */

import { breakDetail, breakHeadline, chaseKey, momentBreaks } from './recordWatch';
import type { GameResult, LeagueState, PlayoffMatchup, ScoringPlay, Team } from '@/types';

export type MomentKind =
  | 'champion'
  | 'walkoff'
  | 'comeback'
  | 'clinch'
  | 'playoffWin'
  | 'record'
  | 'upset'
  | 'streak'
  | 'heartbreak'
  | 'rivalry';

export type MomentSize = 'small' | 'medium' | 'big' | 'huge';

/** 'sombre' moments use the muted style and never get confetti. */
export type MomentTone = 'win' | 'sombre';

export type ClinchLevel = 'playoff' | 'division' | 'topSeed';

export interface Moment {
  /** Stable within a sim: `${kind}:${gameId}` or `clinch:${season}:${level}`. */
  id: string;
  kind: MomentKind;
  size: MomentSize;
  tone: MomentTone;
  season: number;
  /** Regular-season week, or 100 + round for a playoff game (the recap's convention). */
  week: number;
  headline: string;
  detail: string;
  /** Other kinds the same game qualified for, biggest first. */
  also: MomentKind[];
  gameId?: string;
  opponentId?: string;
  userScore?: number;
  oppScore?: number;
  isPlayoff?: boolean;
  /** 1 Wild Card, 2 Divisional, 3 Conference Championship, 4 Championship. */
  playoffRound?: number;
  /** The game has scoring plays, so the game page can show the final drive. */
  hasScoringPlays?: boolean;
  clinchLevel?: ClinchLevel;
  /** Win streak after this game, for 'streak'. */
  streak?: number;
  /** Largest deficit the user overcame, for 'comeback'. */
  deficit?: number;
  /** The player a 'record' moment is about. */
  playerId?: string;
  /** Set by the queue: the player watched this game live. */
  watched?: boolean;
  /** Set by the queue: shown again on request, not a new result. */
  replay?: boolean;
}

/** The slice of league state detection reads. A full LeagueState satisfies it. */
export type MomentState = Pick<
  LeagueState,
  'season' | 'userTeamId' | 'teams' | 'players' | 'schedule' | 'playoffBracket' | 'playoffSeeds' | 'champions'
> & { isSpectator?: boolean };

/* ─── Tunables ─── */

export const WALKOFF_SECONDS = 30;
export const COMEBACK_DEFICIT = 14;
/** Same gap the game page uses for its upset flag. */
export const UPSET_OVR_GAP = 4;
export const STREAK_MILESTONES = [5, 8, 10];
export const MAX_MOMENT_CARDS = 3;

const KIND_SIZE: Record<MomentKind, MomentSize> = {
  champion: 'huge',
  walkoff: 'big',
  comeback: 'big',
  clinch: 'big',
  playoffWin: 'big',
  record: 'big',
  upset: 'medium',
  streak: 'medium',
  heartbreak: 'medium',
  rivalry: 'small',
};

const SIZE_RANK: Record<MomentSize, number> = { huge: 3, big: 2, medium: 1, small: 0 };

/** Which kind wins when one game qualifies for several. */
const KIND_RANK: MomentKind[] = [
  'champion', 'walkoff', 'comeback', 'playoffWin', 'clinch', 'record', 'upset', 'streak', 'heartbreak', 'rivalry',
];

const ROUND_NAMES: Record<number, string> = {
  1: 'Wild Card',
  2: 'Divisional Round',
  3: 'Conference Championship',
  4: 'Championship',
};

/* ─── Small helpers ─── */

export function momentHasConfetti(m: Pick<Moment, 'tone' | 'size'>): boolean {
  return m.tone === 'win' && (m.size === 'big' || m.size === 'huge');
}

function involves(game: GameResult, teamId: string): boolean {
  return game.homeTeamId === teamId || game.awayTeamId === teamId;
}

function teamLabel(team: Team | undefined): string {
  return team ? team.name : 'the opponent';
}

/** "0:02" → 2. Missing or malformed → Infinity (never counts as last-second). */
function secondsLeft(timeLeft: string | undefined): number {
  if (!timeLeft) return Infinity;
  const m = /^(\d+):(\d{1,2})$/.exec(timeLeft.trim());
  if (!m) return Infinity;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Mean overall of a team's best 22, the game page's upset measure. */
function teamOvr(state: MomentState, teamId: string): number {
  const top = state.players
    .filter(p => p.teamId === teamId)
    .map(p => p.ratings.overall)
    .sort((a, b) => b - a)
    .slice(0, 22);
  if (!top.length) return 0;
  return Math.round(top.reduce((s, v) => s + v, 0) / top.length);
}

/** Scoring plays that put points on the board, in game order. */
function pointPlays(game: GameResult): ScoringPlay[] {
  return (game.scoringPlays ?? []).filter(p => p.points > 0);
}

/**
 * The play that decided the game at the end: the last score of the game, made
 * by the winner, in the final 30 seconds of the 4th quarter or at any point in
 * overtime (an overtime winner ends the game), by a team that was tied or
 * behind before it.
 */
function decidingLastPlay(game: GameResult, winnerId: string): ScoringPlay | null {
  const plays = pointPlays(game);
  const last = plays[plays.length - 1];
  if (!last || last.teamId !== winnerId) return null;
  const late = last.quarter >= 5 || (last.quarter === 4 && secondsLeft(last.timeLeft) <= WALKOFF_SECONDS);
  if (!late) return null;
  const [away, home] = last.score;
  const winnerIsHome = winnerId === game.homeTeamId;
  const winnerBefore = (winnerIsHome ? home : away) - last.points;
  const loserBefore = winnerIsHome ? away : home;
  return winnerBefore <= loserBefore ? last : null;
}

/** Largest deficit a team faced at any point, from the running score. */
function largestDeficit(game: GameResult, teamId: string): number {
  const isHome = teamId === game.homeTeamId;
  let worst = 0;
  for (const play of pointPlays(game)) {
    const [away, home] = play.score;
    const deficit = isHome ? away - home : home - away;
    if (deficit > worst) worst = deficit;
  }
  return worst;
}

function playOrder(game: GameResult, bracket: PlayoffMatchup[] | null): number {
  const matchup = bracket?.find(m => m.id === game.id);
  return matchup ? 100 + matchup.round : game.week;
}

/* ─── Clinch ─── */

const CLINCH_RANK: Record<ClinchLevel, number> = { playoff: 1, division: 2, topSeed: 3 };

/**
 * What the user's team has locked up. During the season this is the standings
 * page's rule (wins against everyone else's best case, so it is conservative);
 * once the bracket is seeded, the seeds are the answer.
 */
export function clinchLevel(state: MomentState): ClinchLevel | null {
  const team = state.teams.find(t => t.id === state.userTeamId);
  if (!team) return null;

  const seeds = state.playoffSeeds?.[team.conference];
  if (seeds) {
    const idx = seeds.indexOf(team.id);
    if (idx < 0) return null;
    if (idx === 0) return 'topSeed';
    return idx < 4 ? 'division' : 'playoff';
  }

  const remaining = (t: Team) =>
    state.schedule.filter(g => !g.played && g.week < 99 && involves(g, t.id)).length;
  const conf = state.teams.filter(t => t.conference === team.conference);
  const div = conf.filter(t => t.division === team.division);

  // Nobody has clinched anything before a game is played.
  if (team.record.wins + team.record.losses + team.record.ties === 0) return null;

  const wonDivision = div.every(t => t.id === team.id || team.record.wins > t.record.wins + remaining(t));
  const couldPass = conf.filter(t => t.id !== team.id && t.record.wins + remaining(t) >= team.record.wins).length;
  if (wonDivision && couldPass === 0) return 'topSeed';
  if (wonDivision) return 'division';
  if (couldPass < 7) return 'playoff';
  return null;
}

const CLINCH_COPY: Record<ClinchLevel, { headline: string; detail: string }> = {
  playoff: { headline: 'PLAYOFF BOUND', detail: 'You clinched a playoff spot.' },
  division: { headline: 'DIVISION CHAMPS', detail: 'You clinched the division.' },
  topSeed: { headline: 'THE 1 SEED', detail: 'You clinched the top seed and the bye.' },
};

/* ─── Detection ─── */

/**
 * Moments for the user's team in whatever was just simmed or played, biggest
 * first, then in the order they happened. Not capped: see `capMoments`.
 */
export function detectMoments(prev: MomentState, next: MomentState): Moment[] {
  const userId = next.userTeamId;
  const userTeam = next.teams.find(t => t.id === userId);
  if (!userTeam || next.isSpectator) return [];
  // A new season or a different league is not "what was just simmed".
  if (prev.season !== next.season || prev.userTeamId !== userId) return [];

  const bracket = next.playoffBracket;
  const playedBefore = new Set(prev.schedule.filter(g => g.played).map(g => g.id));
  const userGames = next.schedule
    .filter(g => g.played && g.season === next.season && involves(g, userId))
    .sort((a, b) => playOrder(a, bracket) - playOrder(b, bracket));
  const newGames = userGames.filter(g => !playedBefore.has(g.id));

  const wonTitleNow =
    next.champions.some(c => c.season === next.season && c.teamId === userId) &&
    !prev.champions.some(c => c.season === next.season && c.teamId === userId);

  const moments: Moment[] = [];

  // Win streak going into the first new game, from the games already played.
  let streak = 0;
  for (const g of userGames) {
    if (!playedBefore.has(g.id)) break;
    const userIsHome = g.homeTeamId === userId;
    const won = userIsHome ? g.homeScore > g.awayScore : g.awayScore > g.homeScore;
    streak = won ? streak + 1 : 0;
  }

  for (const game of newGames) {
    const userIsHome = game.homeTeamId === userId;
    const opponentId = userIsHome ? game.awayTeamId : game.homeTeamId;
    const opponent = next.teams.find(t => t.id === opponentId);
    const userScore = userIsHome ? game.homeScore : game.awayScore;
    const oppScore = userIsHome ? game.awayScore : game.homeScore;
    const won = userScore > oppScore;
    const lost = oppScore > userScore;
    const matchup = bracket?.find(m => m.id === game.id);
    const isPlayoff = !!matchup;
    const round = matchup?.round;
    const roundName = round ? ROUND_NAMES[round] ?? 'playoff game' : '';
    const scoreLine = `${userScore}-${oppScore}`;

    streak = won ? streak + 1 : 0;

    const found: { kind: MomentKind; headline: string; detail: string; extra?: Partial<Moment> }[] = [];

    if (won) {
      if (isPlayoff && round === 4 && wonTitleNow) {
        found.push({
          kind: 'champion',
          headline: `${next.season} CHAMPIONS`,
          detail: `${userTeam.city} beat the ${teamLabel(opponent)} ${scoreLine} for the title.`,
        });
      }
      const walkoff = decidingLastPlay(game, userId);
      if (walkoff) {
        const when = walkoff.quarter >= 5 ? 'in overtime' : `at ${walkoff.timeLeft}`;
        found.push({
          kind: 'walkoff',
          headline: `WALK-OFF! ${walkoff.description} ${when}`,
          detail: `You beat the ${teamLabel(opponent)} ${scoreLine} on the last score of the game.`,
        });
      }
      const deficit = largestDeficit(game, userId);
      if (deficit >= COMEBACK_DEFICIT) {
        found.push({
          kind: 'comeback',
          headline: `COMEBACK! Down ${deficit}, won ${scoreLine}`,
          detail: `You trailed the ${teamLabel(opponent)} by ${deficit} and came all the way back.`,
          extra: { deficit },
        });
      }
      if (isPlayoff && !(round === 4 && wonTitleNow)) {
        found.push({
          kind: 'playoffWin',
          headline: `${roundName.toUpperCase()} WIN`,
          detail: `You beat the ${teamLabel(opponent)} ${scoreLine} and move on.`,
        });
      }
      const gap = teamOvr(next, opponentId) - teamOvr(next, userId);
      if (gap >= UPSET_OVR_GAP) {
        found.push({
          kind: 'upset',
          headline: `UPSET! ${scoreLine} over the ${teamLabel(opponent)}`,
          detail: `They were ${gap} points better on paper.`,
        });
      }
      if (!isPlayoff && STREAK_MILESTONES.includes(streak)) {
        found.push({
          kind: 'streak',
          headline: `${streak} STRAIGHT WINS`,
          detail: `Win number ${streak} in a row, ${scoreLine} over the ${teamLabel(opponent)}.`,
          extra: { streak },
        });
      }
      const divisionRival =
        !!opponent && opponent.conference === userTeam.conference && opponent.division === userTeam.division;
      if (!isPlayoff && divisionRival) {
        found.push({
          kind: 'rivalry',
          headline: `RIVALRY WIN over the ${teamLabel(opponent)}`,
          detail: `${scoreLine} in the division.`,
        });
      }
    } else if (lost) {
      const dagger = decidingLastPlay(game, opponentId);
      if (isPlayoff) {
        found.push({
          kind: 'heartbreak',
          headline: `Season over in the ${roundName}`,
          detail: dagger
            ? `The ${teamLabel(opponent)} won it ${oppScore}-${userScore} on the last score of the game.`
            : `The ${teamLabel(opponent)} won ${oppScore}-${userScore}.`,
        });
      } else if (dagger) {
        const when = dagger.quarter >= 5 ? 'in overtime' : `at ${dagger.timeLeft}`;
        found.push({
          kind: 'heartbreak',
          headline: `Heartbreaker: ${dagger.description} ${when}`,
          detail: `The ${teamLabel(opponent)} won it ${oppScore}-${userScore} on the last score of the game.`,
        });
      }
    }

    if (!found.length) continue;
    found.sort((a, b) => KIND_RANK.indexOf(a.kind) - KIND_RANK.indexOf(b.kind));
    const top = found[0];
    moments.push({
      id: `${top.kind}:${game.id}`,
      kind: top.kind,
      size: KIND_SIZE[top.kind],
      tone: top.kind === 'heartbreak' ? 'sombre' : 'win',
      season: next.season,
      week: playOrder(game, bracket),
      headline: top.headline,
      detail: top.detail,
      also: found.slice(1).map(f => f.kind),
      gameId: game.id,
      opponentId,
      userScore,
      oppScore,
      isPlayoff,
      playoffRound: round,
      hasScoringPlays: pointPlays(game).length > 0,
      ...Object.assign({}, ...found.map(f => f.extra ?? {})),
    });
  }

  // Clinch: the highest level reached in this sim that wasn't held before it.
  const before = clinchLevel(prev);
  const after = clinchLevel(next);
  if (after && (!before || CLINCH_RANK[after] > CLINCH_RANK[before])) {
    const lastRegular = [...newGames].reverse().find(g => !bracket?.some(m => m.id === g.id));
    moments.push({
      id: `clinch:${next.season}:${after}`,
      kind: 'clinch',
      size: KIND_SIZE.clinch,
      tone: 'win',
      season: next.season,
      // After the last regular-season game of the sim, before any playoff game.
      week: lastRegular ? lastRegular.week + 0.5 : 99.5,
      headline: CLINCH_COPY[after].headline,
      detail: CLINCH_COPY[after].detail,
      also: [],
      clinchLevel: after,
    });
  }

  // Records and round career numbers that fell in this sim (Player Arcs).
  // A record gets the full card; a round number is a banner. Only records
  // that have stood against years of history get here (see isMomentWorthy).
  const lastNew = newGames[newGames.length - 1];
  for (const c of momentBreaks(prev, next)) {
    moments.push({
      id: `record:${chaseKey(c)}`,
      kind: 'record',
      size: c.scope === 'career-milestone' ? 'medium' : KIND_SIZE.record,
      tone: 'win',
      season: next.season,
      week: lastNew ? Math.min(lastNew.week, 99) + 0.4 : 0,
      headline: breakHeadline(c),
      detail: breakDetail(c),
      also: [],
      playerId: c.playerId,
    });
  }

  return moments.sort((a, b) => SIZE_RANK[b.size] - SIZE_RANK[a.size] || a.week - b.week);
}

/**
 * At most `max` cards per sim. When there are more moments than that, the
 * biggest `max - 1` keep their own card and the rest fold into one
 * "Also this week" card.
 */
export function capMoments(moments: Moment[], max = MAX_MOMENT_CARDS): { cards: Moment[]; also: Moment[] } {
  if (moments.length <= max) return { cards: moments, also: [] };
  return { cards: moments.slice(0, max - 1), also: moments.slice(max - 1) };
}
