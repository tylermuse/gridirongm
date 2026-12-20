/**
 * Trade requests / refuse-to-play — Phase 1 (backlog: hoops trade requests,
 * 7 votes).
 *
 * Turns the derived roster mood signal — `mood.ts` already surfaces "trade
 * demand brewing" / "holdout risk" with nothing behind it — into a real,
 * persistent consequence loop. A sustained-discontent player formally FILES a
 * trade request; the request persists on the player's `sportData` (so it saves
 * on the normal cadence and travels with him through trades), seeds the existing
 * trade-rumor feed, and makes him "more available" in the AI trade finder.
 *
 * Phase 1 ships two stages: `unhappy` (escalation clock running) → `requested`
 * (formally filed). Holdout/unavailability, placate actions and the resolution
 * UI are Phase 2. There is deliberately NO RNG: stage transitions are a pure
 * function of the (persisted) discontent clock and the live mood model, so a
 * given save always advances identically — mirroring the deterministic rumor
 * mill. Advanced once per simmed day from `runSimDay`, never on render.
 *
 * Filing is staggered. Every discontent clock in a league can start on the same
 * day (a mid-season import, a season rollover), and with one fixed threshold
 * they would all file on the same day too. So each player waits a few extra
 * days of his own, derived from his id (nothing stored), and at most
 * `MAX_NEW_REQUESTS_PER_DAY` requests are filed league-wide per day; the rest
 * queue, longest-overdue first.
 *
 * No save-version bump: `tradeRequest` is additive/optional and defaulted absent
 * on read (see persistence/migrations.ts, CURRENT_SAVE_VERSION stays 1).
 */

import type {
  BasketballPlayer,
  BasketballPlayerData,
  BasketballTeam,
  BasketballTradeRequest,
  BasketballRatings,
  BasketballStats,
} from '@bs/sport-basketball';
import type { BaseLeagueState, TeamId } from '@bs/core/adapter';
import { playerMood, type Mood } from './mood';
import { contractYearsLeft } from './playerActions';
import { effectiveStarterIds } from './role';
import type { TradeRumor } from '../trade/rumors';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/** Days of sustained anger (a clear star riding the bench) before he files. */
export const ANGRY_FILE_DAYS = 7;
/** Days of sustained Unhappy/Restless before a formal request is filed. */
export const DISCONTENT_FILE_DAYS = 10;
/** Each player adds 0..this many days of his own to the threshold above. */
export const MAX_FILE_STAGGER_DAYS = 14;
/** League-wide ceiling on requests filed in one day. */
export const MAX_NEW_REQUESTS_PER_DAY = 2;
/** How long a request-seeded rumor stays active before going stale. */
const REQUEST_RUMOR_TTL = 30;

/** Mood labels that count as "discontent" for the escalation clock. */
const DISCONTENT_LABELS = new Set(['Angry', 'Unhappy', 'Restless']);

/**
 * A player's own extra wait before filing, 0..MAX_FILE_STAGGER_DAYS. A hash of
 * his id (FNV-1a), so it never changes for a player and needs no saved state.
 */
