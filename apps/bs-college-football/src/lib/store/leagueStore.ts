'use client';

/**
 * The open league, in memory, for every page under /league.
 *
 * Thin on purpose. The rules live in pure functions in lib/league that take a
 * league and return a LeaguePatch. `commit` applies the patch here and saves
 * the same patch, in one transaction, so memory and disk stay the same.
 *
 * The index is rebuilt whenever the league changes. Pages read players and
 * programs through it and never scan all 11,730 players while rendering.
 */
import { scheduleLeaguePush } from '../league/cloud';
import { useMemo } from 'react';
import { create } from 'zustand';
import { saveChanges } from '../league/db';
import { applyPatch } from '../league/patch';
import { advanceOffseason } from '../league/offseason';
import { advancePostseason } from '../league/postseason';
import { loadCurrentLeague } from '../league/session';
import { simWeek, type PlayedLive } from '../league/simWeek';
import type { CollegePlayer, Game, LeaguePatch, LeagueState, PlayerSeasonStats, Program, Standing } from '../league/types';

export interface LeagueIndex {
  playersById: Map<string, CollegePlayer>;
  programsById: Map<string, Program>;
  /** Each program's players, in no particular order. Use the program's depthChart for order. */
  rosterByProgram: Map<string, CollegePlayer[]>;
  /** This season's games by week. */
  gamesByWeek: Map<number, Game[]>;
  /** This season's games by program, in week order. */
  gamesByProgram: Map<string, Game[]>;
  /** This season's standing per program. */
  standingByProgram: Map<string, Standing>;
  /** This season's stat line per player. */
  statsByPlayer: Map<string, PlayerSeasonStats>;
}

export function buildIndex(league: LeagueState): LeagueIndex {
  const playersById = new Map<string, CollegePlayer>();
  const rosterByProgram = new Map<string, CollegePlayer[]>(league.programs.map(p => [p.id, []]));
  for (const player of league.players) {
    playersById.set(player.id, player);
    if (player.teamId) rosterByProgram.get(player.teamId)?.push(player);
  }
  const gamesByWeek = new Map<number, Game[]>();
  const gamesByProgram = new Map<string, Game[]>(league.programs.map(p => [p.id, []]));
  for (const game of [...league.games].sort((a, b) => a.week - b.week)) {
    if (game.season !== league.meta.season) continue;
    if (!gamesByWeek.has(game.week)) gamesByWeek.set(game.week, []);
    gamesByWeek.get(game.week)!.push(game);
    gamesByProgram.get(game.homeId)?.push(game);
    gamesByProgram.get(game.awayId)?.push(game);
  }
  const season = league.meta.season;
  return {
    playersById, rosterByProgram, programsById: new Map(league.programs.map(p => [p.id, p])), gamesByWeek, gamesByProgram,
    standingByProgram: new Map(league.standings.filter(s => s.season === season).map(s => [s.programId, s])),
    statsByPlayer: new Map(league.playerSeasonStats.filter(s => s.season === season).map(s => [s.playerId, s])),
  };
}

interface LeagueStore {
  league: LeagueState | null;
  index: LeagueIndex | null;
  /** 'idle' before the first load; 'none' when this browser has no open league. */
  status: 'idle' | 'loading' | 'ready' | 'none';
  /** A message for the player when the last change could not be saved. */
  error: string | null;
  load: () => Promise<void>;
  /** Save a change, then show it. Rejects, and changes nothing on screen, if the save fails. */
  commit: (patch: LeaguePatch) => Promise<void>;
  /** True while weeks are being simulated. */
  simming: boolean;
  /** Play one week, or every remaining week of the regular season. Each week is saved before the next starts. */
  sim: (toEnd?: boolean) => Promise<void>;
  /** Record a game the player played live, and play the rest of that week. Rejects if the save fails. */
  playLive: (outcome: PlayedLive) => Promise<void>;
  /** Play the next stage of the postseason, or run the next step of the offseason. */
  advance: () => Promise<void>;
  /** Forget the open league (after it is deleted or another is opened). */
  reset: () => void;
}

