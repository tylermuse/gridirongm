/**
 * The sport-agnostic moment queue in @bs/core/moments.
 *
 * It was moved out of BS Football's momentQueue.ts and moments.ts. The first
 * block keeps a copy of the code as it stood there and feeds both the same
 * inputs, so the move is provably a move. The second block drives Football's
 * own store, which now calls the shared code, through the same sequences.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  addSeenMoments, advanceRun, capMoments, mergeById, startRun, unseenMoments, SEEN_MOMENTS_CAP,
  type QueueState,
} from '../../packages/core/src/moments';
import type { Moment } from '@/lib/engine/moments';
import { capMoments as footballCap } from '@/lib/engine/moments';
import { buildCards, useMomentQueue, type MomentCard } from '@/lib/engine/momentQueue';

type M = { id: string; n: number };
type S = QueueState<M, M>;

/* ─── Football's queue as it was before the move ─── */

const legacy = {
  push(state: S, moments: M[]): S {
    if (!moments.length) return state;
    const seen = new Set(state.pending.map(m => m.id));
    const fresh = moments.filter(m => (seen.has(m.id) ? false : (seen.add(m.id), true)));
    return fresh.length ? { ...state, pending: [...state.pending, ...fresh] } : state;
  },
  startRun(state: S, build: (p: M[]) => M[]): S {
    const { pending, run } = state;
    if (run || !pending.length) return state;
    return { pending: [], run: { cards: build(pending), index: 0 } };
  },
  advance(state: S): S {
    const { run } = state;
    if (!run) return state;
    return { ...state, run: run.index + 1 < run.cards.length ? { ...run, index: run.index + 1 } : null };
  },
  cap<T>(moments: T[], max: number): { cards: T[]; also: T[] } {
    if (moments.length <= max) return { cards: moments, also: [] };
    return { cards: moments.slice(0, max - 1), also: moments.slice(max - 1) };
  },
};

const shared = {
  push: (state: S, moments: M[]): S => {
    const pending = mergeById(state.pending, moments);
    return pending === state.pending ? state : { ...state, pending };
  },
  startRun: (state: S, build: (p: M[]) => M[]): S => startRun(state, build) ?? state,
  advance: (state: S): S => (state.run ? { ...state, run: advanceRun(state.run) } : state),
};

/** Small deterministic generator, so a failure reproduces. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe('the shared queue matches the code it was moved from', () => {
  it('push, start and advance agree over random sequences', () => {
    const build = (p: M[]) => [...p].reverse();
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      let a: S = { pending: [], run: null };
      let b: S = { pending: [], run: null };
      for (let step = 0; step < 40; step++) {
        const roll = r();
        if (roll < 0.5) {
          const batch = Array.from({ length: Math.floor(r() * 4) }, () => ({ id: `m${Math.floor(r() * 8)}`, n: step }));
          a = legacy.push(a, batch);
          b = shared.push(b, batch);
        } else if (roll < 0.75) {
          a = legacy.startRun(a, build);
          b = shared.startRun(b, build);
        } else {
          a = legacy.advance(a);
          b = shared.advance(b);
        }
        expect(b).toEqual(a);
      }
    }
  });

  it('capMoments agrees for every length and cap', () => {
    for (let len = 0; len <= 8; len++) {
      const list = Array.from({ length: len }, (_, i) => i);
      for (let max = 1; max <= 5; max++) expect(capMoments(list, max)).toEqual(legacy.cap(list, max));
    }
  });

  it('a push that adds nothing hands back the same array', () => {
    const pending = [{ id: 'a', n: 0 }];
    expect(mergeById(pending, [])).toBe(pending);
    expect(mergeById(pending, [{ id: 'a', n: 1 }])).toBe(pending);
  });
});

/* ─── Football's store and card builder, through the shared code ─── */

function fm(id: string, over: Partial<Moment> = {}): Moment {
  return { id, kind: 'upset', size: 'medium', tone: 'win', season: 2026, week: 5, headline: id, detail: '', also: [], ...over };
}
const ids = (cards: MomentCard[]) => cards.map(c => (c.type === 'moment' ? c.moment.id : `also(${c.moments.map(x => x.id).join(',')})`));

