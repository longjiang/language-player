-- SPEC-152: local migration; deploy only after reviewed dry-run/QA.
-- No existing financial row is rewritten. The sidecar maps aliases to immutable events.
begin;

create table public.payment_event_aliases (
  processor text not null,
  kind text not null,
  alias_id text not null check (length(alias_id) between 1 and 512),
  payment_event_id bigint not null references public.payment_events(id) on delete restrict,
  primary key (processor, kind, alias_id)
);
create index payment_event_aliases_event_idx on public.payment_event_aliases(payment_event_id);
alter table public.payment_event_aliases enable row level security;
revoke all on public.payment_event_aliases from public, anon, authenticated;
grant select on public.payment_event_aliases to lp_backend;
create policy payment_event_aliases_backend_read on public.payment_event_aliases
  for select to lp_backend using (true);

-- Keep economic events after account deletion; no fabricated purchasers. Email
-- candidates are reporting-only, never trusted user_id or entitlement links.
alter table public.payment_events alter column user_id drop not null;
alter table public.payment_events drop constraint payment_events_user_id_fkey;
alter table public.payment_events add constraint payment_events_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
alter table public.payment_events add column reporting_candidate_user_id uuid
  references auth.users(id) on delete set null;
alter table public.payment_events add constraint payment_event_candidate_reporting_only
  check (reporting_candidate_user_id is null or
         (user_id is null and metadata->>'purchaser_match_method' = 'email_heuristic'));

create or replace function public.payment_event_identity_keys(
    p_processor text, p_kind text, p_event text, p_charge text, p_intent text, p_meta jsonb
) returns text[] language sql immutable set search_path = pg_catalog, public as $$
  select coalesce(array_agg(distinct v order by v), array[]::text[])
  from unnest((case
    -- A refund/dispute shares its parent charge and intent with other reversals.
    -- Those are NEVER identity aliases for a reversal. Likewise Apple original
    -- transaction IDs cannot stand in for the individual StoreKit transaction.
    when p_kind <> 'payment' then array[p_event]
    when p_processor = 'stripe' then array[p_event,p_charge,p_intent,
      p_meta->>'stripe_session_id',p_meta->>'stripe_invoice_id',p_meta->>'stripe_charge_id']
    when p_processor = 'paypal' then array[p_event,p_meta->>'paypal_order_id',
      p_meta->>'paypal_capture_id',p_meta->>'paypal_sale_id',p_meta->>'paypal_payment_id']
    else array[p_event] end) || (case when p_kind='payment' and p_processor in ('stripe','paypal')
      and jsonb_typeof(p_meta->'provider_alias_ids')='array' then
      array(select jsonb_array_elements_text(p_meta->'provider_alias_ids')) else array[]::text[] end)) as keys(v)
  where nullif(v,'') is not null
$$;

-- Seed non-mutating legacy alias registry. If a legacy alias already maps to
-- multiple economic rows, the unique PK aborts this migration for review.
insert into public.payment_event_aliases(processor,kind,alias_id,payment_event_id)
select pe.processor, pe.kind, k, pe.id from public.payment_events pe
cross join lateral unnest(public.payment_event_identity_keys(pe.processor,pe.kind,
  pe.processor_event_id,pe.processor_charge_id,pe.processor_payment_intent_id,pe.metadata)) k;

-- The canonical ID claim is immutable and separate from legacy aliases. In
-- particular, two distinct PayPal captures may share an order; never merge them.
create table public.payment_event_canonical_ids (
  payment_event_id bigint primary key references public.payment_events(id) on delete restrict,
  processor text not null, kind text not null, canonical_id text not null,
  unique(processor,kind,canonical_id)
);
alter table public.payment_event_canonical_ids enable row level security;
revoke all on public.payment_event_canonical_ids from public, anon, authenticated;
grant select on public.payment_event_canonical_ids to lp_backend;
create policy payment_event_canonical_backend_read on public.payment_event_canonical_ids
  for select to lp_backend using (true);
create or replace function public.payment_event_canonical_key(p_processor text,p_kind text,
    p_event text,p_charge text,p_meta jsonb) returns text
language sql immutable set search_path=pg_catalog,public as $$
  select case when p_kind<>'payment' then p_event
    when p_processor='stripe' then coalesce(nullif(p_charge,''),case when p_event ~ '^(ch|py)_' then p_event end)
    when p_processor='paypal' then coalesce(nullif(p_meta->>'paypal_capture_id',''),nullif(p_meta->>'paypal_sale_id',''))
    else p_event end
