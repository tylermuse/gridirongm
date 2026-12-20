/**
 * buildFeed — derive a list of "league moments" from current league state.
 *
 * Pure function: no stored state, no side effects. Recomputed on every render
 * from league.games + league.players + team records. The NewsFeed component
 * renders the result; clicking an item deep-links into a game or opens a
 * player modal.
 *
 * Heuristics:
 *   - upset          winner beat a current top-3 conference team it trails
 *   - big_game       a blowout: won by 20+
 *   - rivalry        a division game that went to overtime or ended within 4
 *   - shootout       a close game (single digits) where both teams scored 130+
 *   - career_night   a box score with 35+ pts, or a triple-double
 *   - streak         a team on a 5+ game win or loss streak
 *   - schedule_notice "{N} games today" — scheduled games on the next day
 *
 * A game gets at most one of the first four (see pickGameStory): the same
 * night used to show up as both a Statement and an Upset.
 */

import type { BasketballLeagueState } from '../persistence/db';
import { getDiscipline } from '../discipline';
import { getInjuries } from '../injuries';
import { getTransactions } from '../transactions/transactions';
import { buildRivalryEvents } from '../rivalries/rivalries';
import { getAllStarGame, SIDE_LABEL } from '../allStar/allStar';
import type {
  BasketballPlayer,
  BasketballStats,
  BasketballTeam,
} from '@bs/sport-basketball';
import type { BaseGameResult } from '@bs/core/adapter';

type GameResult = BaseGameResult<BasketballStats>;

export type FeedKind =
  | 'big_game'
  | 'career_night'
  | 'streak'
  | 'upset'
  | 'shootout'
  | 'injury'
  | 'suspension'
  | 'fine'
  | 'trade'
  | 'rivalry'
  | 'all_star'
  | 'schedule_notice';

export interface FeedItem {
  id: string;
  kind: FeedKind;
  icon: string;
  headline: string;
  /** Day-of-season this moment belongs to. Drives sort + the timestamp chip. */
  day: number;
  /** Deep-link target — a played game. */
  gameId?: string;
  /** Player this moment is about — opens the PlayerModal. */
  playerId?: string;
  /** Subject team — drives the team-color chip in the news feed. */
  teamId?: string;
  /** In-app route to open (e.g. the All-Star page). */
  href?: string;
}

const ICONS: Record<FeedKind, string> = {
  big_game: '🔥',
  career_night: '🎯',
  streak: '📈',
  upset: '🚨',
  shootout: '🎆',
  injury: '🏥',
  suspension: '🚫',
  fine: '💸',
  trade: '🔄',
  rivalry: '😤',
  all_star: '⭐',
  schedule_notice: '📅',
};

function gameDay(g: GameResult): number {
  return (g.sportData as { dayOfSeason?: number } | undefined)?.dayOfSeason ?? 0;
}

/** Trailing run of an identical result char (e.g. 'W'), oldest-first array. */
function trailingRun(streak: string[]): { char: string; len: number } {
  if (streak.length === 0) return { char: '', len: 0 };
  const char = streak[streak.length - 1];
  let len = 0;
  for (let i = streak.length - 1; i >= 0 && streak[i] === char; i--) len++;
  return { char, len };
}

/** A win by this many is a blowout. Nothing closer is ever worded as one. */
export const BLOWOUT_MARGIN = 20;
/** A shootout: the LOSER reached this, in a game decided by single digits. */
export const SHOOTOUT_MIN_SCORE = 130;
export const SHOOTOUT_MAX_MARGIN = 9;

export type GameStoryKind = 'upset' | 'big_game' | 'rivalry' | 'shootout';

/**
 * The one story a finished game gets, strongest first: an upset, then a
 * blowout, then a division thriller or overtime game, then a shootout. Null
 * for an ordinary night. A high score alone is not a story: 130 points is a
 * normal winning total here.
 */
export function pickGameStory(g: {
  winnerScore: number;
  loserScore: number;
  /** The winner beat a top-3 conference team that sits above it. */
  upset?: boolean;
  /** The game is a division thriller or overtime beat (see rivalries.ts). */
  rivalryBeat?: boolean;
}): GameStoryKind | null {
  const margin = g.winnerScore - g.loserScore;
  if (g.upset) return 'upset';
  if (margin >= BLOWOUT_MARGIN) return 'big_game';
  if (g.rivalryBeat) return 'rivalry';
  if (g.loserScore >= SHOOTOUT_MIN_SCORE && margin <= SHOOTOUT_MAX_MARGIN) return 'shootout';
  return null;
}

/** Headline for a blowout or a shootout. The verb follows the margin. */
export function gameStoryHeadline(
  kind: 'big_game' | 'shootout',
  winner: string,
  loser: string,
  winnerScore: number,
  loserScore: number,
): string {
  const score = `${winnerScore}–${loserScore}`;
  if (kind === 'big_game') return `${winner} blew past ${loser}, ${score}`;
  const verb = winnerScore - loserScore <= 3 ? 'edged' : 'outlasted';
  return `${winner} ${verb} ${loser} in a shootout, ${score}`;
}