export function fileStaggerDays(playerId: string): number {
  let h = 2166136261;
  for (let i = 0; i < playerId.length; i++) {
    h ^= playerId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Finish with a full bit mix. Ids mostly differ in a trailing digit
  // ("player-41", "player-42"), and FNV alone leaves the offsets lumpy.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % (MAX_FILE_STAGGER_DAYS + 1);
}

/** Days of sustained discontent before this player files, stagger included. */
export function fileThresholdDays(playerId: string, moodLabel: string): number {
  return (moodLabel === 'Angry' ? ANGRY_FILE_DAYS : DISCONTENT_FILE_DAYS) + fileStaggerDays(playerId);
}

/** A player whose clock has run out today and who files if the day's cap allows. */
interface DueToFile {
  player: BasketballPlayer;
  team: BasketballTeam;
  request: BasketballTradeRequest;
  reason: string;
  /** Days past his own threshold. */
  overdue: number;
  angry: boolean;
}

/**
 * Who files first when more are due than the day allows: longest overdue, then
 * Angry before Unhappy/Restless, then player id. While his mood holds, a
 * player who was due on an earlier day is further overdue than one who became
 * due later, so the queue is first come, first served: a waiting player moves
 * up every day and nobody is passed over forever.
 */
function byFilingPriority(a: DueToFile, b: DueToFile): number {
  if (a.overdue !== b.overdue) return b.overdue - a.overdue;
  if (a.angry !== b.angry) return a.angry ? -1 : 1;
  return a.player.id < b.player.id ? -1 : a.player.id > b.player.id ? 1 : 0;
}

interface RumorLikeData {
  tradeRumors?: TradeRumor[];
  [key: string]: unknown;
}

function isFiled(req: BasketballTradeRequest | undefined): boolean {
  return !!req && (req.stage === 'requested' || req.stage === 'holdout');
}

function sameRequest(
  a: BasketballTradeRequest | undefined,
  b: BasketballTradeRequest | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.stage === b.stage &&
    a.since === b.since &&
    a.reason === b.reason &&
    a.season === b.season &&
    a.requestedOn === b.requestedOn
  );
}

function stripTradeRequest(data: BasketballPlayerData): BasketballPlayerData {
  if (!data.tradeRequest) return data;
  const rest = { ...data };
  delete rest.tradeRequest;
  return rest;
}

/**
 * Advance the trade-request loop one simmed day. Pure — returns a new league
 * (players updated in place only where a request changed, plus any newly-filed
 * requests seeded into the rumor feed).
 */
export function refreshTradeRequests(league: LeagueState): LeagueState {
  const season = league.currentSeason;
  const today = league.currentTick;
  const players = league.players as Record<string, BasketballPlayer>;

  let changed = false;
  const nextPlayers: Record<string, BasketballPlayer> = { ...players };
  const newlyFiled: { player: BasketballPlayer; team: BasketballTeam }[] = [];
  const due: DueToFile[] = [];
  // Requests already dated today (a second pass over the same day, a God Mode
  // edit) count against the day's cap.
  let filedToday = 0;

  const store = (p: BasketballPlayer, nextReq: BasketballTradeRequest | undefined) => {
    if (sameRequest(p.sportData.tradeRequest, nextReq)) return;
    nextPlayers[p.id] = {
      ...p,
      sportData: nextReq
        ? { ...p.sportData, tradeRequest: nextReq }
        : stripTradeRequest(p.sportData),
    };
    changed = true;
  };

  for (const baseTeam of league.teams) {
    const team = baseTeam as BasketballTeam;
    const roster = team.playerIds
      .map(id => players[id])
      .filter((p): p is BasketballPlayer => !!p);
    if (roster.length === 0) continue;

    const starterIds = effectiveStarterIds(league, team, roster);
    const talentRank = new Map<string, number>();
    [...roster]
      .sort((a, b) => b.ratings.overall - a.ratings.overall)
      .forEach((p, i) => talentRank.set(p.id, i));

    for (const p of roster) {
      const mood = playerMood({
        player: p,
        team,
        talentRank: talentRank.get(p.id) ?? 99,
        isStarter: starterIds.has(p.id),
        yearsLeft: contractYearsLeft(p, season),
      });
      const discontent = DISCONTENT_LABELS.has(mood.label);
      const existing = p.sportData.tradeRequest;
      // Ignore a request left over from a previous season (rollover clears it).
      const current = existing && existing.season === season ? existing : undefined;
      if (isFiled(current) && current?.requestedOn === today) filedToday++;

      let nextReq: BasketballTradeRequest | undefined;
      if (!discontent) {
        // Mood recovered (traded into a role, promoted, extended, team winning)
        // → the request resolves. Phase 1's natural resolution path.
        nextReq = undefined;
      } else if (!current) {
        // First day discontent — start the clock at the `unhappy` stage.
        nextReq = { stage: 'unhappy', since: today, reason: mood.reason, season };
      } else if (current.stage === 'unhappy') {
        const overdue = today - current.since - fileThresholdDays(p.id, mood.label);
        if (overdue >= 0) {
          // Clock has run out. Whether he files today is settled below, once
          // everyone who is due is known.
          due.push({ player: p, team, request: current, reason: mood.reason, overdue, angry: mood.label === 'Angry' });
          continue;
        }
        nextReq = { ...current, reason: mood.reason };
      } else {
        // Already filed (`requested`/`holdout`) — keep it, refresh the reason.
        nextReq = { ...current, reason: mood.reason };
      }

      store(p, nextReq);
    }
  }

  // The day's filings: the longest-overdue few. Everyone else keeps his clock
  // (so he is further overdue tomorrow) and files on a later day.
  let openSlots = Math.max(0, MAX_NEW_REQUESTS_PER_DAY - filedToday);
  for (const d of due.sort(byFilingPriority)) {
    if (openSlots > 0) {
      openSlots--;
      store(d.player, { ...d.request, stage: 'requested', requestedOn: today, reason: d.reason });
      newlyFiled.push({ player: d.player, team: d.team });
    } else {
      store(d.player, { ...d.request, reason: d.reason });
    }
  }

  let next: LeagueState = changed ? { ...league, players: nextPlayers } : league;
  if (newlyFiled.length > 0) next = seedRequestRumors(next, newlyFiled, today, season);
  return next;
}

