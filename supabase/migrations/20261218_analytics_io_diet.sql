-- Disk IO diet for analytics (Supabase "running out of Disk IO Budget", Dec 18 2026).
--
-- The database is ~12 GB on the Nano tier; analytics_events alone is 8.5 GB (5.1 GB heap + 3.4 GB
-- indexes). About two thirds of its ~900k rows a day are UI-interaction events (ui_click, ui_change,
-- page_engagement, ...). Nothing reads those raw rows any more: the trigger already rolls them up
-- into analytics_ui_days, and the Feature usage report that read them was removed in #709. Yet every
-- one is written to the heap and to every analytics_events index, none of which fit in memory.
--
-- 1. The rollup trigger becomes BEFORE INSERT and, for UI events, keeps the rollup but skips the
--    raw row (returns NULL). Everything else is stored exactly as before.
-- 2. analytics_prune_ui_events() deletes the UI rows already stored, in small batches, so the
--    nightly cron (/api/cron/prune-analytics) can work through the backlog without a big IO spike.
--
-- The index drops are in 20261218b_analytics_drop_unused_indexes.sql (CONCURRENTLY, run on its own).

create or replace function public.analytics_rollup_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app text := coalesce(new.properties ->> 'app', 'bs-football');
  v_ui boolean := new.event in ('ui_click', 'ui_hover', 'ui_rage_click', 'ui_dead_click', 'ui_change', 'page_engagement');
begin
  if new.created_at < (select started_at from analytics_rollup_meta) then
    return new;  -- history is the backfill's job
  end if;
  begin
    if v_ui then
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
    else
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
    end if;
  exception when others then
    -- Analytics ingestion matters more than the rollup; a missed row only
    -- under-counts a report by one event.
    null;
  end;
  -- UI events live only in analytics_ui_days now: skip the raw row.
  if v_ui then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists analytics_rollup_event on public.analytics_events;
create trigger analytics_rollup_event
  before insert on public.analytics_events
  for each row execute function public.analytics_rollup_event();

-- Deletes up to p_limit stored UI-event rows (all already rolled up) and returns how many it
-- removed. Walks analytics_events_event_created_idx, so each batch reads only the rows it deletes.
create or replace function public.analytics_prune_ui_events(p_limit int default 10000)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  delete from analytics_events
  where id in (
    select id from analytics_events
    where event in ('ui_click', 'ui_hover', 'ui_rage_click', 'ui_dead_click', 'ui_change', 'page_engagement')
    limit greatest(1, least(p_limit, 50000))
  );
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.analytics_prune_ui_events(int) from public, anon, authenticated;
grant execute on function public.analytics_prune_ui_events(int) to service_role;
