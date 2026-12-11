'use client';

/**
 * useLeagueOrHydrate.
 *
 * Sub-routes (/league, /team/[id], /player/[id]) call this hook to get the
 * active league. If the Zustand store is empty (e.g. the user hard-refreshed
 * or navigated directly to a URL), we auto-load the most recently saved
 * league from Dexie.
 *
 * Returns:
 *   { league, loading, error }
 *
 * The caller is responsible for rendering a loading state while
 * `loading === true && league === null`, and an error / redirect when
 * loading finishes but the league is still null (no saves at all).
 */

import { useEffect } from 'react';
import { useLeagueStore } from './leagueStore';

export function useLeagueOrHydrate() {
  const { league, loading, error, restoreTried, continueLatest } = useLeagueStore();

  useEffect(() => {
    if (league !== null) return;
    if (loading) return;
    // One restore attempt is enough. With no save in this browser the attempt
    // ends with league still null; asking again on every mount looped forever
    // with AppShell, which swaps the page for its loading screen while a
    // restore runs and so remounted the page (and this effect) each time.
    // A signed-out visitor opening /league saw "Loading your league…" for good.
    if (restoreTried) return;
    // Try to load the most recent save. If there are none, the store leaves
    // both `league` and `error` null; pages handle "no league" via the
    // `!league && !loading` shape rather than via an error message (EPIC-A —
    // no-saves is a normal first-run state, not a failure).
    void continueLatest();
  }, [league, loading, restoreTried, continueLatest]);

  return { league, loading, error };
}
