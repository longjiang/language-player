"""SPEC-157 disposable PostgreSQL rehearsal; never connect to production.

Run against a fresh local cluster/database named lp_study_fixture_* with no
existing application roles or auth schema. Takes only a loopback port and a
fixture DB name; never reads any application environment or credentials.
"""
import argparse
from pathlib import Path
import psycopg2

p = argparse.ArgumentParser()
p.add_argument('--port', type=int, default=55439)
p.add_argument('--database', default='lp_study_fixture_20261228')
args = p.parse_args()
assert args.database.startswith('lp_study_fixture_')
A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
S='cccccccc-cccc-4ccc-8ccc-cccccccccccc'

conn=psycopg2.connect(host='127.0.0.1',port=args.port,dbname=args.database,connect_timeout=5)
conn.autocommit=True
try:
    with conn.cursor() as c:
        c.execute("""select current_database(),to_regnamespace('auth'),
          to_regclass('public.user_study_intervals'),
          exists(select 1 from pg_roles where rolname in ('lp_backend','anon','authenticated','service_role'))""")
        db,auth,raw,roles=c.fetchone()
        assert db.startswith('lp_study_fixture_') and auth is None and raw is None and not roles
        c.execute("""create role lp_backend nologin; create role anon nologin;
          create role authenticated nologin; create role service_role nologin bypassrls;
          create schema auth; create table auth.users(id uuid primary key);
          create function auth.uid() returns uuid stable language sql
            as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
          alter default privileges in schema public grant all on tables to anon, authenticated, service_role, lp_backend;
          create table public.user_progress(user_id uuid,l2 text,time_ms bigint,level integer,primary key(user_id,l2));""")
        c.execute('insert into auth.users values (%s),(%s)',(A,B))
        c.execute('insert into public.user_progress values (%s,%s,%s,%s)',(A,'es',12345,3))
        migration=Path(__file__).resolve().parents[1]/'migrations/202612280002_user_study_time.sql'
        c.execute(migration.read_text())
        for table in ('public.user_study_intervals','public.user_study_days'):
            c.execute("""select relrowsecurity from pg_class where oid=%s::regclass""",(table,))
            assert c.fetchone()==(True,)
            for role in ('anon','authenticated','service_role'):
                for priv in ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE'):
                    c.execute('select has_table_privilege(%s,%s,%s)',(role,table,priv))
                    assert c.fetchone()==(False,), (role,table,priv)
            for priv in ('DELETE','TRUNCATE','UPDATE'):
                c.execute('select has_table_privilege(%s,%s,%s)',('lp_backend',table,priv))
                assert c.fetchone()==(False,),priv
        for column,allowed in [('level',False),('l2',False),('session_id',False),('confirmed_end_ms',True),('revision',True)]:
            c.execute("select has_column_privilege('lp_backend','public.user_study_intervals',%s,'UPDATE')",(column,))
            assert c.fetchone()==(allowed,),column
        for column,allowed in [('utc_day',False),('auth_user_id',False),('segments',True),('level_ms',True)]:
            c.execute("select has_column_privilege('lp_backend','public.user_study_days',%s,'UPDATE')",(column,))
            assert c.fetchone()==(allowed,),column

        def denied(sql,params=()):
            c.execute('savepoint forbidden')
            try:
                c.execute(sql,params)
            except psycopg2.Error as exc:
                assert exc.pgcode=='42501',exc.pgcode
                c.execute('rollback to savepoint forbidden')
            else:
                raise AssertionError('unexpectedly allowed restricted action')
            c.execute('release savepoint forbidden')

        c.execute('begin; set local role lp_backend; set local row_security=on')
        c.execute("select set_config('request.jwt.claim.sub',%s,true)",(A,))
        c.execute("select row_security_active('public.user_study_intervals'::regclass),row_security_active('public.user_study_days'::regclass)")
        assert c.fetchone()==(True,True)
        raw="""insert into public.user_study_intervals(auth_user_id,session_id,l2,activity,level,source,started_at_ms,confirmed_end_ms,revision)
           values (%s,%s,'es','reading',7,'ios',1000,2000,1)"""
        c.execute(raw,(A,S))
        denied(raw,(B,S))
        denied("update public.user_study_intervals set level=2")
        c.execute("update public.user_study_intervals set confirmed_end_ms=3000,revision=2")
        assert c.rowcount==1
        day="""insert into public.user_study_days(auth_user_id,utc_day,segments,level_ms,language_ms)
            values (%s,'2026-12-28','[]','{}','{}')"""
        c.execute(day,(A,));denied(day,(B,))
        denied("update public.user_study_days set utc_day='2026-12-29'")
        c.execute("select set_config('request.jwt.claim.sub',%s,true)",(B,))
        c.execute("select (select count(*) from public.user_study_intervals),(select count(*) from public.user_study_days)")
        assert c.fetchone()==(0,0)
        c.execute("update public.user_study_intervals set revision=3")
        assert c.rowcount==0
        c.execute("select set_config('request.jwt.claim.sub','',true)")
        c.execute("select count(*) from public.user_study_intervals")
        assert c.fetchone()==(0,)
        c.execute('commit')
        c.execute('delete from auth.users where id=%s',(A,))
        c.execute("select (select count(*) from public.user_study_intervals),(select count(*) from public.user_study_days)")
        assert c.fetchone()==(0,0)
        c.execute("select time_ms,level from public.user_progress")
        assert c.fetchone()==(12345,3)
        print('PASS: default ACL removal, exact column grants, owner RLS, cross-owner denial, immutable identities, cascade and preserved legacy progress')
finally:
    conn.close()
