'use client';

import { useEffect } from 'react';
import { flushToStorage } from '@/lib/engine/store';
import { FLUSH_SAVE_MESSAGE, WARM_SHELLS_MESSAGE } from '@/lib/offline/shellRoutes';

/** The page's half of offline play (the worker's half is src/app/sw.ts).
 *  Mounted in GameShell, so it only runs for people actually in the game.
 *
 *  - Asks the service worker to save a copy of every game screen, so the
 *    league keeps working with no connection. The worker skips whatever it
 *    already has, so asking on every page is cheap.
 *  - Answers the worker's "save now" request. Offline, changing screens is a
 *    full page load, and the worker holds that load until this page has
 *    written its pending autosave, so a quick tap can't drop the last change. */
export function useOfflineShells() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (!cancelled) reg.active?.postMessage({ type: WARM_SHELLS_MESSAGE });
      })
      .catch(() => {});

    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== FLUSH_SAVE_MESSAGE) return;
      const reply = event.ports[0];
      void flushToStorage()
        .catch(() => false)
        .then(() => reply?.postMessage('saved'));
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, []);
}
