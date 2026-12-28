-- SPEC-156: rename the existing video-feedback relation in place.
-- Keep the old SQL name working during rolling Flask deploys/rollback.
-- Requires PostgreSQL 15+ for security_invoker views.
begin;
set local lock_timeout = '5s';

-- Fail closed on an unexpected pre-existing relation or changed grants/RLS.
-- PostgreSQL puts the lock on the original relation; the rename keeps its OID.
lock table public.feedback in access exclusive mode;
do $$
begin
  if current_setting('server_version_num')::integer < 150000 then
    raise exception 'feedback rename requires PostgreSQL 15 or newer';
  end if;
  if to_regclass('public.feedback_reports_youtube_videos') is not null then
    raise exception 'feedback_reports_youtube_videos already exists';
  end if;
  if not exists (
    select 1 from pg_class
    where oid = 'public.feedback'::regclass and relkind = 'r' and relrowsecurity
  ) then
    raise exception 'feedback is not the expected RLS-enabled table';
  end if;
  -- Effective privileges of the existing API roles must not be widened by
  -- an alias. Backend access to the base remains exactly as before.
  if exists (
    select 1 from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where c.oid = 'public.feedback'::regclass
      and a.grantee <> c.relowner
      and (a.is_grantable or (a.grantee <> 'service_role'::regrole and
        (a.grantee <> 'lp_backend'::regrole or a.privilege_type not in ('SELECT','INSERT','UPDATE','DELETE'))))
  ) then
    raise exception 'unexpected feedback table grant; review before rename';
  end if;
  if not (
    has_table_privilege('lp_backend', 'public.feedback', 'SELECT') and
    has_table_privilege('lp_backend', 'public.feedback', 'INSERT') and
    has_table_privilege('lp_backend', 'public.feedback', 'UPDATE') and
    has_table_privilege('lp_backend', 'public.feedback', 'DELETE')
  ) then
    raise exception 'feedback backend privileges have changed';
  end if;
  if not (
    has_table_privilege('service_role', 'public.feedback', 'SELECT') and
    has_table_privilege('service_role', 'public.feedback', 'INSERT') and
    has_table_privilege('service_role', 'public.feedback', 'UPDATE') and
    has_table_privilege('service_role', 'public.feedback', 'DELETE')
  ) then
    raise exception 'feedback deployed service-role privileges have changed';
  end if;
end $$;

alter table public.feedback rename to feedback_reports_youtube_videos;

create view public.feedback
  with (security_invoker = true)
  as select * from public.feedback_reports_youtube_videos;

-- Supabase may install default ACLs on a new view. Revoke every non-owner
-- default grant, then restore only the verified existing backend and privileged service-role CRUD grants.
do $$
declare
  grantee_name text;
begin
  for grantee_name in
    select distinct case when a.grantee = 0 then 'PUBLIC'
                         else quote_ident(r.rolname) end
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    left join pg_roles r on r.oid = a.grantee
    where c.oid = 'public.feedback'::regclass and a.grantee <> c.relowner
  loop
    execute format('revoke all privileges on table public.feedback from %s', grantee_name);
  end loop;
end $$;

revoke all on public.feedback from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.feedback to lp_backend, service_role;

-- The renamed base table retains all original RLS policies, FK dependencies,
-- ACLs, constraints, triggers, identity and sequence defaults. The old view
-- is automatically updatable; only callers allowed by the base policy can
-- use it. Keep this view until all old workers and rollback windows retire.
commit;
