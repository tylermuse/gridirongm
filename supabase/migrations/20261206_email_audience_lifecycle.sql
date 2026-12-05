-- Audience for the lifecycle emails: the three-step onboarding sequence for
-- new accounts and the weekly email for players who are still active.
--
-- One function serves every campaign; the caller picks the audience:
--   p_min_age / p_max_age   how long ago the account was created
--   p_since                 only accounts created on or after this (keeps the
--                           onboarding emails away from accounts that predate them)
--   p_active_days           only players seen signed in within this many days
--                           (null = no activity filter)
--
-- Holdout: 1 account in 10 per p_family is returned with holdout = true and is
-- never emailed. The sender logs it in email_sends with status 'holdout', so a
-- campaign's effect can be read as emailed vs. held out. The split is a hash
-- of the user id and the family, so a player stays on the same side for every
-- email in that family.
--
-- Excludes opt-outs, unconfirmed addresses, accounts that signed up through
-- BS Hoops, and anyone already sent, queued or held out for p_campaign. A
-- failed send is retried on the next run.
--
-- NOT yet applied to production. Service role only.
-- Depends on 20261128_email_prefs_and_sends.sql.

create or replace function public.email_audience_lifecycle(
  p_campaign text,
  p_family text,
  p_min_age interval default interval '0',
  p_max_age interval default null,
  p_since timestamptz default null,
  p_active_days integer default null,
  p_limit integer default 80
)
returns table (
  user_id uuid,
  email text,
  token uuid,
  team_name text,
  holdout boolean
)
language sql
volatile
security definer
set search_path = ''
as $$
  -- Accounts created since the last run get their prefs row (and token) here.
  insert into public.email_prefs (user_id)
  select u.id from auth.users u
  where not exists (select 1 from public.email_prefs p where p.user_id = u.id)
  on conflict (user_id) do nothing;

  with active as (
    select distinct m.user_id
    from public.analytics_device_minutes m
    where p_active_days is not null
      and m.app = 'bs-football'
      and m.user_id is not null
      and m.minute >= now() - make_interval(days => p_active_days)
  )
  select u.id, u.email::text, p.token, c.team_name,
         (('x' || substr(md5(u.id::text || ':' || p_family), 1, 8))::bit(32)::bigint % 10) = 0
  from auth.users u
  join public.email_prefs p on p.user_id = u.id
  left join public.gm_career_stats c on c.user_id = u.id
  left join public.user_attribution a on a.user_id = u.id
  where u.email is not null
    and u.email_confirmed_at is not null
    and coalesce(u.is_anonymous, false) = false
    and p.marketing_opt_out = false
    and coalesce(a.app, 'bs-football') = 'bs-football'
    and u.created_at <= now() - p_min_age
    and (p_max_age is null or u.created_at > now() - p_max_age)
    and (p_since is null or u.created_at >= p_since)
    and (p_active_days is null or exists (select 1 from active x where x.user_id = u.id))
    and not exists (
          select 1 from public.email_sends s
          where s.user_id = u.id and s.campaign = p_campaign and s.status <> 'failed'
        )
  order by u.created_at
  limit greatest(p_limit, 0);
$$;

revoke all on function public.email_audience_lifecycle(text, text, interval, interval, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.email_audience_lifecycle(text, text, interval, interval, timestamptz, integer, integer) to service_role;
