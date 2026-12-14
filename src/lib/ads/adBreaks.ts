/**
 * Commercial breaks in the live 3D game, for free players only.
 *
 * Like a TV broadcast, the game stops at natural breaks (end of Q1, halftime, end of Q3, the two-minute warnings)
 * and shows one video ad, then resumes. Premium never sees them. If no ad comes back (no fill, ad blocker, network
 * error, slow load) the game resumes at once: an ad must never stall the game.
 *
 * Provider is chosen by NEXT_PUBLIC_AD_BREAKS:
 *   'off'      (default) no breaks at all
 *   'test'     a 15-second house placeholder, for QA without a network account
 *   'applixir' AppLixir video, zone NEXT_PUBLIC_APPLIXIR_ZONE_ID
 * `?adbreaks=test|applixir|off` on the game URL overrides it for one visit, so a break can be tried in production
 * before it is switched on for everyone.
 *
 * Video ads need a tap to start (browsers block video with sound that starts on its own), so the break opens on a
 * "We'll be right back" card and the ad starts when the player taps it.
 */

export type AdBreakProvider = 'off' | 'test' | 'applixir';
export type AdBreakSlot = 'q1_end' | 'halftime' | 'q3_end' | 'two_minute_q2' | 'two_minute_q4';
export type AdBreakOutcome = 'watched' | 'no_fill' | 'blocked' | 'error' | 'timeout';

const ENV_PROVIDER = (process.env.NEXT_PUBLIC_AD_BREAKS ?? 'off') as AdBreakProvider;
const APPLIXIR_ZONE_ID = Number(process.env.NEXT_PUBLIC_APPLIXIR_ZONE_ID ?? '') || null;

/** Hard ceiling on one break, start to resume, whatever the provider reports. */
export const AD_BREAK_MAX_MS = 45_000;
/** How long the ad has to start playing after the tap before the break gives up and resumes the game. */
const AD_LOAD_TIMEOUT_MS = 8_000;
/** Seconds the 'test' placeholder runs. */
export const TEST_AD_SECONDS = 15;

function isProvider(v: string | null): v is AdBreakProvider {
  return v === 'off' || v === 'test' || v === 'applixir';
}

/** The provider for this page view. Client only. */
export function adBreakProvider(): AdBreakProvider {
  if (typeof window === 'undefined') return 'off';
  const q = new URLSearchParams(window.location.search).get('adbreaks');
  if (isProvider(q)) return q;
  if (ENV_PROVIDER === 'applixir' && !APPLIXIR_ZONE_ID) return 'off';
  return isProvider(ENV_PROVIDER) ? ENV_PROVIDER : 'off';
}

/** Which break, if any, this just-revealed play-by-play event is. */
export function adBreakSlotFor(ev: { type: string; quarter?: number } | undefined): AdBreakSlot | null {
  if (!ev) return null;
  if (ev.type === 'halftime') return 'halftime';
  if (ev.type === 'quarter_end' && ev.quarter === 1) return 'q1_end';
  if (ev.type === 'quarter_end' && ev.quarter === 3) return 'q3_end';
  if (ev.type === 'two_minute_warning') return ev.quarter === 2 ? 'two_minute_q2' : ev.quarter === 4 ? 'two_minute_q4' : null;
  return null;
}

// ── AppLixir ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Built against AppLixir's web SDK 3 (applixir.sdk3.0m.js: invokeApplixirVideoUnit + adStatusCb). Check the snippet in
// the AppLixir dashboard when the zone is created; if it differs, only this section changes.

declare global {
  interface Window {
    invokeApplixirVideoUnit?: (opts: { zoneId: number; adStatusCb: (status: string) => void; [k: string]: unknown }) => void;
  }
}

let applixirLoad: Promise<boolean> | null = null;

/** Loads the AppLixir SDK once and adds the container it renders into. Safe to call early to warm it up. */
export function preloadApplixir(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (applixirLoad) return applixirLoad;
  applixirLoad = new Promise<boolean>(resolve => {
    if (!document.getElementById('applixir_vanishing_div')) {
      const div = document.createElement('div');
      div.id = 'applixir_vanishing_div';
      div.hidden = true;
      const frame = document.createElement('iframe');
      frame.id = 'applixir_parent';
      div.appendChild(frame);
      document.body.prepend(div);
    }
    const s = document.createElement('script');
    s.src = 'https://cdn.applixir.com/applixir.sdk3.0m.js';
    s.async = true;
    s.onload = () => resolve(typeof window.invokeApplixirVideoUnit === 'function');
    s.onerror = () => resolve(false); // blocked or offline: breaks resume straight away
    document.body.appendChild(s);
  });
  return applixirLoad;
}

function playApplixir(onStarted: () => void): Promise<AdBreakOutcome> {
  return new Promise(resolve => {
    let done = false;
    let started = false;
    const finish = (o: AdBreakOutcome) => { if (!done) { done = true; clearTimeout(loadTimer); resolve(o); } };
    const loadTimer = setTimeout(() => { if (!started) finish('timeout'); }, AD_LOAD_TIMEOUT_MS);
    preloadApplixir().then(ok => {
      if (!ok || !window.invokeApplixirVideoUnit || !APPLIXIR_ZONE_ID) return finish(ok ? 'error' : 'blocked');
      try {
        window.invokeApplixirVideoUnit({
          zoneId: APPLIXIR_ZONE_ID,
          adStatusCb: (status: string) => {
            switch (status) {
              case 'ad-started': started = true; onStarted(); break;
              case 'ad-watched': case 'ad-rewarded': finish('watched'); break;
              case 'ads-unavailable': case 'ad-maximum': finish('no_fill'); break;
              case 'ad-blocker': finish('blocked'); break;
              case 'ad-interrupted': case 'sys-closing': finish(started ? 'watched' : 'no_fill'); break;
              case 'network-error': case 'cors-error': case 'no-zoneid': case 'ad-violation': case 'ad-rejected': finish('error'); break;
              default: break; // ad-initready etc.
            }
          },
        });
      } catch {
        finish('error');
      }
    });
  });
}

/**
 * Plays one ad. Must be called from a tap handler. Resolves when the game should resume; never rejects.
 * `onStarted` fires when video is actually playing (used to hide the break card).
 */
export function playAdBreak(provider: AdBreakProvider, onStarted: () => void): Promise<AdBreakOutcome> {
  const capped = <T,>(p: Promise<T>, fallback: T) =>
    Promise.race([p, new Promise<T>(r => setTimeout(() => r(fallback), AD_BREAK_MAX_MS))]);
  if (provider === 'applixir') return capped(playApplixir(onStarted), 'timeout' as AdBreakOutcome);
  if (provider === 'test') {
    onStarted();
    return new Promise(r => setTimeout(() => r('watched'), TEST_AD_SECONDS * 1000));
  }
  return Promise.resolve('no_fill');
}
