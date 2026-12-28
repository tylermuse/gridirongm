/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import type { RouteHandlerCallbackOptions } from 'serwist';
import { CacheFirst, CacheableResponsePlugin, ExpirationPlugin, NetworkOnly, Serwist } from 'serwist';
import {
  FLUSH_SAVE_MESSAGE,
  SHELL_CACHE_PREFIX,
  SHELL_FETCH_HEADER,
  WARM_SHELLS_MESSAGE,
  fillShellId,
  matchShell,
  shellPathsToWarm,
} from '@/lib/offline/shellRoutes';

/**
 * BS Hoops service worker (Serwist). Built by next.config.ts → public/sw.js in
 * production builds only.
 *
 * - Precache: Next's hashed static chunks + the app shell ("/") + "/offline" +
 *   the PWA icons (see additionalPrecacheEntries in next.config.ts).
 * - /rosters/*.json: cache-first. The bundled BBGM roster is ~7.6MB, too big
 *   for the precache, so it's cached on first use (new league / photo backfill)
 *   and then served from the SW cache — new leagues work offline afterwards.
 * - /api/(auth|stripe|analytics)/*: never cached (network-only, any method).
 * - /api/spotlight, /api/recap: these are POSTs, which the Cache API can't
 *   store, so they're network-only; offline they fail fast and the AI widgets
 *   fall back to their empty/error state (callers already catch).
 * - Everything else: Serwist's defaultCache (SWR for JS/CSS, network-first
 *   for pages/RSC/other GET APIs).
 * - Navigations with no network and no cached copy → precached /offline.
 * - Game screens: network first, then the saved shell (see "Offline play").
 */

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const NEVER_CACHE = /^\/api\/(auth|stripe|analytics)(\/|$)/;
// Every /api/spotlight* route (spotlight-audio, -chat, -show streams NDJSON) and recap:
// never cached or buffered (same prefix rule as BS Football's sw).
const AI_ROUTES = /^\/api\/(spotlight[\w-]*|recap)(\/|$)/;

// ---------------------------------------------------------------------------
// Offline play
//
// (Same design as BS Football's sw.ts.) The precache below already holds every
// JS/CSS chunk, but each screen also needs its own page from the server, so a
// league used to stop at the first screen that had not been opened recently.
// The worker keeps a copy of every in-game screen ("shell", see
// src/lib/offline/shellRoutes.ts)
// in a cache named after the build, and:
//  - page loads of a game screen try the network first, then fall back to the
//    shell when there is no connection or the server takes too long;
//  - the router's in-app requests (RSC) for game screens fail fast when the
//    network is gone, which makes Next do a normal page load, which the shell
//    then answers.
// Shells are downloaded when a page inside the game asks for them and again
// after an update, never for visitors who only read a marketing page.
// ---------------------------------------------------------------------------

/** next.config.ts stamps the /offline entry with the build revision. */
// The build replaces the manifest placeholder, which may appear only once.
const PRECACHE_MANIFEST = self.__SW_MANIFEST ?? [];

const BUILD_REV =
  PRECACHE_MANIFEST.map((e) => (typeof e === 'string' ? null : e))
    .find((e) => e?.url === '/offline')?.revision ?? 'dev';
const SHELL_CACHE = `${SHELL_CACHE_PREFIX}${BUILD_REV}`;

/** How long a page load waits for the server before the saved copy is used. */
const NAVIGATION_TIMEOUT_MS = 3000;
/** How long an in-app (RSC) request waits before giving up. */
const RSC_TIMEOUT_MS = 4000;
const WARM_CONCURRENCY = 4;

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

let warming: Promise<void> | null = null;

/** Download every shell this build does not have yet. Safe to call often. */
function warmShells(): Promise<void> {
  if (warming) return warming;
  warming = (async () => {
    const cache = await caches.open(SHELL_CACHE);
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const queue = shellPathsToWarm().filter((p) => !have.has(p));
    const worker = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        try {
          // No cookies: shells are identical for everyone, and a signed-out
          // request cannot pick up anything personal by accident.
          const res = await fetch(path, {
            credentials: 'omit',
            cache: 'no-store',
            headers: { [SHELL_FETCH_HEADER]: '1' },
          });
          const isHtml = (res.headers.get('content-type') ?? '').includes('text/html');
          if (res.ok && !res.redirected && isHtml) await cache.put(path, res);
        } catch {
          // Offline or flaky: the next warm-up request picks up what is missing.
        }
      }
    };
    await Promise.all(Array.from({ length: WARM_CONCURRENCY }, worker));
  })().finally(() => { warming = null; });
  return warming;
}

