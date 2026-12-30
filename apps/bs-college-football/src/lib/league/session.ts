/**
 * Browser-side glue between the UI and the league engine: start a league,
 * remember which one is open, load it. The engine modules stay pure; the
 * random seed, the clock and storage are supplied here.
 */
import { STORAGE_PREFIX } from '../config';
import { cancelLeaguePush, scheduleLeaguePush } from './cloud';
import { fillHeadCoach, type CoachesFile } from './coaches';
import { createLeague, type RosterFile } from './createLeague';
import { deleteLeague, loadLeague, saveChanges, saveLeague } from './db';
import { applyPatch } from './patch';
import type { LeagueState } from './types';

export const CURRENT_LEAGUE_KEY = `${STORAGE_PREFIX}league`;
/** The picker and the league page listen for this to notice a change made in the same tab. */
const CHANGE_EVENT = 'bs-college-program-pick';

/** The real rosters are a separate chunk, fetched only when a league is being created. */
async function loadRoster(): Promise<RosterFile> {
  const file = await import('../data/roster.json');
  return file.default as unknown as RosterFile;
}

/** The real coaching staffs, fetched with the rosters. */
async function loadCoaches(): Promise<CoachesFile> {
  const file = await import('../data/coaches.json');
  return file.default as unknown as CoachesFile;
}

export async function startLeague(userProgramId: string): Promise<LeagueState> {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const [roster, coaches] = await Promise.all([loadRoster(), loadCoaches()]);
  const league = createLeague({ seed, userProgramId, roster, coaches, now: Date.now() });
  await saveLeague(league);
  // On the account from the start, not only after the first week is played. A no-op when signed out.
  scheduleLeaguePush(league);
  localStorage.setItem(CURRENT_LEAGUE_KEY, league.meta.id);
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return league;
}

/** The league this browser last opened, or null if there is none (or its data was cleared). */
export async function loadCurrentLeague(): Promise<LeagueState | null> {
  let id: string | null = null;
  try { id = localStorage.getItem(CURRENT_LEAGUE_KEY); } catch { /* storage can be blocked */ }
  const league = id ? await loadLeague(id) : null;
  if (!league) return null;
  // A league from when the player was his own head coach: his program gets its head coach, saved once.
  const program = league.programs.find(p => p.id === league.meta.userProgramId);
  if (!program?.staff || program.staff.HC) return league;
  try {
    const patch = fillHeadCoach(league, await loadCoaches());
    if (!patch) return league;
    await saveChanges(league.meta.id, patch);
    return applyPatch(league, patch);
  } catch {
    return league;
  }
}

/** Make another of this browser's leagues the open one. */
export function openLeague(leagueId: string): void {
  localStorage.setItem(CURRENT_LEAGUE_KEY, leagueId);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Delete a league from this browser for good. */
export async function removeLeague(leagueId: string): Promise<void> {
  cancelLeaguePush(leagueId);
  await deleteLeague(leagueId);
  try {
    if (localStorage.getItem(CURRENT_LEAGUE_KEY) === leagueId) localStorage.removeItem(CURRENT_LEAGUE_KEY);
  } catch { /* storage can be blocked */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