describe('Football queue order is unchanged', () => {
  beforeEach(() => useMomentQueue.setState({ pending: [], run: null }));

  // One user season's worth of moments in the order the sims produced them.
  const season: Moment[] = [
    fm('upset:w2', { week: 2 }),
    fm('rivalry:w3', { kind: 'rivalry', size: 'small', week: 3 }),
    fm('walkoff:w6', { kind: 'walkoff', size: 'big', week: 6 }),
    fm('streak:w8', { kind: 'streak', week: 8 }),
    fm('heartbreak:w9', { kind: 'heartbreak', tone: 'sombre', week: 9 }),
    fm('comeback:w12', { kind: 'comeback', size: 'big', week: 12 }),
    fm('clinch:playoff', { kind: 'clinch', size: 'big', week: 15.5, clinchLevel: 'playoff' }),
    fm('clinch:division', { kind: 'clinch', size: 'big', week: 16.5, clinchLevel: 'division' }),
    fm('record:w17', { kind: 'record', size: 'big', week: 17 }),
    fm('playoffWin:r1', { kind: 'playoffWin', size: 'big', week: 101 }),
    fm('champion', { kind: 'champion', size: 'huge', week: 104 }),
  ];

  it('one long sim: biggest first, top clinch only, the rest folded', () => {
    expect(ids(buildCards(season))).toEqual([
      'champion',
      'walkoff:w6',
      'also(comeback:w12,clinch:division,record:w17,playoffWin:r1,upset:w2,streak:w8,heartbreak:w9,rivalry:w3)',
    ]);
  });

  it('week by week: each run plays what collected since the last one', () => {
    const q = () => useMomentQueue.getState();
    const played: string[][] = [];
    for (let i = 0; i < season.length; i += 3) {
      q().push(season.slice(i, i + 3));
      q().push(season.slice(i, i + 2)); // the watcher can see the same change twice
      q().startRun();
      const run: string[] = [];
      while (q().run) {
        run.push(ids([q().run!.cards[q().run!.index]])[0]);
        q().advance();
      }
      played.push(run);
    }
    expect(played).toEqual([
      ['walkoff:w6', 'upset:w2', 'rivalry:w3'],
      ['comeback:w12', 'streak:w8', 'heartbreak:w9'],
      ['clinch:division', 'record:w17'],
      ['champion', 'playoffWin:r1'],
    ]);
  });

  it("Football's capMoments still defaults to three cards", () => {
    const list = ['a', 'b', 'c', 'd'].map(id => fm(id));
    expect(footballCap(list)).toEqual({ cards: list.slice(0, 2), also: list.slice(2) });
    expect(footballCap(list.slice(0, 3))).toEqual({ cards: list.slice(0, 3), also: [] });
  });
});

/* ─── Seen-tracking ─── */

describe('seen moments', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('a save without the list has seen nothing', () => {
    expect(unseenMoments(list, undefined)).toEqual(list);
    expect(unseenMoments(list, null)).toEqual(list);
    expect(unseenMoments(list, [])).toEqual(list);
  });

  it('drops what was seen', () => {
    expect(unseenMoments(list, ['b', 'zzz'])).toEqual([{ id: 'a' }, { id: 'c' }]);
  });

  it('adds new ids once, newest last', () => {
    expect(addSeenMoments(undefined, ['a', 'b', 'a'])).toEqual(['a', 'b']);
    expect(addSeenMoments(['a'], ['b', 'a', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('hands back the same list when nothing is new', () => {
    const seen = ['a', 'b'];
    expect(addSeenMoments(seen, ['a'])).toBe(seen);
    expect(addSeenMoments(seen, [])).toBe(seen);
  });

  it('keeps the newest 200', () => {
    expect(SEEN_MOMENTS_CAP).toBe(200);
    const old = Array.from({ length: 199 }, (_, i) => `old-${i}`);
    const out = addSeenMoments(old, ['n1', 'n2', 'n3']);
    expect(out).toHaveLength(200);
    expect(out[0]).toBe('old-2');
    expect(out.slice(-3)).toEqual(['n1', 'n2', 'n3']);
    // A list that somehow grew past the cap is trimmed on the next write.
    const big = Array.from({ length: 260 }, (_, i) => `x-${i}`);
    expect(addSeenMoments(big, ['last'])).toHaveLength(200);
  });
});
