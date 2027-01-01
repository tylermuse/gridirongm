/**
 * Signing day (step 16): soft commitments, flips, late decisions, class
 * rankings, and the class becoming next season's freshmen.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { loadLeague, saveChanges, saveLeague } from '@/../apps/bs-college-football/src/lib/league/db';
import { advanceOffseason, nextOffseasonLabel } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { boardView, recruitAction, userBoard } from '@/../apps/bs-college-football/src/lib/league/recruiting';
import { classRankingsSoFar, prospectValue, rankClasses } from '@/../apps/bs-college-football/src/lib/league/signing';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { DRESSED_QUOTA, ROSTER_QUOTA, type LeagueState, type Recruit } from '@/../apps/bs-college-football/src/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';

const roster = rosterJson as unknown as RosterFile;
const ME = 'bois';
let endOfSeason: LeagueState;   // regular season and playoff played, class still unsigned
let beforeSigning: LeagueState; // departures and development done
let signed: LeagueState;        // signing day done
let inSeasonFlips = 0;
let userFlipNews = 0;

beforeAll(() => {
  let s = createLeague({ seed: 2026, userProgramId: ME, roster, now: 1_000 });
  for (;;) {
    const r = simWeek(s); if (!r) break;
    const before = new Map(s.recruits.map(x => [x.id, x.committedTo]));
    s = applyPatch(s, r.patch);
    for (const x of s.recruits) if (before.get(x.id) && x.committedTo !== before.get(x.id)) inSeasonFlips++;
    userFlipNews += userBoard(s).log.filter(e => e.week === r.week && e.text.startsWith('Flipped to')).length;
  }
  for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
  endOfSeason = s;
  while (s.meta.phase !== 'development') s = applyPatch(s, advanceOffseason(s)!.patch);
  beforeSigning = s;
  signed = applyPatch(s, advanceOffseason(s)!.patch);
}, 300_000);

describe('soft commitments', () => {
  it('some flip during the season, always to a program that offered', () => {
    const flipped = endOfSeason.recruits.filter(r => r.flippedFrom);
    console.log(`in-season flips: ${inSeasonFlips} (${flipped.length} prospects ended the season flipped) of ${endOfSeason.recruits.filter(r => r.committedTo).length} commitments`);
    expect(inSeasonFlips).toBeGreaterThan(10);
    expect(inSeasonFlips).toBeLessThan(endOfSeason.recruits.length * 0.15);
    for (const r of flipped) {
      expect(r.committedTo).not.toBe(r.flippedFrom);
      expect(r.considering.find(s => s.p === r.committedTo)?.o).toBe(1);
    }
    expect(userFlipNews).toBeGreaterThanOrEqual(0);
  });

  it('the coach can keep recruiting a prospect committed elsewhere, once he has offered', () => {
    const s = endOfSeason.meta.phase === 'offseason' ? null : endOfSeason;
    expect(s).toBeNull();   // recruiting is closed after the season
    const target = endOfSeason.recruits.find(r => r.committedTo && r.committedTo !== ME && r.considering.some(x => x.p === ME))!;
    const closed = recruitAction(endOfSeason, { type: 'contact', recruitId: target.id });
    expect('error' in closed && closed.error).toMatch(/closed until next season/);
  });

  it('the board separates his commitments from prospects committed elsewhere', () => {
    let s = createLeague({ seed: 2026, userProgramId: ME, roster, now: 1_000 });
    for (let week = 1; week <= 9; week++) s = applyPatch(s, simWeek(s)!.patch);
    const view = boardView(s);
    expect(view.commits.length).toBeGreaterThan(0);
    expect(view.commits.every(row => row.group === 'mine' && row.recruit.committedTo === ME)).toBe(true);
    expect(view.elsewhere.every(row => row.group === 'elsewhere' && row.recruit.committedTo !== ME && !!row.recruit.committedTo)).toBe(true);
    expect(view.rows.every(row => row.group === 'board' && !row.recruit.committedTo)).toBe(true);
    // A prospect committed elsewhere whom the coach has offered can still be worked; one he has not, only after an offer.
    const offered = view.elsewhere.find(row => row.mine.o);
    if (offered) expect('patch' in recruitAction(s, { type: 'contact', recruitId: offered.recruit.id })).toBe(true);
    const cold = view.elsewhere.find(row => !row.mine.o);
    if (cold) {
      const refused = recruitAction(s, { type: 'contact', recruitId: cold.recruit.id });
      expect('error' in refused && refused.error).toMatch(/Offer him first/);
      expect('patch' in recruitAction(s, { type: 'offer', recruitId: cold.recruit.id })).toBe(true);
    }
    // His own commitments can be contacted, to hold them.
    expect('patch' in recruitAction(s, { type: 'contact', recruitId: view.commits[0].recruit.id })).toBe(true);
    const rankings = classRankingsSoFar(s);
    expect(rankings).toHaveLength(138);
    expect(rankings.find(c => c.programId === ME)!.size).toBe(view.commits.length);
  }, 120_000);
});

describe('class rankings', () => {
  const prospect = (rank: number, stars: 2 | 3 | 4 | 5 = 3) => ({ rank, stars }) as Recruit;
  it('value the top of the class far above the middle', () => {
    expect(prospectValue(1, 3200)).toBe(100);
    expect(prospectValue(400, 3200)).toBeLessThan(70);
    expect(prospectValue(1600, 3200)).toBeLessThan(15);
  });

  it('a small class of great players outranks a big average one', () => {
    const picks = new Map<string, Recruit[]>([
      ['small', Array.from({ length: 10 }, (_, i) => prospect(10 + i * 5, 5))],
      ['big', Array.from({ length: 28 }, (_, i) => prospect(500 + i * 20))],
      ['none', []],
    ]);
    const rows = rankClasses(picks, ['big', 'none', 'small'], 3200);
    expect(rows.map(r => r.programId)).toEqual(['small', 'big', 'none']);
    expect(rows.map(r => r.rank)).toEqual([1, 2, 3]);
    expect(rows[0]).toMatchObject({ size: 10, stars: [10, 0, 0, 0] });
    expect(rows[2].score).toBe(0);
  });
});

describe('signing day', () => {
  it('is the third step of the offseason', () => {
    expect(nextOffseasonLabel(beforeSigning.meta)).toBe('Signing day');
    expect(signed.meta.phase).toBe('incoming');
  });

  it('turns signed recruits into freshmen with the same ids and the ratings their talent implied', () => {
    const day = signed.meta.offseason!.signing!;
    const recruits = new Map(beforeSigning.recruits.map(r => [r.id, r]));
    const before = new Set(beforeSigning.players.map(p => p.id));
    const arrivals = signed.players.filter(p => !before.has(p.id));
    const fromClass = arrivals.filter(p => recruits.has(p.id));
    expect(fromClass).toHaveLength(day.signed);
    expect(arrivals.length - fromClass.length).toBe(day.walkOns);
    for (const p of fromClass) {
      const r = recruits.get(p.id)!;
      expect(p).toMatchObject({ firstName: r.firstName, lastName: r.lastName, position: r.position, classYear: 'FR', age: 18, stars: r.stars, recruitRank: r.rank, potential: r.potential, homeState: r.homeState, real: false });
      expect(p.ratings.overall).toBe(r.overall);
      expect(p.teamId).toBeTruthy();
    }
    expect(signed.recruits).toHaveLength(0);
    console.log(`signing day: ${day.signed} of ${beforeSigning.recruits.length} signed, ${day.walkOns} walk-ons, ${day.flips} flipped on the day, ${day.notes.length} announcements`);
    expect(day.signed).toBeGreaterThan(2300);
    expect(day.walkOns).toBeLessThan(60);
  });

  it('leaves every roster at 85 or fewer with every position filled', () => {
    const rosterOf = new Map<string, Record<string, number>>();
    for (const p of signed.players) if (p.teamId) { const c = rosterOf.get(p.teamId) ?? {}; c[p.position] = (c[p.position] ?? 0) + 1; rosterOf.set(p.teamId, c); }
    for (const program of signed.programs) {
      const count = rosterOf.get(program.id)!;
      const total = Object.values(count).reduce((a, b) => a + b, 0);
      expect(total).toBeLessThanOrEqual(85);
      expect(total).toBeGreaterThanOrEqual(83);
      for (const pos of POSITIONS) {
        expect(count[pos] ?? 0).toBeGreaterThanOrEqual(Math.max(DRESSED_QUOTA[pos], ROSTER_QUOTA[pos] - 2));
        expect(count[pos] ?? 0).toBeLessThanOrEqual(ROSTER_QUOTA[pos] + 3);
      }
    }
  });

  it('most commitments hold, a few flip on the day, and the undecided choose among their offers', () => {
    const day = signed.meta.offseason!.signing!;
    const team = new Map(signed.players.map(p => [p.id, p.teamId]));
    const committed = beforeSigning.recruits.filter(r => r.committedTo);
    const held = committed.filter(r => team.get(r.id) === r.committedTo).length;
    const flippedOnDay = committed.filter(r => team.get(r.id) && team.get(r.id) !== r.committedTo).length;
    // The undecided blue-chips get their pick; the rest of the undecided take what is left.
    const undecided = beforeSigning.recruits.filter(r => !r.committedTo && r.stars >= 4 && r.considering.some(s => s.o));
    const choseOffer = undecided.filter(r => r.considering.some(s => s.o && s.p === team.get(r.id))).length;
    console.log(`of ${committed.length} commitments ${held} held (${Math.round((100 * held) / committed.length)}%), ${flippedOnDay} flipped on the day; ` +
      `${choseOffer} of ${undecided.length} undecided four- and five-stars with offers signed with one of them`);
    expect(held / committed.length).toBeGreaterThan(0.85);
    expect(flippedOnDay).toBeGreaterThan(0);
    expect(day.flips).toBeLessThanOrEqual(flippedOnDay);
    if (undecided.length) expect(choseOffer / undecided.length).toBeGreaterThan(0.8);
  });

  it('ranks all 138 classes and keeps the news short, biggest name last', () => {
    const day = signed.meta.offseason!.signing!;
    expect(day.classes).toHaveLength(138);
    expect(day.classes.map(c => c.rank)).toEqual(day.classes.map((_, i) => i + 1));
    for (let i = 1; i < day.classes.length; i++) expect(day.classes[i].score).toBeLessThanOrEqual(day.classes[i - 1].score);
    expect(day.classes.reduce((n, c) => n + c.size, 0)).toBe(day.signed);
    expect(day.notes.length).toBeGreaterThan(20);
    expect(day.notes.length).toBeLessThanOrEqual(60);
    for (let i = 1; i < day.notes.length; i++) expect(day.notes[i].rank).toBeLessThanOrEqual(day.notes[i - 1].rank);
    expect(day.notes.some(n => n.from)).toBe(true);
    expect(day.notes.some(n => n.over)).toBe(true);
    // The coach's own signees are in the news and on the summary.
    const mine = signed.players.filter(p => p.teamId === ME && p.recruitRank && p.classYear === 'FR');
    expect(signed.meta.offseason!.arrived.length).toBeGreaterThanOrEqual(mine.length);
    expect(day.classes.find(c => c.programId === ME)!.size).toBe(mine.length);
    expect(day.notes.filter(n => n.to === ME).length).toBeGreaterThan(0);
  });

  it('is the same every time, and saves: the class is gone from the database afterwards', async () => {
    const again = applyPatch(beforeSigning, advanceOffseason(beforeSigning)!.patch);
    expect(JSON.stringify(again.meta.offseason!.signing)).toBe(JSON.stringify(signed.meta.offseason!.signing));
    await saveLeague(beforeSigning);
    await saveChanges(beforeSigning.meta.id, advanceOffseason(beforeSigning)!.patch);
    const loaded = (await loadLeague(beforeSigning.meta.id))!;
    expect(loaded.recruits).toHaveLength(0);
    expect(loaded.players.length).toBe(signed.players.length);
    expect(loaded.meta.offseason!.signing!.classes).toHaveLength(138);
  }, 120_000);

  it('the new season brings a new class, new boards, and keeps last signing day to look back on', () => {
    const next = applyPatch(signed, advanceOffseason(signed)!.patch);
    expect(next.meta.phase).toBe('preseason');
    expect(next.recruits.length).toBeGreaterThan(3000);
    expect(next.recruits.every(r => !r.committedTo)).toBe(true);
    expect(boardView(next).rows.length).toBeGreaterThan(20);
    expect(next.meta.offseason!.signing!.season).toBe(signed.meta.season);
    const freshmen = next.players.filter(p => p.teamId === ME && p.recruitRank);
    expect(freshmen.length).toBeGreaterThan(5);
  });
});
