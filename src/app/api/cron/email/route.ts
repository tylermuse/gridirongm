import { NextResponse, type NextRequest } from 'next/server';
import { isAuthorizedCron } from '@/lib/cronAuth';
import { newSendBudget, runOnboardingCampaigns, runWeeklyCampaign, runWinbackCampaign } from '@/lib/server/email/campaigns';

/**
 * Daily marketing-email run (Vercel Cron, see vercel.json).
 *
 * Campaigns: the win-back, the three onboarding emails for new accounts and
 * the weekly email (EMAIL_LIVE_CAMPAIGNS name: weekly).
 *
 * A campaign sends real email only when it is named in EMAIL_LIVE_CAMPAIGNS
 * and RESEND_API_KEY is set. Otherwise it is a dry run: the response and the
 * logs report how many players would be emailed, and nothing is sent.
 */
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  // One shared cap for the whole run (EMAIL_DAILY_CAP, default 60), drawn in
  // this order: new accounts first, so a full day never delays a welcome.
  const budget = newSendBudget();
  const campaigns = [
    ...(await runOnboardingCampaigns(budget)),
    await runWinbackCampaign(budget),
    await runWeeklyCampaign(budget),
  ];
  console.log('[email] run complete', JSON.stringify(campaigns));
  return NextResponse.json({ campaigns });
}
