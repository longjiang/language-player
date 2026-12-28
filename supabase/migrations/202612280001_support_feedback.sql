-- SPEC-156: private product-feedback reports and canonical engineering issues.
-- Independent of Classic/video public.feedback. No existing data changes.
begin;

create table if not exists public.support_issues (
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
create index if not exists support_issues_status_created
  on public.support_issues(status, created_at desc, id desc);

create table if not exists public.support_feedback (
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
  issue_id uuid references public.support_issues(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(auth_user_id, request_id),
  check ((source = 'app' and auth_user_id is not null and source_reference is null)
    or (source <> 'app' and auth_user_id is null)),
  check (status <> 'linked' or issue_id is not null)
);
create unique index if not exists support_feedback_external_request
  on public.support_feedback(request_id) where source <> 'app';
create index if not exists support_feedback_owner_quota
  on public.support_feedback(auth_user_id, created_at desc);
create index if not exists support_feedback_status_created
  on public.support_feedback(status, created_at desc, id desc);
create index if not exists support_feedback_issue
  on public.support_feedback(issue_id);
create index if not exists support_feedback_external_reference
  on public.support_feedback(source, source_reference) where source_reference is not null;

alter table public.support_feedback enable row level security;
alter table public.support_issues enable row level security;
revoke all on public.support_feedback, public.support_issues from public, anon, authenticated;
grant select, insert, delete on public.support_feedback to lp_backend;
grant update (status, follow_up, issue_id, updated_at) on public.support_feedback to lp_backend;
grant select, insert on public.support_issues to lp_backend;
grant update (kind, title, description, priority, status, commit_sha, release_version, updated_at)
  on public.support_issues to lp_backend;

drop policy if exists support_feedback_select on public.support_feedback;
create policy support_feedback_select on public.support_feedback for select to lp_backend
  using (auth_user_id = (select auth.uid()) or (select security.backend_is_admin()));
drop policy if exists support_feedback_insert on public.support_feedback;
create policy support_feedback_insert on public.support_feedback for insert to lp_backend
  with check (
    (source = 'app' and auth_user_id = (select auth.uid())
      and status = 'pending' and follow_up = 'pending' and issue_id is null)
    or (source <> 'app' and (select security.backend_is_admin())
      and status = 'pending' and follow_up = 'pending' and issue_id is null)
  );
drop policy if exists support_feedback_update on public.support_feedback;
create policy support_feedback_update on public.support_feedback for update to lp_backend
  using ((select security.backend_is_admin())) with check ((select security.backend_is_admin()));
drop policy if exists support_feedback_delete on public.support_feedback;
create policy support_feedback_delete on public.support_feedback for delete to lp_backend
  using ((select security.backend_is_admin()));

drop policy if exists support_issues_select on public.support_issues;
create policy support_issues_select on public.support_issues for select to lp_backend
  using ((select security.backend_is_admin()));
drop policy if exists support_issues_insert on public.support_issues;
create policy support_issues_insert on public.support_issues for insert to lp_backend
  with check ((select security.backend_is_admin()));
drop policy if exists support_issues_update on public.support_issues;
create policy support_issues_update on public.support_issues for update to lp_backend
  using ((select security.backend_is_admin())) with check ((select security.backend_is_admin()));
commit;
