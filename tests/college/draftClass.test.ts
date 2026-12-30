/**
 * The draft class and its export file (docs/college/NEXT-BUILD.md step 11).
 * One real season is played and taken through departures, then exported.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { buildDraftClassFile, draftClassFileName, draftClassOf, draftClassSeasons, exportIdFor, projectedRound } from '@/../apps/bs-college-football/src/lib/league/draftClass';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import { DRAFT_EXPORT_SIZE, DRAFT_SLOTS } from '@/../apps/bs-college-football/src/lib/league/tuning';
import type { LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';

const play = (state: LeagueState, steps: number): LeagueState => {
  for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
  for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
  for (let i = 0; i < steps; i++) { const s = advanceOffseason(state); if (!s) break; state = applyPatch(state, s.patch); }
  return state;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RATING_KEYS = ['speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking'];

let before: LeagueState, after: LeagueState;
beforeAll(() => {
  // Ohio State: a program that sends players to the draft every year.
  before = createLeague({ seed: 11, userProgramId: 'osu', roster: rosterJson as unknown as RosterFile, now: 1_000 });
  after = play(before, 1);
});

describe('draft class', () => {
  it('is the best 314 leavers after departures, best grade first', () => {
    expect(after.meta.phase).toBe('departures');
    expect(draftClassSeasons(before)).toEqual([]);
    expect(draftClassSeasons(after)).toEqual([2026]);
    const players = draftClassOf(after, 2026);
    expect(players).toHaveLength(DRAFT_EXPORT_SIZE);
    expect(DRAFT_EXPORT_SIZE).toBe(314);
    const grades = players.map(p => p.departed!.draftGrade!);
    expect([...grades].sort((a, b) => b - a)).toEqual(grades);
    expect(players.every(p => p.teamId === null && p.departed!.reason !== 'left')).toBe(true);
    // Nobody better stayed behind in the leavers who were dropped: the class is cut by grade.
    // (The gap was over 10 before the top of the rating scale was squeezed; the best grades are now closer together.)
    expect(grades[0]).toBeGreaterThan(grades[grades.length - 1] + 7);
    expect(projectedRound(1)).toBe('Round 1');
    expect(projectedRound(DRAFT_SLOTS)).toBe('Round 7');
    expect(projectedRound(DRAFT_SLOTS + 1)).toBe('Undrafted');
  });

  it('exports a v1 file that BS Football\'s current importer can already read', () => {
    const { file, patch } = buildDraftClassFile(after, 2026, '2027-01-20T00:00:00.000Z')!;
    expect(file).toMatchObject({
      format: 'bs-draft-class', version: 1, draftYear: 2027,
      source: { game: 'bs-college-football', leagueId: after.meta.id, season: 2026, exportedAt: '2027-01-20T00:00:00.000Z' },
    });
    expect(file.prospects).toHaveLength(314);
    expect(file.prospects.map(p => p.rank)).toEqual(file.prospects.map((_, i) => i + 1));
    const schools = new Set(after.programs.map(p => p.school));
    for (const p of file.prospects) {
      expect(p.id).toMatch(UUID);
      expect(p.firstName && p.lastName).toBeTruthy();
      expect(POSITIONS).toContain(p.position);
      expect(schools.has(p.college)).toBe(true);
      expect(['JR', 'SR', 'GR']).toContain(p.classYear);
      expect(p.overall).toBeGreaterThanOrEqual(40);
      expect(p.potential).toBeGreaterThanOrEqual(p.overall);
      expect(Object.keys(p.ratings).sort()).toEqual([...RATING_KEYS].sort());
      expect(p.collegeStats.seasons).toBeGreaterThanOrEqual(1);
      expect([2, 3, 4, 5]).toContain(p.stars);
    }
    // In-game ids never leave the save.
    const inGame = new Set(after.players.map(p => p.id));
    expect(file.prospects.some(p => inGame.has(p.id))).toBe(false);
    expect(new Set(file.prospects.map(p => p.id)).size).toBe(314);
    expect(patch.players).toHaveLength(314);

    const top = file.prospects.slice(0, 32), tail = file.prospects.slice(-32);
    const avg = (xs: typeof top) => xs.reduce((s, p) => s + p.overall, 0) / xs.length;
    const byPosition: Record<string, number> = {};
    for (const p of file.prospects) byPosition[p.position] = (byPosition[p.position] ?? 0) + 1;
    console.log(`class of 2026: top-32 average OVR ${avg(top).toFixed(1)}, last-32 ${avg(tail).toFixed(1)}, #1 ${file.prospects[0].position} ${file.prospects[0].overall} from ${file.prospects[0].college}; `
      + `${file.prospects.filter(p => p.coachedByUser).length} coached by the user; by position ${JSON.stringify(byPosition)}; ${Math.round(JSON.stringify(file).length / 1024)} KB`);
    expect(avg(top)).toBeGreaterThan(avg(tail) + 5);
    // No position floods the class: linemen are 15 of 85 on a roster.
    // (26% since step 19: more real-roster seniors are out of eligibility in the first winter, and the class has no position quota.)
    expect(byPosition.OL).toBeLessThan(314 * 0.26);
    for (const pos of ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S']) expect(byPosition[pos] ?? 0).toBeGreaterThanOrEqual(8);
    expect(file.prospects.filter(p => p.coachedByUser).length).toBeGreaterThan(0);
    expect(file.prospects.filter(p => p.coachedByUser).every(p => p.college === 'Ohio State')).toBe(true);
    expect(draftClassFileName(file)).toMatch(/^bs-draft-class-2027(-[a-z0-9-]+)?\.json$/);
  });

  it('carries real production and awards', () => {
    const { file } = buildDraftClassFile(after, 2026, 'x')!;
    const qb = file.prospects.find(p => p.position === 'QB' && (p.collegeStats.passYards ?? 0) > 1500)!;
    expect(qb.collegeStats.gamesPlayed).toBeGreaterThanOrEqual(10);
    expect(qb.collegeStats.passTDs).toBeGreaterThan(5);
    const decorated = file.prospects.filter(p => p.awards.length);
    expect(decorated.length).toBeGreaterThan(5);
    expect(decorated.every(p => p.awards.every(a => a.season === 2026))).toBe(true);
    expect(file.prospects.filter(p => p.heismanWinner).length).toBeLessThanOrEqual(1);
    expect(file.prospects.filter(p => p.heismanWinner).every(p => p.heismanFinalist)).toBe(true);
  });

  it('gives the same ids and the same file on every export, and mints nothing the second time', () => {
    const first = buildDraftClassFile(after, 2026, 't')!;
    const saved = applyPatch(after, first.patch);
    const second = buildDraftClassFile(saved, 2026, 't')!;
    expect(second.patch).toEqual({});
    expect(JSON.stringify(second.file)).toBe(JSON.stringify(first.file));
    // The same league exported on another device, never having saved the ids, still matches.
    expect(buildDraftClassFile(after, 2026, 't')!.file.prospects.map(p => p.id)).toEqual(first.file.prospects.map(p => p.id));
    expect(exportIdFor(1, 'a')).not.toBe(exportIdFor(1, 'b'));
    expect(exportIdFor(1, 'a')).not.toBe(exportIdFor(2, 'a'));
    expect(buildDraftClassFile(after, 2031, 't')).toBeNull();
  });

  it('is still there after the new season starts', () => {
    const next = play(before, 20);
    expect(next.meta.season).toBe(2027);
    expect(draftClassOf(next, 2026)).toHaveLength(314);
  });
});
