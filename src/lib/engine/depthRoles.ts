/**
 * Who starts, for the roster tables. "First in the depth list" is only right
 * for positions with one starter; WR has two, OL five. The formation decides,
 * so these labels come from the same lineup.ts slots the Depth Chart tab and
 * the game engines use.
 */
import { OFFENSE_SLOTS, defenseSlots, fillSlots, lineupSubPosition, type BaseFormation } from './lineup';
import type { Player, Position } from '@/types';

export const DEPTH_LABELS = ['Starter', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export interface DepthRole {
  starter: boolean;
  /** Lineup spot a starter fills (LT, WR2, FS); null for backups. */
  slot: string | null;
  /** "Starter", or the backup's place behind the starters: "2nd", "3rd", … */
  label: string;
  /** 0 for a starter, 1 for the first man behind the starters, and so on. */
  rank: number;
}

/** Players at a position in saved depth order, then anyone the chart is missing. */
export function depthOrder<P extends { id: string; position: Position }>(
  chart: Partial<Record<Position, string[]>> | undefined,
  roster: readonly P[],
  pos: Position,
): P[] {
  const mine = roster.filter(p => p.position === pos);
  const byId = new Map(mine.map(p => [p.id, p]));
  const saved = (chart?.[pos] ?? []).map(id => byId.get(id)).filter((p): p is P => !!p);
  const seen = new Set(saved.map(p => p.id));
  return [...saved, ...mine.filter(p => !seen.has(p.id))];
}

/**
 * Role of every player. `group(pos)` is the position in depth order. Backups
 * are counted within their Depth Chart row, which OL / DL / LB / S split by
 * sub-position (the first backup tackle is "2nd", whatever the guards do).
 */
export function depthRoles(
  group: (pos: Position) => Player[],
  formation: BaseFormation | undefined,
): Map<string, DepthRole> {
  const roles = new Map<string, DepthRole>();
  const slots = [...OFFENSE_SLOTS, ...defenseSlots(formation ?? '4-3')];
  for (const pos of [...new Set(slots.map(s => s.pos)), 'K', 'P'] as Position[]) {
    const players = group(pos);
    const posSlots = slots.filter(s => s.pos === pos);
    if (posSlots.length > 0) {
      fillSlots(players, posSlots).forEach((p, i) => {
        if (p) roles.set(p.id, { starter: true, slot: posSlots[i].label, label: DEPTH_LABELS[0], rank: 0 });
      });
    } else if (players[0]) {
      roles.set(players[0].id, { starter: true, slot: pos, label: DEPTH_LABELS[0], rank: 0 }); // K and P have no formation slot
    }
    const split = posSlots.some(s => s.subPos);
    const behind = new Map<string, number>();
    for (const p of players) {
      if (roles.has(p.id)) continue;
      const row = split ? lineupSubPosition(p) : pos;
      const n = (behind.get(row) ?? 0) + 1;
      behind.set(row, n);
      roles.set(p.id, { starter: false, slot: null, label: DEPTH_LABELS[n] ?? `${n + 1}th`, rank: n });
    }
  }
  return roles;
}
