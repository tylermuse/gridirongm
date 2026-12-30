/**
 * A season's draft class and its export file (docs/college/NEXT-BUILD.md step 11,
 * format in BUILD-SPEC section 9.1). The class is everyone who left for the
 * pros after a season, best draft grade first: the offseason's departures step
 * keeps the top DRAFT_EXPORT_SIZE of them in the save for this.
 *
 * The file is a superset of what BS Football's draft-class import already
 * reads, in an envelope. In-game ids never leave the save: each exported
 * player gets an `exportId`, minted once and kept, so exporting the same class
 * twice gives the same ids.
 */
import type { PlayerRatings } from '@bs/sport-football/types';
import { FINALIST, PLAYER_OF_THE_YEAR } from './awards';
import { rngFor } from './random';
import { DRAFT_EXPORT_SIZE, DRAFT_SLOTS } from './tuning';
import type { CollegePlayer, LeaguePatch, LeagueState, PlayerSeasonStats } from './types';

export const DRAFT_CLASS_FORMAT = 'bs-draft-class';
export const DRAFT_CLASS_VERSION = 1;

/** BS Football's CollegeStats shape (src/types/index.ts). */
export interface ExportedCollegeStats {
  seasons: number; gamesPlayed: number;
  passYards?: number; passTDs?: number; passINTs?: number;
  rushYards?: number; rushTDs?: number;
  recYards?: number; recTDs?: number; receptions?: number;
  tackles?: number; sacks?: number; interceptions?: number; forcedFumbles?: number;
  fieldGoalPct?: number;
}

export interface ExportedProspect {
  id: string;
  rank: number;
  firstName: string; lastName: string;
  position: string; subPosition?: string;
  age: number; college: string; classYear: string;
  height?: string; weight?: number;
  overall: number; potential: number;
  ratings: Omit<PlayerRatings, 'overall'>;
  collegeStats: ExportedCollegeStats;
  awards: { award: string; season: number }[];
  heismanWinner: boolean; heismanFinalist: boolean;
  personality?: string; discipline?: number;
  stars: number;
  coachedByUser: boolean;
}

export interface DraftClassFile {
  format: typeof DRAFT_CLASS_FORMAT;
  version: typeof DRAFT_CLASS_VERSION;
  source: { game: 'bs-college-football'; leagueId: string; leagueName: string; season: number; exportedAt: string };
  draftYear: number;
  prospects: ExportedProspect[];
}

/** Seasons that have a draft class in the save, newest first. */
export function draftClassSeasons(state: LeagueState): number[] {
  const seasons = new Set<number>();
  for (const p of state.players) if (p.departed && p.departed.draftGrade !== undefined && p.departed.reason !== 'left') seasons.add(p.departed.season);
  return [...seasons].sort((a, b) => b - a);
}

/** The class that left after `season`, best draft grade first. Rank is the index plus one. */
export function draftClassOf(state: LeagueState, season: number): CollegePlayer[] {
  return state.players
    .filter(p => p.departed?.season === season && p.departed.draftGrade !== undefined && p.departed.reason !== 'left')
    .sort((a, b) => b.departed!.draftGrade! - a.departed!.draftGrade! || a.id.localeCompare(b.id))
    // Award winners outside the class are kept in the save too, for the record books.
    .slice(0, DRAFT_EXPORT_SIZE);
}

/** Where a pro team would expect him to go, from his place in the class. */
export function projectedRound(rank: number): string {
  return rank > DRAFT_SLOTS ? 'Undrafted' : `Round ${Math.ceil(rank / (DRAFT_SLOTS / 7))}`;
}

