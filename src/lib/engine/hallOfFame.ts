/**
 * League Hall of Fame (Player Arcs): who gets in, and with what score.
 *
 * Pure. The score is worked out from the save (season logs, awards, titles);
 * the only things stored are the inductions themselves (`hallOfFame`) and the
 * class the user has not looked at yet (`pendingHofClass`).
 */

import type { LeagueState, Player, PlayerStats } from '@/types';
import { allLeagueScore } from './awards';
import { seasonLine } from './gmStorylines';

export interface HofEntry {
  playerId: string;
  name: string;
  position: string;
  /** The class he went in with: the season that was starting when he was inducted. */
  inductedSeason: number;
  /** Teams he has a season for in the save, in the order he played for them. */
  teams: string[];
  score: number;
  /** A few lines for his card, most impressive first. */
  highlights: string[];
}

export type HofState = Pick<LeagueState, 'season' | 'players' | 'champions' | 'seasonHistory'> & { hallOfFame?: HofEntry[] };

/* ─── Tunables ─── */

/** Seasons a player sits out before he can be inducted, once the league is established. */
export const HOF_WAIT = 3;
/** A league with this many finished seasons or fewer inducts after one season out; up to twice this, after two. */
export const HOF_YOUNG_SEASONS = 3;
/** The score a player needs. A strong starter earns about 10 a season, so this is ten such seasons, or fewer with awards. */
export const HOF_THRESHOLD = 100;
/** Most players inducted in one class. */
export const HOF_CLASS_MAX = 5;
/** A player who keeps missing drops off the ballot this many seasons after his last one. */
export const HOF_BALLOT_SEASONS = 15;
/** A title counts for a player who appeared in at least this many games that season. */
export const HOF_TITLE_GAMES = 8;
/** No one season is worth more than this, however big. */
const SEASON_CAP = 20;
/** Seasons from before the save have no stats; each is credited at this share of his average season in it. */
const PRE_SAVE_RATE = 0.75;

/**
 * What `allLeagueScore` gives at each position for a replacement-level season
 * (worth nothing here) and for a strong starter's season, about top ten in
 * the league (worth 10). The scales differ a lot between positions, and at
 * some (line, punter) nearly everyone scores alike, so each season is placed
 * between its own position's two marks. Measured on a simulated 2026 season.
 */
export const SEASON_SCALE: Record<string, { replacement: number; strong: number }> = {
  QB: { replacement: 180, strong: 310 },
  RB: { replacement: 90, strong: 260 },
  WR: { replacement: 110, strong: 290 },
  TE: { replacement: 60, strong: 185 },
  OL: { replacement: 23, strong: 31 },
  DL: { replacement: 60, strong: 105 },
  LB: { replacement: 75, strong: 178 },
  CB: { replacement: 75, strong: 138 },
  S: { replacement: 80, strong: 149 },
  K: { replacement: 135, strong: 165 },
  P: { replacement: 70, strong: 76 },
};

const AWARD_POINTS: Record<string, number> = {
  'MVP': 25,
  'Offensive POY': 15,
  'Defensive POY': 15,
  'All-League 1st Team': 10,
  'Championship MVP': 8,
  'All-League 2nd Team': 5,
  'Offensive ROY': 3,
  'Defensive ROY': 3,
};
const TITLE_POINTS = 4;

/** How long a retired player waits, given how many seasons the save has finished. */
export function hofWait(seasonsPlayed: number): number {
  if (seasonsPlayed <= HOF_YOUNG_SEASONS) return 1;
  if (seasonsPlayed <= HOF_YOUNG_SEASONS * 2) return Math.min(2, HOF_WAIT);
  return HOF_WAIT;
}

interface Line { season: number; teamId: string; stats: PlayerStats }

function lines(player: Player): Line[] {
  return (player.seasonLog ?? [])
    .filter(e => e?.stats && e.stats.gamesPlayed > 0)
    .sort((a, b) => a.season - b.season);
}

function sum(ls: Line[]): PlayerStats | null {
  if (!ls.length) return null;
  const total: Record<string, number> = {};
  for (const l of ls) {
    for (const [k, v] of Object.entries(l.stats)) {
      if (typeof v === 'number') total[k] = (total[k] ?? 0) + v;
    }
  }
  return total as unknown as PlayerStats;
}

const times = (n: number, what: string) => (n === 1 ? what : `${n}× ${what}`);

export interface HofCase {
  playerId: string;
  score: number;
  /** His last season with stats in the save. */
  lastSeason: number;
  seasons: number;
  /** Seasons from before the save that the score gives part credit for. */
  preSaveSeasons: number;
  titles: number[];
  teams: string[];
  highlights: string[];
}

