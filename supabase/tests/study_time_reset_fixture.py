"""Disposable local PostgreSQL-only SPEC-157 reset contract rehearsal.

Create a fresh cluster and lp_study_fixture_reset database first. Only loopback
and a fixture-prefixed database are accepted. Never uses application DB/env.
"""
import argparse
from datetime import timedelta
import importlib.util
import os
from pathlib import Path
import sys
from uuid import UUID

import psycopg2

root = Path(__file__).resolve().parents[2]
backend = root / 'zerotohero-python-server'
sys.path.insert(0,str(backend))
spec = importlib.util.spec_from_file_location('reset_route_fixture',backend/'routes/study_time.py')
route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(route)
from study_time import utc_day, parse_range

p=argparse.ArgumentParser()
p.add_argument('--port',type=int,default=55441)
p.add_argument('--database',default='lp_study_fixture_reset')
args=p.parse_args()
assert args.database.startswith('lp_study_fixture_')
A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
T=1_800_000_000_000
os.environ['STUDY_TIME_RESET_ENABLED']='1'
route._now=lambda:T+3_000_000

def uid(i): return str(UUID(int=i))

def data(i,l2,source='web',activity='reading',epoch=0,start=0,end=60000,level=5,marks=None,revision=1):
    return {'sessionId':uid(i),'l2':l2,'source':source,'activity':activity,'startMs':T+start,
            'endMs':T+end,'level':level,'epoch':epoch,'attentionOffsetsMs':marks or [],
            'revision':revision,'closed':False}

