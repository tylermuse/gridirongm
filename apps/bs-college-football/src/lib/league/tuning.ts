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
