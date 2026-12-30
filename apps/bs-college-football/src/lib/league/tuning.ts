/**
 * Game-design numbers in one place (docs/college/NEXT-BUILD.md section 5).
 * Changing how the league plays should be an edit here, not a hunt.
 */

/** Conferences whose teams play nine conference games. Everyone else plays eight (or everyone once, if smaller). */
export const NINE_GAME_CONFERENCES: readonly string[] = ['Big Ten', 'SEC', 'Big 12', 'ACC'];
export const DEFAULT_CONFERENCE_GAMES = 8;

/** The four power conferences. Each of their teams plays at least one other power team out of conference. */
export const POWER_CONFERENCES: readonly string[] = ['Big Ten', 'SEC', 'Big 12', 'ACC'];
/** Independents treated as power teams for scheduling. */
export const POWER_INDEPENDENTS: readonly string[] = ['nd'];

export const isIndependent = (conference: string) => /independent/i.test(conference);

/** Non-conference games go in these weeks where there is room; conference games after them. */
export const NON_CONFERENCE_WEEKS = 4;
/** Rivalry games go in these weeks where both teams are free, first choice first. */
export const RIVALRY_WEEKS: readonly number[] = [14, 13];

/** Chance a player who dressed is hurt in a game. About two players a team every three games (tune). */
export const INJURY_CHANCE_PER_GAME = 0.014;
/** What he hurt and how long he is out: [type, fewest weeks, most weeks, relative chance] (tune). */
export const INJURY_TYPES: readonly [string, number, number, number][] = [
  ['Ankle sprain', 1, 3, 24], ['Hamstring', 1, 4, 18], ['Shoulder', 1, 5, 14], ['Concussion', 1, 3, 12],
  ['Knee sprain', 2, 6, 12], ['Wrist', 1, 4, 8], ['Foot', 3, 8, 6], ['Torn knee ligament', 10, 14, 4], ['Broken collarbone', 6, 10, 2],
];

// ── Rankings (NEXT-BUILD section 5.3) ───────────────────────────────────────
/** A single result counts for at most this many points of margin. */
export const RATING_MARGIN_CAP = 24;
/** Points a home team is expected to be better by. */
export const RATING_HOME_FIELD = 2.5;
/** The preseason rating fades out by this week. */
export const PRESEASON_FADE_WEEKS = 9;
/** Rating points per point of starting-22 OVR above the league average, for the preseason rating. */
export const PRESEASON_POINTS_PER_OVR = 1.7;
/** The committee ranking replaces the poll once this many weeks are played. */
export const COMMITTEE_FROM_WEEK = 10;
/** Committee weights (tune). */
export const COMMITTEE_WEIGHTS = { record: 0.4, schedule: 0.3, power: 0.2, title: 0.1 };

// ── Departures and development (NEXT-BUILD section 5.1; all tune) ───────────
/** Draft grade = OVR, potential and this season's production, in these shares. */
export const DRAFT_GRADE_WEIGHTS = { overall: 0.6, potential: 0.25, production: 0.15 };
/** Kickers and punters never grade above this. */
export const DRAFT_GRADE_SPECIALIST_CAP = 45;
/** Players whose grade is inside this many may leave for the draft: the size of a pro draft. */
export const DRAFT_SLOTS = 224;
/** How many leaving players an exported draft class holds: the draft plus 40% more as undrafted free agents. */
export const DRAFT_EXPORT_SIZE = Math.round(DRAFT_SLOTS * 1.4);
/** Chance a draftable player leaves: near-certain through the first round, about even near pick 150, a long shot at the end. */
export const declareChance = (rank: number) => (rank <= 32 ? 0.97 : Math.max(0.2, 0.97 - ((rank - 32) / (DRAFT_SLOTS - 32)) * 0.75));
/** Share of seniors not headed to the draft who come back for a fifth year. */
export const FIFTH_YEAR_RETURN = 0.45;
/**
 * Real rosters cannot show redshirts, so some of their listed seniors are already in a fifth year.
 * In a real-roster league's first winter that share of seniors is treated as out of eligibility. (tune)
 */
export const REAL_SENIORS_ALREADY_FIFTH = 0.35;
/** The chance a senior comes back for a fifth year this winter. */
export const fifthYearReturn = (meta: { rosterSource: 'real' | 'generated' }, seasonsPlayed: number) =>
  FIFTH_YEAR_RETURN * (meta.rosterSource === 'real' && seasonsPlayed === 0 ? 1 - REAL_SENIORS_ALREADY_FIFTH : 1);
/** Chance any other player leaves the sport: about two a team. */
export const LEAVE_SPORT_CHANCE = 0.025;
/** Average OVR gained on becoming each class. */
export const DEVELOPMENT_GAIN: Record<string, number> = { SO: 4, JR: 3, SR: 3, GR: 1 };
/** One player in ten makes a jump of this many points or more; three in twenty stall. */
export const DEVELOPMENT_JUMP = { chance: 0.1, least: 8, most: 11 };
export const DEVELOPMENT_STALL_CHANCE = 0.15;
/**
 * The top of the scale is squeezed. College ratings share BS Football's scale and sit lower on it: the best player in
 * the country should be 78 to 80 and a Heisman-level player about 77, because the 80s and 90s are for the pros. Any
 * rating above the knee keeps only this share of what is above it, both when a player is created and when he grows.
 */
export const TOP_KNEE = 76;
export const TOP_SQUEEZE = 0.4;
/** A rating or potential with the part above the knee squeezed: 84 becomes 79, 90 becomes 82. */
export const squeezeTop = (rating: number): number => (rating <= TOP_KNEE ? rating : Math.round(TOP_KNEE + (rating - TOP_KNEE) * TOP_SQUEEZE));
/** A winter's gain with the part that lands above the knee squeezed. Losses are left alone. */
export function squeezeGain(overall: number, gain: number): number {
  if (gain <= 0 || overall + gain <= TOP_KNEE) return gain;
  const from = Math.max(overall, TOP_KNEE);
  return from - overall + Math.round((overall + gain - from) * TOP_SQUEEZE);
}
/** A program's prestige moves toward its results by at most this much a year. */
export const PRESTIGE_MAX_STEP = 3;
/** Compact game lines are kept for this many past seasons. Full box scores are kept for the current one only. */
export const GAME_HISTORY_SEASONS = 3;