/** The saved copy of a game screen, with the real id put back for id pages. */
async function shellResponse(pathname: string): Promise<Response | undefined> {
  const match = matchShell(pathname);
  if (!match) return undefined;
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(match.cachePath);
  if (!cached) return undefined;
  if (!match.id) return cached;
  const html = fillShellId(await cached.text(), match.id);
  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function isGameScreen(url: URL, sameOrigin: boolean): boolean {
  return sameOrigin && matchShell(url.pathname) !== null;
}

/** After a request times out, skip the network for a short while. On a
 *  connection that accepts requests but never answers (plane wifi), this keeps
 *  each screen from waiting out the full timeout again. A real failure is
 *  instant, so it needs no such memory. Resets whenever the worker restarts. */
const SLOW_NETWORK_COOLDOWN_MS = 20000;
let skipNetworkUntil = 0;

/** Rejects quickly when the network is known to be stalled; otherwise passes
 *  the request through with a time limit and remembers a stall. */
async function fetchUnlessStalled(run: () => Promise<Response>, ms: number): Promise<Response> {
  if (Date.now() < skipNetworkUntil) throw new Error('network stalled');
  try {
    return await timeout(run(), ms);
  } catch (err) {
    if ((err as Error)?.message === 'timeout') skipNetworkUntil = Date.now() + SLOW_NETWORK_COOLDOWN_MS;
    throw err;
  }
}

/** Longest a page load waits for open pages to finish saving. */
const FLUSH_WAIT_MS = 1500;

/** Ask the game pages on screen to finish any save in progress, and wait for
 *  them to finish. Offline, every screen change is a full page load, and the
 *  page could otherwise unload while a save to IndexedDB is still in flight
 *  and lose it. The old page stays alive until this worker answers the
 *  navigation, which is what makes waiting here work. */
async function flushOpenPages(): Promise<void> {
  const pages = (await self.clients.matchAll({ type: 'window' })).filter(
    (client) => client.visibilityState === 'visible',
  );
  if (pages.length === 0) return;
  const acks = pages.map(
    (client) =>
      new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        client.postMessage({ type: FLUSH_SAVE_MESSAGE }, [channel.port2]);
      }),
  );
  await Promise.race([
    Promise.all(acks),
    new Promise<void>((resolve) => setTimeout(resolve, FLUSH_WAIT_MS)),
  ]);
}

/** Page load of a game screen: network first, saved copy when that fails. */
async function gameNavigation({ event, request, url }: RouteHandlerCallbackOptions): Promise<Response> {
  try {
    const res = await fetchUnlessStalled(async () => {
      const preloaded = await (event as FetchEvent).preloadResponse as Response | undefined;
      return preloaded ?? fetch(request);
    }, NAVIGATION_TIMEOUT_MS);
    if (res.status < 500) return res;
  } catch {
    // fall through to the saved copy
  }
  await flushOpenPages();
  return (
    (await shellResponse(url.pathname)) ??
    (await serwist.matchPrecache('/offline')) ??
    Response.error()
  );
}

/** In-app (RSC) request for a game screen: never cached, and never left
 *  hanging. A failure here makes the Next router fall back to a page load,
 *  which gameNavigation answers from the saved copy. */
async function gameRsc({ request }: RouteHandlerCallbackOptions): Promise<Response> {
  try {
    return await fetchUnlessStalled(() => fetch(request), RSC_TIMEOUT_MS);
  } catch {
    return Response.error();
  }
}

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === WARM_SHELLS_MESSAGE) {
    event.waitUntil(warmShells());
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const stale = (await caches.keys()).filter(
      (name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL_CACHE,
    );
    await Promise.all(stale.map((name) => caches.delete(name)));
    // An older set of shells means this device plays the game, so refresh
    // them now instead of waiting for the next page to ask.
    if (stale.length > 0) await warmShells();
  })());
});

const serwist = new Serwist({
  precacheEntries: PRECACHE_MANIFEST,
  // Vercel adds ?dpl=<deployment id> to every script and style URL in the
  // page (skew protection). The precache stores those files without it, so
  // without this the lookup misses and offline pages cannot load their JS.
  // The files are content-hashed, so the copy is the same either way.
  precacheOptions: { ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^dpl$/] },
  // Same update policy as BS Football: a new SW activates immediately. The
  // client (ServiceWorkerRegister) then does a full reload on the next route
  // change so the page never runs old JS against a new precache.
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    ...(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).flatMap((method) => [
      { matcher: ({ url, sameOrigin }: { url: URL; sameOrigin: boolean }) => sameOrigin && NEVER_CACHE.test(url.pathname), method, handler: new NetworkOnly() },
      { matcher: ({ url, sameOrigin }: { url: URL; sameOrigin: boolean }) => sameOrigin && AI_ROUTES.test(url.pathname), method, handler: new NetworkOnly() },
    ]),
    {
      matcher: ({ request, url, sameOrigin }) =>
        request.mode === 'navigate' && isGameScreen(url, sameOrigin),
      handler: gameNavigation,
    },
    {
      matcher: ({ request, url, sameOrigin }) =>
        request.headers.get('RSC') === '1' && isGameScreen(url, sameOrigin),
      handler: gameRsc,
    },
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && /^\/rosters\/.*\.json$/i.test(url.pathname),
      handler: new CacheFirst({
        cacheName: 'bsh-roster-files',
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({ maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 30 }),
        ],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: '/offline',
        matcher: ({ request }) => request.destination === 'document',
      },
    ],
  },
});

serwist.addEventListeners();
