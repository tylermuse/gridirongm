import { describe, it, expect } from 'vitest';
import {
  buildTradeGradeReveal, computeTradeGrade, gapAsPick, tradeGradeLine,
} from '@/lib/engine/tradeGrade';
import { draftPickPointValue } from '@/lib/engine/tradeValue';

describe('computeTradeGrade', () => {
  it('grades from the user\'s side', () => {
    expect(computeTradeGrade(1500, 1000)).toBe('A+');
    expect(computeTradeGrade(1100, 1000)).toBe('B+');
    expect(computeTradeGrade(1000, 1000)).toBe('B');
    expect(computeTradeGrade(900, 1000)).toBe('C');
    expect(computeTradeGrade(500, 1000)).toBe('F');
  });
});

describe('gapAsPick', () => {
  it('names the round a value gap is worth', () => {
    expect(gapAsPick(draftPickPointValue(5))).toBe('a top-10 1st-rounder');
    expect(gapAsPick(draftPickPointValue(16))).toBe('a 1st-rounder');
    expect(gapAsPick(draftPickPointValue(30))).toBe('a late 1st-rounder');
    expect(gapAsPick(draftPickPointValue(48))).toBe('a 2nd-rounder');
    expect(gapAsPick(-draftPickPointValue(80))).toBe('a 3rd-rounder');
    expect(gapAsPick(draftPickPointValue(1) + 500)).toBe('more than the first overall pick');
  });
});

describe('tradeGradeLine', () => {
  const second = draftPickPointValue(48);
  it('cheers a win', () => {
    expect(tradeGradeLine('A', 1000 + second, 1000)).toBe('You won this one by a 2nd-rounder.');
    expect(tradeGradeLine('A+', 1000 + second, 1000)).toMatch(/^A heist\./);
  });
  it('winces at a loss', () => {
    expect(tradeGradeLine('D', 1000, 1000 + second)).toBe('Ouch. You overpaid by a 2nd-rounder.');
    expect(tradeGradeLine('F', 1000, 1000 + second)).toMatch(/^Yikes\./);
  });
  it('calls a tiny gap even', () => {
    expect(tradeGradeLine('B', 1000, 1001)).toBe('Dead even. Nobody got fleeced.');
  });
  it('is honest about a small overpay', () => {
    expect(tradeGradeLine('C', 2000, 2000 + second)).toBe('You paid about a 2nd-rounder extra to get it done.');
  });
});

describe('buildTradeGradeReveal', () => {
  const player = (id: string, overall: number) => ({
    id, age: 26, position: 'WR', potential: overall, ratings: { overall },
    contract: { salary: 5, yearsLeft: 3 },
  });
  const state = {
    teams: [
      { id: 'U', name: 'Bears', record: { wins: 5, losses: 5, ties: 0 }, draftPicks: [{ id: 'u-r1', round: 1, originalTeamId: 'U' }] },
      { id: 'O', name: 'Packers', record: { wins: 5, losses: 5, ties: 0 }, draftPicks: [{ id: 'o-r5', round: 5, originalTeamId: 'O' }] },
    ],
    players: [player('star', 90), player('scrub', 60)],
  } as never;

  it('grades a steal as a win for the user and names the partner', () => {
    const r = buildTradeGradeReveal(state, { sendPlayerIds: ['scrub'], sendPickIds: [], receivePlayerIds: ['star'], receivePickIds: [], counterpartTeamId: 'O' });
    expect(r.grade).toBe('A+');
    expect(r.partnerName).toBe('Packers');
    expect(r.receiveValue).toBeGreaterThan(r.sendValue);
    expect(r.line).toMatch(/You won this one by/);
  });
  it('grades the reverse as a loss, picks included', () => {
    const r = buildTradeGradeReveal(state, { sendPlayerIds: ['star'], sendPickIds: ['u-r1'], receivePlayerIds: ['scrub'], receivePickIds: ['o-r5'], counterpartTeamId: 'O' });
    expect(r.grade).toBe('F');
    expect(r.line).toMatch(/^Yikes\./);
  });
  it('ignores ids it cannot find', () => {
    const r = buildTradeGradeReveal(state, { sendPlayerIds: ['ghost'], sendPickIds: ['nope'], receivePlayerIds: [], receivePickIds: [], counterpartTeamId: 'X' });
    expect(r).toMatchObject({ receiveValue: 0, sendValue: 0, partnerName: 'them' });
  });
});
