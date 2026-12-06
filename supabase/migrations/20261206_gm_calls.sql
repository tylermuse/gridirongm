-- GM Trade Calls (Dec 2026): one row per call to an AI team's GM.
-- Written by /api/gm-call/session (start) and /api/gm-call/end (finish) with
-- the service key; players never read or write it directly, so RLS is on with
-- no policies. Holds counts and timings only: no audio, no transcript.
-- CI does not run migrations: apply to the live project by hand. Until it
-- runs, the session route answers 503 "not_ready" and no call can start.
create table if not exists public.gm_calls (
  id             uuid        primary key,
  user_id        uuid        not null references auth.users(id) on delete cascade,
  started_at     timestamptz not null default now(),
  ended_at       timestamptz,
  mode           text        not null check (mode in ('voice', 'text')),
  outcome        text        check (outcome in ('deal', 'no_deal', 'gm_hung_up', 'user_hung_up', 'time_limit', 'error')),
  offers         integer     not null default 0,
  duration_s     integer,
  input_tokens   integer,
  output_tokens  integer,
  model          text        not null,
  tier           text        not null,              -- 'premium' (admins resolve to premium)
  team_id        text                               -- the AI team called, e.g. 'team-1'
);

alter table public.gm_calls enable row level security;

-- Daily caps count a user's calls since midnight UTC, and all calls since midnight UTC.
create index if not exists gm_calls_user_started_idx on public.gm_calls (user_id, started_at desc);
create index if not exists gm_calls_started_idx on public.gm_calls (started_at desc);