$$;
insert into public.payment_event_canonical_ids(payment_event_id,processor,kind,canonical_id)
select id,processor,kind,canonical from public.payment_events
cross join lateral (select public.payment_event_canonical_key(processor,kind,processor_event_id,processor_charge_id,metadata) canonical) c
where canonical is not null;

-- Insert-only live claims are separate from immutable historical payment rows.
-- Future batch reporting exclusion must fail on any such claim.
create table public.payment_event_live_claims (
  payment_event_id bigint primary key references public.payment_events(id) on delete restrict,
  observed_at timestamptz not null default now()
);
alter table public.payment_event_live_claims enable row level security;
revoke all on public.payment_event_live_claims from public, anon, authenticated;
grant select on public.payment_event_live_claims to lp_backend;
create policy payment_event_live_claims_backend_read on public.payment_event_live_claims
  for select to lp_backend using (true);

-- Batch publication/rollback control is append-only. The application role may
-- read these records but cannot create/approve batches, exclude them, or delete
-- financial events. Owner-reviewed execution must register a manifest first.
create table public.payment_backfill_batches (
  batch_id text primary key check(length(batch_id) between 1 and 200),
  manifest_sha256 text not null check(manifest_sha256 ~ '^[0-9a-f]{64}$'),
  expected_count integer not null check(expected_count>0),
  registered_at timestamptz not null default now()
);
-- The reviewed manifest is an exact allowlist, not just a batch count.
-- Owner/maintenance role registers approved rows; application cannot modify it.
create table public.payment_backfill_manifest_entries (
  batch_id text not null references public.payment_backfill_batches(batch_id) on delete restrict,
  processor text not null, kind text not null, canonical_id text not null,
  amount_cents integer not null check(amount_cents>0), currency text not null,
  occurred_at timestamptz not null, aliases text[] not null,
  trusted_user_id uuid, trusted_subscription_id bigint, candidate_user_id uuid, parent_canonical_id text,
  purchaser_match_method text not null, reporting_fx jsonb not null check(jsonb_typeof(reporting_fx)='object'),
  primary key(batch_id,processor,kind,canonical_id)
);
alter table public.payment_backfill_manifest_entries enable row level security;
revoke all on public.payment_backfill_manifest_entries from public,anon,authenticated,lp_backend;
create table public.payment_backfill_batch_events (
  payment_event_id bigint primary key references public.payment_events(id) on delete restrict,
  batch_id text not null references public.payment_backfill_batches(batch_id) on delete restrict
);
create index payment_backfill_batch_events_batch_idx on public.payment_backfill_batch_events(batch_id);
create table public.payment_backfill_batch_actions (
  id bigint generated always as identity primary key,
  batch_id text not null references public.payment_backfill_batches(batch_id) on delete restrict,
  action text not null check(action in ('exclude','restore')),
  occurred_at timestamptz not null default now()
);
create index payment_backfill_actions_idx on public.payment_backfill_batch_actions(batch_id,id desc);
alter table public.payment_backfill_batches enable row level security;
alter table public.payment_backfill_batch_events enable row level security;
alter table public.payment_backfill_batch_actions enable row level security;
revoke all on public.payment_backfill_batches,public.payment_backfill_batch_events,
  public.payment_backfill_batch_actions from public,anon,authenticated,lp_backend;
grant select on public.payment_backfill_batches,public.payment_backfill_batch_events,
  public.payment_backfill_batch_actions to lp_backend;
create policy payment_backfill_batches_backend_read on public.payment_backfill_batches for select to lp_backend using(true);
create policy payment_backfill_batch_events_backend_read on public.payment_backfill_batch_events for select to lp_backend using(true);
create policy payment_backfill_batch_actions_backend_read on public.payment_backfill_batch_actions for select to lp_backend using(true);
revoke delete on public.payment_events from lp_backend;
-- The operator registers the exact manifest as its owner, then explicitly
-- SET LOCAL ROLE to an insert-only NOLOGIN role for actual ledger inserts.
-- No unrestricted UPDATE/DELETE on any financial or entitlement table.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='lp_ledger_importer') then
    create role lp_ledger_importer nologin noinherit;
  end if;
  execute format('grant lp_ledger_importer to %I',current_user);
