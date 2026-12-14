/**
 * Big Moments: the queue between detection and the overlay.
 *
 * A watcher on the game store runs `detectMoments` on every change that could
 * hold a new result, so every way of simming (a week, to the deadline, the
 * season one week at a time, a playoff round) feeds the same queue without
 * each action having to remember to. Moments collect in `pending`; the overlay
 * starts a run once the sim has gone quiet, which is what makes a multi-week
 * sim one run with one cap instead of a run per week.
 *
 * The queue lives outside React because every page mounts its own GameShell:
 * a sim that ends in a redirect (to the playoffs page) would otherwise drop
 * the cards with the old page.
 */

import { create } from 'zustand';
import { DEFAULT_LEAGUE_SETTINGS } from '@/types';
import { capMoments, detectMoments, MAX_MOMENT_CARDS, type Moment, type MomentState } from './moments';

export type CelebrationsSetting = 'on' | 'big' | 'off';

/** One card on screen: a moment, or the "Also this week" fold of the rest. */
export type MomentCard = { type: 'moment'; moment: Moment } | { type: 'also'; moments: Moment[] };

interface MomentQueueState {
  /** Detected, not yet shown. */
  pending: Moment[];
  /** The run on screen. */
  run: { cards: MomentCard[]; index: number } | null;
  push: (moments: Moment[]) => void;
  /** Turn everything pending into a run. No-op while a run is showing. */
  startRun: () => void;
  /** Next card, or end the run after the last one. */
  advance: () => void;
  /** End the run and drop anything still pending. */
  skipAll: () => void;
  /** Show the champion screen again (from the playoffs page). */
  replayChampion: (season: number) => void;
}

export const useMomentQueue = create<MomentQueueState>((set, get) => ({
  pending: [],
  run: null,
  push: (moments) => {
    if (!moments.length) return;
    const seen = new Set(get().pending.map(m => m.id));
    const fresh = moments.filter(m => (seen.has(m.id) ? false : (seen.add(m.id), true)));
    if (fresh.length) set({ pending: [...get().pending, ...fresh] });
  },
  startRun: () => {
    const { pending, run } = get();
    if (run || !pending.length) return;
    set({ pending: [], run: { cards: buildCards(pending), index: 0 } });
  },
  advance: () => {
    const { run } = get();
    if (!run) return;
    set({ run: run.index + 1 < run.cards.length ? { ...run, index: run.index + 1 } : null });
  },
  skipAll: () => set({ run: null, pending: [] }),
  replayChampion: (season) => {
    if (get().run) return;
    const moment: Moment = {
      id: `champion:replay:${season}:${Date.now()}`, kind: 'champion', size: 'huge', tone: 'win',
      season, week: 104, headline: `${season} CHAMPIONS`, detail: '', also: [], replay: true,
    };
    set({ run: { cards: [{ type: 'moment', moment }], index: 0 } });
  },
}));

const SIZE_RANK = { huge: 3, big: 2, medium: 1, small: 0 } as const;
const CLINCH_RANK = { playoff: 1, division: 2, topSeed: 3 } as const;

/** Biggest first, then in the order they happened, capped at 3 cards. */
export function buildCards(moments: Moment[], max = MAX_MOMENT_CARDS): MomentCard[] {
  // A long sim can clinch a spot, then the division, then the 1 seed. Only the
  // last one is news by the time the cards play.
  const clinches = moments.filter(m => m.kind === 'clinch');
  const topClinch = clinches.reduce<Moment | null>(
    (best, m) => (!best || CLINCH_RANK[m.clinchLevel ?? 'playoff'] > CLINCH_RANK[best.clinchLevel ?? 'playoff'] ? m : best),
    null,
  );
  const kept = moments.filter(m => m.kind !== 'clinch' || m === topClinch);
  const sorted = [...kept].sort((a, b) => SIZE_RANK[b.size] - SIZE_RANK[a.size] || a.week - b.week);
  const { cards, also } = capMoments(sorted, max);
  const out: MomentCard[] = cards.map(moment => ({ type: 'moment', moment }));
  if (also.length) out.push({ type: 'also', moments: also });
  return out;
}

/** What the Celebrations setting lets through. */
export function filterBySetting(moments: Moment[], setting: CelebrationsSetting): Moment[] {
  if (setting === 'off') return [];
  if (setting === 'big') return moments.filter(m => m.size === 'big' || m.size === 'huge');
  return moments;
}

/**
 * The game the player is watching right now, from the URL. Its result gets its
 * celebration on the game page, so the queue stays out of the way.
 */
export function watchedGameId(pathname: string): string | null {
  const m = /^\/game\/([^/?#]+)/.exec(pathname);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

type WatchedState = MomentState & {
  leagueSettings?: { celebrations?: CelebrationsSetting } | null;
};

/** Moments from one store change, after the setting and the watched game. */
export function momentsForChange(prev: WatchedState, next: WatchedState, pathname: string): Moment[] {
  // Same results as before: nothing was simmed.
  if (prev.schedule === next.schedule && prev.champions === next.champions && prev.playoffSeeds === next.playoffSeeds) return [];
  // A league being created or loaded is not a sim.
  if (!prev.userTeamId || !prev.schedule.length) return [];
  const setting = next.leagueSettings?.celebrations ?? DEFAULT_LEAGUE_SETTINGS.celebrations ?? 'on';
  if (setting === 'off') return [];
  const watched = watchedGameId(pathname);
  // A watched game has its own ending on the game page, except a title: the
  // champion screen plays either way, once the player leaves the game.
  return filterBySetting(detectMoments(prev, next), setting)
    .filter(m => !watched || m.gameId !== watched || m.kind === 'champion')
    .map(m => (watched && m.gameId === watched ? { ...m, watched: true } : m));
}

let installed = false;

/**
 * Start feeding the queue from the game store. Safe to call on every mount.
 * Takes the store as an argument so this module doesn't import it (the store
 * is 12k lines; tests of the queue shouldn't need it).
 */
export function installMomentWatcher(
  store: { subscribe: (cb: (next: WatchedState, prev: WatchedState) => void) => () => void },
  whenLoaded: () => Promise<unknown>,
): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  void whenLoaded().then(() => {
    store.subscribe((next, prev) => {
      try {
        useMomentQueue.getState().push(momentsForChange(prev, next, window.location.pathname));
      } catch {
        // A celebration must never break a sim.
      }
    });
  });
}

/* ─── Trade grade reveal ─── */

interface TradeRevealState {
  reveal: (import('./tradeGrade').TradeGradeReveal & { id: number }) | null;
  show: (reveal: import('./tradeGrade').TradeGradeReveal) => void;
  clear: () => void;
}

/** The grade reveal that plays after the user makes a trade. One at a time; a new trade replaces it. */
export const useTradeReveal = create<TradeRevealState>((set) => ({
  reveal: null,
  show: (reveal) => set({ reveal: { ...reveal, id: Date.now() } }),
  clear: () => set({ reveal: null }),
}));
