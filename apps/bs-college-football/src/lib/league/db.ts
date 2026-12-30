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
 * `recruits` and `boards` are declared now so
 * the schema does not need a version bump the moment those features arrive;
 * nothing writes to them yet.
 */
import Dexie, { type Table } from 'dexie';
import { migrateLeague } from './migrate';
import type { BoxScore, CollegePlayer, Game, HistoryRow, LeagueMeta, LeaguePatch, LeagueState, PlayerSeasonStats, Program, Recruit, RecruitingBoard, Standing } from './types';

type InLeague<T> = T & { leagueId: string };

class CollegeDb extends Dexie {
  leagues!: Table<LeagueMeta, string>;
  programs!: Table<InLeague<Program>, [string, string]>;
  standings!: Table<InLeague<Standing>, [string, string, number]>;
  players!: Table<InLeague<CollegePlayer>, [string, string]>;
  playerSeasonStats!: Table<InLeague<PlayerSeasonStats>, [string, string, number]>;
  games!: Table<InLeague<Game>, [string, string]>;
  boxScores!: Table<InLeague<BoxScore>, [string, string]>;
  recruits!: Table<InLeague<Recruit>, [string, string]>;
  boards!: Table<InLeague<RecruitingBoard>, [string, string]>;
  history!: Table<InLeague<HistoryRow>, [string, number]>;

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

/**
 * Write a patch: the rows given are added or replaced, the ids in deletePlayers
 * are removed, and nothing else is touched. One transaction, so a change is
 * saved whole or not at all.
 */
export async function saveChanges(leagueId: string, patch: LeaguePatch): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.leagues, d.programs, d.standings, d.players, d.playerSeasonStats, d.games, d.boxScores, d.history, d.recruits, d.boards], async () => {
    if (patch.meta) await d.leagues.put(patch.meta);
    if (patch.programs?.length) await d.programs.bulkPut(tag(leagueId, patch.programs));
    if (patch.standings?.length) await d.standings.bulkPut(tag(leagueId, patch.standings));
    if (patch.players?.length) await d.players.bulkPut(tag(leagueId, patch.players));
    if (patch.playerSeasonStats?.length) await d.playerSeasonStats.bulkPut(tag(leagueId, patch.playerSeasonStats));
    if (patch.games?.length) await d.games.bulkPut(tag(leagueId, patch.games));
    if (patch.boxScores?.length) await d.boxScores.bulkPut(tag(leagueId, patch.boxScores));
    if (patch.history?.length) await d.history.bulkPut(tag(leagueId, patch.history));
    if (patch.recruits?.length) await d.recruits.bulkPut(tag(leagueId, patch.recruits));
    if (patch.boards?.length) await d.boards.bulkPut(tag(leagueId, patch.boards));
    const keys = (ids: string[]) => ids.map(id => [leagueId, id] as [string, string]);
    if (patch.deletePlayers?.length) await d.players.bulkDelete(keys(patch.deletePlayers));
    if (patch.deletePlayerStats?.length) await d.playerSeasonStats.bulkDelete(patch.deletePlayerStats.map(s => [leagueId, s.playerId, s.season] as [string, string, number]));
    if (patch.deleteGames?.length) await d.games.bulkDelete(keys(patch.deleteGames));
    if (patch.deleteBoxScores?.length) await d.boxScores.bulkDelete(keys(patch.deleteBoxScores));
    if (patch.deleteRecruits?.length) await d.recruits.bulkDelete(keys(patch.deleteRecruits));
  });
}

/** Write every row of a league. Used at creation and when restoring a cloud snapshot. */
export function saveLeague(state: LeagueState): Promise<void> {
  return saveChanges(state.meta.id, state);
}

export async function loadLeague(leagueId: string): Promise<LeagueState | null> {
  const d = db();
  const meta = await d.leagues.get(leagueId);
  if (!meta) return null;
  const [programs, standings, players, playerSeasonStats, games, boxScores, history, recruits, boards] = await Promise.all([
    d.programs.where('leagueId').equals(leagueId).toArray(),
    d.standings.where('leagueId').equals(leagueId).toArray(),
    d.players.where('leagueId').equals(leagueId).toArray(),
    d.playerSeasonStats.where('leagueId').equals(leagueId).toArray(),
    d.games.where('leagueId').equals(leagueId).toArray(),
    d.boxScores.where('leagueId').equals(leagueId).toArray(),
    d.history.where('leagueId').equals(leagueId).toArray(),
    d.recruits.where('leagueId').equals(leagueId).toArray(),
    d.boards.where('leagueId').equals(leagueId).toArray(),
  ]);
  const state: LeagueState = {
    meta,
    programs: untag(programs) as Program[],
    standings: untag(standings) as Standing[],
    players: untag(players) as CollegePlayer[],
    playerSeasonStats: untag(playerSeasonStats) as PlayerSeasonStats[],
    games: untag(games) as Game[],
    boxScores: untag(boxScores) as BoxScore[],
    history: (untag(history) as HistoryRow[]).sort((a, b) => a.season - b.season),
    recruits: (untag(recruits) as Recruit[]).sort((a, b) => a.rank - b.rank),
    boards: untag(boards) as RecruitingBoard[],
  };
  // A league saved by an older version of the game is brought up to date once, here, and written back.
  const migrated = migrateLeague(state);
  if (!migrated) return state;
  await saveChanges(leagueId, migrated.patch);
  return migrated.state;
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
