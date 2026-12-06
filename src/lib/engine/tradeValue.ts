/**
 * Trade value math with no dependency on the game store, so it can run
 * anywhere: the game's AI (through the wrappers in store.ts) and the public
 * trade machine (src/lib/tradeMachine). One copy, so the two never disagree.
 */

/**
 * Draft pick value chart, before rounding.
 *
 * Two curves added together: a steep one for the premium at the very top of
 * the draft and a slow one that carries value through the later rounds.
 *
 *   pick     1     5    10    16    32    47    64    79   100   128   160   224
 *   value 3000  1925  1300   963   593   405   265   182   108    54    24     5
 *
 * This tracks the chart NFL front offices have traded on for decades (Jimmy
 * Johnson's: #1 3000, #10 1300, #32 590, #64 270, #100 100).
 *
 * History, because both earlier charts broke something:
 *  - 3000 * e^(-0.032n): the top was too flat. #1 was only 1.33x #10, so the AI
 *    gave up #1 for #10 and a small sweetener (kodak6lack).
 *  - 3000 * e^(-0.065n) (until 2026-12): fixed the top and flattened everything
 *    else. A 3rd-round pick was worth 19 and rounds 4 to 7 were worth 0 to 2,
 *    while a 65-overall player was worth 167. Mid- and late-round picks were
 *    throw-ins the AI gave away, and no pick could balance a deal for a role
 *    player.
 * Now #1 is 2.3x #10, and the player curve's own anchors hold again (a 59
 * overall ≈ a 5th-round pick, a 65 ≈ a 3rd).
 */
export function draftPickCurve(overallPick: number): number {
  const n = Math.max(1, overallPick) - 1;
  return 1720 * Math.exp(-0.202 * n) + 1280 * Math.exp(-0.025 * n);
}

/** Draft pick value by overall pick number (see draftPickCurve). */
export function draftPickPointValue(overallPick: number): number {
  return Math.round(draftPickCurve(overallPick));
}

/** The overall pick whose chart value is closest to `value` (1 to `lastPick`). */
export function pickNumberForValue(value: number, lastPick = 224): number {
  let best = 1;
  for (let n = 2; n <= lastPick; n++) {
    if (Math.abs(draftPickCurve(n) - value) < Math.abs(draftPickCurve(best) - value)) best = n;
  }
  return best;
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
