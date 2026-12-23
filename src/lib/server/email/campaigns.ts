import { createServerClient } from '@supabase/ssr';
import { dailyCap, isCampaignLive } from './config';
import { sendViaResend } from './resend';
import {
  buildDay2Email,
  buildDay7Email,
  buildWeeklyEmail,
  buildWelcomeEmail,
  DAY2_CAMPAIGN,
  DAY7_CAMPAIGN,
  isWeeklySendDay,
  WEEKLY_FAMILY,
  weeklyCampaignKey,
  WELCOME_CAMPAIGN,
  type LifecycleRecipient,
} from './templates/lifecycle';
import { buildWinbackEmail, WINBACK_CAMPAIGN, type BuiltEmail, type WinbackRecipient } from './templates/winback';

/**
 * Runs marketing campaigns. Every send is recorded in public.email_sends,
 * whose (user_id, campaign) key guarantees a player gets each campaign once.
 */

export type CampaignSummary = {
  campaign: string;
  mode: 'live' | 'dry_run';
  /** Why a campaign that could have sent ran as a dry run instead. */
  reason?: string;
  audience: number;
  sent: number;
  failed: number;
  skipped: number;
  /** Players in the audience who are deliberately not emailed (see runCampaign). */
  holdout: number;
};

type BaseRow = { user_id: string; email: string; token: string; holdout?: boolean };
type Service = NonNullable<ReturnType<typeof getServiceClient>>;

/** One cron run's shared send allowance; every campaign draws from it in order. */
export type SendBudget = { remaining: number };

export function newSendBudget(): SendBudget {
  return { remaining: dailyCap() };
}

