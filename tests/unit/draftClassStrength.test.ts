import { describe, it, expect } from 'vitest';
import { generateDraftClass } from '@/lib/engine/playerGen';
import { generateDraftClassPreview } from '@/lib/engine/store';
import { DEFAULT_LEAGUE_SETTINGS, type DraftClassStrength } from '@/types';

/** Average overall of picks 1-15 and of pick 32 over `runs` generated classes. */
function measure(strength: DraftClassStrength | undefined, runs: number): { top15: number; pick32: number; last32: number } {
  let top15 = 0, pick32 = 0, last32 = 0;
  for (let r = 0; r < runs; r++) {
    const cls = generateDraftClass(224, { chaosDraft: false, strength });
    top15 += cls.slice(0, 15).reduce((s, p) => s + p.ratings.overall, 0) / 15;
    pick32 += cls[31].ratings.overall;
    last32 += cls.slice(-32).reduce((s, p) => s + p.ratings.overall, 0) / 32;
  }
  return { top15: top15 / runs, pick32: pick32 / runs, last32: last32 / runs };
}

describe('Draft Class Strength setting', () => {
  const RUNS = 500;
  const unset = measure(undefined, RUNS);
  const normal = measure('normal', RUNS);
  const weak = measure('weak', RUNS);
  const strong = measure('strong', RUNS);
  console.log('[draftClassStrength]', JSON.stringify({ unset, weak, normal, strong }, (_k, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v));

  it('is optional and missing from the defaults, so existing saves load as Normal', () => {
    expect(DEFAULT_LEAGUE_SETTINGS.draftClassStrength).toBeUndefined();
  });

  it('Normal matches a class generated with no setting', () => {
    expect(Math.abs(normal.top15 - unset.top15)).toBeLessThan(0.5);
    expect(Math.abs(normal.pick32 - unset.pick32)).toBeLessThan(0.6);
  });

  it('Strong raises and Weak lowers the top of the class', () => {
    expect(strong.top15 - normal.top15).toBeGreaterThan(2.5);
    expect(normal.top15 - weak.top15).toBeGreaterThan(2);
    expect(strong.pick32).toBeGreaterThan(normal.pick32 + 2);
    expect(weak.pick32).toBeLessThan(normal.pick32 - 1.5);
  });

  it('moves the bottom of the class less than the top', () => {
    expect(strong.last32 - normal.last32).toBeLessThan(strong.top15 - normal.top15);
    expect(normal.last32 - weak.last32).toBeLessThan(normal.top15 - weak.top15);
  });

  it('Draft Preview samples follow the setting', () => {
    const avgTop = (s: DraftClassStrength) => {
      let t = 0;
      for (let i = 0; i < 40; i++) {
        const g = generateDraftClassPreview(2030, s).groups;
        t += g.reduce((sum, x) => sum + x.topOvr, 0) / g.length;
      }
      return t / 40;
    };
    expect(avgTop('strong')).toBeGreaterThan(avgTop('weak') + 3);
  });
});
