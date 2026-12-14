-- admin_season_signup_test (20261213_conversion_funnel) took about 15 s over 30 days on
-- production: its first step read every guest_backup_prompt_shown row in the window (66k rows,
-- 46k heap blocks) only to drop the ones without a test arm. Only rows from the season-end
-- sign-up test carry `arm`, so a partial index on them is tiny and lets that step skip the rest.
--
-- CONCURRENTLY so writes to analytics_events are not blocked while it builds; run it on its own,
-- outside a transaction.

create index concurrently if not exists analytics_events_season_signup_idx
  on public.analytics_events (event, created_at)
  where (properties ->> 'arm') is not null
    and event in ('season_signup_shown', 'season_signup_clicked', 'season_signup_dismissed',
                  'guest_backup_prompt_shown', 'guest_backup_prompt_clicked', 'guest_backup_prompt_dismissed');
