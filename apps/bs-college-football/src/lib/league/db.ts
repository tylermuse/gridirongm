/**
 * Local persistence: a Dexie (IndexedDB) database with one table per kind of
 * row, never a whole-league blob (BUILD-SPEC section 6.2).
 *
 * Why tables: BS Football writes its entire league as one value on every
 * autosave, and at this game's size that is 36 MB in season 1 and 184 MB by
 * season 10 (Phase 0 spike). Here a week of games writes that week's stat
 * rows, game rows and standings rows, and nothing else.
 *
 * Every row carries its leagueId, and every primary key starts with it, so one
 * database holds any number of leagues and deleting one is a range delete.
 *
 * `games`, `boxScores`, `recruits`, `boards` and `history` are declared now so
 * the schema does not need a version bump the moment those features arrive;
 * nothing writes to them yet.
 */
import Dexie, { type Table } from 'dexie';
import type { CollegePlayer, LeagueMeta, LeagueState, PlayerSeasonStats, Program, Standing } from './types';

type InLeague<T> = T & { leagueId: string };

class CollegeDb extends Dexie {
  leagues!: Table<LeagueMeta, string>;
  programs!: Table<InLeague<Program>, [string, string]>;
  standings!: Table<InLeague<Standing>, [string, string, number]>;
  players!: Table<InLeague<CollegePlayer>, [string, string]>;
  playerSeasonStats!: Table<InLeague<PlayerSeasonStats>, [string, string, number]>;
  games!: Table<{ leagueId: string; id: string; season: number }, [string, string]>;
  boxScores!: Table<{ leagueId: string; id: string; season: number }, [string, string]>;
  recruits!: Table<{ leagueId: string; id: string }, [string, string]>;
  boards!: Table<{ leagueId: string; programId: string }, [string, string]>;
  history!: Table<{ leagueId: string; season: number }, [string, number]>;

  constructor() {
    super('bs-college');
    this.version(1).stores({
      leagues: 'id, updatedAt',
      programs: '[leagueId+id], leagueId',
      standings: '[leagueId+programId+season], leagueId',
      players: '[leagueId+id], leagueId, [leagueId+teamId]',
      playerSeasonStats: '[leagueId+playerId+season], leagueId',
      games: '[leagueId+id], leagueId, [leagueId+season]',
      boxScores: '[leagueId+id], leagueId, [leagueId+season]',
      recruits: '[leagueId+id], leagueId',
      boards: '[leagueId+programId], leagueId',
      history: '[leagueId+season], leagueId',
    });
  }
}

let instance: CollegeDb | null = null;
/** Opened on first use, so importing this module on the server is harmless. */
export function db(): CollegeDb {
  return (instance ??= new CollegeDb());
}

const LEAGUE_TABLES = ['programs', 'standings', 'players', 'playerSeasonStats', 'games', 'boxScores', 'recruits', 'boards', 'history'] as const;
const tag = <T extends object>(leagueId: string, rows: T[]): InLeague<T>[] => rows.map(r => ({ ...r, leagueId }));
const untag = <T extends { leagueId: string }>(rows: T[]): Omit<T, 'leagueId'>[] => rows.map(row => {
  const rest: Partial<T> = { ...row };
  delete rest.leagueId;
  return rest as Omit<T, 'leagueId'>;
});

/** Write every row of a league. Used at creation and when restoring a cloud snapshot. */
export async function saveLeague(state: LeagueState): Promise<void> {
  const d = db();
  const id = state.meta.id;
  await d.transaction('rw', [d.leagues, d.programs, d.standings, d.players, d.playerSeasonStats], async () => {
    await d.leagues.put(state.meta);
    await d.programs.bulkPut(tag(id, state.programs));
    await d.standings.bulkPut(tag(id, state.standings));
    await d.players.bulkPut(tag(id, state.players));
    await d.playerSeasonStats.bulkPut(tag(id, state.playerSeasonStats));
  });
}

/** Rows that changed since the last save. Anything left out is not touched. */
export interface LeaguePatch {
  meta?: LeagueMeta;
  programs?: Program[];
  standings?: Standing[];
  players?: CollegePlayer[];
  playerSeasonStats?: PlayerSeasonStats[];
}
export async function saveChanges(leagueId: string, patch: LeaguePatch): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.leagues, d.programs, d.standings, d.players, d.playerSeasonStats], async () => {
    if (patch.meta) await d.leagues.put(patch.meta);
    if (patch.programs?.length) await d.programs.bulkPut(tag(leagueId, patch.programs));
    if (patch.standings?.length) await d.standings.bulkPut(tag(leagueId, patch.standings));
    if (patch.players?.length) await d.players.bulkPut(tag(leagueId, patch.players));
    if (patch.playerSeasonStats?.length) await d.playerSeasonStats.bulkPut(tag(leagueId, patch.playerSeasonStats));
  });
}

export async function loadLeague(leagueId: string): Promise<LeagueState | null> {
  const d = db();
  const meta = await d.leagues.get(leagueId);
  if (!meta) return null;
  const [programs, standings, players, playerSeasonStats] = await Promise.all([
    d.programs.where('leagueId').equals(leagueId).toArray(),
    d.standings.where('leagueId').equals(leagueId).toArray(),
    d.players.where('leagueId').equals(leagueId).toArray(),
    d.playerSeasonStats.where('leagueId').equals(leagueId).toArray(),
  ]);
  return {
    meta,
    programs: untag(programs) as Program[],
    standings: untag(standings) as Standing[],
    players: untag(players) as CollegePlayer[],
    playerSeasonStats: untag(playerSeasonStats) as PlayerSeasonStats[],
  };
}

/** Leagues on this device, most recently played first. Reads the small meta rows only. */
export async function listLeagues(): Promise<LeagueMeta[]> {
  return db().leagues.orderBy('updatedAt').reverse().toArray();
}

export async function deleteLeague(leagueId: string): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.leagues, ...LEAGUE_TABLES.map(t => d[t])], async () => {
    await d.leagues.delete(leagueId);
    for (const t of LEAGUE_TABLES) await d[t].where('leagueId').equals(leagueId).delete();
  });
}
