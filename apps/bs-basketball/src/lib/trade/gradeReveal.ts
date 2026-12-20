/**
 * The user's grade for a trade, and the reveal that plays after one is made.
 *
 * The letter is the Trade Center's own: the Evaluation panel, the Trade Finder
 * cards and the Incoming Offers cards all value a side as its players' trade
 * value plus its picks' value, then grade what the user gets against what the
 * user sends. That sum used to be written out in each of those three places;
 * it lives here so the reveal after a trade shows the letter the card showed
 * before it.
 */

import { basketballTradeValue, type BasketballPlayer, type BasketballRatings, type BasketballStats } from '@bs/sport-basketball';
import type { BaseLeagueState } from '@bs/core/adapter';
import { computeTradeGrade, type TradeGrade } from './history';
import { pickFromId, pickValue } from './picks';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/** Trade value (PTS) of a set of players and picks, as the Trade Center shows it. */
export function tradeAssetsValue(
  league: LeagueState,
  playerIds: readonly string[],
  pickIds: readonly string[] = [],
): number {
  const players = league.players as Record<string, BasketballPlayer | undefined>;
  const season = league.currentSeason;
  return playerIds.reduce((sum, id) => {
    const p = players[id];
    return sum + (p ? basketballTradeValue(p, { season }) : 0);
  }, 0) + pickIds.reduce((sum, id) => {
    const pick = pickFromId(league, id);
    return sum + (pick ? pickValue(league, pick) : 0);
  }, 0);
}

/** A deal from the user's side: what they give and what they get. */
export interface UserDealAssets {
  giveIds: readonly string[];
  getIds: readonly string[];
  givePickIds?: readonly string[];
  getPickIds?: readonly string[];
}

export interface UserTradeGrade {
  grade: TradeGrade;
  /** PTS coming to the user. */
  receiveValue: number;
  /** PTS the user sends away. */
  sendValue: number;
}

/** Grades a deal from the user's side. Call it with the league as it is before the trade. */
export function gradeTradeForUser(league: LeagueState, deal: UserDealAssets): UserTradeGrade {
  const receiveValue = tradeAssetsValue(league, deal.getIds, deal.getPickIds);
  const sendValue = tradeAssetsValue(league, deal.giveIds, deal.givePickIds);
  return { grade: computeTradeGrade(receiveValue, sendValue), receiveValue, sendValue };
}

/** Whole PTS with thousands separators, the way the Evaluation panel writes them. */
export function formatTradePts(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}${Math.abs(r).toLocaleString('en-US')}`;
}

/** The one line under the letter. */
export function tradeGradeLine(grade: TradeGrade, receiveValue: number, sendValue: number): string {
  const gap = Math.round(receiveValue - sendValue);
  if (gap === 0) return 'Dead even. Nobody got fleeced.';
  const pts = `${formatTradePts(Math.abs(gap))} pts`;
  if (grade === 'A+') return `A heist. You came out ${pts} ahead.`;
  if (grade === 'A') return `You won this one by ${pts}.`;
  if (grade === 'B+') return `You came out ahead by ${pts}.`;
  if (grade === 'B') return gap > 0 ? `About even. You are up ${pts}.` : `About even. You gave up ${pts} extra.`;
  if (grade === 'C') return `You paid ${pts} extra to get it done.`;
  if (grade === 'D') return `Ouch. You overpaid by ${pts}.`;
  return `Yikes. You gave up ${pts} more than you got back.`;
}

/** Colour for a grade, green down to red (the Trade Center's grade letters). */
export function tradeGradeHex(grade: TradeGrade): string {
  if (grade === 'A+' || grade === 'A') return '#10b981';
  if (grade === 'B+' || grade === 'B') return '#22c55e';
  if (grade === 'C') return '#f59e0b';
  if (grade === 'D') return '#f97316';
  return '#dc2626';
}

/** What the reveal after a trade shows. */
export interface TradeGradeReveal extends UserTradeGrade {
  line: string;
  partnerTeamId: string;
  /** "Chicago Bulls": city and name, as the Trade Center lists the partner. '' if the team is not in the league. */
  partnerName: string;
}

/** Builds the reveal from two side totals (used where the values are already in hand, e.g. a draft-day pick swap). */
export function tradeGradeRevealFromValues(
  league: LeagueState,
  partnerTeamId: string,
  receiveValue: number,
  sendValue: number,
): TradeGradeReveal {
  const grade = computeTradeGrade(receiveValue, sendValue);
  const partner = league.teams.find(t => t.id === partnerTeamId);
  return {
    grade,
    receiveValue,
    sendValue,
    line: tradeGradeLine(grade, receiveValue, sendValue),
    partnerTeamId,
    partnerName: partner ? `${partner.city} ${partner.name}` : '',
  };
}

/** One side of a two-team trade (structurally a `TradeSideInput`). */
interface RevealSide {
  teamId: string;
  playerIds: readonly string[];
  pickIds?: readonly string[];
}

/**
 * The reveal for a two-team trade. `sides[0]` is the user, `sides[1]` the
 * partner. Call it with the league as it is before the trade.
 */
export function buildTradeGradeReveal(league: LeagueState, sides: readonly RevealSide[]): TradeGradeReveal {
  const [user, partner] = sides;
  const { receiveValue, sendValue } = gradeTradeForUser(league, {
    giveIds: user.playerIds,
    givePickIds: user.pickIds,
    getIds: partner.playerIds,
    getPickIds: partner.pickIds,
  });
  return tradeGradeRevealFromValues(league, partner.teamId, receiveValue, sendValue);
}