end $$;
grant usage on schema public to lp_ledger_importer;
revoke all on public.payment_events,public.payment_event_aliases,public.payment_event_canonical_ids,
  public.payment_backfill_manifest_entries,public.payment_backfill_batch_events,public.payment_backfill_batches,
  public.payment_backfill_batch_actions,public.payment_event_live_claims from lp_ledger_importer;
grant select,insert on public.payment_events to lp_ledger_importer;
grant usage,select on sequence public.payment_events_id_seq to lp_ledger_importer;
grant select on public.payment_event_aliases,public.payment_event_canonical_ids to lp_ledger_importer;
create policy payment_events_importer_read on public.payment_events for select to lp_ledger_importer using(true);
create policy payment_events_importer_insert on public.payment_events for insert to lp_ledger_importer
  with check(metadata->>'ingestion_origin'='historical_backfill' and affiliate_id is null and coupon_id is null);
create policy payment_event_aliases_importer_read on public.payment_event_aliases for select to lp_ledger_importer using(true);
create policy payment_event_canonical_importer_read on public.payment_event_canonical_ids for select to lp_ledger_importer using(true);

-- Reporting-only view: the ledger remains unchanged; a later verified live
-- observation takes precedence over any batch exclusion and counts once.
create view public.reportable_payment_events with (security_invoker=true) as
select e.* from public.payment_events e where not exists (
  select 1 from public.payment_backfill_batch_events b
  where b.payment_event_id=e.id and
    (select a.action from public.payment_backfill_batch_actions a where a.batch_id=b.batch_id order by a.id desc limit 1)='exclude'
    and not exists(select 1 from public.payment_event_live_claims c where c.payment_event_id=e.id)
);
revoke all on public.reportable_payment_events from public,anon,authenticated;
grant select on public.reportable_payment_events to lp_backend;

-- Owner-only non-destructive action. Caller must separately approve the exact
-- batch manifest digest and inserted count; the function never deletes rows.
-- Live claims and dependent non-batch events forbid exclusion. The advisory
-- lock is shared with historical inserts and live observations of that batch.
create or replace function public.set_payment_backfill_reporting(p_batch text,p_digest text,p_count integer,p_exclude boolean)
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.payment_backfill_batches%rowtype; n integer; result bigint; prior text;
begin
  perform pg_advisory_xact_lock(hashtextextended('backfill:'||p_batch,0));
  select * into strict b from public.payment_backfill_batches where batch_id=p_batch;
  select count(*) into n from public.payment_backfill_batch_events where batch_id=p_batch;
  if b.manifest_sha256<>p_digest or b.expected_count<>p_count or n<>p_count or p_count<=0 then
    raise exception 'batch manifest/count mismatch'; end if;
  if exists(select 1 from public.payment_backfill_batch_events m join public.payment_events e on e.id=m.payment_event_id
    where m.batch_id=p_batch and (e.metadata->>'ingestion_origin' is distinct from 'historical_backfill'
      or e.metadata->>'backfill_batch_id' is distinct from p_batch)) then raise exception 'invalid immutable batch membership'; end if;
  if p_exclude then
    if exists(select 1 from public.payment_backfill_batch_events m join public.payment_event_live_claims c on c.payment_event_id=m.payment_event_id where m.batch_id=p_batch)
       or exists(select 1 from public.payment_backfill_batch_events m join public.affiliate_commissions ac on ac.payment_event_id=m.payment_event_id where m.batch_id=p_batch)
       or exists(select 1 from public.payment_backfill_batch_events m join public.coupon_redemptions cr on cr.payment_event_id=m.payment_event_id where m.batch_id=p_batch)
       or exists(select 1 from public.payment_backfill_batch_events m join public.payment_events dep on dep.metadata->>'original_payment_event_id'=m.payment_event_id::text
          where m.batch_id=p_batch and not exists(select 1 from public.payment_backfill_batch_events d where d.payment_event_id=dep.id and d.batch_id=p_batch))
       then raise exception 'live/dependent financial events prevent batch exclusion'; end if;
  end if;
  select action into prior from public.payment_backfill_batch_actions where batch_id=p_batch order by id desc limit 1;
  if coalesce(prior,'restore')=(case when p_exclude then 'exclude' else 'restore' end) then return null; end if;
  insert into public.payment_backfill_batch_actions(batch_id,action) values(p_batch,case when p_exclude then 'exclude' else 'restore' end) returning id into result;
  return result;
