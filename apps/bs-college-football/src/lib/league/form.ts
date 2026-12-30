/**
 * What a real player has done on the field, as it counts toward his rating.
 *
 * The roster file carries one number for a player with recorded stats: where
 * he ranks among every rostered player at his position, in tenths of a
 * standard deviation (scripts/college/add-production.mjs). It takes the place
 * of the random roll a generated player gets. Production is a rank, so over
 * the league it has the same bell curve the roll had, and the talent bands
 * hold without retuning.
 *
 * A player with no number (new, hurt, buried on the depth chart) is rolled
 * from the part of the curve the producers left empty. Offensive linemen
 * record no stats, so none has a number and theirs stays a plain roll.
 */
import type { Position } from '@bs/sport-football/types';
import type { RosterRow } from './createLeague';

/** Rating points per standard deviation of production: the same as the plain roll, so team strength stays where it was tuned. */
export const FORM_SD = 4;
/** How much of a producer's roll is his production; the rest is luck, so two leagues are not identical. */
const FORM_SHARE = 0.92;
const LUCK_SHARE = Math.sqrt(1 - FORM_SHARE * FORM_SHARE);

/** Share of each position's real players with no production on record. */
export type UnprovenShares = Partial<Record<Position, number>>;

export function unprovenShares(programs: Record<string, RosterRow[]>): UnprovenShares {
  const all: Record<string, number> = {}, without: Record<string, number> = {};
  for (const rows of Object.values(programs)) for (const row of rows) {
    all[row[2]] = (all[row[2]] ?? 0) + 1;
    if (row[9] === undefined) without[row[2]] = (without[row[2]] ?? 0) + 1;
  }
  return Object.fromEntries(Object.keys(all).map(position => [position, (without[position] ?? 0) / all[position]]));
}

/** Share of a bell curve below z (Zelen and Severo; good to 1e-7). */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = Math.exp(-z * z / 2) * 0.3989422804 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - tail : tail;
}

/** The z with share p below it, by bisection. */
function normalQuantile(p: number): number {
  let lo = -5, hi = 5;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (normalCdf(mid) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** A real player's roll, in standard deviations, from one bell-curve draw. */
export function formRoll(draw: number, form: number | undefined, unproven: number): number {
  if (form !== undefined) return FORM_SHARE * (form / 10) + LUCK_SHARE * draw;
  return unproven >= 1 ? draw : normalQuantile(normalCdf(draw) * unproven);
}
