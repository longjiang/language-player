// Exercise the exact seven-batch dry-run shape in a local disposable PostgreSQL
// database. Every provider/account reference is irreversibly pseudonymized
// before insertion; no network, no production DB, no original identity saved.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import crypto from 'node:crypto'; import assert from 'node:assert/strict'; import {pathToFileURL} from 'node:url';
const input=process.argv[2]; if(!input)throw Error('Pass a restricted read-only manifest');
const source=JSON.parse(fs.readFileSync(input,'utf8'));const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const salt=crypto.randomBytes(24).toString('hex');const hash=x=>crypto.createHash('sha256').update(salt+String(x)).digest('hex');
const key=x=>x?((/^(ch_|py_|pi_|in_|cs_|re_|dp_)/.exec(x)?.[1]||'x_')+hash(x).slice(0,24)):null;
const uuid=x=>{if(!x)return null;const h=hash(x);return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`};
const userSet=new Set(['00000000-0000-0000-0000-000000000001']);
const batches=source.batches.map(b=>{const rows=b.events.map(e=>{
  const canonical=key(e.canonical_id);const aliases=e.aliases.map(key).sort();const user=uuid(e.user_id),candidate=uuid(e.reporting_candidate_user_id);if(user)userSet.add(user);if(candidate)userSet.add(candidate);
  const metadata={...e.metadata};if(metadata.provider_alias_ids)metadata.provider_alias_ids=aliases;if(metadata.stripe_charge_id)metadata.stripe_charge_id=canonical;if(metadata.paypal_capture_id)metadata.paypal_capture_id=canonical;
  return {processor:e.processor,kind:e.kind,canonical,amount:e.amount_cents,currency:e.currency,occurred_at:e.occurred_at,aliases,user,candidate,subscription:e.subscription_id??null,parent:key(e.parent),metadata};
});return {id:b.batch_id,rows,sha:digest(rows)}});
const legacy=source.existing_alias_bindings.map(e=>({...e,canonical:key(e.canonical_id),aliases:e.aliases.map(key).sort()}));
const {default:EmbeddedPostgres}=await import(pathToFileURL(process.env.EMBEDDED_PG_MODULE??'/tmp/lp-ledger-native-pg/node_modules/embedded-postgres/dist/index.js').href);
const listen=net.createServer();await new Promise(r=>listen.listen(0,'127.0.0.1',r));const port=listen.address().port;await new Promise(r=>listen.close(r));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lp-ledger-rehearsal-'));const db=new EmbeddedPostgres({databaseDir:path.join(dir,'db'),port,user:'ledger_test',password:'disposable',persistent:false,postgresFlags:['-h','127.0.0.1','-k',dir],onLog:()=>{},onError:()=>{}});let c,started=false;
try{
 await db.initialise();await db.start();started=true;c=db.getPgClient();await c.connect();
 const fixture=fs.readFileSync(new URL('./payment-event-identity.mjs',import.meta.url),'utf8').match(/await pg\.exec\(`([\s\S]*?)`\);/)[1].split('insert into auth.users')[0];
 await c.query(fixture);await c.query('insert into auth.users select unnest($1::uuid[])',[[...userSet]]);
 const baseline=legacy.map(e=>({processor:e.processor,kind:e.kind,canonical:e.canonical,amount:e.amount_cents,currency:e.currency,event_id:e.kind==='payment'?(e.aliases.find(a=>a!==e.canonical)||e.canonical):e.canonical}));
 const seeded=await c.query(`insert into public.payment_events(user_id,processor,processor_event_id,kind,amount_cents,currency)
  select '00000000-0000-0000-0000-000000000001',processor,event_id,kind,amount,currency from jsonb_to_recordset($1::jsonb) as x(processor text,event_id text,kind text,amount int,currency text) returning id,processor,kind,processor_event_id`,[JSON.stringify(baseline)]);
 await c.query(fs.readFileSync(new URL('../../supabase/migrations/202612250001_payment_event_identity_guards.sql',import.meta.url),'utf8'));
 for(const [i,e] of legacy.entries()){const s=seeded.rows.find(x=>x.processor===e.processor&&x.kind===e.kind&&x.processor_event_id===baseline[i].event_id);assert(s);await c.query('select public.bind_existing_payment_identity($1,$2,$3,$4,$5)',[s.id,e.canonical,e.aliases,e.amount_cents,e.currency]);}
 const baselineHash=async()=> (await c.query("select md5(string_agg(to_jsonb(e)::text,',' order by id)) h from public.payment_events e where id<=$1",[legacy.length])).rows[0].h;const original=await baselineHash();
 const write=async rows=>c.query(`insert into public.payment_events(user_id,subscription_id,reporting_candidate_user_id,processor,processor_event_id,kind,amount_cents,currency,occurred_at,metadata,processor_charge_id)
  select x."user",x.subscription,x.candidate,x.processor,x.canonical,x.kind,x.amount,x.currency,x.occurred_at,
       case when x.parent is not null then x.metadata||jsonb_build_object('original_payment_event_id',p.payment_event_id) else x.metadata end,
       case when x.processor='stripe' and x.kind='payment' then x.canonical else null end
  from jsonb_to_recordset($1::jsonb) as x("user" uuid,subscription bigint,candidate uuid,processor text,canonical text,kind text,amount int,currency text,occurred_at timestamptz,metadata jsonb,parent text)
  left join public.payment_event_canonical_ids p on p.processor=x.processor and p.kind='payment' and p.canonical_id=x.parent returning id`,[JSON.stringify(rows)]);
 let inserted=0;for(const batch of batches){const {id,rows,sha}=batch;await c.query('begin');try{
  await c.query('insert into public.payment_backfill_batches(batch_id,manifest_sha256,expected_count) values($1,$2,$3)',[id,sha,rows.length]);
  await c.query(`insert into public.payment_backfill_manifest_entries(batch_id,processor,kind,canonical_id,amount_cents,currency,occurred_at,aliases,trusted_user_id,trusted_subscription_id,candidate_user_id,parent_canonical_id,purchaser_match_method,reporting_fx)
  select $1,processor,kind,canonical,amount,currency,occurred_at,aliases,"user",subscription,candidate,parent,metadata->>'purchaser_match_method',metadata->'reporting_fx'
  from jsonb_to_recordset($2::jsonb) as x(processor text,kind text,canonical text,amount int,currency text,occurred_at timestamptz,aliases text[],"user" uuid,subscription bigint,candidate uuid,parent text,metadata jsonb)`,[id,JSON.stringify(rows)]);
  const positive=rows.filter(r=>r.kind==='payment'),negative=rows.filter(r=>r.kind!=='payment');let n=(await write(positive)).rowCount+(await write(negative)).rowCount;assert.equal(n,rows.length);inserted+=n;
  const repeat=(await write(positive)).rowCount+(await write(negative)).rowCount;assert.equal(repeat,0);
  const sums=await c.query(`select e.kind,e.currency,count(*)::int n,sum(case when e.kind in ('refund','chargeback') then -e.amount_cents else e.amount_cents end)::bigint native,sum((e.metadata->'reporting_fx'->>'usd_cents')::bigint)::bigint usd from public.reportable_payment_events e join public.payment_backfill_batch_events m on m.payment_event_id=e.id where m.batch_id=$1 group by e.kind,e.currency`,[id]);
  const expected=new Map(); for(const r of rows){const key=r.kind+':'+r.currency;const v=expected.get(key)||[0,0,0];v[0]++;v[1]+=(r.kind==='payment'?1:-1)*r.amount;v[2]+=r.metadata.reporting_fx.usd_cents;expected.set(key,v)}
  assert.equal(sums.rows.length,expected.size);for(const r of sums.rows)assert.deepEqual([r.n,Number(r.native),Number(r.usd)],expected.get(r.kind+':'+r.currency));
  await c.query('commit');console.log(id,n,'inserted, repeat',repeat,'native/USD totals reconcile');
 }catch(e){await c.query('rollback');throw e;}}
 assert.equal(inserted,source.summary.count);assert.equal(await baselineHash(),original);
 const total=async view=>Number((await c.query(`select count(*) n from public.${view}`)).rows[0].n);
 assert.equal(await total('payment_events'),legacy.length+inserted);
 const pilot=batches[0];await c.query('select public.set_payment_backfill_reporting($1,$2,$3,true)',[pilot.id,pilot.sha,pilot.rows.length]); assert.equal(await total('reportable_payment_events'),legacy.length+inserted-pilot.rows.length);assert.equal(await total('payment_events'),legacy.length+inserted);
 await c.query('select public.set_payment_backfill_reporting($1,$2,$3,false)',[pilot.id,pilot.sha,pilot.rows.length]);assert.equal(await total('reportable_payment_events'),legacy.length+inserted);assert.equal(await baselineHash(),original);
 console.log('PASS: all seven pseudonymized manifest batches, exact repeat zero, original-row digest unchanged, non-destructive rollback/restore');
}finally{if(c)await c.end();if(started)await db.stop();fs.rmSync(dir,{recursive:true,force:true});}
