import { createTrackHandler } from '@bs/core/analytics/server';
import { APP_ID } from '@/lib/config';

// Batching, bot filtering and the app tag live in the shared handler
// (packages/core/src/analytics/server.ts).
export const POST = createTrackHandler(APP_ID);
