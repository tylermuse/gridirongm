/**
 * Pending arrivals: players the user just traded for, waiting to be welcomed
 * on the next dashboard visit.
 *
 * Stored as `league.sportData.pendingArrivals`, next to the rest of the trade
 * data (`tradeHistory`, `tradeProposals`, `tradeBlockIds`). The field is
 * optional: a save written before it existed simply has no arrivals, and a
 * league whose arrivals have been shown goes back to not having the key at all.
 */

import type { BasketballPlayer, BasketballRatings, BasketballStats, BasketballTeam } from '@bs/sport-basketball';
import type { BaseLeagueState } from '@bs/core/adapter';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

export interface PendingArrival {
  playerId: string;
  /** The team he came from. */
  fromTeamId: string;
  /** `league.currentTick` on the day of the trade. */
  day: number;
}

interface ArrivalData {
  pendingArrivals?: PendingArrival[];
  [key: string]: unknown;
}

/** More than a roster's worth is noise; the newest are kept. */
export const MAX_PENDING_ARRIVALS = 15;

function isArrival(a: unknown): a is PendingArrival {
  if (!a || typeof a !== 'object') return false;
  const r = a as Record<string, unknown>;
  return typeof r.playerId === 'string' && typeof r.fromTeamId === 'string';
}

/** Arrivals not yet shown, oldest first. Empty for a league without the field. */
export function getPendingArrivals(league: LeagueState | null | undefined): PendingArrival[] {
  const list = (league?.sportData as ArrivalData | null | undefined)?.pendingArrivals;
  return Array.isArray(list) ? list.filter(isArrival) : [];
}

/**
 * Queue arrivals for the next dashboard visit. A player already queued moves to
 * the end with his latest origin. Returns the same league when there is nothing
 * to add.
 */
export function addPendingArrivals(league: LeagueState, arrivals: readonly PendingArrival[]): LeagueState {
  if (arrivals.length === 0) return league;
  const incoming = new Set(arrivals.map(a => a.playerId));
  const kept = getPendingArrivals(league).filter(a => !incoming.has(a.playerId));
  const sport = (league.sportData as ArrivalData | null | undefined) ?? {};
  return {
    ...league,
    sportData: { ...sport, pendingArrivals: [...kept, ...arrivals].slice(-MAX_PENDING_ARRIVALS) },
  };
}

/** Drop the queue once it has been shown. Returns the same league when there is no queue to drop. */
export function clearPendingArrivals(league: LeagueState): LeagueState {
  const sport = league.sportData as ArrivalData | null | undefined;
  if (!sport || !('pendingArrivals' in sport)) return league;
  const rest: ArrivalData = { ...sport };
  delete rest.pendingArrivals;
  return { ...league, sportData: rest };
}

/** The arrivals a two-team trade brings the user. `sides[0]` is the user, `sides[1]` the partner. */
export function arrivalsFromTrade(
  league: LeagueState,
  sides: readonly { teamId: string; playerIds: readonly string[] }[],
): PendingArrival[] {
  const partner = sides[1];
  if (!partner) return [];
  return partner.playerIds.map(playerId => ({ playerId, fromTeamId: partner.teamId, day: league.currentTick }));
}

/** One arrival, ready to render. */
export interface ArrivalView {
  playerId: string;
  firstName: string;
  lastName: string;
  position: string;
  overall: number;
  age: number;
  fromTeamId: string;
  /** "Chicago Bulls", or '' when the old team is gone from the league. */
  fromTeamName: string;
  fromAbbreviation: string;
  fromPrimaryColor: string;
  fromSecondaryColor: string;
  /** Where he ranks on the user's roster by overall rating (1 is best). */
  rosterRank: number;
  /** One sentence on where he fits. */
  line: string;
}

/** Where a new player fits, from his rank on the roster by overall rating. */
export function arrivalLine(rosterRank: number): string {
  if (rosterRank <= 1) return 'Your new top-rated player.';
  if (rosterRank <= 5) return `No. ${rosterRank} on your roster by rating. Starter material.`;
  if (rosterRank <= 9) return `No. ${rosterRank} on your roster by rating. A rotation piece.`;
  return `No. ${rosterRank} on your roster by rating. Depth for the bench.`;
}

/**
 * The queued arrivals that are still on the user's team, best first. A player
 * traded away again or released before the dashboard was opened is left out.
 * Draft picks never appear: only players are queued.
 */
export function describeArrivals(league: LeagueState | null | undefined): ArrivalView[] {
  if (!league?.userTeamId) return [];
  const pending = getPendingArrivals(league);
  if (pending.length === 0) return [];
  const team = league.teams.find(t => t.id === league.userTeamId);
  if (!team) return [];
  const players = league.players as Record<string, BasketballPlayer | undefined>;
  const roster = (team.playerIds as readonly string[])
    .map(id => players[id])
    .filter((p): p is BasketballPlayer => !!p);
  const onRoster = new Set(roster.map(p => p.id as string));
  const views: ArrivalView[] = [];
  for (const a of pending) {
    const p = players[a.playerId];
    if (!p || !onRoster.has(a.playerId)) continue;
    const from = league.teams.find(t => t.id === a.fromTeamId) as BasketballTeam | undefined;
    const rosterRank = 1 + roster.filter(r => r.ratings.overall > p.ratings.overall).length;
    views.push({
      playerId: a.playerId,
      firstName: p.firstName,
      lastName: p.lastName,
      position: p.sportData.position,
      overall: p.ratings.overall,
      age: p.age,
      fromTeamId: a.fromTeamId,
      fromTeamName: from ? `${from.city} ${from.name}` : '',
      fromAbbreviation: from?.abbreviation ?? '',
      fromPrimaryColor: from?.primaryColor ?? '',
      fromSecondaryColor: from?.secondaryColor ?? '',
      rosterRank,
      line: arrivalLine(rosterRank),
    });
  }
  return views.sort((x, y) => y.overall - x.overall);
}
