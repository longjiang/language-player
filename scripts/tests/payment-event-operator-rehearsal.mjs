// Exercise the exact seven-batch dry-run shape in a local disposable PostgreSQL
// database. Every provider/account reference is irreversibly pseudonymized
// before insertion; no network, no production DB, no original identity saved.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import crypto from 'node:crypto'; import {spawnSync} from 'node:child_process'; import assert from 'node:assert/strict'; import {pathToFileURL} from 'node:url';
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
 await c.query(fixture);await c.query("alter table auth.users add column deleted_at timestamptz; alter table public.payment_events add column tax_cents integer not null default 0, add column discount_cents integer not null default 0, add column commission_base_cents integer not null default 0; create table public.user_subscriptions(id bigint primary key,user_id uuid)");await c.query('insert into auth.users select unnest($1::uuid[])',[[...userSet]]);
 const baseline=legacy.map(e=>({processor:e.processor,kind:e.kind,canonical:e.canonical,amount:e.amount_cents,currency:e.currency,event_id:e.kind==='payment'?(e.aliases.find(a=>a!==e.canonical)||e.canonical):e.canonical}));
 const seeded=await c.query(`insert into public.payment_events(user_id,processor,processor_event_id,kind,amount_cents,currency)
  select '00000000-0000-0000-0000-000000000001',processor,event_id,kind,amount,currency from jsonb_to_recordset($1::jsonb) as x(processor text,event_id text,kind text,amount int,currency text) returning id,processor,kind,processor_event_id`,[JSON.stringify(baseline)]);
 await c.query(fs.readFileSync(new URL('../../supabase/migrations/202612250001_payment_event_identity_guards.sql',import.meta.url),'utf8'));
 const bindings=[];for(const [i,e] of legacy.entries()){const row=seeded.rows.find(x=>x.processor===e.processor&&x.kind===e.kind&&x.processor_event_id===baseline[i].event_id);assert(row);bindings.push({existing_event_id:Number(row.id),processor:e.processor,kind:e.kind,canonical_id:e.canonical,aliases:e.aliases,amount_cents:e.amount_cents,currency:e.currency});}
 const subs=new Map();for(const b of batches)for(const r of b.rows)if(r.subscription!==null){assert(r.user);assert(!subs.has(r.subscription)||subs.get(r.subscription)===r.user);subs.set(r.subscription,r.user)}
 await c.query('insert into public.user_subscriptions(id,user_id) select id,user_id from jsonb_to_recordset($1::jsonb) x(id bigint,user_id uuid)',[JSON.stringify([...subs].map(([id,user_id])=>({id,user_id})))]);
 const sanitized={existing_alias_bindings:bindings,batches:batches.map((b,i)=>({batch_id:b.id,summary:source.batches[i].summary,events:b.rows.map(r=>({processor:r.processor,kind:r.kind,canonical_id:r.canonical,amount_cents:r.amount,currency:r.currency,occurred_at:r.occurred_at,aliases:r.aliases,user_id:r.user,subscription_id:r.subscription,reporting_candidate_user_id:r.candidate,parent:r.parent,batch:b.id,reporting_fx:r.metadata.reporting_fx,metadata:r.metadata}))}))};
 const payload=path.join(dir,'sanitized-manifest.json');fs.writeFileSync(payload,JSON.stringify(sanitized),{mode:0o600});
 const result=spawnSync('python3',[new URL('./test-operator-adapter-local.py',import.meta.url).pathname,payload,String(port)],{stdio:'inherit',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});assert.equal(result.status,0);

}finally{if(c)await c.end();if(started)await db.stop();fs.rmSync(dir,{recursive:true,force:true});}
