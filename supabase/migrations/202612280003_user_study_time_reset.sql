-- SPEC-157 follow-up: owner-confirmed measured-time reset. Additive only.
-- Do not deploy an old Flask interval writer after these resets are enabled.
begin;
create table public.user_study_resets (
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  l2 text not null check (char_length(l2) between 2 and 24),
  epoch bigint not null check (epoch between 1 and 9007199254740991),
  reset_at_ms bigint not null check (reset_at_ms > 0),
  request_id uuid not null,
  primary key (auth_user_id, l2)
);
alter table public.user_study_resets enable row level security;
revoke all on public.user_study_resets from public, anon, authenticated, service_role, lp_backend;
grant select, insert on public.user_study_resets to lp_backend;
grant update (epoch, reset_at_ms, request_id) on public.user_study_resets to lp_backend;
create policy study_owner_select on public.user_study_resets for select to lp_backend
  using (auth_user_id = (select auth.uid()));
create policy study_owner_insert on public.user_study_resets for insert to lp_backend
  with check (auth_user_id = (select auth.uid()));
create policy study_owner_update on public.user_study_resets for update to lp_backend
  using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()));

-- Metadata-only fast default for existing rows. Epoch is immutable to the
-- route role (existing column-limited UPDATE grants remain in force).
alter table public.user_study_intervals add column epoch bigint not null default 0
  check (epoch between 0 and 9007199254740991);

-- Defence in depth: even an older checkpoint writer that omits epoch (0)
-- cannot re-create erased rows. A pre-reset insert and reset share the same
-- transaction lock. Invoker rights preserve owner RLS.
create function public.study_time_check_checkpoint_epoch() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare expected_epoch bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('study-time:' || new.auth_user_id::text, 0));
  select epoch into expected_epoch from public.user_study_resets
    where auth_user_id = new.auth_user_id and l2 = new.l2;
  if new.epoch <> coalesce(expected_epoch, 0) then
    raise exception 'study time epoch mismatch' using errcode = '23514';
  end if;
  -- A pre-epoch writer can continue updating epoch-zero rows only. Explicit
  -- transaction-local epoch evidence is mandatory for later checkpoints.
  if tg_op = 'UPDATE' and (old.epoch <> new.epoch or
      coalesce(nullif(current_setting('study_time.checkpoint_epoch', true), ''), '0') <> new.epoch::text) then
    raise exception 'study time checkpoint epoch mismatch' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function public.study_time_check_checkpoint_epoch() from public, anon, authenticated, service_role;
grant execute on function public.study_time_check_checkpoint_epoch() to lp_backend;
create trigger study_time_checkpoint_epoch before insert or update on public.user_study_intervals
  for each row execute function public.study_time_check_checkpoint_epoch();

grant delete on public.user_study_intervals to lp_backend;
create policy study_owner_delete on public.user_study_intervals for delete to lp_backend
  using (auth_user_id = (select auth.uid()));

commit;
