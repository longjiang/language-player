-- SPEC-100. Run as migration owner. Never grant cross-owner table access.
begin;
create or replace function security.admin_retention(
  platform text default null, language_code text default null, acquisition text default null
) returns jsonb language plpgsql stable security definer
set search_path = pg_catalog set timezone = 'UTC' as $$
declare
  cutoff constant date := date '2026-12-29';
  first_week date := greatest(cutoff, date_trunc('week', now())::date - 84);
  result jsonb;
begin
  if security.backend_is_admin() is not true then
    raise insufficient_privilege;
  end if;
  with accounts as (
    select u.id, floor(extract(epoch from u.created_at)*1000)::bigint as signup,
      date_trunc('week', u.created_at)::date as monday,
      case when a.source in ('word_of_mouth','instagram','bilibili','google_ads',
        'hsk_courses','app_store','web_app','chrome_web_store','google_play',
        'google_search','youtube','other') then a.source else 'unknown' end as channel
    from auth.users u
    left join public.user_acquisition a on a.user_id=u.id
    where u.deleted_at is null and u.created_at >= first_week and u.created_at < now()
      and not exists (select from public.user_id_map m where m.auth_user_id=u.id)
  ), segments as (
    -- SPEC-157 stores [startMs,endMs,l2,activity,source,level] without overlap.
    select a.id, s->>2 as l2, s->>4 as client,
      (s->>0)::bigint-a.signup as lo,
      least((s->>1)::bigint, floor(extract(epoch from now())*1000)::bigint)-a.signup as hi
    from accounts a join public.user_study_days d on d.auth_user_id=a.id
      and d.utc_day between a.monday and a.monday+41
    cross join lateral jsonb_array_elements(d.segments) s
  ), totals as (
    select id,
      sum(greatest(0,least(hi,604800000)-greatest(lo,0))) >= 60000 as activated,
      sum(greatest(0,least(hi,1209600000)-greatest(lo,604800000))) >= 60000 as w,
      sum(greatest(0,least(hi,3024000000)-greatest(lo,2419200000))) >= 60000 as m
    from segments
    where (platform is null or client=platform)
      and (language_code is null or l2=language_code)
    group by id
  ), cohorts as (
    select greatest(monday,cutoff) as start, monday+6 as finish, count(*) as signups,
      case when current_date >= monday+14 then count(*) filter(where activated) end as activated,
      case when current_date >= monday+21 then count(*) filter(where w) end as week,
      case when current_date >= monday+42 then count(*) filter(where m) end as month,
      case when current_date >= monday+21 then count(*) filter(where activated and w) end as week_active,
      case when current_date >= monday+42 then count(*) filter(where activated and m) end as month_active
    from accounts left join totals using(id)
    where acquisition is null or channel=acquisition
    group by monday
  )
  select jsonb_build_object(
    'asOf', current_date,
    'rows', coalesce((select jsonb_agg(c order by c.start desc) from cohorts c),'[]'),
    'languages', array(select distinct l2 from segments where l2 ~ '^[A-Za-z0-9-]{1,24}$' order by l2),
    'channels', array(select distinct channel from accounts order by channel)
  ) into result;
  return result;
end $$;
revoke all on function security.admin_retention(text,text,text) from public, anon, authenticated, service_role;
grant execute on function security.admin_retention(text,text,text) to lp_backend;
commit;