export function buildFeed(league: BasketballLeagueState | null): FeedItem[] {
  if (!league) return [];

  const teams = league.teams as BasketballTeam[];
  const teamById = new Map(teams.map(t => [t.id, t]));
  const players = league.players as Record<string, BasketballPlayer>;
  const games = league.games as GameResult[];

  // Current conference ranking (best record first) for upset detection.
  const confRank = new Map<string, number>();
  for (const conf of ['Eastern', 'Western'] as const) {
    teams
      .filter(t => (t.sportData as { conference: string }).conference === conf)
      .sort((a, b) => {
        if (b.record.wins !== a.record.wins) return b.record.wins - a.record.wins;
        if (a.record.losses !== b.record.losses) return a.record.losses - b.record.losses;
        return (b.record.pointsFor - b.record.pointsAgainst) - (a.record.pointsFor - a.record.pointsAgainst);
      })
      .forEach((t, i) => confRank.set(t.id, i + 1));
  }

  const items: FeedItem[] = [];

  // ── schedule notice: games on the next scheduled day ──
  let nextDay = Infinity;
  for (const g of games) {
    if (g.status !== 'scheduled') continue;
    const d = gameDay(g);
    if (d > 0 && d < nextDay) nextDay = d;
  }
  if (isFinite(nextDay)) {
    const count = games.filter(g => g.status === 'scheduled' && gameDay(g) === nextDay).length;
    if (count > 0) {
      items.push({
        id: `schedule-${nextDay}`,
        kind: 'schedule_notice',
        icon: ICONS.schedule_notice,
        headline: `${count} ${count === 1 ? 'game' : 'games'} on the slate for Day ${nextDay}`,
        // Future day → sorts above played moments.
        day: nextDay + 0.5,
      });
    }
  }

  // ── per-game moments ──
  // Division thrillers and overtime games. A lopsided division game is a
  // blowout like any other, so the 'statement' beats are left to big_game.
  const rivalryByGame = new Map(
    buildRivalryEvents(league).filter(r => r.kind !== 'statement').map(r => [r.gameId, r] as const),
  );
  const played = games.filter(g => g.status === 'played' && g.finalScore);
  for (const g of played) {
    const home = teamById.get(g.homeTeamId);
    const away = teamById.get(g.awayTeamId);
    if (!home || !away) continue;
    const { home: hs, away: as } = g.finalScore!;
    const homeWon = hs > as;
    const winner = homeWon ? home : away;
    const loser = homeWon ? away : home;
    const wScore = homeWon ? hs : as;
    const lScore = homeWon ? as : hs;
    const day = gameDay(g);

    // One story per game: upset, blowout, division beat or shootout.
    const wRank = confRank.get(winner.id);
    const lRank = confRank.get(loser.id);
    const sameConf =
      (winner.sportData as { conference: string }).conference ===
      (loser.sportData as { conference: string }).conference;
    const story = pickGameStory({
      winnerScore: wScore,
      loserScore: lScore,
      // upset: winner trails loser in conference standings AND loser is top-3
      upset: !!(sameConf && wRank && lRank && lRank <= 3 && wRank > lRank),
      rivalryBeat: rivalryByGame.has(g.id),
    });
    const winnerName = `${winner.city} ${winner.name}`;
    const loserName = `${loser.city} ${loser.name}`;
    if (story === 'upset') {
      items.push({
        id: `upset-${g.id}`,
        kind: 'upset',
        icon: ICONS.upset,
        headline: `${winnerName} stunned #${lRank} ${loserName}, ${wScore}–${lScore}`,
        day,
        gameId: g.id,
        teamId: winner.id,
      });
    } else if (story === 'big_game' || story === 'shootout') {
      items.push({
        // Both keep the `big-` id this game's headline has always had.
        id: `big-${g.id}`,
        kind: story,
        icon: ICONS[story],
        headline: gameStoryHeadline(story, winnerName, loserName, wScore, lScore),
        day,
        gameId: g.id,
        teamId: winner.id,
      });
    } else if (story === 'rivalry') {
      const r = rivalryByGame.get(g.id)!;
      items.push({
        id: r.id,
        kind: 'rivalry',
        icon: ICONS.rivalry,
        headline: r.headline,
        day: r.day,
        gameId: r.gameId,
        teamId: r.homeTeamId,
      });
    }

    // career nights
    for (const [pid, line] of Object.entries(g.boxScores)) {
      const pts = line.points ?? 0;
      const reb = line.totalRebounds ?? 0;
      const ast = line.assists ?? 0;
      const tripleDouble = pts >= 10 && reb >= 10 && ast >= 10;
      if (pts >= 35 || tripleDouble) {
        const p = players[pid];
        if (!p) continue;
        const oppTeam = p.rosterSlot?.teamId === g.homeTeamId ? away : home;
        items.push({
          id: `career-${g.id}-${pid}`,
          kind: 'career_night',
          icon: ICONS.career_night,
          headline: tripleDouble
            ? `${p.firstName} ${p.lastName} posted a ${pts}/${reb}/${ast} triple-double on ${oppTeam.name}`
            : `${p.firstName} ${p.lastName} dropped ${pts}/${reb}/${ast} on ${oppTeam.name}`,
          day,
          gameId: g.id,
          playerId: pid,
          teamId: p.rosterSlot?.teamId,
        });
      }
    }
  }

  // ── streaks (team-level) — only the most notable, so they don't drown the
  // feed. League-wide, keep the longest few active runs (≥6 games).
  const streakCandidates = teams
    .map(t => ({ t, ...trailingRun(t.record.streak) }))
    .filter(s => s.len >= 6 && (s.char === 'W' || s.char === 'L'))
    .sort((a, b) => b.len - a.len)
    .slice(0, 3);
  for (const { t, char, len } of streakCandidates) {
    items.push({
      id: `streak-${t.id}`,
      kind: 'streak',
      icon: ICONS.streak,
      headline:
        char === 'W'
          ? `${t.city} ${t.name} are riding a ${len}-game win streak`
          : `${t.city} ${t.name} have dropped ${len} straight`,
      day: league.currentTick,
      teamId: t.id,
    });
  }

  // ── injuries (active, from the injury system) ──
  const today = league.currentTick;
  for (const [pid, inj] of Object.entries(getInjuries(league))) {
    if (inj.returnDay <= today) continue; // healed
    const p = players[pid];
    if (!p) continue;
    const out = inj.returnDay >= 50_000 ? 'out for the season' : `out ~${inj.returnDay - today} day${inj.returnDay - today === 1 ? '' : 's'}`;
    items.push({
      id: `injury-${pid}-${inj.occurredDay}`,
      kind: 'injury',
      icon: ICONS.injury,
      headline: `${p.firstName} ${p.lastName} — ${inj.bodyPart} (${inj.severity.replace(/_/g, '-')}), ${out}`,
      day: inj.occurredDay,
      playerId: pid,
      teamId: p.rosterSlot?.teamId,
    });
  }

  // ── discipline (suspensions + fines from on-court incidents) ──
  for (const [pid, d] of Object.entries(getDiscipline(league))) {
    const p = players[pid] as BasketballPlayer | undefined;
    if (!p) continue;
    const who = `${p.firstName} ${p.lastName}`;
    items.push({
      id: `discipline-${pid}-${d.occurredDay}`,
      kind: d.kind === 'suspension' ? 'suspension' : 'fine',
      icon: d.kind === 'suspension' ? ICONS.suspension : ICONS.fine,
      headline: d.kind === 'suspension'
        ? `${who} ${d.reason} — out ${d.games} game${d.games === 1 ? '' : 's'}`
        : `${who} ${d.reason} ($${(d.fine / 1000).toFixed(0)}K)`,
      day: d.occurredDay,
      playerId: pid,
      teamId: p.rosterSlot?.teamId,
    });
  }

  // ── trades (from the transaction log) — recency falls out of the day sort ──
  getTransactions(league).forEach((tx, i) => {
    if (tx.kind !== 'trade' || tx.day == null) return;
    const subjectId = tx.teamIds[0];
    items.push({
      id: `trade-${tx.day}-${i}`,
      kind: 'trade',
      icon: ICONS.trade,
      headline: tx.summary,
      day: tx.day,
      teamId: subjectId,
    });
  });

  // ── All-Star break: the rosters + the game (exhibition, kept off league.games) ──
  const asg = getAllStarGame(league);
  if (asg) {
    const loser = asg.winner === 'east' ? 'west' : 'east';
    const mvp = asg.mvpId ? players[asg.mvpId] : null;
    const mvpLine = mvp && asg.lines[mvp.id]
      ? ` — ${mvp.firstName} ${mvp.lastName} takes MVP with ${asg.lines[mvp.id].pts} points`
      : '';
    items.push({
      id: `allstar-game-${asg.season}`,
      kind: 'all_star',
      icon: ICONS.all_star,
      headline: `All-Star Game: ${SIDE_LABEL[asg.winner]} ${asg.finalScore[asg.winner]}, ${SIDE_LABEL[loser]} ${asg.finalScore[loser]}${mvpLine}`,
      day: asg.day + 0.3,
      href: '/all-star',
    });
    const uid = league.userTeamId;
    const mine = uid ? [...asg.rosters.east, ...asg.rosters.west].filter(s => s.teamId === uid) : [];
    items.push({
      id: `allstar-rosters-${asg.season}`,
      kind: 'all_star',
      icon: ICONS.all_star,
      headline: mine.length > 0
        ? `All-Stars named: ${mine.map(s => s.name).join(', ')} ${mine.length === 1 ? 'makes' : 'make'} the team`
        : 'All-Star rosters announced — 12 per conference',
      day: asg.day + 0.2,
      href: '/all-star',
      teamId: mine.length > 0 ? uid ?? undefined : undefined,
    });
  }

  // Recency desc. No hard cap here — callers cap via NewsFeed's `max` (the
  // dashboard sidebar) while the full /news view (and its Injuries filter) needs
  // every item. A generous ceiling guards against pathological late-season lists.
  items.sort((a, b) => b.day - a.day);
  return items.slice(0, 120);
}
