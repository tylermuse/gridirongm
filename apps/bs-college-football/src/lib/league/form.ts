/**
 * What a real player has done on the field, as it counts toward his rating.
 *
 * The roster file carries one number for a player with recorded stats: where
 * he ranks among every rostered player at his position, in tenths of a
 * standard deviation (scripts/college/add-production.mjs). It takes the place
 * of the random rolls a generated player gets. Production is a rank, so over
 * the league it has the same bell curve the roll had, and the talent bands
 * hold without retuning.
 *
 * A player with no number (new, hurt, buried on the depth chart) is rolled
 * from the part of the curve the producers left empty. Offensive linemen
 * record no stats, so none has a number and theirs stays a plain roll.
 */
import { POSITION_WEIGHTS } from '@bs/sport-football/players/ratings';
import type { Position } from '@bs/sport-football/types';
import type { RosterRow } from './createLeague';

/** Spread of the plain roll on a player's talent, in rating points. */
const ROLL_SD = 4;
/** What the shared generator does with one skill, by its weight at the position (generateRatings): offset from talent, and spread. */
const skillRoll = (weight: number) => (weight >= 2 ? { from: 0, sd: 8 } : weight === 1 ? { from: -10, sd: 10 } : null);

/** Skills in the OVR formula, with an unused skill's small weight, as generateRatings counts them. */
const SKILLS = ['speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking'] as const;
function skillsAt(position: Position) {
  const weights = POSITION_WEIGHTS[position] as Record<string, number>;
  const list = SKILLS.map(key => {
    const weight = weights[key] ?? 0;
    // Stamina has its own roll whatever its weight; an unused skill is rolled around 35.
    const roll = key === 'stamina' ? { from: 5, sd: 8 } : skillRoll(weight);
    return { weight: weight || 0.2, from: roll?.from, sd: roll?.sd ?? 12 };
  });
  return { list, total: list.reduce((n, k) => n + k.weight, 0) };
}

/** The OVR the shared generator gives on average for this talent. */
export function expectedOverall(position: Position, talent: number): number {
  const { list, total } = skillsAt(position);
  return list.reduce((n, k) => n + k.weight * (k.from === undefined ? 35 : Math.max(20, Math.min(99, talent + k.from))), 0) / total;
}

/**
 * Rating points per standard deviation of production. A generated player is
 * rolled twice, on his talent and again on each skill; this is the spread of
 * both together, so real rosters spread as they did when they were tuned.
 */
export function formSd(position: Position): number {
  const { list, total } = skillsAt(position);
  return Math.sqrt(ROLL_SD ** 2 + list.reduce((n, k) => n + (k.weight * k.sd) ** 2, 0) / total ** 2);
}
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