end $$;
revoke all on function public.set_payment_backfill_reporting(text,text,integer,boolean) from public,anon,authenticated,lp_backend;

-- Internal trigger: serialize on every relevant alias, in deterministic order.
-- The PK is the final concurrency guarantee even if a caller bypasses Python.
-- Matching a prior capture returns NULL, so INSERT ... RETURNING returns no row.
-- Historical batches never update existing rows; additionally reject money or
-- canonical-charge conflicts instead of silently treating them as duplicates.
create or replace function public.guard_payment_event_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  keys text[]; v text; ids bigint[]; old_row public.payment_events%rowtype;
  previous_charge text; incoming_charge text; incoming_canonical text; existing_canonical text;
  batch_key text; parent_event bigint; approved public.payment_backfill_manifest_entries%rowtype; parent_key text;
begin
  keys := public.payment_event_identity_keys(new.processor,new.kind,new.processor_event_id,
    new.processor_charge_id,new.processor_payment_intent_id,new.metadata);
  if cardinality(keys) = 0 then raise exception 'payment identity absent'; end if;
  incoming_canonical := public.payment_event_canonical_key(new.processor,new.kind,new.processor_event_id,new.processor_charge_id,new.metadata);
  if incoming_canonical is not null and not incoming_canonical=any(keys) then
    raise exception 'canonical payment key missing from aliases';
  end if;
  if new.kind = 'payment' and new.processor = 'stripe'
     and new.metadata->>'ingestion_origin' in ('live','historical_backfill')
     and new.processor_event_id !~ '^(ch|py)_' then
    raise exception 'Stripe capture must have canonical charge ID';
  end if;
  if new.kind='payment' and new.processor='stripe' and new.metadata->>'ingestion_origin' in ('live','historical_backfill')
     and incoming_canonical is distinct from new.processor_event_id then raise exception 'canonical charge field conflict'; end if;
  if new.kind = 'payment' and new.processor = 'paypal'
     and new.metadata->>'ingestion_origin' in ('live','historical_backfill') and
     coalesce(new.metadata->>'paypal_capture_id',new.metadata->>'paypal_sale_id','') <> new.processor_event_id then
    raise exception 'PayPal capture must have canonical sale/capture ID';
  end if;
  if new.metadata->>'ingestion_origin' = 'historical_backfill' then
    if nullif(new.metadata->>'backfill_batch_id','') is null or
       new.affiliate_id is not null or new.coupon_id is not null then
      raise exception 'historical event requires batch provenance and no affiliate/coupon effects';
    end if;
    batch_key := new.metadata->>'backfill_batch_id';
    perform pg_advisory_xact_lock(hashtextextended('backfill:'||batch_key,0));
    if not exists(select 1 from public.payment_backfill_batches where batch_id=batch_key) then
      raise exception 'historical event requires approved batch manifest';
    end if;
    select * into approved from public.payment_backfill_manifest_entries m where
      m.batch_id=batch_key and m.processor=new.processor and m.kind=new.kind and m.canonical_id=incoming_canonical;
    if not found or approved.amount_cents<>new.amount_cents or lower(approved.currency)<>lower(new.currency)
       or approved.occurred_at<>new.occurred_at or cardinality(approved.aliases)<>cardinality(keys)
       or not (approved.aliases @> keys and keys @> approved.aliases)
       or approved.trusted_user_id is distinct from new.user_id
       or approved.trusted_subscription_id is distinct from new.subscription_id
       or approved.candidate_user_id is distinct from new.reporting_candidate_user_id
       or approved.purchaser_match_method is distinct from new.metadata->>'purchaser_match_method'
       or approved.reporting_fx is distinct from new.metadata->'reporting_fx' then
      raise exception 'historical event differs from approved manifest entry';
    end if;
    if exists(select 1 from jsonb_object_keys(new.metadata) k where k not in
      ('ingestion_origin','backfill_batch_id','purchaser_match_method','reporting_fx','provider_alias_ids','stripe_charge_id','paypal_capture_id','paypal_sale_id','original_payment_event_id','plan','evidence_source','imported_at')) then
      raise exception 'historical event metadata contains non-allowlisted fields'; end if;
    if new.kind in ('refund','chargeback') then
      if coalesce(new.metadata->>'original_payment_event_id','') !~ '^[0-9]+$' then
        raise exception 'historical reversal requires exact original payment'; end if;
      parent_event := (new.metadata->>'original_payment_event_id')::bigint;
      select c.canonical_id into parent_key from public.payment_event_canonical_ids c join public.payment_events e on e.id=c.payment_event_id
        where c.payment_event_id=parent_event and c.processor=new.processor and c.kind='payment' and lower(e.currency)=lower(new.currency);
      if parent_key is null or parent_key is distinct from approved.parent_canonical_id then
        raise exception 'historical reversal parent differs from approved manifest'; end if;
    end if;
    if new.metadata->>'purchaser_match_method' = 'email_heuristic' and new.user_id is not null then
      raise exception 'email heuristic cannot populate trusted purchaser';
    end if;
  end if;
  foreach v in array keys loop
    perform pg_advisory_xact_lock(hashtextextended(new.processor || ':' || new.kind || ':' || v,0));
  end loop;
  select array_agg(distinct a.payment_event_id) into ids from public.payment_event_aliases a
    where a.processor=new.processor and a.kind=new.kind and a.alias_id=any(keys);
  if coalesce(cardinality(ids),0) > 1 then raise exception 'payment aliases resolve to conflicting events'; end if;
  if ids is null then return new; end if;
  select * into strict old_row from public.payment_events where id=ids[1];
  select canonical_id into existing_canonical from public.payment_event_canonical_ids where payment_event_id=old_row.id;
  if incoming_canonical is not null and existing_canonical is not null and incoming_canonical<>existing_canonical then
    raise exception 'distinct canonical payments share an alias';
  end if;
  if old_row.amount_cents <> new.amount_cents or lower(old_row.currency) <> lower(new.currency) then
    raise exception 'payment alias amount or currency conflict';
  end if;
  if new.kind='payment' and new.processor='stripe' then
    previous_charge := coalesce(old_row.processor_charge_id,
      case when old_row.processor_event_id ~ '^(ch|py)_' then old_row.processor_event_id end,
      old_row.metadata->>'stripe_charge_id');
    incoming_charge := case when new.processor_event_id ~ '^(ch|py)_' then new.processor_event_id else new.processor_charge_id end;
    if incoming_charge is not null and previous_charge is not null and previous_charge <> incoming_charge then
      raise exception 'distinct Stripe charges share an alias; manual reconciliation required';
    end if;
    if incoming_charge is not null and exists(select 1 from public.payment_event_aliases a where a.payment_event_id=old_row.id
      and a.processor='stripe' and a.kind='payment' and a.alias_id ~ '^(ch|py)_'
      and a.alias_id<>incoming_charge) then
      raise exception 'Stripe alias already resolves to a different charge';
    end if;
  elsif new.kind='payment' and new.processor='paypal' and new.metadata->>'ingestion_origin' in ('live','historical_backfill') then
    if coalesce(old_row.metadata->>'paypal_capture_id',old_row.metadata->>'paypal_sale_id',new.processor_event_id)
       <> new.processor_event_id then
      raise exception 'distinct PayPal captures share an alias; manual reconciliation required';
    end if;
  end if;
  if incoming_canonical is not null then
    insert into public.payment_event_canonical_ids(payment_event_id,processor,kind,canonical_id)
      values(old_row.id,new.processor,new.kind,incoming_canonical) on conflict(payment_event_id) do nothing;
    if (select canonical_id from public.payment_event_canonical_ids where payment_event_id=old_row.id)<>incoming_canonical then
      raise exception 'concurrent canonical payment conflict';
    end if;
  end if;
  -- In a historical dry run nothing calls this trigger. A live or approved
  -- import duplicate may enrich only the alias registry, never the ledger row.
  insert into public.payment_event_aliases(processor,kind,alias_id,payment_event_id)
    select new.processor,new.kind,k,old_row.id from unnest(keys) k
    on conflict (processor,kind,alias_id) do nothing;
  if exists(select 1 from public.payment_event_aliases a where a.processor=new.processor
     and a.kind=new.kind and a.alias_id=any(keys) and a.payment_event_id<>old_row.id) then
    raise exception 'concurrent alias claim conflict';
  end if;
  if coalesce(new.metadata->>'ingestion_origin','live') = 'live' and old_row.metadata->>'ingestion_origin' = 'historical_backfill' then
    perform pg_advisory_xact_lock(hashtextextended('backfill:'||(old_row.metadata->>'backfill_batch_id'),0));
    insert into public.payment_event_live_claims(payment_event_id) values(old_row.id) on conflict do nothing;
  end if;
  return null;
