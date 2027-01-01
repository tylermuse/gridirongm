/**
 * Lineup moves for the roster page: who starts where, the bench order, and the
 * minutes that follow. Pure; the page saves each result through saveLineup.
 */

import {
  buildDefaultBasketballLineup,
  type BasketballLineup,
  type BasketballPlayer,
  type BasketballPosition,
  type BasketballTeam,
} from '@bs/sport-basketball';
import { resolveLineup } from '../lineup';

/** The five starting slots, in lineup order. Any player can fill any slot. */
export const SLOTS: BasketballPosition[] = ['PG', 'SG', 'SF', 'PF', 'C'];
/** Bench players who get minutes; anyone deeper does not play. */
export const ROTATION_BENCH = 5;

export interface Order { starters: string[]; bench: string[] }

/** The team's lineup with everyone on the roster in it: the saved bench order, then whoever it leaves out by rating. */
export function teamOrder(team: BasketballTeam, roster: BasketballPlayer[]): Order {
  const base = resolveLineup(team, roster);
  const starters = [...base.starters] as string[];
  const here = new Set<string>(roster.map(p => p.id));
  const bench = (base.bench as string[]).filter(id => here.has(id) && !starters.includes(id));
  const rest = roster
    .filter(p => !starters.includes(p.id) && !bench.includes(p.id))
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .map(p => p.id as string);
  return { starters, bench: [...bench, ...rest] };
}

/**
 * Start a player at a slot. A starter swaps slots with the man there. A bench
 * player takes the slot and the starter takes his bench spot, not the end of the
 * bench (which would drop a star out of the rotation).
 */
export function startAt(o: Order, id: string, slot: number): Order {
  const old = o.starters[slot];
  if (old === id) return o;
  const starters = [...o.starters];
  const from = starters.indexOf(id);
  starters[slot] = id;
  if (from >= 0) {
    starters[from] = old;
    return { starters, bench: o.bench };
  }
  return { starters, bench: old ? o.bench.map(x => (x === id ? old : x)) : o.bench.filter(x => x !== id) };
}

/** Put a player in another's bench spot. A bench player pushes the rest down; a starter swaps with him. */
export function takeBenchSpot(o: Order, id: string, targetId: string): Order {
  if (id === targetId || !o.bench.includes(targetId)) return o;
  const slot = o.starters.indexOf(id);
  if (slot >= 0) return startAt(o, targetId, slot);
  const bench = o.bench.filter(x => x !== id);
  bench.splice(bench.indexOf(targetId), 0, id);
  return { starters: o.starters, bench };
}

/** One place earlier (-1, more minutes) or later (1) off the bench. */
export function moveOnBench(o: Order, id: string, dir: -1 | 1): Order {
  const i = o.bench.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= o.bench.length) return o;
  const bench = [...o.bench];
  [bench[i], bench[j]] = [bench[j], bench[i]];
  return { starters: o.starters, bench };
}

/**
 * The lineup the sim picks by default (its bench order gives young prospects
 * minutes), except that players who are out start only when there aren't five
 * others, and otherwise go to the end of the bench.
 */
export function bestOrder(roster: BasketballPlayer[], isOut: (id: string) => boolean): Order {
  const healthy = roster.filter(p => !isOut(p.id));
  const def = buildDefaultBasketballLineup(healthy.length >= 5 ? healthy : roster);
  const starters = [...def.starters] as string[];
  const bench = [...def.bench] as string[];
  const rest = roster
    .filter(p => !starters.includes(p.id) && !bench.includes(p.id))
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .map(p => p.id as string);
  return { starters, bench: [...bench, ...rest] };
}

export const sameOrder = (a: Order, b: Order) =>
  a.starters.join() === b.starters.join() && a.bench.join() === b.bench.join();

/**
 * Projected minutes, mirroring the sim's rotation: the starters split about 168
 * team minutes by rating, the first five off the bench split about 72 on a
 * decay, and nobody else plays. A projection, not logged minutes.
 */
export function projectedMinutes(o: Order, roster: BasketballPlayer[]): Map<string, number> {
  const ovr = new Map<string, number>(roster.map(p => [p.id as string, p.ratings.overall]));
  const out = new Map<string, number>();
  const five = o.starters.filter(id => ovr.has(id));
  const total = five.reduce((s, id) => s + ovr.get(id)!, 0) || 1;
  for (const id of five) out.set(id, Math.round((168 * ovr.get(id)!) / total));
  const weights = [1, 0.8, 0.64, 0.512, 0.4096];
  const sum = weights.reduce((a, b) => a + b, 0);
  o.bench.forEach((id, i) => out.set(id, i < ROTATION_BENCH ? Math.round((72 * weights[i]) / sum) : 0));
  return out;
}

/** PG to C for starters, 6th to 10th for the bench rotation, "Out" for the rest. */
export function spotLabel(o: Order, id: string): string {
  const slot = o.starters.indexOf(id);
  if (slot >= 0) return SLOTS[slot];
  const i = o.bench.indexOf(id);
  return i >= 0 && i < ROTATION_BENCH ? `${i + 6}th` : 'Out';
}

export function toLineup(o: Order, team: BasketballTeam): BasketballLineup {
  return {
    starters: o.starters as BasketballLineup['starters'],
    bench: o.bench as BasketballLineup['bench'],
    backupsByPosition: { PG: null, SG: null, SF: null, PF: null, C: null },
    pace: team.sportData.lineup?.pace ?? team.sportData.pace ?? 'medium',
  };
}
