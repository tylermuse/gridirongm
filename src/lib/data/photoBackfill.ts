/**
 * Player photos for real-roster leagues.
 *
 * PlayerAvatar gives a player with no `photoUrl` a generated face, which is
 * right for fictional players and wrong for a real one: Brock Lampe showed up
 * with a stranger's headshot because his `imgURL` was empty in the roster file.
 *
 * Two fixes live here:
 *  - `flagRealPlayersWithoutPhoto` marks imported players who have no photo in
 *    a real-roster league, so the avatar shows initials for them instead.
 *  - `applyPhotoBackfill` patches saves made before a headshot was added, from
 *    the small pid -> photo index built next to the bundled 2026 roster
 *    (scripts/build_photo_index.py). `photoUrl` is stamped once at import, so
 *    without this an existing league never picks up a roster-file photo fix.
 */
import type { Player } from '@/types';

/** Bump when the photo index gains fixes old saves should pick up. */
export const PHOTO_BACKFILL_VERSION = 1;

const PHOTO_INDEX_URL = '/rosters/nfl-2026-photos.json';

/** pid -> [full name, headshot URL], for every player in the bundled 2026
 *  roster who has a photo. */
export interface PhotoIndex {
  players: Record<string, [string, string]>;
}

type PhotoPlayer = Pick<Player, 'id' | 'firstName' | 'lastName' | 'photoUrl' | 'realNoPhoto'>;

/** Imported players keep their roster-file pid; generated ones get a UUID. */
function importedPid(id: string): string | null {
  const m = /^player-(\d+)$/.exec(id);
  return m ? m[1] : null;
}

/**
 * True when the league came from a real roster: most of its imported players
 * carry a photo. Era rosters (photos cleared on purpose) and fictional uploads
 * fail this, so their players keep generated faces.
 */
export function isRealRosterLeague(players: readonly PhotoPlayer[]): boolean {
  let imported = 0;
  let withPhoto = 0;
  for (const p of players) {
    if (!importedPid(p.id)) continue;
    imported++;
    if (p.photoUrl) withPhoto++;
  }
  return imported > 0 && withPhoto / imported >= 0.5;
}

/**
 * Mark imported players who have no photo in a real-roster league. Mutates the
 * players in place (they are freshly built at import); returns how many it
 * marked.
 */
export function flagRealPlayersWithoutPhoto(players: PhotoPlayer[]): number {
  if (!isRealRosterLeague(players)) return 0;
  let flagged = 0;
  for (const p of players) {
    if (p.photoUrl || p.realNoPhoto || !importedPid(p.id)) continue;
    p.realNoPhoto = true;
    flagged++;
  }
  return flagged;
}

/** True when a real-roster league still has an imported player with neither a
 *  photo nor the no-photo mark, i.e. a save from before this fix. */
export function needsPhotoBackfill(players: readonly PhotoPlayer[]): boolean {
  return isRealRosterLeague(players)
    && players.some(p => !p.photoUrl && !p.realNoPhoto && importedPid(p.id) !== null);
}

/**
 * Give photo-less imported players their headshot from the index (matched on
 * pid and name, so a custom file that reuses a pid is left alone), and mark the
 * rest so they show initials. Returns the same array when nothing changed.
 */
export function applyPhotoBackfill<T extends PhotoPlayer>(
  players: T[],
  index: PhotoIndex,
): { players: T[]; filled: number; flagged: number } {
  if (!isRealRosterLeague(players)) return { players, filled: 0, flagged: 0 };
  let filled = 0;
  let flagged = 0;
  const next = players.map(p => {
    const pid = importedPid(p.id);
    if (p.photoUrl || !pid) return p;
    const entry = index.players[pid];
    if (entry && entry[0] === `${p.firstName} ${p.lastName}` && entry[1]) {
      filled++;
      return { ...p, photoUrl: entry[1], realNoPhoto: undefined };
    }
    if (p.realNoPhoto) return p;
    flagged++;
    return { ...p, realNoPhoto: true };
  });
  return filled || flagged ? { players: next, filled, flagged } : { players, filled, flagged };
}

/** Fetch the photo index. Null on any failure (offline, file missing); the
 *  caller leaves the save unstamped so the next load tries again. */
export async function loadPhotoIndex(): Promise<PhotoIndex | null> {
  try {
    const res = await fetch(PHOTO_INDEX_URL);
    if (!res.ok) return null;
    const json = (await res.json()) as PhotoIndex;
    return json && typeof json.players === 'object' && json.players !== null ? json : null;
  } catch {
    return null;
  }
}
