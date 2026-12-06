/**
 * Browser-only GM call state that must not live in the save (spec §5.4):
 * whether the player has seen the one-time AI notice, and which teams hung up
 * on them this in-game week. Kept in localStorage; every read tolerates a
 * missing or corrupt value. The daily call caps are counted on the server.
 */

const NOTICE_KEY = 'bs.gmCall.noticeSeen';
const COOLOFF_KEY = 'bs.gmCall.cooloff';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The in-game week a hang-up belongs to. A new season or week clears it. */
export function gameWeekKey(season: number, phase: string, week: number): string {
  return phase === 'regular' || phase === 'playoffs' ? `${season}:${phase}:${week}` : `${season}:${phase}`;
}

export function hasSeenCallNotice(store: Store | null = storage()): boolean {
  return store?.getItem(NOTICE_KEY) === '1';
}

export function markCallNoticeSeen(store: Store | null = storage()): void {
  try { store?.setItem(NOTICE_KEY, '1'); } catch { /* private mode: show it again next time */ }
}

function readCooloffs(store: Store | null): Record<string, string> {
  try {
    const v = JSON.parse(store?.getItem(COOLOFF_KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** After a GM hangs up, that team takes no more calls for the rest of the in-game week (spec §5.2). */
export function markTeamHungUp(teamId: string, weekKey: string, store: Store | null = storage()): void {
  const all = readCooloffs(store);
  // Only this week's entries matter; drop the rest so the value stays small.
  const kept = Object.fromEntries(Object.entries(all).filter(([, w]) => w === weekKey));
  kept[teamId] = weekKey;
  try { store?.setItem(COOLOFF_KEY, JSON.stringify(kept)); } catch { /* best effort */ }
}

export function isTeamCoolingOff(teamId: string, weekKey: string, store: Store | null = storage()): boolean {
  return readCooloffs(store)[teamId] === weekKey;
}
