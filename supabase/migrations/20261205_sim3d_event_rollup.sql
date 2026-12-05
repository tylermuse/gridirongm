-- /admin/analytics: stop the two 3D sim reports reading the raw events table.
--
-- On 2026-12-05 the page sat on "Loading analytics..." for most of a minute. Timed one at a
-- time against prod (30d): summary 3.8 s, active users 1.6 s, admin_sim3d_cohorts 28 s,
-- admin_sim3d_followup 28 s. Both 3D reports start by pulling every sim3d_game_view /
-- sim3d_toggled row in the window out of analytics_events. That was "rare rows behind an index"
-- when 3D launched; since the default-on test it is 45k rows in 30 days, scattered across a
-- multi-GB heap the instance cannot cache: EXPLAIN showed 41,618 page reads from disk, 37 s,
-- for a 2,269-row result. It grows with every 3D game played.
--
-- Fix, same shape as 20261025_analytics_rollups: the rollup trigger also copies each sim3d row
-- (just the five fields the reports use) into a narrow table, and both reports read that.
--
-- Rollout order matters (this file is in that order):
--   1. table + trigger, so new rows start landing;
--   2. backfill history with analytics_backfill_sim3d (idempotent, keyed on the event id, so it
--      cannot double-count rows the trigger already wrote);
--   3. only then swap the report functions.
-- The backfill is NOT run by this file: it is the slow raw-table scan, so run it in chunks:
--   select public.analytics_backfill_sim3d('2026-10-24', '2026-11-07');
--   select public.analytics_backfill_sim3d('2026-11-07', '2026-11-21');
--   select public.analytics_backfill_sim3d('2026-11-21', '2026-12-05');
--   select public.analytics_backfill_sim3d('2026-12-05', null);
-- (the first sim3d event is 2026-10-24.)

create table if not exists public.analytics_sim3d_events (
  event_id uuid primary key,        -- analytics_events.id
  created_at timestamptz not null,
  event text not null,              -- 'sim3d_game_view' | 'sim3d_toggled'
  device_id text,                   -- null when the event had none
  is_on boolean,                    -- properties.on
  premium boolean,                  -- properties.premium
  arm text                          -- properties.arm (default-on test), null when absent
);
create index if not exists analytics_sim3d_events_created_idx
  on public.analytics_sim3d_events (created_at);

-- Service role only, like analytics_events.
alter table public.analytics_sim3d_events enable row level security;

