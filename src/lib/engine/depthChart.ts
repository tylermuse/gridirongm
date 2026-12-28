/**
 * Depth chart edits that let a player line up away from his listed position.
 *
 * A team's chart is one list of ids per position. A player is in at most one
 * list: his own position's, or another's when the owner has moved him there
 * (see depthPositions / atDepthPositions in lineup.ts for how that is read).
 * Everything here returns a new chart and never touches the player, so his
 * listed position, contract and trade value cannot change with a depth move.
 */
import { POSITIONS, type Player, type Position } from '@/types';
import { ratingAtPosition } from '@bs/sport-football/players/positionFit';
import { depthPositions } from './lineup';

export type DepthChart = Record<Position, string[]>;

/** The chart without these ids, in every list. */
export function removeFromDepthChart(chart: DepthChart, ids: Iterable<string>): DepthChart {
  const gone = new Set(ids);
  const out = { ...chart };
  for (const pos of POSITIONS) out[pos] = (chart[pos] ?? []).filter(id => !gone.has(id));
  return out;
}

/**
 * Put a player at `position` on the chart. He leaves whatever list he was in
 * and joins the new one just ahead of the first player he out-rates there (at
 * that position), so he lands where his rating puts him without disturbing an
 * order the owner set by hand.
 */
export function placeAtDepthPosition(
  chart: DepthChart,
  player: Pick<Player, 'id' | 'position' | 'ratings'>,
  position: Position,
  players: readonly Pick<Player, 'id' | 'position' | 'ratings'>[],
): DepthChart {
  const out = removeFromDepthChart(chart, [player.id]);
  const byId = new Map(players.map(p => [p.id, p]));
  const mine = ratingAtPosition(player, position);
  const list = out[position] ?? [];
  let at = list.findIndex(id => {
    const other = byId.get(id);
    return !!other && ratingAtPosition(other, position) < mine;
  });
  if (at < 0) at = list.length;
  out[position] = [...list.slice(0, at), player.id, ...list.slice(at)];
  return out;
}

/**
 * After a chart is rebuilt from scratch (a trade re-sorts every list by
 * overall), put back the players the owner had lined up away from their listed
 * position, at the same spot in the same list where it still exists.
 */
export function carryDepthMoves(
  previous: DepthChart,
  rebuilt: DepthChart,
  teamPlayers: readonly Pick<Player, 'id' | 'position' | 'ratings'>[],
): DepthChart {
  const before = depthPositions(previous, teamPlayers);
  let out = rebuilt;
  for (const p of teamPlayers) {
    const pos = before.get(p.id);
    if (!pos || pos === p.position) continue;
    out = removeFromDepthChart(out, [p.id]);
    const list = out[pos] ?? [];
    const at = Math.min(Math.max(0, (previous[pos] ?? []).indexOf(p.id)), list.length);
    out = { ...out, [pos]: [...list.slice(0, at), p.id, ...list.slice(at)] };
  }
  return out;
}

/**
 * Who can be added at `position` on the depth chart: every active player not
 * already lined up there, best first by his rating AT that position (not his
 * listed overall), so out-of-position fits show up where they belong: the
 * safeties sit near the top of the list for a corner spot.
 */
export function depthCandidates<P extends Pick<Player, 'id' | 'position' | 'ratings'> & { onIR?: boolean }>(
  chart: Partial<DepthChart> | undefined,
  roster: readonly P[],
  position: Position,
): { player: P; playsAt: Position; rating: number }[] {
  const where = depthPositions(chart, roster);
  return roster
    .filter(p => !p.onIR && (where.get(p.id) ?? p.position) !== position)
    .map(p => ({ player: p, playsAt: where.get(p.id) ?? p.position, rating: ratingAtPosition(p, position) }))
    .sort((a, b) => b.rating - a.rating);
}
