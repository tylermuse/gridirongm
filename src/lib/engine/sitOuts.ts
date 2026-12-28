/**
 * Sit-outs: a seriously unhappy player refuses to suit up.
 *
 * His agent gives a cover story ("back tightness"); the front office knows the
 * real reason. He misses one or two regular-season games, his spot goes to the
 * next man on the depth chart, and he comes back early the moment his mood is
 * repaired (an extension, a bigger role, winning) or he is traded.
 *
 * Also here: the "what he signed up for" mood pressure. A free agent who chose
 * a team for a role, for winning or for money gets unhappier when that promise
 * isn't kept (`expectationMoodDelta`).
 *
 * Pure. Randomness comes in through `rng`. `sitOut` on the player is optional
 * and carries its own season and weeks, so nothing needs ticking or migrating.
 */

import type { NewsItem, Player, Team } from '@/types';
import { DISCONTENT_MOOD, notablePlayerIds } from './tradeRequests';
import { estimateSalary } from './salary';

export interface SitOut {
  season: number;
  /** First and last regular-season week he refuses to play. */
  fromWeek: number;
  untilWeek: number;
  /** What his agent says is wrong. */
  cover: string;
  /** What is actually wrong. */
  reason: string;
  /** Set for a contract holdout: he stays out until he is paid about this much. */
  wantsSalary?: number;
}

type Rng = () => number;

/** Only players this unhappy sit out (trade requests start at 40). */
export const SIT_OUT_MOOD = 30;
/** A user-team player needs at least this overall to have the leverage. */
export const SIT_OUT_MIN_OVR = 70;
/** Weekly chance once eligible; higher when he is miserable. */
export const SIT_OUT_CHANCE = 0.15;
export const SIT_OUT_CHANCE_MISERABLE = 0.3;
/** New sit-outs allowed per week: on the user's team, and across all AI teams. */
export const MAX_NEW_USER = 1;
export const MAX_NEW_AI = 1;

const COVERS = ['back tightness', 'a sore hamstring', 'knee soreness', 'an illness', 'a personal matter'];

/** Is he refusing to play in this regular-season week? */
export function isSittingOut(player: Pick<Player, 'sitOut' | 'mood' | 'contract'>, season: number, week: number): boolean {
  const s = player.sitOut;
  if (!s || s.season !== season || week < s.fromWeek || week > s.untilWeek) return false;
  // Fix what is wrong and he is back at practice the same week.
  if (s.wantsSalary !== undefined) return stillWantsRaise(player.contract.salary, s.wantsSalary);
  return (player.mood ?? 70) < DISCONTENT_MOOD;
}

/** A contract demand is live until he is paid within 15% of it. */
function stillWantsRaise(salary: number, demanded: number): boolean {
  return salary < demanded * 0.85;
}

/** Seasons in the league before a player will hold out over his contract.
 *  Stars on their first deal grumble, but they play. */
export const HOLDOUT_MIN_EXPERIENCE = 3;

function underpaid(p: Player, share: number): boolean {
  return p.contract.salary < estimateSalary(p.ratings.overall, p.position, p.age, p.potential) * share;
}

/**
 * Extra weekly mood change from a broken promise: what he said mattered most
 * when he signed (`faPriority`) against what he actually got.
 */
export function expectationMoodDelta(
  player: Player,
  ctx: { isStarter: boolean; winPct: number; gamesPlayed: number },
): number {
  switch (player.faPriority) {
    case 'role': return ctx.isStarter ? 0 : -1;
    case 'winning': return ctx.gamesPlayed >= 4 && ctx.winPct <= 0.35 ? -1 : 0;
    case 'money': return underpaid(player, 0.85) ? -1 : 0;
    default: return 0;
  }
}

function realReason(p: Player): string {
  if (p.tradeRequest?.reason) return p.tradeRequest.reason;
  if (underpaid(p, 0.7)) return 'Feels underpaid for his talent';
  return 'Unhappy with his situation';
}

export interface SitOutInput {
  players: Player[];
  teams: Team[];
  season: number;
  /** Week-of-season just completed; a new sit-out starts the week after. */
  week: number;
  /** Last regular-season week. Nobody starts a sit-out that can't cost a game. */
  maxWeek: number;
  userTeamId?: string;
  /** The user's unanswered offseason contract demands (state.holdoutDemands). */
  holdoutDemands?: { playerId: string; demandedSalary: number; resolved: boolean }[];
  rng?: Rng;
}

export interface SitOutResult {
  players: Player[];
  news: Omit<NewsItem, 'id'>[];
}

