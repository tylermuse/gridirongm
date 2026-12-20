/**
 * Big Moments: remembering which moments a save has already shown.
 *
 * Ids are stable strings an app builds from what happened
 * (`clinch-playoff-2027`), kept on the save so a reload never replays a card.
 * The list is capped; the oldest ids fall off first. Pure.
 */

import type { Identified } from './queue';

export const SEEN_MOMENTS_CAP = 200;

/** The moments whose id is not in `seen`. A save without the list has seen nothing. */
export function unseenMoments<M extends Identified>(moments: M[], seen: readonly string[] | null | undefined): M[] {
  if (!seen?.length) return moments;
  const set = new Set(seen);
  return moments.filter(m => !set.has(m.id));
}

/**
 * `seen` with `ids` added, newest last, trimmed to the newest `cap`. Returns
 * the same array when there is nothing new, so a caller can tell nothing changed.
 */
export function addSeenMoments(
  seen: readonly string[] | null | undefined,
  ids: readonly string[],
  cap = SEEN_MOMENTS_CAP,
): readonly string[] {
  const base = seen ?? [];
  const have = new Set(base);
  const fresh = ids.filter(id => (have.has(id) ? false : (have.add(id), true)));
  if (!fresh.length) return base;
  const all = [...base, ...fresh];
  return all.length > cap ? all.slice(all.length - cap) : all;
}
