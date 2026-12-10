import type { Player, Position } from '@/types';
import { playerAvailable } from './simulate';

export interface QbOutNotice {
  /** The depth chart's QB1, who will not play. */
  out: Player;
  /** The quarterback who starts instead, when the team has a healthy one. */
  starter: Player | null;
}

/**
 * When the depth chart's #1 quarterback is injured, the live game quietly
 * starts the next healthy one. Returns who is out and who starts so the game
 * page can say so; null when the listed starter plays.
 *
 * `players` is one team's game roster.
 */
export function qbOutNotice(
  players: Player[],
  depthChart?: Partial<Record<Position, string[]>> | null,
): QbOutNotice | null {
  const qbs = players.filter(p => p.position === 'QB' && !p.retired);
  if (qbs.length === 0) return null;
  const byId = new Map(qbs.map(p => [p.id, p]));
  const listed = (depthChart?.QB ?? []).map(id => byId.get(id)).filter((p): p is Player => !!p);
  const listedIds = new Set(listed.map(p => p.id));
  // Same order the engine reads: the chart first, then anyone it leaves out.
  const ordered = [...listed, ...qbs.filter(p => !listedIds.has(p.id))];
  // Without a chart the starter is simply the best quarterback on the roster.
  const qb1 = listed[0] ?? [...qbs].sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
  if (playerAvailable(qb1)) return null;
  return { out: qb1, starter: ordered.find(playerAvailable) ?? null };
}