/** Roll this week's new sit-outs. Returns new player objects only where one started. */
export function rollSitOuts({ players, teams, season, week, maxWeek, userTeamId, holdoutDemands, rng = Math.random }: SitOutInput): SitOutResult {
  const news: Omit<NewsItem, 'id'>[] = [];
  const nextWeek = week + 1;
  if (nextWeek > maxWeek) return { players, news };
  const notable = notablePlayerIds(players, teams.length);
  const teamById = new Map(teams.map(t => [t.id, t]));

  // Contract holdout: the one user player with the first live, unanswered
  // demand (they are stored most-underpaid first). He holds out whatever his mood.
  const byId = new Map(players.map(p => [p.id, p]));
  const holdout = (holdoutDemands ?? []).find(h => {
    const p = byId.get(h.playerId);
    return !h.resolved && !!p && p.teamId === userTeamId && (p.experience ?? 0) >= HOLDOUT_MIN_EXPERIENCE
      && stillWantsRaise(p.contract.salary, h.demandedSalary);
  });

  const starting: { p: Player; len: number; wantsSalary?: number }[] = [];
  for (const p of players) {
    if (!p.teamId || p.retired || p.onIR) continue;
    if (p.injury && p.injury.weeksLeft > 0) continue;
    if (p.suspension && p.suspension.gamesLeft > 0) continue;
    if (p.sitOut && p.sitOut.season === season && p.sitOut.untilWeek >= nextWeek) continue;
    if (holdout?.playerId === p.id) {
      if (rng() < SIT_OUT_CHANCE) starting.push({ p, len: rng() < 0.5 ? 1 : 2, wantsSalary: holdout.demandedSalary });
      continue;
    }
    const mood = p.mood ?? 70;
    if (mood >= SIT_OUT_MOOD) continue;
    const isUser = p.teamId === userTeamId;
    if (isUser ? p.ratings.overall < SIT_OUT_MIN_OVR : !notable.has(p.id)) continue;
    // Leverage (a filed trade request, or clearly underpaid) makes it twice as likely.
    const filed = p.tradeRequest?.season === season && p.tradeRequest.stage !== 'unhappy';
    const leverage = filed || underpaid(p, 0.7);
    const chance = (mood < 20 ? SIT_OUT_CHANCE_MISERABLE : SIT_OUT_CHANCE) * (leverage ? 1 : 0.5);
    if (rng() >= chance) continue;
    starting.push({ p, len: rng() < 0.5 ? 1 : 2 });
  }

  // Biggest names first, within the weekly caps.
  starting.sort((a, b) => b.p.ratings.overall - a.p.ratings.overall || a.p.id.localeCompare(b.p.id));
  const chosen = new Map<string, { len: number; wantsSalary?: number }>();
  let userCount = 0;
  let aiCount = 0;
  for (const { p, len, wantsSalary } of starting) {
    if (p.teamId === userTeamId) { if (userCount++ < MAX_NEW_USER) chosen.set(p.id, { len, wantsSalary }); }
    else if (aiCount++ < MAX_NEW_AI) chosen.set(p.id, { len });
  }
  if (chosen.size === 0) return { players, news };

  const nextPlayers = players.map(p => {
    const pick = chosen.get(p.id);
    if (!pick) return p;
    const { len, wantsSalary } = pick;
    const untilWeek = Math.min(maxWeek, nextWeek + len - 1);
    const games = untilWeek - nextWeek + 1;
    const cover = COVERS[Math.floor(rng() * COVERS.length)];
    const reason = wantsSalary !== undefined ? `Wants a new contract worth about $${wantsSalary.toFixed(1)}M a year` : realReason(p);
    const team = teamById.get(p.teamId!);
    const name = `${p.firstName} ${p.lastName}`;
    const isUser = p.teamId === userTeamId;
    news.push({
      season, week, type: 'injury',
      teamId: p.teamId ?? undefined,
      playerIds: [p.id],
      headline: `${name} will not play in Week ${nextWeek}. His agent cites ${cover}.`,
      body: isUser
        ? `Nobody in the building believes it is ${cover}. ${reason}, and he is sitting out to make the point. He is expected to miss ${games} game${games > 1 ? 's' : ''}. An extension, a bigger role or a trade would end it.`
        : `Around the league the read is that it has little to do with ${cover}: ${reason.toLowerCase()}. ${team?.city ?? 'His team'} expects to be without him for ${games} game${games > 1 ? 's' : ''}.`,
      isUserTeam: isUser,
    });
    const sitOut: SitOut = { season, fromWeek: nextWeek, untilWeek, cover, reason, ...(wantsSalary !== undefined ? { wantsSalary } : {}) };
    // A filed trade request hardens into refusing to play.
    const tradeRequest = p.tradeRequest?.season === season && p.tradeRequest.stage === 'requested'
      ? { ...p.tradeRequest, stage: 'refusing' as const }
      : p.tradeRequest;
    return { ...p, sitOut, ...(tradeRequest ? { tradeRequest } : {}) };
  });
  return { players: nextPlayers, news };
}

/** "Sitting out (back tightness)" for a roster badge, or null. */
export function sitOutBadge(player: Player, season: number, week: number): { label: string; title: string } | null {
  if (!isSittingOut(player, season, week) || !player.sitOut) return null;
  return {
    label: player.sitOut.wantsSalary !== undefined ? 'Holding out' : 'Sitting out',
    title: `Agent says ${player.sitOut.cover}. Really: ${player.sitOut.reason.toLowerCase()}.`,
  };
}
