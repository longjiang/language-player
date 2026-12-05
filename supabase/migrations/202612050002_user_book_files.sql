-- SPEC-130 — the reader shelf (ebooks and images).
--
-- One row per live (user, kind, sha256): the dedupe rule, in the schema. The
-- bytes are the SPEC-113 user_files row this points at; this table is the
-- authority on what is on a user's shelf, in which language, and when it was
-- last opened (the downgrade rule keeps the most recently accessed items).
--
-- Ownership follows the user_files pattern: a real FK to auth.users with ON
-- DELETE CASCADE, owner-scoped RLS, and explicit grants. Storage objects are
-- still deleted through routes/auth.py (delete_all_for_user), not cascaded.
--
-- `sha256` is computed by the server in the same streaming pass that already
-- verifies the upload (SPEC-113), never trusted from the client. `l2` is on the
-- row so the per-language shelf limit is one indexed count and the server never
-- parses a book to learn its language. `ocr_markdown` is images only: the OCR
-- text produced on the device, so a second device does not pay for /vision
-- again.

begin;

create table if not exists public.user_book_files (
  user_id        uuid    not null references auth.users(id) on delete cascade,
  kind           text    not null check (kind in ('ebook', 'image')),
  sha256         text    not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_id        text    not null,
  l2             text    not null default '',
  title          text    not null default '',
  author         text    not null default '',
  ocr_markdown   text,
  byte_size      integer not null check (byte_size > 0),
  mime           text    not null,
  added_at       bigint  not null,
  last_opened_at bigint,
  updated_at     bigint  not null,
  deleted_at     bigint,
  primary key (user_id, kind, sha256)
);

-- The per-language limit counts live rows, per kind.
create index if not exists user_book_files_shelf
  on public.user_book_files (user_id, kind, l2)
  where deleted_at is null;

-- The downgrade rule orders by last access within a language and kind.
create index if not exists user_book_files_recent
  on public.user_book_files (user_id, kind, l2, last_opened_at desc nulls last)
  where deleted_at is null;

alter table public.user_book_files enable row level security;

drop policy if exists owner_select on public.user_book_files;
drop policy if exists owner_insert on public.user_book_files;
drop policy if exists owner_update on public.user_book_files;
drop policy if exists owner_delete on public.user_book_files;

create policy owner_select on public.user_book_files
  for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.user_book_files
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.user_book_files
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy owner_delete on public.user_book_files
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.user_book_files to authenticated;

commit;
