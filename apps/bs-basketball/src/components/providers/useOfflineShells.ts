'use client';

import { useEffect } from 'react';
import { savesSettled } from '@/lib/persistence/db';
import { FLUSH_SAVE_MESSAGE, WARM_SHELLS_MESSAGE } from '@/lib/offline/shellRoutes';

/** The page's half of offline play (the worker's half is src/app/sw.ts).
 *
 *  - With a league loaded, asks the service worker to save a copy of every
 *    game screen so the league keeps working with no connection. The worker
 *    skips whatever it already has. Visitors without a league (marketing
 *    pages, the splash) download nothing.
 *  - Answers the worker's "save now" request. Offline, changing screens is a
 *    full page load, and the worker holds that load until any save this page
 *    has started is on disk. */
export function useOfflineShells(hasLeague: boolean) {
  useEffect(() => {
    if (!hasLeague) return;
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (!cancelled) reg.active?.postMessage({ type: WARM_SHELLS_MESSAGE });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [hasLeague]);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== FLUSH_SAVE_MESSAGE) return;
      const reply = event.ports[0];
      void savesSettled().then(() => reply?.postMessage('saved'));
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);
}
