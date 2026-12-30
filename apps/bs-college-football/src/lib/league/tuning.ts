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