conn=psycopg2.connect(host='127.0.0.1',port=args.port,dbname=args.database,connect_timeout=5)
try:
    conn.autocommit=True
    with conn.cursor() as cur:
        cur.execute("""select current_database(),to_regnamespace('auth'),
          to_regclass('public.user_study_intervals'),
          exists(select 1 from pg_roles where rolname in ('lp_backend','anon','authenticated','service_role'))""")
        db,auth,raw,roles=cur.fetchone()
        assert db.startswith('lp_study_fixture_') and auth is None and raw is None and not roles
        cur.execute("""create role lp_backend nologin; create role anon nologin;
          create role authenticated nologin; create role service_role nologin bypassrls;
          create schema auth; create table auth.users(id uuid primary key);
          create function auth.uid() returns uuid stable language sql
            as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
          alter default privileges in schema public grant all on tables to anon, authenticated, service_role, lp_backend;
          create table public.user_progress(user_id uuid,l2 text,time_ms bigint,level integer,primary key(user_id,l2));
          create table public.languages(id integer primary key, "iso639-1" text, "iso639-3" text);
          insert into public.languages values (1,'es','spa'),(2,'zh','zho');
          """)
        cur.execute('insert into auth.users values (%s),(%s)',(A,B))
        cur.execute("insert into public.user_progress values (%s,'es',12345,3),(%s,'es',987,1)",(A,B))
        cur.execute((root/'supabase/migrations/202612280002_user_study_time.sql').read_text())
    conn.autocommit=False

    def context(owner):
        with conn.cursor() as cur:
            cur.execute('set local role lp_backend; set local row_security=on')
            cur.execute("select set_config('request.jwt.claim.sub',%s,true)",(owner,))

    def batch(owner,rows):
        context(owner)
        outcome=route.store_batch(conn,owner,rows,T,T+3_000_000)
        conn.commit()
        return outcome

    # Existing legacy migration supports ordinary recording before reset migration.
    a=data(1,'es',end=120000,marks=[0])
    b=data(2,'zh',source='ios',activity='video',level=3)
    assert [x['status'] for x in batch(A,[a,b])]==['applied','applied']
    assert batch(B,[a])[0]['status']=='applied'
    conn.autocommit=True
    with conn.cursor() as cur:
        cur.execute((root/'supabase/migrations/202612280003_user_study_time_reset.sql').read_text())
        for role in ('anon','authenticated','service_role'):
            for privilege in ('SELECT','UPDATE','INSERT','DELETE','TRUNCATE'):
                cur.execute("select has_table_privilege(%s,'public.user_study_resets',%s)",(role,privilege))
                assert cur.fetchone()==(False,)
        cur.execute("""select has_column_privilege('lp_backend','public.user_study_intervals','epoch','UPDATE'),
          has_table_privilege('lp_backend','public.user_study_resets','DELETE'),
          has_table_privilege('lp_backend','public.user_study_intervals','DELETE')""")
        assert cur.fetchone()==(False,False,True)
    conn.autocommit=False

    context(A)
    r=route._reset_measured(conn,A,'es',0,uid(99))
    conn.commit()
    assert r['epoch']==1
    context(A)
    assert route._reset_measured(conn,A,'es',0,uid(99))==r
    conn.commit()
    assert batch(A,[dict(a,revision=2,endMs=T+180000)])[0]['reason']=='reset_epoch'
    assert batch(A,[data(3,'es',start=200000,end=240000)])[0]['reason']=='reset_epoch'
    fresh=data(4,'es',epoch=1,start=200000,end=240000)
    assert batch(A,[fresh])[0]['status']=='applied'
    assert batch(A,[dict(fresh,revision=2,endMs=T+250000)])[0]['status']=='applied'

    # SQL-level pre-generation writer cannot restore deleted records or
    # mutate new post-reset interval checkpoints; immutable epoch cannot be
    # changed even when correctly scoped.
    def denied(sql,params,code):
        with conn.cursor() as cur:
            cur.execute('savepoint forbidden')
            try:
                cur.execute(sql,params)
            except psycopg2.Error as exc:
                assert exc.pgcode==code,exc.pgcode
                cur.execute('rollback to savepoint forbidden')
            else:
                raise AssertionError('unexpectedly allowed forbidden action')
            cur.execute('release savepoint forbidden')

    context(A)
    denied("""insert into public.user_study_intervals
         (auth_user_id,session_id,l2,activity,source,started_at_ms,confirmed_end_ms,revision)
         values (%s,%s,'es','reading','web',%s,%s,1)""",(A,uid(5),T,T+30000),'23514')
    denied('update public.user_study_intervals set revision=3 where session_id=%s',(uid(4),),'23514')
    denied('update public.user_study_intervals set epoch=0 where session_id=%s',(uid(4),),'42501')
    with conn.cursor() as cur:
        cur.execute('delete from public.user_study_intervals where auth_user_id=%s',(B,))
        assert cur.rowcount==0
        denied("insert into public.user_study_resets values (%s,'zh',1,123,%s)",(B,uid(9)),'42501')
        assert route._reset_metadata(route._reset_rows(cur,A))['resetEpochs']=={'es':1}
        assert route._reset_rows(cur,B)=={}
    day=utc_day(T)
    start,end,zone=parse_range(day.isoformat(),(day+timedelta(days=1)).isoformat(),'UTC')
    summary=route.summary(conn,A,start,end,zone,None,T,T+3_000_000)
    assert summary['lifetime']['byLanguage']=={'es':50000,'zh':60000}
    assert summary['lifetime']['legacyEstimatedMs']==12345
    conn.commit()

    context(B)
    summary=route.summary(conn,B,start,end,zone,None,T,T+3_000_000)
    assert summary['lifetime']['byLanguage']=={'es':120000}
    assert summary['resetEpochs']=={}
    assert summary['lifetime']['legacyEstimatedMs']==987
    conn.commit()
    conn.autocommit=True
    with conn.cursor() as cur:
        cur.execute("select time_ms,level from public.user_progress order by time_ms")
        assert cur.fetchall()==[(987,1),(12345,3)]
        cur.execute('delete from auth.users where id=%s',(A,))
        cur.execute('select count(*) from public.user_study_resets where auth_user_id=%s',(A,))
        assert cur.fetchone()==(0,)
        cur.execute('select count(*) from public.user_study_intervals where auth_user_id=%s',(B,))
        assert cur.fetchone()==(1,)
    print('PASS: actual PostgreSQL reset ACL/RLS, epoch fencing for older SQL writers, exact overlap reattribution, idempotency, preserved Classic and unrelated owner, cascade.')
finally:
    conn.close()
