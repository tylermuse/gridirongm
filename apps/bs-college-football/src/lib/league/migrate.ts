/**
 * Brings a league saved by an older version of the game up to the current
 * shape. Runs when a league is loaded from the browser or from a snapshot.
 * Returns null when there is nothing to do.
 *
 * Add a step for each SCHEMA_VERSION bump, and never remove one: a player can
 * come back to a league of any age.
 */
import { applyPatch } from './patch';
import { rngFor } from './random';
import { buildSchedule } from './schedule';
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

  patch.meta = { ...state.meta, schemaVersion: SCHEMA_VERSION };
  return { state: applyPatch(state, patch), patch };
}
