/**
 * Draft-class files, for both import screens on the Draft page.
 *
 * Two formats are read:
 *  - a bare array of prospects, the only format until now. It is passed
 *    through untouched, so an old file imports exactly as it always has.
 *  - a `bs-draft-class` v1 file from BS College Football: the same prospects
 *    with more fields, in an envelope (docs/college/BUILD-SPEC.md section 9.1).
 *
 * A v1 class comes from another game with its own rating scale, so it is
 * re-mapped by rank before import: the prospect ranked i is scaled toward the
 * OVR a generated class has at slot i. The best prospect stays the best and
 * every prospect keeps the shape of his ratings, but a strong college league
 * cannot hand this one fifteen 85-OVR rookies. God Mode can turn that off.
 */
import { recalculateOvr } from './playerGen';
import type { CollegeCareer, ImportedProspect, PersonalityTrait, Player, PlayerRatings, Position, SubPosition } from '@/types';

export const DRAFT_CLASS_FORMAT = 'bs-draft-class';

export interface DraftClassSource { game?: string; leagueId?: string; leagueName?: string; season?: number; exportedAt?: string }

export interface DraftClassRead {
  /** True for a `bs-draft-class` file; false for a bare array. */
  isV1: boolean;
  /** The prospect entries, not yet validated: both screens do their own checks, as before. */
  prospects: unknown[];
  draftYear?: number;
  source?: DraftClassSource;
}

/** The prospects inside parsed JSON: a bare array (returned as is) or a v1 file's `prospects`. Null for anything else. */
export function readDraftClassJson(data: unknown): DraftClassRead | null {
  if (Array.isArray(data)) return { isV1: false, prospects: data };
  if (!data || typeof data !== 'object') return null;
  const file = data as { format?: unknown; version?: unknown; prospects?: unknown; draftYear?: unknown; source?: unknown };
  if (file.format !== DRAFT_CLASS_FORMAT || !Array.isArray(file.prospects)) return null;
  // A later version may add fields; the ones read here are the v1 ones, so it is read the same way.
  return {
    isV1: true,
    prospects: file.prospects,
    draftYear: typeof file.draftYear === 'number' ? file.draftYear : undefined,
    source: file.source && typeof file.source === 'object' ? (file.source as DraftClassSource) : undefined,
  };
}

/** "Boise State 2026 (BS College Football, 2026 season)" for the import screens. */
export function describeSource(read: DraftClassRead): string | null {
  if (!read.isV1) return null;
  const from = read.source?.game === 'bs-college-football' ? 'BS College Football' : 'another game';
  const name = read.source?.leagueName ? `“${read.source.leagueName}”` : 'a league';
  return `From ${from}: ${name}${read.source?.season ? `, ${read.source.season} season` : ''}.`;
}

/**
 * Average OVR of a generated class at each of its 224 slots, best first: 60
 * runs of generateDraftClass(224), then made non-increasing (kickers and
 * punters sit at the very end of a generated class with a higher OVR than the
 * players before them; an imported class is ranked on merit all the way down).
 * tests/integration/football-draft-class-file.test.ts fails if generation
 * drifts more than 2 OVR from this at slots 1, 32, 100 and 224.
 */
