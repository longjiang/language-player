// Run from the repository root with a disposable PGlite installation:
// npm install --prefix /tmp/lp-retention-test --ignore-scripts @electric-sql/pglite
// node supabase/tests/admin_retention.mjs /tmp/lp-retention-test
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { PGlite } = createRequire(resolve(process.argv[2] ?? '.', 'package.json'))(
  '@electric-sql/pglite',
);
import { readFileSync } from 'node:fs';
const db = new PGlite();
await db.exec(`create schema security; create schema auth;
create role anon;create role authenticated;create role service_role;create role lp_backend;
create function security.backend_is_admin() returns boolean language sql as 'select true';
create table auth.users(id int,created_at timestamptz,deleted_at timestamptz);
create table public.user_id_map(auth_user_id int);
create table public.user_acquisition(user_id int,source text);
create table public.user_study_days(auth_user_id int,utc_day date,segments jsonb);`);
const sql = readFileSync('supabase/migrations/202612310001_admin_retention.sql', 'utf8');
await db.exec(sql);
await db.exec(sql.replace('2026-12-29', '2020-01-06'));
await db.exec(readFileSync('supabase/tests/admin_retention.sql', 'utf8'));
await db.exec(
  "create or replace function security.backend_is_admin() returns boolean language sql as 'select false'",
);
await assert.rejects(db.query('select security.admin_retention()'), { code: '42501' });
console.log('passed');
await db.close();
