-- SPEC-130: additive bibliographic metadata on the canonical ebook shelf.
-- Keep legacy title/author and all progress rows untouched. RLS and grants
-- continue to be inherited from user_book_files.

begin;

alter table public.user_book_files
  add column if not exists file_name text,
  add column if not exists book_title text,
  add column if not exists publication_year integer check (publication_year between 1 and 9999);

-- Older clients stored the display filename in title (sometimes without an
-- extension). Copy exactly rather than inventing a filename or book title.
update public.user_book_files
set file_name = title
where kind = 'ebook' and file_name is null and nullif(btrim(title), '') is not null;

commit;
