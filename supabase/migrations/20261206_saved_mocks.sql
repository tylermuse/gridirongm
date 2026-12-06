-- Saved mock drafts ("Save this mock" on the /mock-draft results screen, Dec 2026).
-- One row per save. A guest's mock is stashed in localStorage before sign-up and
-- written here once they are signed in. CI does not run migrations: apply to
-- the live project by hand. Until it runs, saving shows an error and nothing else breaks.
create table if not exists public.saved_mocks (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users(id) on delete cascade,
  team         text        not null,                 -- team abbrev, e.g. 'LV'
  picks        jsonb       not null,                 -- [{pick, round, pid, name, pos, college, grade}]
  grade        text,                                 -- class grade, e.g. 'B+'
  share_params text        not null,                 -- /mock-draft?<share_params> replays it
  created_at   timestamptz not null default now()
);

alter table public.saved_mocks enable row level security;

drop policy if exists saved_mocks_rw_own on public.saved_mocks;
create policy saved_mocks_rw_own on public.saved_mocks
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists saved_mocks_user_created_idx
  on public.saved_mocks (user_id, created_at desc);
