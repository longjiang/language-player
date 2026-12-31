-- Disposable PostgreSQL only. Run after the migration with empty fixture tables.
-- In test copies substitute a historical Monday for the production cutoff.
begin;
set local timezone = 'UTC';
insert into auth.users values
 (1,current_date-60,null),(2,current_date-60,null),(3,current_date-60,null),
 (4,current_date-60,null),(5,current_date-60,now()),(6,now()-interval '1 second',null);
insert into public.user_id_map values (4);
insert into public.user_acquisition values (1,'youtube');
with periods(id,day_offset,ms,client) as (values
 (1,0,30000,'web'),(1,1,30000,'web'),(1,7,60000,'ios'),
 (1,28,60000,'web'),(2,7,60000,'web'),(2,35,60000,'web'),
 (3,6,59999,'web'))
insert into public.user_study_days
select id,current_date-60+day_offset,
 jsonb_build_array(jsonb_build_array(t,t+ms,'zh','reading',client,1))
from periods cross join lateral
 (select (extract(epoch from (current_date-60+day_offset)::timestamptz)*1000)::bigint as t) times;
do $$
declare r jsonb;
begin
  r := security.admin_retention()->'rows';
  assert jsonb_array_length(r)=2;
  assert r->0 @> '{"signups":1,"activated":null,"week":null,"month":null}';
  assert r->1 @> '{"signups":3,"activated":1,"week":2,"month":1,"week_active":1,"month_active":1}';
  assert security.admin_retention('web','zh')->'rows'->1 @> '{"week":1,"week_active":0,"signups":3}';
  assert security.admin_retention(null,'ja')->'rows'->1 @> '{"activated":0,"signups":3}';
  assert security.admin_retention(null,null,'youtube')->'rows'->0 @> '{"signups":1,"month_active":1}';
  assert security.admin_retention(null,null,'other')->'rows'='[]'::jsonb;
end $$;
-- A two-minute segment straddling day seven credits one minute to each window.
-- Use noon signups so the boundary lies within a UTC day.
insert into auth.users values (7,current_date-60+time '12:00',null);
insert into public.user_study_days
select 7,current_date-53,jsonb_build_array(jsonb_build_array(t-60000,t+60000,'ja','video','android',2))
from (select (extract(epoch from (current_date-53+time '12:00'))*1000)::bigint t) times;
do $$
begin
  assert security.admin_retention('android','ja','unknown')->'rows'->1
    @> '{"signups":3,"activated":1,"week":1,"week_active":1,"month":0}';
end $$;
rollback;