/** Career totals across the seasons in the save, in BS Football's field names. Zeroes are left out. */
export function careerStats(player: CollegePlayer, rows: PlayerSeasonStats[]): ExportedCollegeStats {
  const sum = (key: keyof PlayerSeasonStats) => rows.reduce((total, row) => total + ((row[key] as number | undefined) ?? 0), 0);
  const out: ExportedCollegeStats = { seasons: Math.max(player.seasonsPlayed, rows.length), gamesPlayed: sum('gamesPlayed') };
  const set = (key: keyof ExportedCollegeStats, value: number) => { if (value) out[key] = Math.round(value * 10) / 10; };
  set('passYards', sum('passYards')); set('passTDs', sum('passTDs')); set('passINTs', sum('interceptions'));
  set('rushYards', sum('rushYards')); set('rushTDs', sum('rushTDs'));
  set('recYards', sum('receivingYards')); set('recTDs', sum('receivingTDs')); set('receptions', sum('receptions'));
  set('tackles', sum('tackles')); set('sacks', sum('sacks')); set('interceptions', sum('defensiveINTs')); set('forcedFumbles', sum('forcedFumbles'));
  const attempts = sum('fieldGoalAttempts');
  if (attempts) out.fieldGoalPct = Math.round((sum('fieldGoalsMade') / attempts) * 1000) / 10;
  return out;
}

/** A version-4-shaped uuid from the league's seed and the player's id: the same every time, with no clock or Math.random. */
export function exportIdFor(seed: number, playerId: string): string {
  const rng = rngFor(seed, 0, 0, `export:${playerId}`);
  const hex = Array.from({ length: 32 }, () => Math.floor(rng() * 16).toString(16));
  hex[12] = '4';
  hex[16] = (8 + Math.floor(rng() * 4)).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

export interface DraftClassExport {
  file: DraftClassFile;
  /** The export ids minted by this export. Empty when every player already had one. */
  patch: LeaguePatch;
}

/** Builds the export file for the class that left after `season`. `exportedAt` is passed in: the engine has no clock. */
export function buildDraftClassFile(state: LeagueState, season: number, exportedAt: string): DraftClassExport | null {
  const players = draftClassOf(state, season);
  if (!players.length) return null;
  const { meta } = state;
  const school = new Map(state.programs.map(p => [p.id, p.school]));
  const stats = new Map<string, PlayerSeasonStats[]>();
  for (const row of state.playerSeasonStats) { if (!stats.has(row.playerId)) stats.set(row.playerId, []); stats.get(row.playerId)!.push(row); }
  const minted: CollegePlayer[] = [];
  const prospects = players.map((p, i): ExportedProspect => {
    let id = p.exportId;
    if (!id) { id = exportIdFor(meta.seed, p.id); minted.push({ ...p, exportId: id }); }
    const { overall, ...ratings } = p.ratings;
    const awards = p.awards ?? [];
    const winner = awards.some(a => a.award === PLAYER_OF_THE_YEAR);
    return {
      id, rank: i + 1,
      firstName: p.firstName, lastName: p.lastName,
      position: p.position, ...(p.subPosition ? { subPosition: p.subPosition } : {}),
      age: p.age, college: school.get(p.departed!.programId) ?? '', classYear: p.classYear,
      ...(p.height ? { height: p.height } : {}), ...(p.weight ? { weight: p.weight } : {}),
      overall, potential: Math.max(p.potential, overall), ratings,
      collegeStats: careerStats(p, stats.get(p.id) ?? []),
      awards,
      heismanWinner: winner, heismanFinalist: winner || awards.some(a => a.award === FINALIST),
      ...(p.personality ? { personality: p.personality } : {}), ...(p.discipline !== undefined ? { discipline: p.discipline } : {}),
      stars: p.stars,
      coachedByUser: p.departed!.programId === meta.userProgramId,
    };
  });
  return {
    file: {
      format: DRAFT_CLASS_FORMAT, version: DRAFT_CLASS_VERSION,
      source: { game: 'bs-college-football', leagueId: meta.id, leagueName: meta.name, season, exportedAt },
      draftYear: season + 1,
      prospects,
    },
    patch: minted.length ? { players: minted } : {},
  };
}

/** A safe file name: bs-draft-class-2027-boise-state.json. */
export function draftClassFileName(file: DraftClassFile): string {
  const slug = file.source.leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `bs-draft-class-${file.draftYear}${slug ? `-${slug}` : ''}.json`;
}
