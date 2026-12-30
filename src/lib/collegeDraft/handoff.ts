/**
 * The BS Football end of "Play this draft in BS Football": a draft class sent
 * over from BS College Football by @bs/core/draft-class-handoff. No store
 * import here, so the page and tests can use it without pulling in the game.
 */
import { readDraftClassJson } from '@/lib/engine/draftClassFile';
import type { ImportedProspect } from '@/types';

/** Where the college game is served. A class from any other address is ignored. */
const COLLEGE_ORIGINS = ['https://bs-college-football.com', 'https://bs-college-football.vercel.app'];

export function isCollegeOrigin(origin: string): boolean {
  if (COLLEGE_ORIGINS.includes(origin)) return true;
  // Development: the college app on another port of this machine.
  return process.env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d+$/.test(origin);
}

/** Same file the home page's real-season start, the trade machine and the mock draft use. */
export const COLLEGE_DRAFT_ROSTER_URL = '/rosters/FBGM_NFL_Roster_2026_Updated.json';
/** The class as it arrived, kept for this tab so a reload does not lose it. */
export const COLLEGE_CLASS_KEY = 'bs-college-class';

const POSITIONS = new Set(['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P']);
const named = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export interface CollegeClass {
  /** The entries the importer can use, in file order, ratings as the college game has them. */
  prospects: ImportedProspect[];
  leagueName?: string;
  /** The college season the class left after. */
  season?: number;
  /** The draft the college game says it is for (season + 1). */
  draftYear?: number;
}

/** Reads a serialized `bs-draft-class` file. Null for anything else, or a file with no usable prospect. */
export function readCollegeClass(json: string): CollegeClass | null {
  try {
    const read = readDraftClassJson(JSON.parse(json));
    if (!read?.isV1) return null;
    const prospects = (read.prospects as (Partial<ImportedProspect> | null)[])
      .filter((p): p is ImportedProspect => !!p && named(p.firstName) && named(p.lastName) && POSITIONS.has(p.position as string));
    if (prospects.length === 0) return null;
    return {
      prospects,
      leagueName: named(read.source?.leagueName) ? read.source.leagueName.slice(0, 120) : undefined,
      season: typeof read.source?.season === 'number' ? read.source.season : undefined,
      draftYear: read.draftYear,
    };
  } catch {
    return null;
  }
}

/** "the 2027 draft class from “USC”" */
export function describeCollegeClass(cls: CollegeClass): string {
  return `the ${cls.draftYear ? `${cls.draftYear} ` : ''}draft class${cls.leagueName ? ` from “${cls.leagueName}”` : ''}`;
}
