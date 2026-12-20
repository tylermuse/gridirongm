/**
 * Big Moments for BS Hoops: the one call the league store makes after a sim.
 *
 * `celebrateSim(before, after, scope)` runs once a sim batch has finished,
 * never inside it. It finds what the user's team just did, drops anything
 * this save has already shown, applies the per-sim limits, queues the cards,
 * and returns the league with those moments marked as seen. The store saves
 * that league, so the cards and the "seen" list land in the same write and a
 * reload never replays one.
 *
 * `seenMoments` is an optional top-level field on the saved league. Saves made
 * before it existed load as they are and have simply seen nothing. Every
 * moment found is marked, shown or not, so one the limits dropped does not
 * come back later.
 *
 * With the flag off this returns `after` untouched. It also never throws: a
 * celebration must not be able to break a sim.
 */

import type { BaseLeagueState } from '@bs/core/adapter';
import { addSeenMoments, unseenMoments } from '@bs/core/moments';
import type { BasketballRatings, BasketballStats } from '@bs/sport-basketball';
import { detectMoments } from './detect';
import { momentsEnabled } from './flag';
import { limitMoments } from './limit';
import { useMomentQueue } from './queue';
import type { HoopsMoment, SimScope } from './types';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

/** The league as saved, with the optional list of moment ids it has shown. */
type WithSeen = { seenMoments?: string[] };

export function seenMoments(league: LeagueState): readonly string[] {
  const seen = (league as LeagueState & WithSeen).seenMoments;
  return Array.isArray(seen) ? seen : [];
}

/**
 * What one sim action should show, and the league that remembers it. Pure.
 * `league` is `after` itself when there is nothing new to remember.
 */
export function planCelebration<L extends LeagueState>(before: L, after: L, scope: SimScope): { league: L; cards: HoopsMoment[] } {
  const seen = seenMoments(after);
  const found = unseenMoments(detectMoments(before, after), seen);
  if (!found.length) return { league: after, cards: [] };
  const next = addSeenMoments(seen, found.map(m => m.id));
  return { league: { ...after, seenMoments: [...next] }, cards: limitMoments(found, scope) };
}

/**
 * Queue the cards for a finished sim and return the league to save.
 * `live` marks a "Watch Live" action: the cards wait until the viewer closes.
 */
export function celebrateSim<L extends LeagueState>(before: L, after: L, scope: SimScope, opts: { live?: boolean } = {}): L {
  if (!momentsEnabled()) return after;
  try {
    const { league, cards } = planCelebration(before, after, scope);
    const queue = useMomentQueue.getState();
    if (opts.live) queue.expectLive();
    queue.push(cards);
    return league;
  } catch (err) {
    console.error('[bs-hoops] celebrateSim failed:', err);
    return after;
  }
}
