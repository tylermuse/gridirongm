import { NextResponse, type NextRequest } from 'next/server';
import { isAuthorizedCron } from '@/lib/cronAuth';
import { getServiceClient } from '@bs/core/podcast';

/**
 * Nightly cleanup of raw UI-interaction rows in analytics_events (Vercel Cron, see vercel.json).
 *
 * Since 20261218_analytics_io_diet, new UI events are only rolled up into analytics_ui_days, never
 * stored raw. This works through the rows stored before that, a small batch at a time with a pause
 * between batches, so it never drains the database's Disk IO budget in one go. It stops after
 * ANALYTICS_PRUNE_MAX_PER_RUN rows (default 300,000) or ~4 minutes, whichever comes first, and does
 * nothing once the backlog is gone.
 */
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const BATCH = 10_000;
const PAUSE_MS = 2_000;
const TIME_BUDGET_MS = 240_000;

export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const max = Math.max(0, parseInt(process.env.ANALYTICS_PRUNE_MAX_PER_RUN ?? '300000', 10) || 0);
  const service = getServiceClient();
  const started = Date.now();
  let deleted = 0;
  let batches = 0;

  while (deleted < max && Date.now() - started < TIME_BUDGET_MS) {
    const { data, error } = await service.rpc('analytics_prune_ui_events', { p_limit: Math.min(BATCH, max - deleted) });
    if (error) {
      console.error('[prune-analytics] batch failed:', error.message);
      return NextResponse.json({ deleted, batches, error: error.message }, { status: 500 });
    }
    const n = typeof data === 'number' ? data : 0;
    deleted += n;
    batches += 1;
    if (n === 0) break; // backlog done
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }

  console.log('[prune-analytics] run complete', JSON.stringify({ deleted, batches, ms: Date.now() - started }));
  return NextResponse.json({ deleted, batches });
}
