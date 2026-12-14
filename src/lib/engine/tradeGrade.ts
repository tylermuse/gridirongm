/**
 * Trade grades: the letter on a trade card and on the reveal after a trade.
 *
 * Moved here unchanged from the trades page so the reveal that plays after a
 * trade (Big Moments) grades it with the same numbers the card showed before
 * it. `displayPlayerTradeValue` is the trades page's player value; it is a
 * display value and not the AI's (see ./tradeEvaluator for that).
 */

import type { DraftPick, Player, Team } from '@/types';
import { pickTradeValue } from './tradeEvaluator';
import { draftPickPointValue, pickNumberForValue } from './tradeValue';
import { ordinal } from './championSummary';

export type TradeGrade = 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D' | 'F';

const POSITION_VALUE_MULT: Record<string, number> = {
  QB: 1.3, RB: 0.9, WR: 1.05, TE: 0.85, OL: 1.05,
  DL: 1.1, LB: 1.0, CB: 1.1, S: 0.95, K: 0.15, P: 0.10,
};

export function displayPlayerTradeValue(player: Player): number {
  const ageMultiplier =
    player.age <= 25 ? 1.3 :
    player.age <= 27 ? 1.1 :
    player.age <= 29 ? 1.0 :
    player.age <= 31 ? 0.7 :
    player.age <= 33 ? 0.45 : 0.2;
  const posMultiplier = POSITION_VALUE_MULT[player.position] ?? 1.0;
  // Mirror the engine-side curve in store.ts (cubic, 50 OVR floor) so the
  // displayed trade value matches what AI evaluators decide on.
  const normalized = Math.max(0, (player.ratings.overall - 50) / 45);
  const base = Math.pow(normalized, 3) * 4500;
  const potBonus = Math.max(0, player.potential - player.ratings.overall) * 5;
  const rawValue = (base + potBonus) * ageMultiplier * posMultiplier;
  const contractCost = Math.max(0, player.contract.salary - 8) * player.contract.yearsLeft * 0.8;
  let contractMult = 1.0;
  if (player.contract.yearsLeft <= 0) contractMult = 0.10;
  else if (player.contract.yearsLeft === 1) contractMult = 0.40;
  else if (player.contract.yearsLeft === 2) contractMult = 0.70;
  return Math.round((rawValue - contractCost) * contractMult);
}

export function computeTradeGrade(userReceiveValue: number, userSendValue: number): TradeGrade {
  const total = Math.max(userReceiveValue + userSendValue, 1);
  const pctDiff = ((userReceiveValue - userSendValue) / total) * 200; // percentage difference scaled
  if (pctDiff > 25) return 'A+';
  if (pctDiff > 15) return 'A';
  if (pctDiff > 5) return 'B+';
  if (pctDiff > -5) return 'B';
  if (pctDiff > -15) return 'C';
  if (pctDiff > -25) return 'D';
  return 'F';
}

export function tradeGradeColor(grade: TradeGrade): string {
  if (grade === 'A+' || grade === 'A') return 'bg-green-100 text-green-700 border-green-300';
  if (grade === 'B+' || grade === 'B') return 'bg-blue-100 text-blue-700 border-blue-300';
  if (grade === 'C') return 'bg-amber-100 text-amber-700 border-amber-300';
  return 'bg-red-100 text-red-700 border-red-300';
}

export function tradeGradeCardStyle(grade: TradeGrade): string {
  if (grade === 'A+' || grade === 'A') return 'border-green-400 bg-green-50/30';
  if (grade === 'D' || grade === 'F') return 'border-red-300 bg-red-50/30';
  return '';
}

/* ─── The reveal after a trade ─── */

/** Smaller than a late 7th-round pick: call it even. */
const EVEN_BELOW = draftPickPointValue(224);

/** A value gap as a draft pick: "a 2nd-rounder", "a late 1st-rounder". */
export function gapAsPick(gap: number): string {
  const value = Math.abs(gap);
  if (value > draftPickPointValue(1)) return 'more than the first overall pick';
  const pick = pickNumberForValue(value);
  const round = Math.ceil(pick / 32);
  const slot = pick - (round - 1) * 32;
  const where = round === 1 ? (slot <= 10 ? 'top-10 ' : slot >= 23 ? 'late ' : '') : '';
  return `a ${where}${ordinal(round)}-rounder`;
}

/** The one line under the letter. */
export function tradeGradeLine(grade: TradeGrade, userReceiveValue: number, userSendValue: number): string {
  const gap = userReceiveValue - userSendValue;
  if (Math.abs(gap) < EVEN_BELOW) return 'Dead even. Nobody got fleeced.';
  const pick = gapAsPick(gap);
  if (grade === 'A+') return `A heist. You won this one by ${pick}.`;
  if (grade === 'A') return `You won this one by ${pick}.`;
  if (gap > 0) return `You came out ahead by ${pick}.`;
  if (grade === 'B' || grade === 'C') return `You paid about ${pick} extra to get it done.`;
  if (grade === 'D') return `Ouch. You overpaid by ${pick}.`;
  return `Yikes. You gave up ${pick} more than you got back.`;
}

export interface TradeGradeReveal {
  grade: TradeGrade;
  line: string;
  partnerName: string;
  receiveValue: number;
  sendValue: number;
}

/** Grades a trade from the user's side, with the trades page's numbers. Call it with the league as it was before the trade. */
export function buildTradeGradeReveal(
  state: { teams: Team[]; players: Player[]; draftPickOrder?: string[] },
  trade: { sendPlayerIds: string[]; sendPickIds: string[]; receivePlayerIds: string[]; receivePickIds: string[]; counterpartTeamId: string },
): TradeGradeReveal {
  const playersById = new Map(state.players.map(p => [p.id, p]));
  const picksById = new Map<string, DraftPick>();
  for (const t of state.teams) for (const pk of t.draftPicks ?? []) picksById.set(pk.id, pk);
  const value = (playerIds: string[], pickIds: string[]) =>
    playerIds.reduce((s, id) => { const p = playersById.get(id); return s + (p ? displayPlayerTradeValue(p) : 0); }, 0)
    + pickIds.reduce((s, id) => { const pk = picksById.get(id); return s + (pk ? pickTradeValue(pk, state.teams, state.draftPickOrder) : 0); }, 0);
  const receiveValue = value(trade.receivePlayerIds, trade.receivePickIds);
  const sendValue = value(trade.sendPlayerIds, trade.sendPickIds);
  const grade = computeTradeGrade(receiveValue, sendValue);
  const partner = state.teams.find(t => t.id === trade.counterpartTeamId);
  return {
    grade,
    line: tradeGradeLine(grade, receiveValue, sendValue),
    partnerName: partner ? partner.name : 'them',
    receiveValue,
    sendValue,
  };
}
