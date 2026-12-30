-- Draft classes exported from BS College Football, for import into BS Football
-- (docs/college/BUILD-SPEC.md section 9.3, NEXT-BUILD step 13).
--
-- NOT APPLIED. CI does not run migrations: apply to the live project by hand.
-- Until it runs, the college game's export still downloads its file and says
-- the class was not saved to the account, and BS Football's import screen
-- simply shows no saved classes. Nothing else depends on this table.
--
-- One row per signed-in user, college league and draft year, upserted on each
-- export. `payload` is the bs-draft-class v1 file, gzipped and base64-encoded
-- by the client (the same encoding cloud_saves uses): about 30-60 KB for a
-- 314-player class. The client refuses to send more than 2 MB.
-- Idempotent: safe to run twice.
create table if not exists public.draft_classes (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id) on delete cascade,
  league_id   text        not null,                 -- the college league's id
  league_name text        not null,
  season      integer     not null,                 -- college season the class left after
  draft_year  integer     not null,                 -- season + 1
  payload     text        not null check (char_length(payload) <= 3000000),
  created_at  timestamptz not null default now(),   -- set again on each re-export
  unique (user_id, league_id, draft_year)
);

alter table public.draft_classes enable row level security;

-- Owners read and write their own rows; nobody else sees them.
drop policy if exists draft_classes_rw_own on public.draft_classes;
create policy draft_classes_rw_own on public.draft_classes
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists draft_classes_user_created_idx
  on public.draft_classes (user_id, created_at desc);
