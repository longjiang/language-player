-- SPEC-156 / ADR-0069: bounded, private report evidence, not user-library files.
-- Additive only. Existing text-only reports keep an empty attachment-set digest.
begin;

alter table public.feedback_reports
  add column if not exists attachments_digest text not null default ''
    check (attachments_digest = '' or attachments_digest ~ '^[0-9a-f]{64}$');

create table if not exists public.feedback_attachments (
  report_id uuid not null references public.feedback_reports(id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  jpeg_bytes bytea not null check (octet_length(jpeg_bytes) between 1 and 524288),
  primary key (report_id, position)
);

alter table public.feedback_attachments enable row level security;
-- Supabase can apply default grants to new relations. Keep this child
-- private even if deployment-specific default ACLs are present.
do $$
declare grantee_name text;
begin
  for grantee_name in
    select distinct case when a.grantee = 0 then 'PUBLIC' else quote_ident(r.rolname) end
      from pg_class c
      cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      left join pg_roles r on r.oid = a.grantee
      where c.oid = 'public.feedback_attachments'::regclass and a.grantee <> c.relowner
  loop
    execute format('revoke all on public.feedback_attachments from %s', grantee_name);
  end loop;
end $$;
grant select, insert on public.feedback_attachments to lp_backend;

-- Retry checks read only the existing owner-readable report digest. Even the
-- uploader has no read policy for attachment bytes or metadata.
drop policy if exists feedback_attachments_select on public.feedback_attachments;
create policy feedback_attachments_select on public.feedback_attachments for select to lp_backend
  using ((select security.backend_is_admin()));

drop policy if exists feedback_attachments_insert on public.feedback_attachments;
create policy feedback_attachments_insert on public.feedback_attachments for insert to lp_backend
  with check (exists (
    select 1 from public.feedback_reports r
    where r.id = report_id
      and r.source = 'app' and r.auth_user_id = (select auth.uid())
      and r.attachments_digest <> ''
  ));
commit;
