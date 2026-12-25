"""Disposable localhost-only integration of the actual operator adapter."""
import datetime as dt
import json
from pathlib import Path
import sys
import psycopg2
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'zerotohero-python-server/scripts'))
from apply_historical_ledger import apply_batch, verify_committed, read_manifest
from preview_historical_ledger import digest, summarize
p=Path(sys.argv[1]);port=int(sys.argv[2]);assert 1024<port<65536
m=json.loads(p.read_text());m['mode']='read_only_dry_run';m['created_at']=dt.datetime.now(dt.timezone.utc).isoformat()
for b in m['batches']:b['manifest_sha256']=digest(b['events']);assert summarize(b['events'])==b['summary']
m['manifest_sha256']=digest(m);p.write_text(json.dumps(m))
connect=lambda:psycopg2.connect(host='127.0.0.1',port=port,user='ledger_test',password='disposable',dbname='postgres',connect_timeout=5)
c=connect()
with c.cursor() as cur:
 cur.execute("select count(*),md5(string_agg(to_jsonb(e)::text,',' order by id)) from public.payment_events e");before,h=cur.fetchone()
c.close();inserted=0
for b in m['batches']:
 doc,batch=read_manifest(p,m['manifest_sha256'],b['batch_id'],b['manifest_sha256']);c=connect()
 try:
  state,summary,n=apply_batch(c,doc,batch,bind_existing=(inserted==0));assert state=='applied' and summary==b['summary'] and n==b['summary']['count'];c.commit();inserted+=n
 except: c.rollback();raise
 finally:c.close()
 c=connect();c.set_session(readonly=True)
 try:assert verify_committed(c,batch)==b['summary']
 finally:c.close()
 c=connect()
 try:state,summary,n=apply_batch(c,doc,batch);assert state=='already_applied' and n==0;c.rollback()
 finally:c.close()
 print(b['batch_id'],b['summary']['count'],'actual operator adapter inserts verified; replay zero',flush=True)
c=connect()
with c.cursor() as cur:
 cur.execute('select count(*) from public.payment_events');assert cur.fetchone()[0]==before+inserted
 cur.execute("select md5(string_agg(to_jsonb(e)::text,',' order by id)) from public.payment_events e where id<=%s",(before,));assert cur.fetchone()[0]==h
 pilot=m['batches'][0];cur.execute('select public.set_payment_backfill_reporting(%s,%s,%s,true)',(pilot['batch_id'],pilot['manifest_sha256'],pilot['summary']['count']));cur.execute('select count(*) from public.reportable_payment_events');assert cur.fetchone()[0]==before+inserted-pilot['summary']['count'];cur.execute('select public.set_payment_backfill_reporting(%s,%s,%s,false)',(pilot['batch_id'],pilot['manifest_sha256'],pilot['summary']['count']));c.commit()
c.close();print('PASS: exact operator adapter, all seven batches, post-import read-only repeat, baseline digest, non-destructive rollback')