type CampaignSpec<Row extends BaseRow> = {
  /** The email_sends key: one row per (user, campaign). */
  campaign: string;
  /** The name checked against EMAIL_LIVE_CAMPAIGNS. Defaults to `campaign`. */
  liveKey?: string;
  /** Set when today is not a day this campaign sends; it then only reports. */
  paused?: string;
  audience: (service: Service, limit: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  build: (row: Row) => BuiltEmail;
};

/**
 * Accounts created before this never get the onboarding emails: a "welcome"
 * to someone who signed up in October would be wrong.
 */
export const ONBOARDING_SINCE = '2026-12-06T00:00:00Z';

const SEND_GAP_MS = 550; // stay under Resend's per-second rate limit
const MAX_CONSECUTIVE_FAILURES = 3;

function getServiceClient() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { cookies: { getAll: () => [], setAll: () => {} } },
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function runWinbackCampaign(budget: SendBudget = newSendBudget()): Promise<CampaignSummary> {
  return runCampaign<WinbackRecipient & BaseRow>(budget, {
    campaign: WINBACK_CAMPAIGN,
    audience: (service, limit) => service.rpc('email_audience_winback', { p_campaign: WINBACK_CAMPAIGN, p_limit: limit }),
    build: buildWinbackEmail,
  });
}

type LifecycleRow = LifecycleRecipient & BaseRow;

function lifecycleAudience(args: {
  campaign: string;
  family: string;
  minAge: string;
  maxAge?: string;
  since?: string;
  activeDays?: number;
}): CampaignSpec<LifecycleRow>['audience'] {
  return (service, limit) =>
    service.rpc('email_audience_lifecycle', {
      p_campaign: args.campaign,
      p_family: args.family,
      p_min_age: args.minAge,
      p_max_age: args.maxAge ?? null,
      p_since: args.since ?? null,
      p_active_days: args.activeDays ?? null,
      p_limit: limit,
    });
}

/**
 * The three onboarding emails. Each has a window of account age rather than
 * an exact day, so a missed cron run or a full daily cap delays an email
 * instead of dropping it. The windows do not overlap, so a player gets at
 * most one of these per run.
 */
export async function runOnboardingCampaigns(budget: SendBudget = newSendBudget()): Promise<CampaignSummary[]> {
  const steps: Array<{ campaign: string; minAge: string; maxAge: string; build: (r: LifecycleRow) => BuiltEmail }> = [
    { campaign: WELCOME_CAMPAIGN, minAge: '1 hour', maxAge: '2 days', build: buildWelcomeEmail },
    { campaign: DAY2_CAMPAIGN, minAge: '2 days', maxAge: '5 days', build: buildDay2Email },
    { campaign: DAY7_CAMPAIGN, minAge: '7 days', maxAge: '11 days', build: buildDay7Email },
  ];
  const out: CampaignSummary[] = [];
  for (const step of steps) {
    out.push(
      await runCampaign<LifecycleRow>(budget, {
        campaign: step.campaign,
        audience: lifecycleAudience({
          campaign: step.campaign,
          family: 'onboarding',
          minAge: step.minAge,
          maxAge: step.maxAge,
          since: ONBOARDING_SINCE,
        }),
        build: step.build,
      }),
    );
  }
  return out;
}

/**
 * The weekly email: players seen signed in within the last 21 days, and past
 * the onboarding window so nobody gets both in the same week.
 */
export function runWeeklyCampaign(budget: SendBudget = newSendBudget(), now: Date = new Date()): Promise<CampaignSummary> {
  const campaign = weeklyCampaignKey(now);
  return runCampaign<LifecycleRow>(budget, {
    campaign,
    liveKey: WEEKLY_FAMILY,
    paused: isWeeklySendDay(now) ? undefined : 'sends Thursday to Sunday (UTC)',
    audience: lifecycleAudience({ campaign, family: WEEKLY_FAMILY, minAge: '11 days', activeDays: 21 }),
    build: (row) => buildWeeklyEmail(row, campaign),
  });
}

/**
 * Sends one campaign to its audience.
 *
 * Holdout: an audience row with holdout = true is logged in email_sends with
 * status 'holdout' and not emailed. Comparing how many emailed and held-out
 * players come back is how a campaign's effect is measured.
 */
async function runCampaign<Row extends BaseRow>(budget: SendBudget, spec: CampaignSpec<Row>): Promise<CampaignSummary> {
  const campaign = spec.campaign;
  const liveKey = spec.liveKey ?? campaign;
  const summary: CampaignSummary = { campaign, mode: 'dry_run', audience: 0, sent: 0, failed: 0, skipped: 0, holdout: 0 };

  const service = getServiceClient();
  if (!service) return { ...summary, reason: 'no database access' };

  const apiKey = process.env.RESEND_API_KEY;
  const live = isCampaignLive(liveKey) && Boolean(apiKey) && !spec.paused;
  if (!isCampaignLive(liveKey)) summary.reason = `${liveKey} is not listed in EMAIL_LIVE_CAMPAIGNS`;
  else if (!apiKey) summary.reason = 'RESEND_API_KEY is not set';
  else if (spec.paused) summary.reason = spec.paused;

  if (live && budget.remaining <= 0) return { ...summary, reason: 'daily cap reached by earlier campaigns' };

  // A dry run counts the whole audience; a live run takes only what is left of today's shared cap.
  const { data, error } = await spec.audience(service, live ? budget.remaining : 5000);
  if (error) return { ...summary, reason: `audience query failed: ${error.message}` };

  const audience = (data ?? []) as Row[];
  summary.audience = audience.length;
  summary.holdout = audience.filter((row) => row.holdout).length;
  if (!live || !apiKey) return summary;

  summary.mode = 'live';
  let consecutiveFailures = 0;

  for (const row of audience) {
    if (row.holdout) {
      // Logged so the audience query skips them next run and so they can be
      // compared with the players who were emailed. No email is sent.
      await service
        .from('email_sends')
        .upsert(
          { user_id: row.user_id, campaign, email: row.email, status: 'holdout' },
          { onConflict: 'user_id,campaign', ignoreDuplicates: true },
        );
      continue;
    }

    if (budget.remaining <= 0) {
      summary.reason = 'daily cap reached';
      break;
    }

    // Claim the (user, campaign) slot before sending so two runs can't both send.
    const claimed = await claimSend(service, row, campaign);
    if (!claimed) {
      summary.skipped += 1;
      continue;
    }

    const built = spec.build(row);
    budget.remaining -= 1;
    const result = await sendViaResend(
      {
        to: row.email,
        subject: built.subject,
        html: built.html,
        text: built.text,
        unsubscribeToken: row.token,
        idempotencyKey: `${campaign}/${row.user_id}`,
        campaign,
      },
      apiKey,
    );

    if (result.ok) {
      consecutiveFailures = 0;
      summary.sent += 1;
      await service
        .from('email_sends')
        .update({ status: 'sent', resend_id: result.id, sent_at: new Date().toISOString(), error: null })
        .eq('user_id', row.user_id)
        .eq('campaign', campaign);
    } else {
      consecutiveFailures += 1;
      summary.failed += 1;
      await service
        .from('email_sends')
        .update({ status: 'failed', error: result.error.slice(0, 500) })
        .eq('user_id', row.user_id)
        .eq('campaign', campaign);
      console.error(`[email] ${campaign} send failed (${result.status}): ${result.error}`);
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        summary.reason = `stopped after ${MAX_CONSECUTIVE_FAILURES} failures in a row: ${result.error}`;
        break;
      }
    }

    await sleep(SEND_GAP_MS);
  }

  return summary;
}

/** True when this run now owns the send. A previously failed row is re-claimed. */
async function claimSend(
  service: Service,
  row: BaseRow,
  campaign: string,
): Promise<boolean> {
  const { error } = await service
    .from('email_sends')
    .insert({ user_id: row.user_id, campaign, email: row.email, status: 'queued' });
  if (!error) return true;
  if (error.code !== '23505') return false;

  const { data } = await service
    .from('email_sends')
    .update({ status: 'queued', error: null })
    .eq('user_id', row.user_id)
    .eq('campaign', campaign)
    .eq('status', 'failed')
    .select('id');
  return Boolean(data && data.length > 0);
}