/**
 * Seed a `star_available` rumor for each newly-filed request so the existing
 * rumor feed reflects it (free integration — no new feed surface). Idempotent
 * on a stable per-player id, and self-grading via the rumor mill's transaction
 * cross-ref (a requested player who gets traded resolves "accurate").
 */
function seedRequestRumors(
  league: LeagueState,
  filed: { player: BasketballPlayer; team: BasketballTeam }[],
  day: number,
  season: number,
): LeagueState {
  const sport = (league.sportData as RumorLikeData | undefined) ?? {};
  const existing = sport.tradeRumors ?? [];
  const haveId = new Set(existing.map(r => r.id));
  const additions: TradeRumor[] = [];
  for (const { player, team } of filed) {
    const id = `req-${season}-${player.id}`;
    if (haveId.has(id)) continue;
    const name = `${player.firstName} ${player.lastName}`;
    additions.push({
      id,
      season,
      day,
      type: 'star_available',
      teamId: team.id as TeamId,
      playerId: player.id,
      playerName: name,
      hot: true,
      headline: `${name} has requested a trade from ${team.city}`,
      detail: `${name} (${player.sportData.position}) has formally asked ${team.city} for a move — front offices around the league are circling.`,
      resolveDay: day + REQUEST_RUMOR_TTL,
      resolved: false,
    });
  }
  if (additions.length === 0) return league;
  return { ...league, sportData: { ...sport, tradeRumors: [...existing, ...additions] } };
}

// ===========================================================================
// Read helpers (UI + finder)
// ===========================================================================

/** True if the player has a live, formally-filed request this season. */
export function hasActiveTradeRequest(player: BasketballPlayer, season: number): boolean {
  return isFiled(player.sportData.tradeRequest) && player.sportData.tradeRequest?.season === season;
}

export interface TradeRequestBadge {
  label: string;
  emoji: string;
}

/**
 * Roster-chip badge for a filed request/holdout, or null if none this season.
 *
 * Mood is live but a request is only re-evaluated when a day is simmed, so a
 * player who has just been given what he wanted would read "Thrilled" with a
 * trade request. Pass his current mood to hide the badge once he's no longer
 * discontent. The stored request still clears on the next simmed day rather than
 * on a lineup save, or start-save-bench-save would erase it without a game played.
 */
export function tradeRequestBadge(player: BasketballPlayer, season: number, mood: Mood | null): TradeRequestBadge | null {
  const r = player.sportData.tradeRequest;
  if (!r || r.season !== season) return null;
  if (mood && !DISCONTENT_LABELS.has(mood.label)) return null;
  if (r.stage === 'requested') return { label: 'Trade request', emoji: '📣' };
  if (r.stage === 'holdout') return { label: 'Holdout', emoji: '🚫' };
  return null;
}
