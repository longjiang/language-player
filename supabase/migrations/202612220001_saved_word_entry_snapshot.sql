-- Additive migration for durable, user-owned saved AI dictionary entries.
alter table public.user_saved_words
  add column if not exists entry_snapshot jsonb;