end $$;

create or replace function public.register_payment_event_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare canonical text; parent_event bigint; parent_batch text;
begin
  canonical := public.payment_event_canonical_key(new.processor,new.kind,new.processor_event_id,new.processor_charge_id,new.metadata);
  if canonical is not null then
    insert into public.payment_event_canonical_ids(payment_event_id,processor,kind,canonical_id) values(new.id,new.processor,new.kind,canonical);
  end if;
  insert into public.payment_event_aliases(processor,kind,alias_id,payment_event_id)
    select new.processor,new.kind,k,new.id from unnest(public.payment_event_identity_keys(
      new.processor,new.kind,new.processor_event_id,new.processor_charge_id,
      new.processor_payment_intent_id,new.metadata)) k;
  if new.metadata->>'ingestion_origin'='historical_backfill' then
    insert into public.payment_backfill_batch_events(payment_event_id,batch_id) values(new.id,new.metadata->>'backfill_batch_id');
  elsif new.kind in ('refund','chargeback') and new.metadata->>'original_payment_event_id' ~ '^[0-9]+$' then
    parent_event := (new.metadata->>'original_payment_event_id')::bigint;
    select batch_id into parent_batch from public.payment_backfill_batch_events where payment_event_id=parent_event;
    if parent_batch is not null then
      perform pg_advisory_xact_lock(hashtextextended('backfill:'||parent_batch,0));
      insert into public.payment_event_live_claims(payment_event_id) values(parent_event) on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_payment_event_identity() from public, anon, authenticated;