export const DRAFT_SLOT_TARGET_OVR: readonly number[] = [
  74.8, 73.3, 72.7, 71.3, 71.2, 70.7, 70, 68.8, 67.9, 67.3, 67, 67, 66.2, 65.7, 65.7, 65.7, 65.7, 65.7, 65.1, 64.8, 64.2, 64.2, 64.2, 63.9, 63.3, 62.7, 62.7, 62.3,
  62.3, 62.3, 62.3, 62.3, 62.1, 61.6, 61.6, 61.6, 61.6, 61.2, 61.2, 60.4, 60.4, 60.4, 60.4, 60.4, 60.2, 60.1, 59.6, 59.1, 58.8, 58.8, 58.7, 58.6, 58.6, 58.6, 58.6, 58.6,
  58.6, 58.6, 58.4, 58.4, 58.1, 57.8, 57.2, 56.9, 56.6, 56.6, 56, 56, 56, 56, 56, 56, 56, 56, 55.8, 55.8, 55.8, 55.8, 55.7, 55.1, 54.3, 53.6, 53.5, 53.5,
  53.5, 53.5, 53.5, 53.5, 53.5, 53.5, 53.5, 53.5, 53.5, 53.5, 53.3, 52.9, 52.5, 51.9, 51.9, 51.6, 51.6, 51.5, 51.4, 51.3, 51.3, 51.3, 51.3, 51.3, 51.3, 51.3, 51.3, 51,
  50.4, 50.4, 49.8, 49.4, 49.4, 49.4, 49.2, 49.2, 49.2, 49.2, 48.9, 48.9, 48.9, 48.9, 48.9, 48.8, 48.4, 48.1, 48.1, 47.9, 47.4, 47, 47, 47, 46.7, 46.7, 46.7, 46.7,
  46.7, 46.7, 46.6, 46.6, 46.6, 46.3, 45.5, 44.8, 44.5, 44.5, 44.5, 44.5, 44.5, 44.5, 44.5, 44.5, 44.5, 44.5, 44.5, 44.4, 43.9, 43.7, 43.7, 42.7, 42.7, 42.5, 42.5, 42.2,
  42.2, 41.8, 41.8, 41.8, 41.8, 41.8, 41.6, 41.6, 41.4, 41.4, 41, 40.4, 40.1, 40, 40, 40, 39.9, 39.6, 39.1, 39.1, 39.1, 38.9, 38.4, 38.2, 38, 38, 37.9, 37.8,
  37.8, 37.7, 37.6, 36.7, 36.7, 36.6, 36.1, 35.5, 35.4, 34.7, 34.7, 34, 34, 33.8, 33.5, 33.5, 33.4, 33.1, 33.1, 33.1, 33.1, 33.1, 33.1, 33.1, 33.1, 33.1, 33.1, 33.1,
];
/** How far from the slot's target a re-mapped prospect may sit. */
export const REMAP_TOLERANCE = 4;

const RATING_KEYS: (keyof Omit<PlayerRatings, 'overall'>)[] = [
  'speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking',
];
const POSITION_SET = new Set<string>(['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P']);

/** The target OVR for the prospect ranked `rank` (1 is best). Past the last slot, the last slot's target holds. */
export function targetOvrForRank(rank: number): number {
  return DRAFT_SLOT_TARGET_OVR[Math.min(DRAFT_SLOT_TARGET_OVR.length, Math.max(1, Math.round(rank))) - 1];
}

function scaled(ratings: Partial<PlayerRatings>, factor: number): Partial<PlayerRatings> {
  const out: Partial<PlayerRatings> = {};
  // 20 to 99 is the range the importer holds ratings to.
  for (const key of RATING_KEYS) if (typeof ratings[key] === 'number') out[key] = Math.max(20, Math.min(99, Math.round((ratings[key] as number) * factor)));
  return out;
}
const ovrOf = (ratings: Partial<PlayerRatings>, position: Position) => recalculateOvr({ overall: 0, ...Object.fromEntries(RATING_KEYS.map(k => [k, ratings[k] ?? 50])) } as PlayerRatings, position);

/**
 * Re-maps a ranked class onto this league's scale. Prospects are taken in
 * exported rank order (file order where a rank is missing). One already
 * within REMAP_TOLERANCE of his slot's target is left alone; anyone else has
 * every rating scaled by one factor until his OVR reaches the nearer edge of
 * that band, and his potential scaled by the same change. Returns new
 * objects with `rank` filled in.
 */