/** A player's Hall of Fame case, or null when the save has no season for him. */
export function hofCase(player: Player, champions: { season: number; teamId: string }[]): HofCase | null {
  const ls = lines(player);
  if (!ls.length) return null;
  const scale = SEASON_SCALE[player.position] ?? { replacement: 60, strong: 150 };

  let seasonPts = 0;
  for (const l of ls) {
    const value = (10 * (allLeagueScore({ ...player, stats: l.stats }) - scale.replacement)) / (scale.strong - scale.replacement);
    seasonPts += Math.max(0, Math.min(SEASON_CAP, value));
  }
  // `experience` counts seasons finished before his last one.
  const preSaveSeasons = Math.max(0, (player.experience ?? 0) + 1 - ls.length);
  const preSavePts = preSaveSeasons * (seasonPts / ls.length) * PRE_SAVE_RATE;

  const awards = player.awards ?? [];
  const awardPts = awards.reduce((n, a) => n + (AWARD_POINTS[a.award] ?? 0), 0);
  const titles = champions
    .filter(c => ls.some(l => l.season === c.season && l.teamId === c.teamId && l.stats.gamesPlayed >= HOF_TITLE_GAMES))
    .map(c => c.season)
    .sort((a, b) => a - b);

  const count = (name: string) => awards.filter(a => a.award === name).length;
  const allLeague = count('All-League 1st Team') + count('All-League 2nd Team');
  const highlights: string[] = [];
  if (count('MVP')) highlights.push(times(count('MVP'), 'MVP'));
  if (count('Offensive POY')) highlights.push(times(count('Offensive POY'), 'Offensive Player of the Year'));
  if (count('Defensive POY')) highlights.push(times(count('Defensive POY'), 'Defensive Player of the Year'));
  if (titles.length) highlights.push(titles.length === 1 ? 'Champion' : `${titles.length}× champion`);
  if (count('Championship MVP')) highlights.push(times(count('Championship MVP'), 'Championship MVP'));
  if (allLeague) highlights.push(times(allLeague, 'All-League'));
  const total = sum(ls);
  const line = total ? seasonLine(player, total) : null;
  if (line) highlights.push(line);
  const career = ls.length + preSaveSeasons;
  highlights.push(`${career} season${career === 1 ? '' : 's'}`);

  const teams: string[] = [];
  for (const l of ls) if (!teams.includes(l.teamId)) teams.push(l.teamId);

  return {
    playerId: player.id,
    score: Math.round(seasonPts + preSavePts + awardPts + titles.length * TITLE_POINTS),
    lastSeason: ls[ls.length - 1].season,
    seasons: ls.length,
    preSaveSeasons,
    titles,
    teams,
    highlights: highlights.slice(0, 5),
  };
}

/**
 * The retired players who can be voted on for the class inducted after
 * `state.season`, best case first. Call it with the league as it stands once
 * that season's stats are in the season logs.
 */
export function hofBallot(state: HofState): HofCase[] {
  const wait = hofWait(state.seasonHistory?.length ?? 0);
  const inducted = new Set((state.hallOfFame ?? []).map(e => e.playerId));
  const out: HofCase[] = [];
  for (const p of state.players) {
    if (!p.retired || inducted.has(p.id)) continue;
    const c = hofCase(p, state.champions ?? []);
    if (!c) continue;
    const seasonsOut = state.season - c.lastSeason;
    if (seasonsOut < wait || seasonsOut > HOF_BALLOT_SEASONS) continue;
    out.push(c);
  }
  return out.sort((a, b) => b.score - a.score || a.playerId.localeCompare(b.playerId));
}

/** The class inducted after `state.season`: the best cases over the bar, at most five. May be empty. */
export function inductClass(state: HofState, classSeason: number): HofEntry[] {
  const byId = new Map(state.players.map(p => [p.id, p]));
  return hofBallot(state)
    .filter(c => c.score >= HOF_THRESHOLD)
    .slice(0, HOF_CLASS_MAX)
    .map(c => {
      const p = byId.get(c.playerId)!;
      return {
        playerId: c.playerId,
        name: `${p.firstName} ${p.lastName}`,
        position: p.position,
        inductedSeason: classSeason,
        teams: c.teams,
        score: c.score,
        highlights: c.highlights,
      };
    });
}

/** He played for this team in the save, or it drafted him. */
export function isYourGuy(entry: HofEntry, player: Player | undefined, teamId: string | null | undefined): boolean {
  if (!teamId) return false;
  return entry.teams.includes(teamId) || player?.draftTeamId === teamId;
}
