/**
 * The single-game model shared by the weekly season simulator (nbaOdds.ts, run
 * at build time) and the playoff machine (playoffMachine.ts, run in the
 * browser). Both read these, so a win chance on /predictions/playoff-machine is
 * the same number the odds on /predictions were simulated with.
 *
 * No imports: this file is bundled for the browser and also run under plain tsx
 * by the snapshot script.
 */

/** Points the home team is worth. The modern NBA home edge is about 2-3 (the game engine does not model one). */
export const HOME_COURT = 2.5;

/** Logistic scale: about a normal curve with a 12-point game-to-game spread. */
export const LOGISTIC_SCALE = 7.0;

/** Chance of winning one game when favored by `margin` points. */
export function winProb(margin: number): number {
  return 1 / (1 + Math.exp(-margin / LOGISTIC_SCALE));
}

/** Games played at which a team's results and its roster rating get equal weight. */
export const RESULTS_WEIGHT_K = 15;

/** Preseason uncertainty in a team's true strength, in points per game. It shrinks as games are played. */
export const RATING_SD = 3.5;

/**
 * How unsure the model still is about a team's rating after `gamesPlayed`
 * games: one standard deviation, in points. Each simulated season draws one
 * error this size per team, and the playoff machine carries the same spread
 * through its bracket.
 */
export function ratingUncertainty(gamesPlayed: number): number {
  return RATING_SD * Math.sqrt(RESULTS_WEIGHT_K / (Math.max(0, gamesPlayed) + RESULTS_WEIGHT_K));
}

/** Best-of-seven, 2-2-1-1-1: true when the team with home court hosts game `g` (0-based). */
export function hostsGame(g: number): boolean {
  return g === 0 || g === 1 || g === 4 || g === 6;
}
