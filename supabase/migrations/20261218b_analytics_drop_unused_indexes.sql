-- Drops ~1.4 GB of analytics indexes that nothing reads, so each event insert writes fewer
-- index pages (they don't fit in memory on the Nano tier, so every write to them is disk IO).
--
--   analytics_events_user_created_idx (411 MB)  no report looks events up by user_id; the conversion
--                                                funnel's checkout join filters by event first
--                                                (analytics_events_event_created_idx).
--   analytics_events_device_idx       (166 MB)  same: device joins happen after an event filter.
--   analytics_ui_days_app_day_idx     (813 MB)  not in any migration (made by hand) and no query
--                                                reads analytics_ui_days by (app, day) any more.
--
-- Kept: pkey, analytics_events_event_created_idx (funnels, feedback, checkout lookups),
-- analytics_events_created_idx (live feed, rollup health), and the small partial indexes.
--
-- CONCURRENTLY so writes are not blocked; run each statement on its own, outside a transaction.

drop index concurrently if exists public.analytics_events_user_created_idx;
drop index concurrently if exists public.analytics_events_device_idx;
drop index concurrently if exists public.analytics_ui_days_app_day_idx;
