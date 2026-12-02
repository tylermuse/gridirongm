/**
 * Instant answers for this app's feedback modal (server-only).
 *
 * The rules, the model calls and the parsing are shared with the other two
 * apps in packages/core/src/feedback/answer.ts. This file supplies what is
 * this game's own: the help sheet the model may answer from, and examples in
 * its terms (each one true of the sheet). Wired in via
 * createFeedbackHandlers(..., { answer }) in src/app/api/feedback/route.ts.
 */

import { createFeedbackAnswerer } from '@bs/core/feedback/answer';
import { APP_NAME } from '@/lib/config';
import { HELP_SHEET } from './helpSheet';

export const answerFeedback = createFeedbackAnswerer({
  appName: APP_NAME,
  gameDescription: 'a college football program simulation game played in the browser, in early development',
  realLeague: 'college football (FBS)',
  examples: {
    explained: 'a program pick that is gone after clearing browser data, a school that does not show because the search box still has text in it',
    questionFiledAsBug: '"How do I start my season?"',
    closestThing: 'starting a league: that is not built yet, but you can already pick your program on the home page',
    normalBehaviour: '"I picked a school and nothing happens" (there is no league to start yet)',
  },
  helpSheet: HELP_SHEET,
});