revoke all on function public.register_payment_event_identity() from public, anon, authenticated;
create trigger payment_event_identity_before before insert on public.payment_events
  for each row execute function public.guard_payment_event_identity();
create trigger payment_event_identity_after after insert on public.payment_events
  for each row execute function public.register_payment_event_identity();

-- Owner-only alias enrichment for exact verified legacy matches, after a
-- separate manifest review. No payment row is modified; conflicting mappings
-- are rejected atomically rather than silently reassigned.
create or replace function public.bind_existing_payment_identity(p_id bigint,p_canonical text,p_aliases text[],p_amount integer,p_currency text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare e public.payment_events%rowtype; k text; prior text; keys text[];
begin
  select * into strict e from public.payment_events where id=p_id;
  if e.amount_cents<>p_amount or lower(e.currency)<>lower(p_currency) or nullif(p_canonical,'') is null then
    raise exception 'existing payment evidence mismatch'; end if;
  keys := array(select distinct x from unnest(p_aliases||array[p_canonical,e.processor_event_id]) x where nullif(x,'') is not null order by x);
  if e.kind<>'payment' and keys<>array[e.processor_event_id] then raise exception 'reversal alias cannot be reassigned'; end if;
  foreach k in array keys loop perform pg_advisory_xact_lock(hashtextextended(e.processor||':'||e.kind||':'||k,0)); end loop;
  if exists(select 1 from public.payment_event_aliases a where a.processor=e.processor and a.kind=e.kind and a.alias_id=any(keys) and a.payment_event_id<>p_id) then
    raise exception 'existing alias already claimed by another event'; end if;
  select canonical_id into prior from public.payment_event_canonical_ids where payment_event_id=p_id;
  if prior is not null and prior<>p_canonical then raise exception 'canonical claim cannot be replaced'; end if;
  insert into public.payment_event_canonical_ids(payment_event_id,processor,kind,canonical_id) values(p_id,e.processor,e.kind,p_canonical) on conflict(payment_event_id) do nothing;
  insert into public.payment_event_aliases(processor,kind,alias_id,payment_event_id) select e.processor,e.kind,x,p_id from unnest(keys) x on conflict do nothing;
  if exists(select 1 from public.payment_event_aliases a where a.processor=e.processor and a.kind=e.kind and a.alias_id=any(keys) and a.payment_event_id<>p_id) then
    raise exception 'concurrent existing alias claim conflict'; end if;
end $$;
revoke all on function public.bind_existing_payment_identity(bigint,text,text[],integer,text) from public,anon,authenticated,lp_backend;

commit;
