/**
 * The top of the rating scale is squeezed (tuning.ts): the best player in the
 * country is 78 to 80, because the 80s and 90s belong to the pros.
 */
import { describe, it, expect } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { generateRecruitClass, recruitRatings } from '@/../apps/bs-college-football/src/lib/league/recruits';
import { shiftRatings, squeezeRatings } from '@/../apps/bs-college-football/src/lib/league/talent';
import { TOP_KNEE, squeezeGain, squeezeTop } from '@/../apps/bs-college-football/src/lib/league/tuning';
import { generateRatings } from '@bs/sport-football/players/ratings';
import { POSITIONS } from '@bs/sport-football/types';
import { createRng, withRandom } from '@/../apps/bs-college-football/src/lib/league/random';

const league = createLeague({ seed: 2026, userProgramId: 'bois', roster: rosterJson as unknown as RosterFile, now: 1 });
const rostered = league.players.filter(p => p.teamId);

describe('the squeeze itself', () => {
  it('leaves ratings at or under the knee alone and keeps 40% of what is above it', () => {
    for (let r = 20; r <= TOP_KNEE; r++) expect(squeezeTop(r)).toBe(r);
    expect([77, 78, 80, 84, 85, 90, 99].map(squeezeTop)).toEqual([76, 77, 78, 79, 80, 82, 85]);
    for (let r = 21; r <= 99; r++) expect(squeezeTop(r)).toBeGreaterThanOrEqual(squeezeTop(r - 1));
  });

  it('a winter\'s gain is whole under the knee and squeezed above it; losses are untouched', () => {
    expect(squeezeGain(60, 5)).toBe(5);
    expect(squeezeGain(72, 4)).toBe(4);
    expect(squeezeGain(74, 7)).toBe(4);   // two to the knee, then 40% of five
    expect(squeezeGain(76, 1)).toBe(0);
    expect(squeezeGain(76, 3)).toBe(1);
    expect(squeezeGain(78, 10)).toBe(4);
    expect(squeezeGain(79, -1)).toBe(-1);
    expect(squeezeGain(79, 0)).toBe(0);
    for (let o = 50; o <= 85; o++) for (let g = 0; g <= 12; g++) { expect(squeezeGain(o, g)).toBeLessThanOrEqual(g); expect(squeezeGain(o, g)).toBeGreaterThanOrEqual(0); }
  });

  it('lowers a player\'s skills until his overall reaches the squeezed number, and changes nobody under the knee', () => {
    const rng = createRng(7);
    let squeezed = 0;
    for (const position of POSITIONS) for (const talent of [60, 74, 80, 86, 92]) {
      const raw = withRandom(rng, () => generateRatings(position, talent));
      const out = squeezeRatings(raw, position);
      if (raw.overall <= TOP_KNEE) { expect(out).toBe(raw); continue; }
      squeezed++;
      expect(out.overall).toBeLessThanOrEqual(squeezeTop(raw.overall));
      expect(out.overall).toBeGreaterThanOrEqual(squeezeTop(raw.overall) - 1);
      expect(shiftRatings(raw, position, 0).overall).toBe(raw.overall);
    }
    expect(squeezed).toBeGreaterThan(3);
  });
});

describe('a new league', () => {
  it('has its best player at 78 to 80 and only a few dozen above the knee', () => {
    const top = rostered.map(p => p.ratings.overall).sort((a, b) => b - a);
    const over = top.filter(o => o > TOP_KNEE).length;
    console.log(`new league: best ${top[0]}, ${over} above ${TOP_KNEE}, 10th best ${top[9]}, 60th best ${top[59]}; highest potential ${Math.max(...rostered.map(p => p.potential))}`);
    expect(top[0]).toBeGreaterThanOrEqual(78);
    expect(top[0]).toBeLessThanOrEqual(80);
    expect(over).toBeGreaterThan(10);
    expect(over).toBeLessThan(80);
  });

  it('potential is squeezed the same way and is never under a player\'s overall', () => {
    for (const p of rostered) { expect(p.potential).toBeGreaterThanOrEqual(p.ratings.overall); expect(p.potential).toBeLessThanOrEqual(85); }
  });
});

describe('a recruiting class', () => {
  it('no prospect is above 80, his potential is squeezed, and his ratings are the same every time they are rebuilt', () => {
    const { recruits } = generateRecruitClass(2026, 2026, league.programs, league.players, league.meta.nextId);
    console.log(`class: best overall ${Math.max(...recruits.map(r => r.overall))}, highest potential ${Math.max(...recruits.map(r => r.potential))}, five-stars average ${(recruits.filter(r => r.stars === 5).reduce((n, r) => n + r.overall, 0) / recruits.filter(r => r.stars === 5).length).toFixed(1)}`);
    for (const r of recruits) {
      expect(r.overall).toBeLessThanOrEqual(80);
      expect(r.potential).toBeLessThanOrEqual(85);
      expect(r.potential).toBeGreaterThanOrEqual(r.overall);
    }
    for (const r of recruits.slice(0, 60)) expect(recruitRatings(2026, 2026, r).overall).toBe(r.overall);
  });
});
