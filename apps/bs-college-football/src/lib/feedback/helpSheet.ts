/**
 * The help sheet the instant-answer model is allowed to answer from (see
 * ./answer.ts). It rides whole in every prompt, so keep it short.
 *
 * RULES FOR EDITING
 * - Every line must be true of the shipped game, with labels quoted exactly as
 *   they appear on screen. A confident wrong answer is worse than no answer.
 * - When a page, button or rule changes, change the line here in the same PR.
 * - "Not in the game" lines matter as much as how-tos: they stop the model
 *   from inventing a feature.
 * - Leave out anything you are not sure of. The model returns no answer for
 *   what the sheet does not cover, and the developer answers it by hand.
 * - BS Football and BS Hoops have their own sheets and the games differ, so
 *   never copy a line across unchecked.
 *
 * CI checks that every quoted label below still appears in this app's code
 * (scripts/check-help-sheet.mjs).
 *
 * Last checked against the code: 2026-12-01.
 */

export const HELP_SHEET = `
WHAT EXISTS TODAY
- This game is in early development. The only screens are the home page, where you pick a program, and the sign-in page.
- The home page lists 138 college football programs grouped by conference. Type in the "Search schools" box to filter by school, nickname, abbreviation, conference or state.
- Click a program to select it. A panel then shows "Your program" with the school you picked, and "Change program" lets you pick a different one. Your pick is remembered in this browser.
- "Sign In" at the top right opens the sign-in page. Signing in is optional. You can use "Continue with Google", "Discord", or an email and password. Accounts are shared with BS Football and BS Hoops.
- The "Feedback" button at the bottom right opens "Feedback & questions".

NOT IN THE GAME YET
- Starting a league, playing or simulating games, schedules, standings, rosters, recruiting, the transfer portal, NIL, coaching staff, the playoff, awards, saving a league, and exporting a draft class to BS Football. None of these exist yet.
- There is no Premium upgrade inside this game yet.
- There are no school logos or mascot images.
`.trim();
