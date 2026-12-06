/**
 * "Play the [Team] season with this class": a finished one-team mock becomes a
 * real-2026 league as that team, with the mock's picks queued for its 2027
 * draft (LeagueState.queuedDraftClass). No store import here, so the mock tool
 * and tests can use it without pulling in the game.
 */

import { dataFingerprint, parseShareQuery, type MockDraftData, type MockProspect } from './engine';

/** Same file the home page's real-season start and the trade machine use. */
export const MOCK_PLAY_ROSTER_URL = '/rosters/FBGM_NFL_Roster_2026_Updated.json';
/** sessionStorage note the roster page shows once on arrival. */
export const MOCK_ARRIVAL_KEY = 'bs-mock-arrival';

export interface MockPlayPlan {
  team: { tid: number; abbrev: string; name: string; region: string; colors: string[]; imgURL?: string };
  draftYear: number;
  /** The user's picks for the team, in draft order. */
  prospects: MockProspect[];
}

/**
 * The plan for `/mock-draft/play?mock=<share query>`, or null when the link
 * isn't a finished mock for exactly one team. Like replayForGame, it replays
 * on the current data even if the weekly refresh changed the fingerprint.
 */
export function mockPlayPlan(data: MockDraftData, shareQuery: string): MockPlayPlan | null {
  const params = new URLSearchParams(shareQuery);
  if (!params.has('s')) return null;
  params.set('d', dataFingerprint(data));
  const share = parseShareQuery(data, params);
  if (share.kind !== 'ok' || share.settings.userTids.length !== 1) return null;
  const tid = share.settings.userTids[0];
  const team = data.teams.find((t) => t.tid === tid);
  const prospects = share.replay.picks.filter((p) => p.slot.tid === tid).map((p) => p.prospect);
  if (!team || prospects.length === 0) return null;
  return {
    team: { tid, abbrev: team.abbrev, name: team.name, region: team.region, colors: team.colors, imgURL: team.imgURL },
    draftYear: data.draftYear,
    prospects,
  };
}

/** Minimal game-player shape for matching mock prospects to league players. */
export interface MatchablePlayer {
  id: string;
  firstName: string;
  lastName: string;
  position: string;
  college?: string;
  teamId: string | null;
  draftYear?: number | null;
}

/**
 * League player ids for the mock's prospects, in order. The roster file and the
 * mock share pids (`player-<pid>`, checked 2026-12-06: all 354 match), so this
 * is normally a lookup. If a refresh ever breaks that, fall back to name +
 * position (+ school when both have one) among that year's prospects, and
 * report anyone left over.
 */
export function matchQueuedProspects(
  prospects: MockProspect[],
  players: MatchablePlayer[],
  draftYear: number,
): { playerIds: string[]; misses: MockProspect[] } {
  const byId = new Map(players.map((p) => [p.id, p]));
  const pool = players.filter((p) => p.teamId === null && p.draftYear === draftYear);
  const norm = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const playerIds: string[] = [];
  const misses: MockProspect[] = [];
  for (const m of prospects) {
    const direct = byId.get(`player-${m.pid}`);
    if (direct && norm(direct.lastName) === norm(m.lastName)) {
      playerIds.push(direct.id);
      continue;
    }
    const candidates = pool.filter(
      (p) => norm(p.firstName) === norm(m.firstName) && norm(p.lastName) === norm(m.lastName) && p.position === m.pos,
    );
    const bySchool = candidates.filter((p) => !p.college || norm(p.college) === norm(m.college));
    const hit = bySchool[0] ?? candidates[0];
    if (hit) playerIds.push(hit.id);
    else misses.push(m);
  }
  return { playerIds, misses };
}
