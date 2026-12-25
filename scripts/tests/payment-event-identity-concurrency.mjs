// Optional real native PostgreSQL two-connection concurrency test. Temporary
// embedded-postgres dependency only; starts a localhost-only disposable cluster.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { default: EmbeddedPostgres } = await import(pathToFileURL(process.env.EMBEDDED_PG_MODULE ?? '/tmp/lp-ledger-native-pg/node_modules/embedded-postgres/dist/index.js').href);
const listen = net.createServer(); await new Promise(resolve=>listen.listen(0,'127.0.0.1',resolve)); const port=listen.address().port; await new Promise(resolve=>listen.close(resolve));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lp-ledger-pg-'));
const db=new EmbeddedPostgres({databaseDir:path.join(dir,'db'),port,user:'ledger_test',password:'disposable-test-password',persistent:false,postgresFlags:['-h','127.0.0.1','-k',dir],onLog:()=>{},onError:()=>{}});
const clients=[];
let started=false;
try {
  await db.initialise(); await db.start(); started=true;
  for(let i=0;i<3;i++){const c=db.getPgClient();await c.connect();clients.push(c)}
  const [admin,a,b]=clients;
  const fixture=fs.readFileSync(new URL('./payment-event-identity.mjs',import.meta.url),'utf8').match(/await pg\.exec\(`([\s\S]*?)`\);/)[1];
  await admin.query(fixture);
  await admin.query(fs.readFileSync(new URL('../../supabase/migrations/202612250001_payment_event_identity_guards.sql',import.meta.url),'utf8'));
  const insert=(c,id,alias,pi,metadata={})=>c.query(`insert into public.payment_events(user_id,processor,processor_event_id,kind,amount_cents,currency,processor_charge_id,processor_payment_intent_id,metadata)
    values(null,'stripe',$1,'payment',1000,'usd',$1,$2,$3) returning id`,[id,pi,JSON.stringify(metadata.ingestion_origin==='historical_backfill'?{provider_alias_ids:[alias],...metadata}:{ingestion_origin:'live',stripe_invoice_id:alias,...metadata})]);
  // Overlapping live checkout/invoice deliveries both resolve to one charge.
  const outcomes=await Promise.all([insert(a,'ch_race','in_alias','pi_race'),insert(b,'ch_race','cs_alias','pi_race')]);
  assert.deepEqual(outcomes.map(x=>x.rowCount).sort(),[0,1]);
  const count=async()=>Number((await admin.query("select count(*) n from public.payment_events where processor_event_id='ch_race'")).rows[0].n);
  assert.equal(await count(),1);
  // Two distinct charges with a conflicting alternate ID fail closed.
  const conflicts=await Promise.allSettled([insert(a,'ch_a','in_unique','pi_common'),insert(b,'ch_b','in_unique','pi_common')]);
  assert.equal(conflicts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(conflicts.filter(x=>x.status==='rejected').length,1);
  const total=async()=>Number((await admin.query('select count(*) n from public.payment_events')).rows[0].n);
  const before=await total();
  await admin.query("insert into public.payment_backfill_batches(batch_id,manifest_sha256,expected_count) values('race',$1,1)",['c'.repeat(64)]);
await admin.query("insert into public.payment_backfill_manifest_entries(batch_id,processor,kind,canonical_id,amount_cents,currency,occurred_at,aliases,purchaser_match_method,reporting_fx) values('race','stripe','payment','ch_mixed',1000,'usd','2026-12-24T00:00:00Z',array['ch_mixed','in_mixed','pi_mixed'],'unmatched',jsonb_build_object('usd_cents',1000))");
  // Concurrent historical import + webhook, both canonical. If the live event
  // wins, the batch inserts zero and exclusion is blocked by count; if history
  // wins, live claim blocks exclusion and the economic event remains once.
  const mixed=await Promise.all([insert(a,'ch_mixed','in_mixed','pi_mixed',{ingestion_origin:'historical_backfill',backfill_batch_id:'race',purchaser_match_method:'unmatched',reporting_fx:{usd_cents:1000}}),insert(b,'ch_mixed','cs_mixed','pi_mixed')]);
  assert.deepEqual(mixed.map(x=>x.rowCount).sort(),[0,1]);
  assert.equal(await total(),before+1);
  await assert.rejects(admin.query("select public.set_payment_backfill_reporting('race',$1,1,true)",['c'.repeat(64)]),/batch manifest\/count mismatch|live\/dependent/);
  assert.equal(Number((await admin.query("select count(*) n from public.reportable_payment_events where processor_event_id='ch_mixed'")).rows[0].n),1);
  console.log('PASS: independent concurrent PostgreSQL connections; duplicate, alias-conflict, live/backfill, rollback protections');
} finally {
  await Promise.allSettled(clients.map(c=>c.end()));if(started)await db.stop();fs.rmSync(dir,{recursive:true,force:true});
}
