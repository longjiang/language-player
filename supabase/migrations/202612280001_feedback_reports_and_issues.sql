-- SPEC-156: private product-feedback reports and canonical engineering issues.
-- Independent of Classic/video public.feedback_reports_youtube_videos (renamed separately). No existing data changes.
begin;

create table if not exists public.feedback_issues (
  id uuid primary key,
  kind text not null check (kind in ('bug', 'feature')),
  title text not null check (char_length(title) between 1 and 160),
  description text not null check (char_length(description) between 1 and 4000),
  priority text not null default 'normal' check (priority in ('critical', 'high', 'normal', 'low')),
  status text not null default 'triage' check (status in ('triage', 'planned', 'in_progress', 'fixed_locally', 'released', 'not_planned')),
  commit_sha text check (commit_sha ~ '^[0-9a-f]{7,64}$'),
  release_version text check (char_length(release_version) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists feedback_issues_status_created
  on public.feedback_issues(status, created_at desc, id desc);

create table if not exists public.feedback_reports (
  id uuid primary key,
  request_id uuid not null,
  -- App identity comes exclusively from the verified bearer. External reports
  -- remain unverified and are identified by a minimal private reference.
  auth_user_id uuid references auth.users(id) on delete cascade,
  source text not null check (source in ('app', 'email', 'discord', 'social', 'manual')),
  kind text not null check (kind in ('bug', 'feature')),
  summary text not null check (char_length(summary) between 1 and 160),
  description text not null check (char_length(description) between 1 and 4000),
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object'),
  source_reference text check (char_length(source_reference) between 1 and 300),
  status text not null default 'pending' check (status in ('pending', 'needs_clarification', 'linked', 'not_engineering', 'resolved')),
  follow_up text not null default 'pending' check (follow_up in ('pending', 'not_needed', 'sent')),
  issue_id uuid references public.feedback_issues(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(auth_user_id, request_id),
  check ((source = 'app' and auth_user_id is not null and source_reference is null)
    or (source <> 'app' and auth_user_id is null)),
  check (status <> 'linked' or issue_id is not null)
);
create unique index if not exists feedback_reports_external_request
  on public.feedback_reports(request_id) where source <> 'app';
create index if not exists feedback_reports_owner_quota
  on public.feedback_reports(auth_user_id, created_at desc);
create index if not exists feedback_reports_status_created
  on public.feedback_reports(status, created_at desc, id desc);
create index if not exists feedback_reports_issue
  on public.feedback_reports(issue_id);
create index if not exists feedback_reports_external_reference
  on public.feedback_reports(source, source_reference) where source_reference is not null;

alter table public.feedback_reports enable row level security;
alter table public.feedback_issues enable row level security;
revoke all on public.feedback_reports, public.feedback_issues from public, anon, authenticated;
grant select, insert, delete on public.feedback_reports to lp_backend;
grant update (status, follow_up, issue_id, updated_at) on public.feedback_reports to lp_backend;
grant select, insert on public.feedback_issues to lp_backend;
grant update (kind, title, description, priority, status, commit_sha, release_version, updated_at)
  on public.feedback_issues to lp_backend;

drop policy if exists feedback_reports_select on public.feedback_reports;
create policy feedback_reports_select on public.feedback_reports for select to lp_backend
  using (auth_user_id = (select auth.uid()) or (select security.backend_is_admin()));
drop policy if exists feedback_reports_insert on public.feedback_reports;
create policy feedback_reports_insert on public.feedback_reports for insert to lp_backend
  with check (
    (source = 'app' and auth_user_id = (select auth.uid())
      and status = 'pending' and follow_up = 'pending' and issue_id is null)
    or (source <> 'app' and (select security.backend_is_admin())
      and status = 'pending' and follow_up = 'pending' and issue_id is null)
  );
drop policy if exists feedback_reports_update on public.feedback_reports;
create policy feedback_reports_update on public.feedback_reports for update to lp_backend
  using ((select security.backend_is_admin())) with check ((select security.backend_is_admin()));
drop policy if exists feedback_reports_delete on public.feedback_reports;
create policy feedback_reports_delete on public.feedback_reports for delete to lp_backend
  using ((select security.backend_is_admin()));

drop policy if exists feedback_issues_select on public.feedback_issues;
create policy feedback_issues_select on public.feedback_issues for select to lp_backend
  using ((select security.backend_is_admin()));
drop policy if exists feedback_issues_insert on public.feedback_issues;
create policy feedback_issues_insert on public.feedback_issues for insert to lp_backend
  with check ((select security.backend_is_admin()));
drop policy if exists feedback_issues_update on public.feedback_issues;
create policy feedback_issues_update on public.feedback_issues for update to lp_backend
  using ((select security.backend_is_admin())) with check ((select security.backend_is_admin()));
commit;
