-- SPEC-115 — AI Chat: conversations and per-turn segments.
--
-- One conversation row per scene; one message row per turn. A message is an
-- ordered jsonb array of segments ({type,text}); user turns have exactly one
-- dialogue/action segment and assistant turns have 1..8 dialogue/narration
-- segments (enforced by the Flask layer, which owns the reply parser).
--
-- The server owns the transcript: clients send only a text/kind per turn, and
-- the model input is rebuilt from these rows. Account deletion cascades.

begin;

create table if not exists public.ai_chat_conversations (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  l1_code      text not null,
  l2_code      text not null,
  situation    text not null,
  student_role text not null,
  ai_role      text not null,
  title        text,
  avatar_row   smallint,
  avatar_col   smallint,
  created_at   bigint not null,
  updated_at   bigint not null,
  constraint ai_chat_avatar_row_range
    check (avatar_row is null or avatar_row between 1 and 10),
  constraint ai_chat_avatar_col_range
    check (avatar_col is null or avatar_col between 1 and 20),
  constraint ai_chat_avatar_pair
    check ((avatar_row is null) = (avatar_col is null))
);

create index if not exists ai_chat_conversations_owner_l2
  on public.ai_chat_conversations (user_id, l2_code, updated_at desc);

create table if not exists public.ai_chat_messages (
  id                uuid primary key default gen_random_uuid(),
  conversation_id   uuid not null references public.ai_chat_conversations(id) on delete cascade,
  role              text not null check (role in ('user', 'assistant')),
  segments          jsonb not null,
  client_message_id text,
  created_at        bigint not null
);

create index if not exists ai_chat_messages_conversation
  on public.ai_chat_messages (conversation_id, created_at, id);

-- Idempotency for a student turn: a retry with the same client id can never
-- create a second user message.
create unique index if not exists ai_chat_messages_client_id
  on public.ai_chat_messages (conversation_id, client_message_id)
  where client_message_id is not null;

-- Deny-by-default baseline (same shape as user_task_*): RLS on, owner-scoped
-- policies, explicit grants. Defence in depth only — clients never speak
-- PostgREST (ADR-0023) and Flask connects as its own role.
alter table public.ai_chat_conversations enable row level security;
alter table public.ai_chat_messages      enable row level security;

drop policy if exists owner_select on public.ai_chat_conversations;
drop policy if exists owner_insert on public.ai_chat_conversations;
drop policy if exists owner_update on public.ai_chat_conversations;
drop policy if exists owner_delete on public.ai_chat_conversations;

create policy owner_select on public.ai_chat_conversations
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy owner_insert on public.ai_chat_conversations
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy owner_update on public.ai_chat_conversations
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy owner_delete on public.ai_chat_conversations
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete
  on table public.ai_chat_conversations to authenticated;

drop policy if exists owner_select on public.ai_chat_messages;
drop policy if exists owner_insert on public.ai_chat_messages;
drop policy if exists owner_delete on public.ai_chat_messages;

create policy owner_select on public.ai_chat_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.ai_chat_conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
  );
create policy owner_insert on public.ai_chat_messages
  for insert to authenticated
  with check (
    exists (
      select 1 from public.ai_chat_conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
  );
create policy owner_delete on public.ai_chat_messages
  for delete to authenticated
  using (
    exists (
      select 1 from public.ai_chat_conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
  );

grant select, insert, delete
  on table public.ai_chat_messages to authenticated;

commit;
