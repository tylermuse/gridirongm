/** National standing: where a rating sits among everyone on a roster. */
import { describe, it, expect } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { HELP_SHEET } from '@/../apps/bs-college-football/src/lib/feedback/helpSheet';
import { ratingScale, standingLabel } from '@/../apps/bs-college-football/src/lib/league/standing';

const league = createLeague({ seed: 2026, userProgramId: 'bois', roster: rosterJson as unknown as RosterFile, now: 1 });
const rostered = league.players.filter(p => p.teamId);
const scale = ratingScale(league.players);

describe('the scale', () => {
  it('describes the league: bars in order, and about 1% of players at or above the top bar', () => {
    console.log(`new league: best ${scale.best}, best 1% from ${scale.top1}, best 10% from ${scale.top10}, middle ${scale.median}, of ${scale.count} players; help sheet ${HELP_SHEET.length} of 24000`);
    expect(scale.count).toBe(rostered.length);
    expect(scale.best).toBeGreaterThanOrEqual(scale.top1);
    expect(scale.top1).toBeGreaterThan(scale.top10);
    expect(scale.top10).toBeGreaterThan(scale.median);
    const above = rostered.filter(p => p.ratings.overall > scale.top1).length;
    expect(above / rostered.length).toBeLessThanOrEqual(0.01);
    expect(scale.top1).toBeGreaterThanOrEqual(72);
    expect(scale.top1).toBeLessThanOrEqual(78);
    expect(HELP_SHEET.length).toBeLessThan(24_000);
  });
});

describe('a player\'s standing', () => {
  it('every rostered player has one, and it matches a count by hand', () => {
    for (const p of rostered.filter((_, i) => i % 97 === 0)) {
      const s = scale.of(p)!;
      const better = rostered.filter(q => q.ratings.overall > p.ratings.overall).length;
      expect(s.topPercent).toBe(Math.min(100, Math.max(1, Math.ceil(((better + 1) / rostered.length) * 100))));
      const same = rostered.filter(q => q.position === p.position);
      expect(s.positionRank).toBe(same.filter(q => q.ratings.overall > p.ratings.overall).length + 1);
      expect(s.positionCount).toBe(same.length);
    }
    expect(rostered.every(p => scale.of(p))).toBe(true);
  });

  it('the best player is in the top 1% and No. 1 at his position; ties share a place', () => {
    const best = [...rostered].sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
    expect(scale.of(best)).toMatchObject({ topPercent: 1, positionRank: 1 });
    expect(standingLabel(scale.of(best)!)).toBe('Top 1% in the country');
    const tied = rostered.filter(p => p.position === 'WR' && p.ratings.overall === 70);
    expect(tied.length).toBeGreaterThan(1);
    expect(new Set(tied.map(p => scale.of(p)!.positionRank)).size).toBe(1);
    expect(new Set(tied.map(p => scale.of(p)!.topPercent)).size).toBe(1);
  });

  it('says nothing about the country for the bottom half, and nothing at all for a player off a roster', () => {
    const worst = [...rostered].sort((a, b) => a.ratings.overall - b.ratings.overall)[0];
    expect(scale.of(worst)!.topPercent).toBeGreaterThan(50);
    expect(standingLabel(scale.of(worst)!)).toBeNull();
    expect(scale.of({ id: 'nobody' })).toBeUndefined();
    expect(ratingScale([]).of({ id: 'x' })).toBeUndefined();
    expect(ratingScale([])).toMatchObject({ top1: 0, best: 0, count: 0 });
  });

  it('is quick enough to work out on every page', () => {
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) ratingScale(league.players);
    expect((performance.now() - t0) / 5).toBeLessThan(60);
  });
});
