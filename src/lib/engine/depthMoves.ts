/**
 * "Start him at LG" and "move him up" for the roster page.
 *
 * The saved depth chart is one flat list per position and lineup.ts works out
 * who starts from it. These helpers go the other way: given who should start,
 * they return the list that makes it so, or null when no order can (a tackle
 * never starts at guard while the team has two guards). Every answer is checked
 * against fillSlots, the function the game engines line up with, so a spot this
 * page says he holds is a spot he plays.
 */
import { OFFENSE_SLOTS, defenseSlots, fillSlots, lineupSubPosition, type BaseFormation, type LineupSlot } from './lineup';
import { depthOrder } from './depthRoles';
import type { Player, Position } from '@/types';

type DepthPlayer = Pick<Player, 'id' | 'position' | 'subPosition' | 'ratings' | 'olSlot'>;

const SPECIAL_SLOTS: LineupSlot[] = [
  { label: 'K', pos: 'K', idx: 0 },
  { label: 'P', pos: 'P', idx: 0 },
];
const OL_ORDER = ['LT', 'LG', 'C', 'RG', 'RT'] as const;

/** Every lineup spot of a formation, kicker and punter included (23). */
export function lineupSpots(formation: BaseFormation | undefined): LineupSlot[] {
  return [...OFFENSE_SLOTS, ...defenseSlots(formation ?? '4-3'), ...SPECIAL_SLOTS];
}

/** One position in depth order. With nothing saved: the line by its slots, everyone else by rating. */
export function depthGroup<P extends DepthPlayer>(
  chart: Partial<Record<Position, string[]>> | undefined,
  roster: readonly P[],
  pos: Position,
): P[] {
  if ((chart?.[pos] ?? []).length > 0) return depthOrder(chart, roster, pos);
  const mine = roster.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall);
  if (pos !== 'OL') return mine;
  const line = OL_ORDER.map(slot => mine.find(p => p.olSlot === slot)).filter((p): p is P => !!p);
  return [...line, ...mine.filter(p => !line.includes(p))];
}

/** Players are split into depth rows by sub-position only where the formation is (OL, DL, LB, S). */
function rowOf(p: DepthPlayer): string {
  return ['OL', 'DL', 'LB', 'S'].includes(p.position) ? lineupSubPosition(p) : p.position;
}

/**
 * The depth order that starts `playerId` at `spot`. A current starter trades
 * places with the man he replaces; a backup takes the spot and the man he
 * replaces becomes the first backup. Nobody else's spot changes.
 */
export function orderToStart<P extends DepthPlayer>(
  group: readonly P[],
  slots: readonly LineupSlot[],
  playerId: string,
  spot: string,
): string[] | null {
  const posSlots = [...slots];
  const at = posSlots.findIndex(s => s.label === spot);
  const player = group.find(p => p.id === playerId);
  if (at < 0 || !player) return null;
  const starters = (order: readonly P[]) => fillSlots([...order], posSlots).map(p => p?.id);
  const before = starters(group);
  const current = before[at];
  const ids = group.map(p => p.id);
  if (current === playerId) return ids;
  if (current === undefined) return null; // fillSlots leaves a spot empty only when nobody is left

  const from = before.indexOf(playerId);
  const next = [...ids];
  if (from >= 0) {
    next[ids.indexOf(current)] = playerId;
    next[ids.indexOf(playerId)] = current;
  } else {
    next.splice(next.indexOf(playerId), 1);
    next[next.indexOf(current)] = playerId;
    const old = group.find(p => p.id === current)!;
    const backup = next.findIndex(id => {
      const p = group.find(x => x.id === id)!;
      return id !== playerId && !before.includes(id) && rowOf(p) === rowOf(old);
    });
    next.splice(backup < 0 ? next.length : backup, 0, current);
  }

  const want = [...before];
  want[at] = playerId;
  if (from >= 0) want[from] = current;
  const got = starters(next.map(id => group.find(p => p.id === id)!));
  return want.every((id, i) => id === got[i]) ? next : null;
}

/** The backups in a player's depth row, in order. Empty when he starts. */
export function backupRow<P extends DepthPlayer>(group: readonly P[], slots: readonly LineupSlot[], playerId: string): P[] {
  const starting = new Set(fillSlots([...group], [...slots]).map(p => p?.id));
  const me = group.find(p => p.id === playerId);
  if (!me || starting.has(playerId)) return [];
  return group.filter(p => !starting.has(p.id) && rowOf(p) === rowOf(me));
}

/** The depth order with a backup moved one place up (-1) or down (1) among the backups in his row. */
export function orderToMoveBackup<P extends DepthPlayer>(
  group: readonly P[],
  slots: readonly LineupSlot[],
  playerId: string,
  dir: -1 | 1,
): string[] | null {
  const row = backupRow(group, slots, playerId);
  const i = row.findIndex(p => p.id === playerId);
  const other = i < 0 ? undefined : row[i + dir];
  if (!other) return null;
  return group.map(p => (p.id === playerId ? other.id : p.id === other.id ? playerId : p.id));
}

/** Short label for every player: the spot a starter holds, else his place in his row (WR3, OT4, QB2). */
export function spotLabels<P extends DepthPlayer>(group: readonly P[], slots: readonly LineupSlot[]): Map<string, string> {
  const out = new Map<string, string>();
  const count = new Map<string, number>();
  fillSlots([...group], [...slots]).forEach((p, i) => {
    if (!p) return;
    out.set(p.id, slots[i].label);
    count.set(rowOf(p), (count.get(rowOf(p)) ?? 0) + 1);
  });
  for (const p of group) {
    if (out.has(p.id)) continue;
    const n = (count.get(rowOf(p)) ?? 0) + 1;
    count.set(rowOf(p), n);
    out.set(p.id, `${rowOf(p)}${n}`);
  }
  return out;
}
