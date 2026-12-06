/**
 * Trade value math with no dependency on the game store, so it can run
 * anywhere: the game's AI (through the wrappers in store.ts) and the public
 * trade machine (src/lib/tradeMachine). One copy, so the two never disagree.
 */

/**
 * Draft pick value chart: exponential decay by overall pick number.
 * Pick #1 ≈ 3000, #10 ≈ 1670, #32 ≈ 400.
 * The decay is steep (-0.065, was -0.032) so pick #1 is about 1.8x pick #10
 * and the AI no longer takes #10 plus a small sweetener for #1.
 */
export function draftPickPointValue(overallPick: number): number {
  return Math.round(3000 * Math.exp(-0.065 * (overallPick - 1)));
}

export const POSITION_VALUE_MULT: Record<string, number> = {
  QB: 1.5, RB: 0.9, WR: 1.1, TE: 0.85, OL: 0.95,
  DL: 1.05, LB: 1.0, CB: 1.1, S: 0.95, K: 0.4, P: 0.35,
};

export interface TradeValueInput {
  age: number;
  position: string;
  /** A true offensive tackle (blindside premium). */
  isOT?: boolean;
  overall: number;
  potential: number;
  /** Contract years left; 0 = expiring. */
  yearsLeft: number;
}

/** A player's trade value before any one team's positional need is applied. */
export function basePlayerTradeValue(p: TradeValueInput): number {
  const ageMultiplier =
    p.age <= 25 ? 1.3 :
    p.age <= 27 ? 1.1 :
    p.age <= 29 ? 1.0 :
    p.age <= 31 ? 0.7 :
    p.age <= 33 ? 0.45 : 0.2;
  const posMultiplier = POSITION_VALUE_MULT[p.position] ?? 1.0;
  const subPosPremium = p.position === 'OL' && p.isOT ? 1.2 : 1.0;
  // Cubic curve floored at 50 OVR, anchored to the pick chart
  // (a 5th-round pick ≈ 50, a 3rd ≈ 250-400).
  // Targets: 59 → ~36, 65 → ~167, 69 → ~339, 75 → ~772, 80 → ~1333, 90 → ~3160.
  const normalized = Math.max(0, (p.overall - 50) / 45);
  const base = Math.pow(normalized, 3) * 4500;
  const potBonus = Math.max(0, p.potential - p.overall) * 5;
  const rawValue = (base + potBonus) * ageMultiplier * posMultiplier * subPosPremium;
  // Expiring players are worth very little in a trade.
  let contractMult = 1.0;
  if (p.yearsLeft <= 0) contractMult = 0.10;
  else if (p.yearsLeft === 1) contractMult = 0.40;
  else if (p.yearsLeft === 2) contractMult = 0.70;
  return rawValue * contractMult;
}

/**
 * A team's strength at a position from its overalls there: the average of the
 * top two (a lone player is paired with a stand-in 12 points worse; none = 0).
 */
export function positionalStrength(overalls: number[]): number {
  if (overalls.length === 0) return 0;
  const sorted = [...overalls].sort((a, b) => b - a);
  return (sorted[0] + (sorted[1] ?? Math.max(0, sorted[0] - 12))) / 2;
}

/**
 * How much a team marks a player up or down for need, from the share of other
 * teams that are weaker at his position: 0 (weakest, needs him) → 1.25x,
 * 1 (strongest, stacked) → 0.85x.
 */
export function needMultiplierFromShare(shareOfTeamsWeaker: number): number {
  return 1.25 - shareOfTeamsWeaker * 0.4;
}
