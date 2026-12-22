-- SPEC-127 — append-only completed level-test attempts; no existing data changes.
begin;
create table if not exists public.user_level_test_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  l2 text not null,
  attempt_id text not null,
  completed_at timestamptz not null,
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  primary key (user_id, l2, attempt_id)
);
create index if not exists user_level_test_attempts_latest
  on public.user_level_test_attempts (user_id, l2, completed_at desc, attempt_id desc);
alter table public.user_level_test_attempts enable row level security;
revoke all on public.user_level_test_attempts from public, anon, authenticated;
grant select, insert on public.user_level_test_attempts to lp_backend;
create policy owner_select on public.user_level_test_attempts
  for select to lp_backend using ((select auth.uid()) = user_id);
create policy owner_insert on public.user_level_test_attempts
  for insert to lp_backend with check ((select auth.uid()) = user_id);
commit;
