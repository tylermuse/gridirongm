import { createFeedbackHandlers } from '@bs/core/feedback/server';
import { answerFeedback } from '@/lib/feedback/answer';
import { APP_ID } from '@/lib/config';

// Shared with the other two apps (packages/core/src/feedback/server.ts). Messages
// are tagged with this app's id and show in the admin view on bs-football.com.
// How-to questions are answered on the spot from the help sheet (src/lib/feedback);
// PATCH records the player's "did this help?" click.
export const maxDuration = 30;
export const { POST, PATCH } = createFeedbackHandlers(APP_ID, { answer: answerFeedback });
