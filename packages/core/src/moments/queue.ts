/**
 * Big Moments: the sport-agnostic part of the queue.
 *
 * Each app detects its own moments and draws its own cards. What they share
 * is the bookkeeping between the two: collect moments without repeats, turn
 * what has collected into one run of cards, step through the run, and fold
 * the overflow into one card. All of it is pure and generic over the moment
 * and card payloads, so this file imports nothing from an app.
 *
 * Moved from BS Football's `src/lib/engine/momentQueue.ts` and
 * `src/lib/engine/moments.ts`, which now call these.
 */

export interface Identified {
  id: string;
}

/** The cards on screen and which one is showing. */
export interface QueueRun<C> {
  cards: C[];
  index: number;
}

export interface QueueState<M, C> {
  /** Detected, not yet shown. */
  pending: M[];
  /** The run on screen. */
  run: QueueRun<C> | null;
}

/**
 * `pending` plus whatever in `incoming` is not already there (by id, first one
 * wins). Returns `pending` itself when nothing was added, so a caller can skip
 * the state update.
 */
export function mergeById<M extends Identified>(pending: M[], incoming: readonly M[]): M[] {
  if (!incoming.length) return pending;
  const seen = new Set(pending.map(m => m.id));
  const fresh = incoming.filter(m => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  return fresh.length ? [...pending, ...fresh] : pending;
}

/**
 * Turn everything pending into a run. Null while a run is showing or when
 * nothing is pending: the caller leaves its state alone.
 */
export function startRun<M, C>(state: QueueState<M, C>, buildCards: (pending: M[]) => C[]): QueueState<M, C> | null {
  if (state.run || !state.pending.length) return null;
  return { pending: [], run: { cards: buildCards(state.pending), index: 0 } };
}

/** The run on its next card, or null after the last one. */
export function advanceRun<C>(run: QueueRun<C>): QueueRun<C> | null {
  return run.index + 1 < run.cards.length ? { ...run, index: run.index + 1 } : null;
}

/**
 * At most `max` cards. When there are more moments than that, the first
 * `max - 1` keep their own card and the rest fold into one "also" card.
 * Expects the moments already in display order.
 */
export function capMoments<M>(moments: M[], max: number): { cards: M[]; also: M[] } {
  if (moments.length <= max) return { cards: moments, also: [] };
  return { cards: moments.slice(0, max - 1), also: moments.slice(max - 1) };
}