export function remapByRank(prospects: ImportedProspect[]): ImportedProspect[] {
  const ordered = prospects.map((p, i) => ({ p, i })).sort((a, b) => (a.p.rank ?? a.i + 1) - (b.p.rank ?? b.i + 1) || a.i - b.i);
  return ordered.map(({ p }, slot) => {
    const rank = slot + 1;
    if (!POSITION_SET.has(p.position)) return { ...p, rank };
    const target = targetOvrForRank(rank);
    const hasRatings = !!p.ratings && RATING_KEYS.every(k => typeof p.ratings![k] === 'number');
    const current = hasRatings ? ovrOf(p.ratings!, p.position) : p.overall;
    if (current === undefined || !Number.isFinite(current) || current <= 0) return { ...p, rank };
    // Aim half a point inside the band: OVR is a whole number, and aiming at the edge itself can stall one point outside it.
    const edge = REMAP_TOLERANCE - 0.5;
    const goal = current > target + REMAP_TOLERANCE ? target + edge : current < target - REMAP_TOLERANCE ? target - edge : null;
    if (goal === null) return { ...p, rank };
    if (!hasRatings) {
      const overall = Math.round(goal);
      return { ...p, rank, overall, ...(p.potential !== undefined ? { potential: Math.max(overall, Math.min(99, Math.round(p.potential * (overall / current)))) } : {}) };
    }
    // Rounding means one pass can land a point outside the band, so the factor is corrected a few times. A result
    // inside the band beats one outside it; between two on the same side of that line, the one nearer the edge wins.
    const inBand = (ovr: number) => Math.abs(ovr - target) <= REMAP_TOLERANCE;
    let factor = goal / current, best = scaled(p.ratings!, factor), bestOvr = ovrOf(best, p.position);
    for (let pass = 0, lastOvr = bestOvr; pass < 12 && !(inBand(bestOvr) && Math.abs(bestOvr - goal) <= 0.5); pass++) {
      factor *= goal / Math.max(1, lastOvr);
      const next = scaled(p.ratings!, factor), nextOvr = ovrOf(next, p.position);
      lastOvr = nextOvr;
      if (inBand(nextOvr) !== inBand(bestOvr) ? inBand(nextOvr) : Math.abs(nextOvr - goal) < Math.abs(bestOvr - goal)) { best = next; bestOvr = nextOvr; }
    }
    return {
      ...p, rank, ratings: best, overall: bestOvr,
      ...(p.potential !== undefined ? { potential: Math.max(bestOvr, Math.min(99, Math.round(p.potential * (bestOvr / current)))) } : {}),
    };
  });
}

const PERSONALITIES = new Set<string>(['irrational_confidence', 'steady', 'pressure_fold', 'clutch']);
const SUB_POSITIONS: Partial<Record<Position, readonly string[]>> = { OL: ['OT', 'OG', 'C'], DL: ['EDGE', 'DT'], LB: ['MLB', 'OLB'], S: ['FS', 'SS'], RB: ['RB', 'FB'] };
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Copies a v1 prospect's college story onto the player the importer has just
 * built: real stats, awards, size, sub-position, personality, discipline, and
 * whether the user coached him. A prospect from an old file has none of these
 * fields, so this does nothing for it. Makes no random calls.
 */
export function carryCollegeStory(player: Player, prospect: ImportedProspect): void {
  if (typeof prospect.height === 'string' && prospect.height) player.height = prospect.height;
  if (num(prospect.weight) && prospect.weight > 100) player.weight = Math.round(prospect.weight);
  if (prospect.collegeStats && typeof prospect.collegeStats === 'object' && num(prospect.collegeStats.gamesPlayed)) player.collegeStats = { ...prospect.collegeStats };
  if (prospect.heismanWinner === true) { player.heismanWinner = true; player.heismanFinalist = true; }
  else if (prospect.heismanFinalist === true) player.heismanFinalist = true;
  if (typeof prospect.personality === 'string' && PERSONALITIES.has(prospect.personality)) player.personality = prospect.personality as PersonalityTrait;
  if (num(prospect.discipline)) player.discipline = Math.max(0, Math.min(100, Math.round(prospect.discipline)));
  if (typeof prospect.subPosition === 'string' && SUB_POSITIONS[player.position]?.includes(prospect.subPosition)) player.subPosition = prospect.subPosition as SubPosition;
  const awards = Array.isArray(prospect.awards)
    ? prospect.awards.filter(a => a && typeof a.award === 'string' && num(a.season)).slice(0, 20).map(a => ({ award: a.award.slice(0, 80), season: a.season }))
    : [];
  const career: CollegeCareer = {
    ...(typeof prospect.id === 'string' ? { exportId: prospect.id.slice(0, 64) } : {}),
    ...(prospect.coachedByUser === true ? { coachedByUser: true } : {}),
    ...(num(prospect.stars) ? { stars: Math.max(1, Math.min(5, Math.round(prospect.stars))) } : {}),
    ...(typeof prospect.classYear === 'string' ? { classYear: prospect.classYear.slice(0, 4) } : {}),
    ...(awards.length ? { awards } : {}),
  };
  if (Object.keys(career).length) player.collegeCareer = career;
}
