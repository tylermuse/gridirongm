/**
 * Depth chart changes. Each returns a patch holding the one program that
 * changed. A depth chart always lists exactly the program's players at each
 * position, so a bad order (a missing or foreign id) is refused.
 */
import { POSITIONS, type Position } from '@bs/sport-football/types';
import type { CollegePlayer, LeaguePatch, LeagueState, Program } from './types';

function programOf(state: LeagueState, programId: string): Program {
  const program = state.programs.find(p => p.id === programId);
  if (!program) throw new Error(`depth chart: unknown program "${programId}"`);
  return program;
}

/** Put one position in the given order. */
export function setDepthOrder(state: LeagueState, programId: string, position: Position, order: string[]): LeaguePatch {
  const program = programOf(state, programId);
  const current = program.depthChart[position] ?? [];
  if (order.length !== current.length || new Set(order).size !== order.length || !order.every(id => current.includes(id))) {
    throw new Error(`depth chart: the new ${position} order must hold the same players`);
  }
  return { programs: [{ ...program, depthChart: { ...program.depthChart, [position]: order } }] };
}

/** Move one player up or down a place. Returns an empty patch at the ends of the list. */
export function moveInDepthChart(state: LeagueState, programId: string, position: Position, playerId: string, direction: -1 | 1): LeaguePatch {
  const order = [...(programOf(state, programId).depthChart[position] ?? [])];
  const from = order.indexOf(playerId), to = from + direction;
  if (from < 0 || to < 0 || to >= order.length) return {};
  [order[from], order[to]] = [order[to], order[from]];
  return setDepthOrder(state, programId, position, order);
}

/** Best player first at every position (or at one), healthy players ahead of injured ones. */
export function autoSortDepthChart(state: LeagueState, programId: string, only?: Position): LeaguePatch {
  const program = programOf(state, programId);
  const byId = new Map<string, CollegePlayer>();
  for (const p of state.players) if (p.teamId === programId) byId.set(p.id, p);
  const hurt = (id: string) => { const p = byId.get(id); return p?.injury && p.injury.weeksLeft > 0 ? 1 : 0; };
  const depthChart = { ...program.depthChart };
  for (const position of only ? [only] : POSITIONS) {
    depthChart[position] = [...(program.depthChart[position] ?? [])].sort((a, b) =>
      hurt(a) - hurt(b) || (byId.get(b)?.ratings.overall ?? 0) - (byId.get(a)?.ratings.overall ?? 0) || a.localeCompare(b));
  }
  return { programs: [{ ...program, depthChart }] };
}
