/**
 * Brings a league saved by an older version of the game up to the current
 * shape. Runs when a league is loaded from the browser or from a snapshot.
 * Returns null when there is nothing to do.
 *
 * Add a step for each SCHEMA_VERSION bump, and never remove one: a player can
 * come back to a league of any age.
 */
import { applyPatch } from './patch';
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

  patch.meta = { ...state.meta, schemaVersion: SCHEMA_VERSION };
  return { state: applyPatch(state, patch), patch };
}
