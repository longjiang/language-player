-- Offline PostgreSQL only. Run against a fresh disposable local cluster and
-- database named lp_feedback_fixture_*; never use a deployed database.
\set ON_ERROR_STOP on
do $$
begin
  if current_database() not like 'lp_feedback_fixture_%'
    or to_regnamespace('auth') is not null
    or to_regclass('public.feedback_reports') is not null
    or exists(select 1 from pg_roles where rolname in ('lp_backend','anon','authenticated','service_role')) then
    raise exception 'requires a new disposable feedback fixture database';
  end if;
end $$;
create role lp_backend nologin;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema security;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid stable language sql
  as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;
create function security.backend_is_admin() returns boolean stable language sql
  as $$ select coalesce(current_setting('fixture.admin',true),'') = 'yes' $$;
grant usage on schema auth, security to lp_backend;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
insert into auth.users values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');

\ir ../migrations/202612280001_feedback_reports_and_issues.sql
\ir ../migrations/202612280004_feedback_attachments.sql

set role lp_backend;
set fixture.uid = '00000000-0000-4000-8000-000000000001';
set fixture.admin = 'no';
insert into feedback_reports(id,request_id,auth_user_id,source,kind,summary,description,attachments_digest)
values ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','app','bug','fixture','fixture',repeat('a',64));
insert into feedback_attachments values ('00000000-0000-4000-8000-000000000011',1,decode('ffd8ffd9','hex'));
do $$ begin
  if exists(select 1 from feedback_attachments) then raise exception 'owner could read screenshots'; end if;
end $$;
set fixture.uid = '00000000-0000-4000-8000-000000000002';
insert into feedback_reports(id,request_id,auth_user_id,source,kind,summary,description,attachments_digest)
values ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','app','bug','fixture','fixture',repeat('b',64));
insert into feedback_attachments values ('00000000-0000-4000-8000-000000000012',1,decode('ffd8ffd9','hex'));
do $$ begin
  begin
    insert into feedback_attachments values ('00000000-0000-4000-8000-000000000011',2,decode('ffd8ffd9','hex'));
    raise exception 'cross-owner screenshot insert was allowed';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from feedback_attachments) then raise exception 'nonadmin could read screenshots'; end if;
end $$;
set fixture.admin = 'yes';
do $$ begin
  if (select count(*) from feedback_attachments) <> 2 then raise exception 'admin cannot read both screenshots'; end if;
end $$;
delete from feedback_reports where id='00000000-0000-4000-8000-000000000011';
do $$ begin
  if (select count(*) from feedback_attachments) <> 1 then raise exception 'report deletion did not cascade'; end if;
end $$;
reset role;
delete from auth.users where id='00000000-0000-4000-8000-000000000002';
do $$ begin
  if exists(select 1 from feedback_attachments) then raise exception 'account deletion did not cascade'; end if;
  if has_table_privilege('anon','feedback_attachments','SELECT')
    or has_table_privilege('authenticated','feedback_attachments','SELECT')
    or has_table_privilege('service_role','feedback_attachments','SELECT')
    or has_table_privilege('anon','feedback_attachments','INSERT')
    or has_table_privilege('authenticated','feedback_attachments','INSERT')
    or has_table_privilege('service_role','feedback_attachments','INSERT')
  then raise exception 'default role privileges leaked'; end if;
end $$;
