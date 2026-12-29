-- SPEC-089 / SPEC-130: additive, optional page count; no existing rows rewritten.
begin;
alter table public.user_book_files
  add column if not exists pdf_page_count integer check (pdf_page_count > 0);
commit;
