import { describe, it, expect } from 'vitest';
import { adBreakSlotFor, playAdBreak } from '@/lib/ads/adBreaks';

describe('adBreakSlotFor', () => {
  it('maps the TV-style breaks', () => {
    expect(adBreakSlotFor({ type: 'quarter_end', quarter: 1 })).toBe('q1_end');
    expect(adBreakSlotFor({ type: 'halftime', quarter: 2 })).toBe('halftime');
    expect(adBreakSlotFor({ type: 'quarter_end', quarter: 3 })).toBe('q3_end');
    expect(adBreakSlotFor({ type: 'two_minute_warning', quarter: 2 })).toBe('two_minute_q2');
    expect(adBreakSlotFor({ type: 'two_minute_warning', quarter: 4 })).toBe('two_minute_q4');
  });
  it('ignores everything else', () => {
    expect(adBreakSlotFor({ type: 'quarter_end', quarter: 2 })).toBeNull();
    expect(adBreakSlotFor({ type: 'quarter_end', quarter: 4 })).toBeNull();
    expect(adBreakSlotFor({ type: 'timeout', quarter: 4 })).toBeNull();
    expect(adBreakSlotFor({ type: 'final', quarter: 4 })).toBeNull();
    expect(adBreakSlotFor(undefined)).toBeNull();
  });
});

describe('playAdBreak', () => {
  it('resolves straight away when breaks are off', async () => {
    await expect(playAdBreak('off', () => {})).resolves.toBe('no_fill');
  });
});
