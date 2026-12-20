/**
 * Big Moments for BS Hoops: the cards waiting to be shown.
 *
 * The league store hands over what a sim produced (already limited, see
 * ./celebrate.ts) and the overlay in components/moments/MomentQueue.tsx plays
 * it. The bookkeeping (no repeats, one run at a time, step through) is the
 * shared code in @bs/core/moments that BS Football's queue also uses.
 *
 * The queue lives outside React so a sim started from any page feeds the one
 * overlay mounted in the shell.
 *
 * Watching a game live: the sim finishes before the viewer opens, and a card
 * over the pregame screen would give the result away. A watch action marks
 * the queue as waiting for the viewer, the viewer reports itself open and
 * closed, and the overlay holds everything until it has closed.
 */

import { create } from 'zustand';
import { advanceRun, mergeById, startRun, type QueueState } from '@bs/core/moments';
import type { HoopsMoment } from './types';

/** How long a watch action waits for the live viewer to open before giving up on it. */
const AWAIT_LIVE_MS = 3000;

interface MomentQueueStore extends QueueState<HoopsMoment, HoopsMoment> {
  /** Until this time (ms since epoch) a live viewer is expected to open. 0 = not waiting. */
  awaitingLiveUntil: number;
  /** Live viewers open right now. */
  liveOpen: number;
  push: (moments: HoopsMoment[]) => void;
  /** A watch action just finished: hold the cards until its viewer has opened and closed. */
  expectLive: () => void;
  liveOpened: () => void;
  liveClosed: () => void;
  /** Turn everything pending into a run. No-op while a run is showing. */
  startRun: () => void;
  /** Next card, or end the run after the last one. */
  advance: () => void;
  /** End the run and drop anything still pending. */
  skipAll: () => void;
}

export const useMomentQueue = create<MomentQueueStore>((set, get) => ({
  pending: [],
  run: null,
  awaitingLiveUntil: 0,
  liveOpen: 0,
  push: (moments) => {
    // A double-clicked sim runs the same day twice from one snapshot; its
    // second push must not queue the card that is already on screen.
    const showing = new Set(get().run?.cards.map(c => c.id));
    const pending = mergeById(get().pending, moments.filter(m => !showing.has(m.id)));
    if (pending !== get().pending) set({ pending });
  },
  expectLive: () => set({ awaitingLiveUntil: Date.now() + AWAIT_LIVE_MS }),
  liveOpened: () => set({ liveOpen: get().liveOpen + 1, awaitingLiveUntil: 0 }),
  liveClosed: () => set({ liveOpen: Math.max(0, get().liveOpen - 1) }),
  startRun: () => {
    const started = startRun(get(), pending => pending);
    if (started) set(started);
  },
  advance: () => {
    const { run } = get();
    if (run) set({ run: advanceRun(run) });
  },
  skipAll: () => set({ run: null, pending: [] }),
}));