export const SAVE_FAILED = 'That change could not be saved. Your browser may be out of space or blocking storage for this site.';

export const useLeagueStore = create<LeagueStore>((set, get) => ({
  league: null, index: null, status: 'idle', error: null, simming: false,

  load: async () => {
    if (get().status === 'loading') return;
    set({ status: 'loading', error: null });
    try {
      const league = await loadCurrentLeague();
      set({ league, index: league ? buildIndex(league) : null, status: league ? 'ready' : 'none' });
    } catch (err) {
      console.error('[league] load failed', err);
      set({ league: null, index: null, status: 'none' });
    }
  },

  commit: async (patch) => {
    const league = get().league;
    if (!league) return;
    const stamped: LeaguePatch = { ...patch, meta: { ...(patch.meta ?? league.meta), updatedAt: Date.now() } };
    try {
      // Saved before it is shown, so the screen is never ahead of what a reload would bring back.
      await saveChanges(league.meta.id, stamped);
    } catch (err) {
      console.error('[league] save failed', err);
      set({ error: SAVE_FAILED });
      throw err;
    }
    const next = applyPatch(league, stamped);
    set({ league: next, index: buildIndex(next), error: null });
    scheduleLeaguePush(next);
  },

  sim: async (toEnd = false) => {
    if (get().simming) return;
    set({ simming: true });
    try {
      for (;;) {
        const league = get().league;
        const result = league && simWeek(league);
        if (!result) break;
        await get().commit(result.patch);
        if (!toEnd) break;
      }
    } catch {
      // commit has already put the message on screen; stop here with the last saved week showing.
    } finally {
      set({ simming: false });
    }
  },

  playLive: async (outcome) => {
    const league = get().league;
    if (get().simming || !league) return;
    set({ simming: true });
    try {
      const next = league.games.find(g => g.id === outcome.gameId);
      // The week moved on under the live game (simmed from another tab): recording it now would replay a played game.
      if (!next || next.played || next.season !== league.meta.season || next.week !== league.meta.week + 1) throw new Error('That game has already been played.');
      const result = simWeek(league, undefined, outcome);
      if (result) await get().commit(result.patch);
    } finally {
      set({ simming: false });
    }
  },

  advance: async () => {
    const league = get().league;
    if (get().simming || !league) return;
    set({ simming: true });
    try {
      const step = advancePostseason(league) ?? advanceOffseason(league);
      if (step) await get().commit(step.patch);
    } catch {
      // commit has already put the message on screen.
    } finally {
      set({ simming: false });
    }
  },

  reset: () => set({ league: null, index: null, status: 'idle', error: null }),
}));

/** What the season pages read: the open league and its lookups under short names. Null until a league is loaded. */
export interface LeagueView {
  league: LeagueState;
  user: Program;
  programs: Map<string, Program>;
  players: Map<string, CollegePlayer>;
  standings: Map<string, Standing>;
  stats: Map<string, PlayerSeasonStats>;
  /** This season's games in week order. */
  games: Game[];
  gamesByProgram: Map<string, Game[]>;
  gamesByWeek: Map<number, Game[]>;
}

export function useLeague(): LeagueView | null {
  const league = useLeagueStore(s => s.league);
  const index = useLeagueStore(s => s.index);
  return useMemo(() => {
    const user = league && index?.programsById.get(league.meta.userProgramId);
    if (!league || !index || !user) return null;
    return {
      league, user, programs: index.programsById, players: index.playersById, standings: index.standingByProgram,
      stats: index.statsByPlayer, games: [...index.gamesByWeek.values()].flat(), gamesByProgram: index.gamesByProgram, gamesByWeek: index.gamesByWeek,
    };
  }, [league, index]);
}

export const recordText = (s: Standing | undefined) => (s ? `${s.wins}-${s.losses}` : '0-0');
