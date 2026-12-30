/**
 * "Play this draft in BS Football" (the BS Football end): a class sent over by
 * BS College Football either replaces the class waiting in the league on the
 * device, or starts a new real-roster league that opens at the draft with the
 * class on the board. Headless: the real store, the real NFL roster file and
 * a class exported from a real simulated college season.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/engine/gmSync', () => ({ buildGmSyncPayload: () => null, syncGmStats: vi.fn() }));

import { trackEvent } from '@bs/core/analytics/track';
import { useGameStore, nextDraftYear, replaceableProspectIds } from '@/lib/engine/store';
import { remapByRank } from '@/lib/engine/draftClassFile';
import { COLLEGE_DRAFT_ROSTER_URL, describeCollegeClass, isCollegeOrigin, readCollegeClass, type CollegeClass } from '@/lib/collegeDraft/handoff';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { buildDraftClassFile } from '@/../apps/bs-college-football/src/lib/league/draftClass';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';

const st = () => useGameStore.getState();
const root = path.resolve(__dirname, '../../public');
const nameOf = (p: { firstName: string; lastName: string; position: string }) => `${p.firstName} ${p.lastName} ${p.position}`;
/** The un-drafted rookies on the draft board. */
const board = () => {
  const s = st();
  const pool = new Set(s.freeAgents);
  return s.players.filter(p => pool.has(p.id) && p.teamId === null && p.experience === 0);
};

let json = '';
let cls: CollegeClass;

beforeAll(() => {
  let state = createLeague({ seed: 11, userProgramId: 'usc', roster: rosterJson as unknown as RosterFile, now: 1_000 });
  for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
  for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
  state = applyPatch(state, advanceOffseason(state)!.patch);
  json = JSON.stringify(buildDraftClassFile(state, 2026, '2027-01-20T00:00:00.000Z')!.file);
  cls = readCollegeClass(json)!;
}, 300_000);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const file = path.join(root, String(url).replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
    return new Response(fs.readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});

describe('reading the class that was sent', () => {
  it('takes a BS College Football file and nothing else', () => {
    expect(cls.prospects.length).toBeGreaterThan(250);
    expect(cls.draftYear).toBe(2027);
    expect(cls.season).toBe(2026);
    expect(cls.leagueName).toBeTruthy();
    expect(describeCollegeClass(cls)).toBe(`the 2027 draft class from “${cls.leagueName}”`);
    // A bare array is the hand-typed import format, not a class sent by the college game.
    expect(readCollegeClass(JSON.stringify([{ firstName: 'A', lastName: 'B', position: 'QB' }]))).toBeNull();
    expect(readCollegeClass('not json')).toBeNull();
    expect(readCollegeClass(JSON.stringify({ format: 'bs-draft-class', prospects: [{ firstName: '', lastName: 'B', position: 'QB' }, null, { firstName: 'A', lastName: 'B', position: 'XX' }] }))).toBeNull();
  });

  it('only the college game may send one', () => {
    expect(isCollegeOrigin('https://bs-college-football.com')).toBe(true);
    expect(isCollegeOrigin('https://bs-college-football.vercel.app')).toBe(true);
    expect(isCollegeOrigin('https://bs-college-football.com.example.org')).toBe(false);
    expect(isCollegeOrigin('https://example.com')).toBe(false);
  });
});

describe('the draft a league holds next', () => {
  const at = (phase: string, season: number, extra: object = {}) =>
    nextDraftYear({ phase, season, champions: [], currentDraftYear: undefined, ...extra } as unknown as Parameters<typeof nextDraftYear>[0]);
  it('is next year during a season, and this draft while it is open', () => {
    expect(at('regular', 2026)).toBe(2027);
    expect(at('playoffs', 2026)).toBe(2027);
    expect(at('draft', 2026, { currentDraftYear: 2027 })).toBe(2027);
    // The offseason after a played season, and the one a league can start in before its first game.
    expect(at('freeAgency', 2026, { champions: [{ season: 2026 }] })).toBe(2027);
    expect(at('resigning', 2026)).toBe(2026);
  });
});

describe('using the class', () => {
  it('replaces the class waiting in a league that is mid-season', async () => {
    await st().newLeague('DAL', COLLEGE_DRAFT_ROSTER_URL, 'regular');
    expect(st().phase).toBe('regular');
    const year = nextDraftYear(st());
    expect(year).toBe(st().season + 1);
    const waiting = replaceableProspectIds(st(), year).length;
    expect(waiting).toBeGreaterThan(200); // the roster file's own rookie pool

    const result = st().importDraftClass(remapByRank(cls.prospects), year, 'replace');
    expect(result).toEqual({ count: cls.prospects.length, skipped: 0, removed: waiting });
    const now = new Set(replaceableProspectIds(st(), year));
    expect(now.size).toBe(cls.prospects.length);
    const sent = new Set(cls.prospects.map(nameOf));
    expect(st().players.filter(p => now.has(p.id)).every(p => sent.has(nameOf(p)))).toBe(true);
  }, 300_000);

  it('starts a new league at the draft, with the class as the whole board', async () => {
    const stages: string[] = [];
    const result = await st().startAtImportedDraft('DAL', COLLEGE_DRAFT_ROSTER_URL, remapByRank(cls.prospects), stage => { if (stages.at(-1) !== stage) stages.push(stage); });
    const s = st();

    expect(result.count).toBe(cls.prospects.length);
    expect(stages).toEqual(['loading', 'season', 'playoffs', 'offseason', 'done']);
    expect(s.phase).toBe('draft');
    expect(s.isSpectator).toBe(false);
    expect(s.teams.find(t => t.id === s.userTeamId)?.abbreviation).toBe('DAL');
    expect(s.currentDraftYear).toBe(2027);
    expect(s.draftResults).toHaveLength(0);
    expect(s.draftOrder).toHaveLength(224);
    expect(vi.mocked(trackEvent).mock.calls.find(c => c[0] === 'league_created')?.[1]).toMatchObject({ entry: 'college_draft' });

    // The board is the college class and nothing else: no generated prospect, none from the roster file.
    const sent = new Set(cls.prospects.map(nameOf));
    const rookies = board();
    expect(rookies).toHaveLength(cls.prospects.length);
    expect(rookies.every(p => sent.has(nameOf(p)) && p.draftYear === 2027)).toBe(true);
    // Ranked in the college game's order, and scouted like any class.
    const first = cls.prospects.find(p => p.rank === 1)!;
    expect(nameOf(rookies.find(p => p.projectedRank === 1)!)).toBe(nameOf(first));
    expect(rookies.every(p => s.draftScoutingData[p.id])).toBe(true);
    // His college story came with him.
    const withStats = rookies.find(p => nameOf(p) === nameOf(first))!;
    expect(withStats.collegeStats?.gamesPlayed).toBeGreaterThan(0);
    expect(withStats.college).toBe(first.college);

    // The draft runs to the end on this class.
    st().simToEndDraft({ skipAdvance: true });
    const done = st();
    expect(done.draftResults).toHaveLength(224);
    const byId = new Map(done.players.map(p => [p.id, p]));
    expect(done.draftResults.every(r => sent.has(nameOf(byId.get(r.playerId)!)))).toBe(true);
    expect(done.players.filter(p => p.teamId === done.userTeamId && p.draftYear === 2027 && p.experience === 0).length).toBeGreaterThan(0);
  }, 600_000);
});
