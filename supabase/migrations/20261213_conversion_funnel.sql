-- Conversion funnel reports for /admin/analytics (spec: CONVERSION-FUNNEL-BUILD-SPEC.md).
--
--   admin_paywall_sources     which paywall (the ?from= on every in-app /pricing link) sends
--                             people to /pricing, and which of them pay. Per app + source:
--                             devices that viewed /pricing, devices sent to sign up first,
--                             users who started checkout, users who completed it. The
--                             checkout rows are written server-side by the checkout route
--                             and the Stripe webhook, so navigation can't drop them.
--
--   admin_season_signup_test  the season-end sign-up A/B test (Football, from 2026-12-13).
--                             Guests are put in arm 'modal' or 'banner' at their first
--                             season_completed; the arm rides on the prompt's events. Per
--                             arm (intent-to-treat, by device): enrolled devices, clicks,
--                             dismissals, signed up within 24h of first seeing the prompt,
--                             paid within 7 days, and came back 7+ days later.
--
-- Both read analytics_events through the (event, created_at) index
-- (analytics_events_event_created_idx), filtering by event and created_at first: a scan of
-- the whole table times out. The 7-day return check probes analytics_device_minutes by its
-- primary key (app, device_id, minute).

create or replace function public.admin_paywall_sources(p_since timestamptz)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with ev as (
    select event,
           coalesce(properties ->> 'app', 'unknown') as app,
           coalesce(nullif(properties ->> 'from', ''), 'none') as src,
           properties ->> 'device_id' as device_id,
           user_id
    from analytics_events
    where event in ('pricing_viewed', 'pricing_signup_required', 'checkout_started', 'checkout_completed')
      and created_at >= p_since
  ),
  agg as (
    select app,
           src,
           count(distinct device_id) filter (where event = 'pricing_viewed') as viewed,
           count(distinct device_id) filter (where event = 'pricing_signup_required') as signup_required,
           count(distinct user_id) filter (where event = 'checkout_started') as started,
           count(distinct user_id) filter (where event = 'checkout_completed') as completed
    from ev
    group by 1, 2
  )
  select json_build_object(
    'since', p_since,
    'rows', coalesce((
      select json_agg(json_build_object(
        'app', app,
        'from', src,
        'viewed', viewed,
        'signupRequired', signup_required,
        'started', started,
        'completed', completed,
        'pctCompleted', case when viewed > 0 then round(100.0 * completed / viewed, 2) else null end
      ) order by completed desc, viewed desc, app, src)
      from agg
    ), '[]'::json)
  );
$$;

revoke all on function public.admin_paywall_sources(timestamptz) from public;
revoke all on function public.admin_paywall_sources(timestamptz) from anon;
revoke all on function public.admin_paywall_sources(timestamptz) from authenticated;

create or replace function public.admin_season_signup_test(p_since timestamptz)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with shown as (
    select properties ->> 'device_id' as device_id,
           max(properties ->> 'arm') as arm,
           min(created_at) as first_shown
    from analytics_events
    where created_at >= p_since
      and (
        event = 'season_signup_shown'
        or (event = 'guest_backup_prompt_shown' and properties ->> 'moment' = 'season')
      )
      and properties ->> 'arm' in ('modal', 'banner')
      and properties ->> 'device_id' is not null
    group by 1
  ),
  acts as (
    select properties ->> 'device_id' as device_id,
           bool_or(event in ('season_signup_clicked', 'guest_backup_prompt_clicked')) as clicked,
           bool_or(event in ('season_signup_dismissed', 'guest_backup_prompt_dismissed')) as dismissed
    from analytics_events
    where created_at >= p_since
      and event in ('season_signup_clicked', 'season_signup_dismissed', 'guest_backup_prompt_clicked', 'guest_backup_prompt_dismissed')
      and properties ->> 'arm' in ('modal', 'banner')
    group by 1
  ),
  signups as (
    select s.device_id, min(e.created_at) as signed_up_at,
           (array_agg(e.user_id order by e.created_at) filter (where e.user_id is not null))[1] as user_id
    from analytics_events e
    join shown s on s.device_id = e.properties ->> 'device_id'
    where e.event = 'signup'
      and e.created_at >= p_since
      and e.created_at between s.first_shown and s.first_shown + interval '24 hours'
    group by 1
  ),
  paid as (
    select distinct su.device_id
    from signups su
    join shown s on s.device_id = su.device_id
    join analytics_events e on e.user_id = su.user_id
    where e.event = 'checkout_completed'
      and e.created_at >= p_since
      and e.created_at <= s.first_shown + interval '7 days'
  ),
  dev as (
    select s.device_id,
           s.arm,
           s.first_shown <= now() - interval '7 days' as mature,
           coalesce(a.clicked, false) as clicked,
           coalesce(a.dismissed, false) as dismissed,
           su.device_id is not null as signed_up,
           p.device_id is not null as paid,
           exists (
             select 1 from analytics_device_minutes m
             where m.app = 'bs-football'
               and m.device_id = s.device_id
               and m.minute >= s.first_shown + interval '7 days'
           ) as returned_7d
    from shown s
    left join acts a on a.device_id = s.device_id
    left join signups su on su.device_id = s.device_id
    left join paid p on p.device_id = s.device_id
  )
  select json_build_object(
    'since', p_since,
    'arms', coalesce((
      select json_object_agg(arm, json_build_object(
        'devices', devices,
        'pctClicked', round(100.0 * clicked / greatest(devices, 1), 1),
        'pctDismissed', round(100.0 * dismissed / greatest(devices, 1), 1),
        'signedUp24h', signed_up,
        'pctSignedUp24h', round(100.0 * signed_up / greatest(devices, 1), 2),
        'paid7d', paid,
        'matureDevices', mature,
        'pctReturned7d', case when mature > 0 then round(100.0 * returned / mature, 1) else null end
      ))
      from (
        select arm,
               count(*) as devices,
               count(*) filter (where clicked) as clicked,
               count(*) filter (where dismissed) as dismissed,
               count(*) filter (where signed_up) as signed_up,
               count(*) filter (where paid) as paid,
               count(*) filter (where mature) as mature,
               count(*) filter (where mature and returned_7d) as returned
        from dev
        group by 1
      ) a
    ), '{}'::json)
  );
$$;

revoke all on function public.admin_season_signup_test(timestamptz) from public;
revoke all on function public.admin_season_signup_test(timestamptz) from anon;
revoke all on function public.admin_season_signup_test(timestamptz) from authenticated;
