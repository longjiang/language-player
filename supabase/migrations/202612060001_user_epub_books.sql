-- SPEC-065 — cross-device EPUB reading progress.
--
-- One row per (user, book). `book_id` is the SHA-256 hex digest of the book's
-- bytes (SPEC-130 decision 1: one hash everywhere — dedupe, shelf key and sync
-- key). Progress itself is not trusted from the client: it is recomputed from
-- read_chars / total_chars so two parsers that disagree about the character
-- count still converge on a fraction.
--
-- `location` is the portable position (formatVersion, spineIndex, blockIndex,
-- offset, chapterHref, chapterLabel, blockTextHash) so a position saved by web's
-- epubjs-derived model can be resolved by mobile's block stream, and vice versa.
--
-- `deleted_at` is a tombstone: a stale offline upsert must never resurrect a
-- book the user removed on another device.

begin;

create table if not exists public.user_epub_books (
  user_id     uuid    not null references auth.users(id) on delete cascade,
  book_id     text    not null,
  l2          text    not null default '',
  title       text    not null default '',
  author      text    not null default '',
  file_name   text    not null default '',
  file_size   bigint  not null default 0,
  location    jsonb   not null default '{}'::jsonb,
  total_chars bigint  not null default 0,
  read_chars  bigint  not null default 0,
  progress    double precision not null default 0,
  added_at    bigint  not null default 0,
  last_read_at bigint not null default 0,
  updated_at  bigint  not null default 0,
  deleted_at  bigint,
  primary key (user_id, book_id)
);

create index if not exists user_epub_books_by_l2
  on public.user_epub_books (user_id, l2, deleted_at);

create index if not exists user_epub_books_by_updated
  on public.user_epub_books (user_id, updated_at);

alter table public.user_epub_books enable row level security;

drop policy if exists owner_select on public.user_epub_books;
drop policy if exists owner_insert on public.user_epub_books;
drop policy if exists owner_update on public.user_epub_books;
drop policy if exists owner_delete on public.user_epub_books;

create policy owner_select on public.user_epub_books
  for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.user_epub_books
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.user_epub_books
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy owner_delete on public.user_epub_books
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.user_epub_books to authenticated;

commit;
