/**
 * Headshots for generated (fictional) players.
 *
 * Real players carry `sportData.photoUrl` (BBGM `imgURL`). Everyone else used
 * to get the initials badge; now they get one of 720 photoreal studio
 * headshots of fictional players (public/players/heads), picked by position
 * group so a center looks like a center. The pick is a stable hash of the
 * player id, so a player keeps his face across sessions and seasons. Same
 * approach as BS Football's pool (packages/sport-football/src/sim3d/portraits).
 */
import pool from './portraitPool.json';
import skins from './portraitSkin.json';

type Group = 'g' | 'f' | 'c';

const POOL = pool as { file: string; pos: Group }[];
const SKIN = skins as Record<string, string>;

const GROUP: Record<string, Group> = { PG: 'g', SG: 'g', G: 'g', SF: 'f', PF: 'f', F: 'f', GF: 'f', C: 'c', FC: 'c' };

const byGroup = new Map<Group, string[]>();
for (const h of POOL) {
  const list = byGroup.get(h.pos) ?? [];
  list.push(h.file);
  byGroup.set(h.pos, list);
}

/** FNV-1a: small, stable string hash. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** File name of the headshot for a fictional player (null if the pool is empty). */
export function portraitFileFor(seed: string, position: string | undefined): string | null {
  const list = byGroup.get(GROUP[position?.toUpperCase() ?? ''] ?? 'f') ?? POOL.map(h => h.file);
  if (!list.length) return null;
  return list[hash(seed) % list.length];
}

/** The headshot URL for a fictional player (null if the pool is empty). */
export function portraitFor(seed: string, position: string | undefined): string | null {
  const file = portraitFileFor(seed, position);
  return file ? `/players/heads/${file}` : null;
}

type AvatarSportData = { photoUrl?: string; position?: string; draftProjection?: number };
interface AvatarPlayer {
  id?: string;
  /** Loosely typed so generic BasePlayer (sportData: unknown) fits too. */
  sportData?: unknown;
}
const sd = (p: AvatarPlayer): AvatarSportData => (p.sportData ?? {}) as AvatarSportData;

/** True when this player gets a pooled face: no headshot of his own, and not a
 *  real draft prospect (those carry a big-board rank and keep initials rather
 *  than a made-up face). */
function usesPool(p: AvatarPlayer | null | undefined): p is AvatarPlayer & { id: string } {
  return !!p?.id && !sd(p).photoUrl && sd(p).draftProjection == null;
}

/** What PlayerAvatar should show: the player's own photo, else his pooled
 *  fictional headshot, else undefined (initials). */
export function avatarPhoto(p: AvatarPlayer | null | undefined): string | undefined {
  if (!p) return undefined;
  const own = sd(p).photoUrl;
  if (own) return own;
  if (!usesPool(p)) return undefined;
  return portraitFor(p.id, sd(p).position) ?? undefined;
}

/** Skin tone of a fictional player's pooled headshot, for the 3D sim (null if
 *  he has his own photo or no pooled face). */
export function pooledSkin(p: AvatarPlayer | null | undefined): string | null {
  if (!usesPool(p)) return null;
  const file = portraitFileFor(p.id, sd(p).position);
  return (file && SKIN[file]) || null;
}
