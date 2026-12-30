-- Signup attribution: let the college football game record its signups.
-- Date: 2026-12-30. Idempotent — safe to re-run. Paste into the Supabase SQL editor.
--
-- `user_attribution.app` was limited to the two sites that existed in October
-- (20261028_user_attribution.sql). The college game is a third, and tags its
-- rows 'bs-college' (the same id it uses in analytics_events and feedback).
-- Until this runs, a college signup's row is refused by the check: the browser
-- logs it and tries again on the next page load, and nothing else breaks.
--
-- Only the check changes. No rows are touched, and the policies, grants and
-- report view are as they were.

alter table public.user_attribution drop constraint if exists user_attribution_app_check;
alter table public.user_attribution
  add constraint user_attribution_app_check check (app in ('bs-football', 'bs-hoops', 'bs-college'));