-- ---------------------------------------------------------------------------
-- Trigger: as 20261025, plus the sim3d copy.
-- ---------------------------------------------------------------------------
create or replace function public.analytics_rollup_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app text := coalesce(new.properties ->> 'app', 'bs-football');
begin
  if new.created_at < (select started_at from analytics_rollup_meta) then
    return new;  -- history is the backfill's job
  end if;
  begin
    if new.event in ('ui_click', 'ui_hover', 'ui_rage_click', 'ui_dead_click', 'ui_change', 'page_engagement') then
      insert into analytics_ui_days as u (app, day, device_id, event, feature, area, target, value, src, user_id, n, active_ms, visible_ms)
      values (
        v_app,
        (new.created_at at time zone 'utc')::date,
        coalesce(new.properties ->> 'device_id', ''),
        new.event,
        coalesce(new.properties ->> 'feature', 'unknown'),
        coalesce(new.properties ->> 'area', 'main'),
        coalesce(new.properties ->> 'target', ''),
        coalesce(new.properties ->> 'value', ''),
        'live',
        new.user_id,
        1,
        coalesce((new.properties ->> 'activeMs')::bigint, 0),
        coalesce((new.properties ->> 'visibleMs')::bigint, 0)
      )
      on conflict (app, day, device_id, event, feature, area, target, value, src) do update set
        user_id = coalesce(excluded.user_id, u.user_id),
        n = u.n + 1,
        active_ms = u.active_ms + excluded.active_ms,
        visible_ms = u.visible_ms + excluded.visible_ms;
      return new;
    end if;

    insert into analytics_device_minutes as m (app, device_id, minute, src, user_id, events, page_views, sessions)
    values (
      v_app,
      coalesce(new.properties ->> 'device_id', ''),
      date_trunc('minute', new.created_at),
      'live',
      case when new.event in ('page_view', 'session_start') then new.user_id end,
      1,
      (new.event = 'page_view')::int,
      (new.event = 'session_start')::int
    )
    on conflict (app, device_id, minute, src) do update set
      user_id = coalesce(excluded.user_id, m.user_id),
      events = m.events + 1,
      page_views = m.page_views + excluded.page_views,
      sessions = m.sessions + excluded.sessions;

    if new.event = 'page_view' and new.properties ->> 'path' is not null then
      insert into analytics_page_hours as p (app, path, hour, src, views)
      values (v_app, new.properties ->> 'path', date_trunc('hour', new.created_at), 'live', 1)
      on conflict (app, path, hour, src) do update set views = p.views + 1;
    end if;

    if new.event in ('sim3d_game_view', 'sim3d_toggled') then
      -- Own block: a bad cast here must not roll back the device-minute row above.
      begin
        insert into analytics_sim3d_events (event_id, created_at, event, device_id, is_on, premium, arm)
        values (
          new.id,
          new.created_at,
          new.event,
          new.properties ->> 'device_id',
          (new.properties ->> 'on')::boolean,
          (new.properties ->> 'premium')::boolean,
          nullif(new.properties ->> 'arm', '')
        )
        on conflict (event_id) do nothing;
      exception when others then
        null;
      end;
    end if;
  exception when others then
    -- Analytics ingestion matters more than the rollup; a missed row only
    -- under-counts a report by one event.
    null;
  end;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Backfill [p_from, p_to) from the raw table. Idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.analytics_backfill_sim3d(p_from timestamptz, p_to timestamptz default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows bigint;
begin
  insert into analytics_sim3d_events (event_id, created_at, event, device_id, is_on, premium, arm)
  select id,
         created_at,
         event,
         properties ->> 'device_id',
         (properties ->> 'on')::boolean,
         (properties ->> 'premium')::boolean,
         nullif(properties ->> 'arm', '')
  from analytics_events
  where event in ('sim3d_game_view', 'sim3d_toggled')
    and created_at >= p_from
    and created_at < coalesce(p_to, 'infinity'::timestamptz)
  on conflict (event_id) do nothing;
  get diagnostics v_rows = row_count;
  return format('sim3d rows added: %s', v_rows);
end;
$$;

revoke all on function public.analytics_backfill_sim3d(timestamptz, timestamptz) from public;
revoke all on function public.analytics_backfill_sim3d(timestamptz, timestamptz) from anon;
revoke all on function public.analytics_backfill_sim3d(timestamptz, timestamptz) from authenticated;

-- ---------------------------------------------------------------------------
-- Reports: same output as before, reading analytics_sim3d_events.
-- ---------------------------------------------------------------------------
create or replace function public.admin_sim3d_cohorts(p_since timestamptz)
returns json
language sql
stable
security definer
set search_path = public
-- prod already carries this setting (added by hand); create-or-replace would drop it
set work_mem = '64MB'
as $$
  with watchers as (
    -- analytics_sim3d_events is the trigger-fed copy of the sim3d rows; never the raw table
    select device_id,
           bool_or(coalesce(is_on, false)) as sim3d_on,
           min(created_at) as first_view
    from analytics_sim3d_events
    where created_at >= p_since
      and device_id is not null
    group by 1
  ),
  ev as (
    select m.minute as created_at, w.device_id, w.sim3d_on, w.first_view
    from (
      select device_id, minute from analytics_device_minutes
      where minute >= date_trunc('minute', p_since)
      group by 1, 2
    ) m
    join watchers w on w.device_id = m.device_id
  ),
  marked as (
    select *,
           case when lag(created_at) over (partition by device_id order by created_at) is null
                  or created_at - lag(created_at) over (partition by device_id order by created_at) > interval '30 minutes'
                then 1 else 0 end as new_session
    from ev
  ),
  sess as (
    select device_id, sim3d_on, first_view,
           sum(new_session) over (partition by device_id order by created_at rows unbounded preceding) as session_no,
           created_at
    from marked
  ),
  sessions as (
    select device_id, sim3d_on, first_view, session_no,
           extract(epoch from (max(created_at) - min(created_at))) / 60.0 as minutes,
           min(created_at) as start_ts,
           min(created_at)::date as day
    from sess
    group by 1, 2, 3, 4
  ),
  per_device as (
    select device_id, sim3d_on,
           count(*) as sessions,
           count(distinct day) as active_days,
           bool_or(start_ts >= first_view + interval '7 days') as returned_7d
    from sessions
    group by 1, 2
  ),
  cohort as (
    select sim3d_on,
           (select count(*) from per_device d where d.sim3d_on = c.sim3d_on) as devices,
           count(*) as sessions,
           percentile_cont(0.5) within group (order by minutes) as median_minutes,
           avg(minutes) as mean_minutes
    from sessions c
    group by 1
  )
  select json_build_object(
    'since', p_since,
    'cohorts', coalesce((
      select json_object_agg(case when c.sim3d_on then 'on' else 'off' end, json_build_object(
        'devices', c.devices,
        'sessions', c.sessions,
        'sessionsPerDevice', case when c.devices > 0 then round(c.sessions::numeric / c.devices, 2) else 0 end,
        'medianMinutes', round(coalesce(c.median_minutes, 0)::numeric, 1),
        'meanMinutes', round(coalesce(c.mean_minutes, 0)::numeric, 1),
        'pctMultiDay', (select round(100.0 * count(*) filter (where active_days >= 2) / greatest(count(*), 1), 1) from per_device d where d.sim3d_on = c.sim3d_on),
        'pctReturned7d', (select round(100.0 * count(*) filter (where returned_7d) / greatest(count(*), 1), 1) from per_device d where d.sim3d_on = c.sim3d_on)
      ))
      from cohort c
    ), '{}'::json),
    'toggles', json_build_object(
      'on', (select count(*) from analytics_sim3d_events where created_at >= p_since and event = 'sim3d_toggled' and is_on),
      'off', (select count(*) from analytics_sim3d_events where created_at >= p_since and event = 'sim3d_toggled' and not is_on)
    )
  );
$$;

revoke all on function public.admin_sim3d_cohorts(timestamptz) from public;
revoke all on function public.admin_sim3d_cohorts(timestamptz) from anon;
revoke all on function public.admin_sim3d_cohorts(timestamptz) from authenticated;

create or replace function public.admin_sim3d_followup(p_since timestamptz)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with raw as (
    select device_id,
           created_at,
           event,
           coalesce(is_on, false) as on_,
           premium,
           arm
    from analytics_sim3d_events
    where created_at >= p_since
      and device_id is not null
  ),
  watchers as (
    select device_id,
           bool_or(on_) as sim3d_on,
           bool_or(event = 'sim3d_toggled' and not on_) as switched_off,
           min(created_at) as first_view,
           (array_agg(premium order by created_at) filter (where premium is not null))[1] as premium_at_start,
           coalesce(bool_or(premium), false) as premium_seen,
           max(arm) as arm
    from raw
    group by 1
  ),
  device_users as (
    select distinct m.device_id, m.user_id
    from analytics_device_minutes m
    join watchers w on w.device_id = m.device_id
    where m.minute >= date_trunc('minute', p_since)
      and m.user_id is not null
  ),
  subscribed as (
    select distinct du.device_id
    from device_users du
    join subscriptions s on s.user_id = du.user_id
    where s.status in ('active', 'trialing')
      and s.tier = 'premium'
  ),
  dev as (
    select w.*,
           (w.premium_at_start is false) as was_free,
           (w.premium_at_start is false and (w.premium_seen or s.device_id is not null)) as converted
    from watchers w
    left join subscribed s on s.device_id = w.device_id
  ),
  -- sessions per device from active minutes (30-min gap), same definition as admin_sim3d_cohorts
  ev as (
    select m.minute, d.device_id, d.first_view
    from (
      select device_id, minute from analytics_device_minutes
      where minute >= date_trunc('minute', p_since)
      group by 1, 2
    ) m
    join dev d on d.device_id = m.device_id
    where d.arm is not null
  ),
  marked as (
    select *,
           case when lag(minute) over (partition by device_id order by minute) is null
                  or minute - lag(minute) over (partition by device_id order by minute) > interval '30 minutes'
                then 1 else 0 end as new_session
    from ev
  ),
  sess as (
    select device_id, first_view, minute,
           sum(new_session) over (partition by device_id order by minute rows unbounded preceding) as session_no
    from marked
  ),
  sessions as (
    select device_id, first_view, session_no, min(minute) as start_ts
    from sess
    group by 1, 2, 3
  ),
  per_device as (
    select device_id,
           count(*) as sessions,
           count(distinct start_ts::date) as active_days,
           bool_or(start_ts >= first_view + interval '7 days') as returned_7d
    from sessions
    group by 1
  )
  select json_build_object(
    'since', p_since,
    'conversion', coalesce((
      select json_object_agg(case when sim3d_on then 'on' else 'off' end, json_build_object(
        'freeDevices', free_devices,
        'converted', converted,
        'pctConverted', round(100.0 * converted / greatest(free_devices, 1), 2)
      ))
      from (
        select sim3d_on,
               count(*) filter (where was_free) as free_devices,
               count(*) filter (where converted) as converted
        from dev
        group by 1
      ) c
    ), '{}'::json),
    'defaultTest', coalesce((
      select json_object_agg(arm, json_build_object(
        'devices', devices,
        'pctHad3dOn', round(100.0 * had_on / greatest(devices, 1), 1),
        'pctSwitchedOff', round(100.0 * switched_off / greatest(devices, 1), 1),
        'sessionsPerDevice', round(coalesce(sessions, 0)::numeric / greatest(devices, 1), 2),
        'pctMultiDay', round(100.0 * multi_day / greatest(devices, 1), 1),
        'pctReturned7d', round(100.0 * returned / greatest(devices, 1), 1),
        'pctConverted', round(100.0 * converted / greatest(free_devices, 1), 2)
      ))
      from (
        select d.arm,
               count(*) as devices,
               count(*) filter (where d.sim3d_on) as had_on,
               count(*) filter (where d.switched_off) as switched_off,
               sum(p.sessions) as sessions,
               count(*) filter (where p.active_days >= 2) as multi_day,
               count(*) filter (where p.returned_7d) as returned,
               count(*) filter (where d.was_free) as free_devices,
               count(*) filter (where d.converted) as converted
        from dev d
        left join per_device p on p.device_id = d.device_id
        where d.arm in ('on', 'off')
        group by 1
      ) a
    ), '{}'::json)
  );
$$;

revoke all on function public.admin_sim3d_followup(timestamptz) from public;
revoke all on function public.admin_sim3d_followup(timestamptz) from anon;
revoke all on function public.admin_sim3d_followup(timestamptz) from authenticated;

-- Free-tier taste of the live audio broadcast (one drive a day, see /api/game-audio). One row per user per
-- UTC day; the route reserves lines atomically with game_audio_teaser_take() before rendering anything.
create table if not exists public.game_audio_teaser_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  lines int not null default 0,
  primary key (user_id, day)
);
alter table public.game_audio_teaser_usage enable row level security;
-- no policies: only the service role (the API route) reads or writes it

create or replace function public.game_audio_teaser_take(p_user uuid, p_lines int, p_cap int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used int;
begin
  insert into game_audio_teaser_usage (user_id, day, lines)
  values (p_user, (now() at time zone 'utc')::date, 0)
  on conflict (user_id, day) do nothing;

  update game_audio_teaser_usage
     set lines = lines + p_lines
   where user_id = p_user
     and day = (now() at time zone 'utc')::date
     and lines + p_lines <= p_cap
  returning lines into v_used;

  return v_used is not null;
end;
$$;

revoke all on function public.game_audio_teaser_take(uuid, int, int) from public;
revoke all on function public.game_audio_teaser_take(uuid, int, int) from anon;
revoke all on function public.game_audio_teaser_take(uuid, int, int) from authenticated;
