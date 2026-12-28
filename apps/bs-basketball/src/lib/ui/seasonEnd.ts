/**
 * Where the shell goes when a playoff sim finishes.
 *
 * Football lands on its awards view the moment the title game is simmed, from
 * whatever page you were on. In Hoops only the playoffs page's own buttons did
 * that (confetti, then /awards). The shell's playoff sims (the header row, the
 * "Sim ▾" menu and the phone thumb bar: the only sim buttons on every other
 * page, and the ones within thumb reach on a phone) just stopped where you
 * were, so the season usually ended without the awards page.
 *
 * Pure, so it can be tested without React or the store.
 */

/** The season-end ceremony (MVP, All-League teams, the owner's message). */
export const SEASON_AWARDS_PATH = '/awards';

/**
 * The page to open after a playoff sim, or null to stay put.
 *
 * `champion` is set only by the sim that plays the title-clinching game, and
 * the playoff sims return null once the bracket is complete, so this fires
 * once per season: a reload, or a later visit to /playoffs, never redirects.
 */
export function afterPlayoffSim(
  result: { champion: string | null } | null | undefined,
  pathname: string,
): string | null {
  if (!result?.champion) return null;
  return pathname === SEASON_AWARDS_PATH ? null : SEASON_AWARDS_PATH;
}
