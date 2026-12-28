-- SPEC-157: measured V3 elapsed study; no import/update of legacy progress.
begin;
create table if not exists public.user_study_intervals (
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  l2 text not null check (char_length(l2) between 2 and 24),
  activity text not null check (activity in ('video','listening','reading','review','lesson','conversation','dictionary')),
  level smallint check (level between 1 and 7),
  source text not null check (source in ('web','ios','android','extension')),
  started_at_ms bigint not null check (started_at_ms >= 0),
  confirmed_end_ms bigint not null,
  revision bigint not null check (revision between 1 and 9007199254740991),
  closed boolean not null default false,
  attention_ms jsonb not null default '[]'::jsonb check (jsonb_typeof(attention_ms) = 'array' and jsonb_array_length(attention_ms) <= 960),
  received_at timestamptz not null default now(),
  primary key (auth_user_id, session_id),
  check (confirmed_end_ms > started_at_ms and confirmed_end_ms - started_at_ms <= 14400000)
);
create index if not exists study_intervals_owner_start
  on public.user_study_intervals (auth_user_id, started_at_ms);

-- Rebuildable, disjoint per-UTC-day projection; raw intervals remain authoritative.
create table if not exists public.user_study_days (
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  utc_day date not null,
  segments jsonb not null check (jsonb_typeof(segments) = 'array'),
  level_ms jsonb not null check (jsonb_typeof(level_ms) = 'object'),
  language_ms jsonb not null check (jsonb_typeof(language_ms) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (auth_user_id, utc_day)
);
alter table public.user_study_intervals enable row level security;
alter table public.user_study_days enable row level security;
-- Supabase can grant service_role (BYPASSRLS) on new public tables by default.
revoke all on public.user_study_intervals, public.user_study_days from public, anon, authenticated, service_role, lp_backend;
grant select, insert on public.user_study_intervals to lp_backend;
grant update (confirmed_end_ms, revision, closed, attention_ms, received_at) on public.user_study_intervals to lp_backend;
grant select, insert on public.user_study_days to lp_backend;
grant update (segments, level_ms, language_ms, updated_at) on public.user_study_days to lp_backend;
do $$
declare
  t text;
begin
  foreach t in array array['user_study_intervals','user_study_days'] loop
    execute format('drop policy if exists study_owner_select on public.%I',t);
    execute format('create policy study_owner_select on public.%I for select to lp_backend using (auth_user_id = (select auth.uid()))',t);
    execute format('drop policy if exists study_owner_insert on public.%I',t);
    execute format('create policy study_owner_insert on public.%I for insert to lp_backend with check (auth_user_id = (select auth.uid()))',t);
    execute format('drop policy if exists study_owner_update on public.%I',t);
    execute format('create policy study_owner_update on public.%I for update to lp_backend using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()))',t);
  end loop;
end $$;
commit;
