/**
 * Brings a league saved by an older version of the game up to the current
 * shape. Runs when a league is loaded from the browser or from a snapshot.
 * Returns null when there is nothing to do.
 *
 * Add a step for each SCHEMA_VERSION bump, and never remove one: a player can
 * come back to a league of any age.
 */
import { applyPatch, mergePatches } from './patch';
import { rngFor } from './random';
import { buildSchedule } from './schedule';
import { openRecruiting } from './recruiting';
import { generateRecruitClass } from './recruits';
import { SCHEMA_VERSION, type CollegePlayer, type LeaguePatch, type LeagueState } from './types';

export function migrateLeague(state: LeagueState): { state: LeagueState; patch: LeaguePatch } | null {
  const from = state.meta.schemaVersion ?? 1;
  if (from >= SCHEMA_VERSION) return null;
  const patch: LeaguePatch = {};

  if (from < 2) {
    // Redshirts no longer exist: drop the field from every player.
    patch.players = state.players.map(p => {
      const { redshirted: _redshirted, ...rest } = p as CollegePlayer & { redshirted?: boolean };
      void _redshirted;
      return rest;
    });
  }

  if (from < 3 && !state.games.some(g => g.season === state.meta.season)) {
    // Leagues from before schedules existed get this season's. The stream comes from the league's seed, so it is the same every time.
    patch.games = buildSchedule(state.programs, state.meta.season, rngFor(state.meta.seed, state.meta.season, 0, 'schedule'));
  }

  let nextId = state.meta.nextId;
  if (from < 4 && !(state.recruits ?? []).length) {
    // Leagues from before recruiting existed get this season's class, from the league's seed like everything else.
    const made = generateRecruitClass(state.meta.seed, state.meta.season, state.programs, state.players, nextId);
    patch.recruits = made.recruits; nextId = made.nextId;
  }

  patch.meta = { ...state.meta, nextId, schemaVersion: SCHEMA_VERSION };
  if (from < 5) {
    // Recruiting opens: each prospect gets the week he is ready to decide, and during a season every program opens its board.
    const rng = rngFor(state.meta.seed, state.meta.season, 0, 'decides');
    patch.recruits = (patch.recruits ?? state.recruits ?? []).map(r => ({ ...r, decides: r.decides ?? 2 + Math.floor(rng() * 11) }));
    const next = applyPatch({ ...state, boards: state.boards ?? [] }, patch);
    const open = next.meta.phase === 'preseason' || next.meta.phase === 'regular' ? openRecruiting(next) : { boards: [] };
    const merged = mergePatches(patch, open);
    return { state: applyPatch(next, open), patch: merged };
  }
  return { state: applyPatch(state, patch), patch };
}
