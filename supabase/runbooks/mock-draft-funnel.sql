-- Mock Draft → Game funnel (Dec 2026 funnel spec).
-- Read-only. Run in the Supabase SQL editor (prod), or with the service key.
--
-- Cohort: new devices (session_start.first_visit) whose first session landed on
-- a team mock page, /mock-draft/2027/<team>, since :since. One row per step,
-- each counted as "devices that ever did it" after landing, so the steps are
-- nested only loosely (someone can reach the game without an inline pick).
--
-- Steps
--   landed        session_start first_visit on /mock-draft/2027/<team>
--   inline_pick   mock_inline_pick              (Part A, PR #811)
--   tool          mock_draft_start (team page quick start or setup)
--   mock_complete mock_complete                 (one-team mock finished, PR #813)
--   bridge_play   mock_bridge action=play       (Play the season, PR #814)
--   bridge_save   mock_bridge action=save
--   reached_game  league_created or week_simmed
--   account       any event from the device with a user_id (signed in at least once)
--
-- Swap the date to change the window. Compare against the spec's baseline:
-- 1,385 landers since Nov 16 → 1.5% reached game, 7.4% used the tool, 1 account.

with params as (
  select timestamptz '2026-12-07' as since
),
landers as (
  select distinct on (e.properties->>'device_id')
    e.properties->>'device_id' as device_id,
    e.properties->>'landing'   as landing,
    e.created_at               as landed_at
  from analytics_events e, params
  where e.event = 'session_start'
    and e.created_at >= params.since
    and (e.properties->>'first_visit')::boolean is true
    and e.properties->>'landing' like '/mock-draft/2027/_%'
    and e.properties->>'device_id' is not null
  order by e.properties->>'device_id', e.created_at
),
later as (
  select l.device_id, e.event, e.properties, e.user_id
  from landers l
  join analytics_events e
    on e.properties->>'device_id' = l.device_id
   and e.created_at >= l.landed_at
),
per_device as (
  select
    l.device_id,
    l.landing,
    bool_or(x.event = 'mock_inline_pick')                                       as inline_pick,
    bool_or(x.event = 'mock_draft_start')                                       as tool,
    bool_or(x.event = 'mock_complete')                                          as mock_complete,
    bool_or(x.event = 'mock_bridge' and x.properties->>'action' = 'play')       as bridge_play,
    bool_or(x.event = 'mock_bridge' and x.properties->>'action' = 'save')       as bridge_save,
    bool_or(x.event in ('league_created', 'week_simmed'))                       as reached_game,
    bool_or(x.user_id is not null)                                              as account
  from landers l
  left join later x on x.device_id = l.device_id
  group by l.device_id, l.landing
),
totals as (
  select
    count(*)                                   as landed,
    count(*) filter (where inline_pick)        as inline_pick,
    count(*) filter (where tool)               as tool,
    count(*) filter (where mock_complete)      as mock_complete,
    count(*) filter (where bridge_play)        as bridge_play,
    count(*) filter (where bridge_save)        as bridge_save,
    count(*) filter (where reached_game)       as reached_game,
    count(*) filter (where account)            as account
  from per_device
)
select step, devices, round(100.0 * devices / nullif(landed, 0), 1) as pct_of_landed
from totals,
lateral (values
  (1, 'landed',        landed),
  (2, 'inline_pick',   inline_pick),
  (3, 'tool',          tool),
  (4, 'mock_complete', mock_complete),
  (5, 'bridge_play',   bridge_play),
  (6, 'bridge_save',   bridge_save),
  (7, 'reached_game',  reached_game),
  (8, 'account',       account)
) as s(ord, step, devices)
order by ord;

-- Targets after 2 weeks: inline_pick ≥ 15%, reached_game ≥ 5%, account ≥ 15 devices.
--
-- Accounts by signup landing page (user_attribution, PR #534), to cross-check:
--   select landing_path, count(*) from user_attribution
--   where created_at >= '2026-12-07' and landing_path like '/mock-draft/2027/%'
--   group by 1 order by 2 desc;
