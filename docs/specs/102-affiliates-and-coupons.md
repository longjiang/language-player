# SPEC-102: Affiliates and Coupon Codes

> **2026-12-24/25 reporting and reconciliation update:** [SPEC-152 — Historical transaction ledger reconciliation and USD reporting](152-transaction-ledger-backfill-and-fx.md) is authoritative for the current ledger backfills, converted currency reporting, refund capture, verified baseline and proposed historical Stripe migration.

> **Status: v1 implemented (2026-10-17); extended by SPEC-112 (2026-11-25).**
> Affiliate management, coupons, attribution, the payment ledger, commissions
> and manual statements are live. Invitation emails, automated payouts and the
> Stripe refund webhook are deferred. The coupon model gained the public-sale
> fields in [SPEC-112](112-coupon-driven-sales.md).

## Metadata

- **Spec ID**: SPEC-102
- **Feature**: Affiliate program (referral attribution, commissions, monthly
  statements, PayPal payouts) and coupon codes (percentage/amount, limited
  uses, expiry)
- **Status**: in-progress — v1 implemented; affiliate emails, automated payouts, and the Stripe refund webhook are deferred
- **Created**: 2026-10-17
- **ROADMAP Phase**: Phase 10: Admin Console + cross-cutting payment work
- **See also**:
  - [ADR-0032 — Admin Console as a Separate Next.js App](../adr/0032-admin-console-app.md)
  - [SPEC-060 — Admin Console: User Management](060-admin-console-user-management.md)
  - [SPEC-014 — Subscription & Payment System](014-subscription-payment-system.md)
  - [SPEC-097 — Payment Endpoint User Binding](097-payment-user-binding.md)
  - [SPEC-101 — Admin Transactions](101-admin-transactions.md) — the current
    subscription/price model this spec must replace with a payment ledger
  - [SPEC-112 — Coupon-driven sales](112-coupon-driven-sales.md) — a featured
    coupon is the public sale; extends this spec's coupon model
  - [ADR-0054 — A sale is a featured coupon](../adr/0054-sale-window-on-coupon-row.md)
  - [SPEC-039 — Full Database Migration](039-full-database-migration-supabase.md)
  - [ARCH-015 — Payment Methods & Renewal Strategy](../arch/015-payment-methods-plan-support.md)
  - [ARCH-022 — Payment, Subscription & MailerLite](../arch/022-payment-subscription-mailerlite.md)
  - [ADR-0048 — Sale windows and sale amounts](../adr/0048-client-side-sale-window-gating.md)
  - `packages/shared/src/sale.ts`, `zerotohero-python-server/data/prices.csv`
  - `apps/web/src/app/[l1]/[l2]/go-pro/page.tsx`,
    `apps/web/src/proxy.ts`
  - `apps/admin/src/auth.ts`, `apps/admin/src/proxy.ts`
  - `zerotohero-python-server/routes/auth.py`, `routes/payments.py`,
    `app_stripe_checkout.py`, `app_paypal_checkout.py`,
    `utils_subscription.py`

## Summary

Add a Teachable-style affiliate program and an independent coupon-code system
to Language Player.

- **Affiliates** are ordinary `auth.users` accounts with an additional
  affiliate profile (code, commission rate, PayPal email, onboarding state).
  An admin promotes an existing user from the user-management screen.
- Affiliate links carry a code; clicking one sets a signed, first-party
  attribution cookie. Purchases within the attribution window credit the
  affiliate. Attribution is **last-touch** (matching the FAQ text supplied by
  the product owner), not first-touch.
- Affiliates earn a percentage of each successful payment, including
  subscription renewals, on **USD web purchases** in v1. Refunds reverse the
  commission. Amounts are recorded in a new payment ledger.
- Affiliates sign in to the same Next.js console and get a separate affiliate
  area: welcome, payout setup, dashboard, links, FAQ, their own transactions,
  and monthly statements. Their transaction endpoint is server-filtered to
  their own affiliate id; they can never see another affiliate's or the
  school-wide transaction list.
- Payouts are **PayPal only** and are processed manually by an admin against a
  monthly statement. Statements are `pending` until the admin marks them
  `paid` with a PayPal reference.
- **Prerequisite:** a new `payment_events` ledger written when each purchase
  completes. Besides enabling commissions, it replaces estimated figures with
  exact amounts for new sales and supports refund, coupon, processor and
  affiliate reporting. Historical rows are not backfilled.
- **Coupons** are independent of affiliates. They have a code, internal name,
  percentage or amount discount, a maximum number of uses, and an expiry
  date/time. **v1 scope: lifetime Pro purchases in USD only**, using
  Stripe Checkout or PayPal. Coupons do not apply to Apple IAP, Google Play
  Billing, or the CNY Stripe Payment Links, because those paths cannot accept a
  server-computed discount. The stores have their own offer mechanisms, but this
  project does not use them (SPEC-112 § Mobile).

### Out of scope (v1)

Affiliate application forms, product-specific commission restrictions,
promotional-material uploads, automated PayPal Payouts, tax-form collection,
mobile deferred deep links, affiliate invitation emails, subscription
(monthly/annual) coupons, CNY/IAP commissions, and Classic/Nuxt integration. Some are listed in the later phases
and open questions; none should block the v1 build.

## What Teachable Actually Does (research notes)

These notes are the reference behavior, not a promise to copy every detail.
Sources are linked at the end of this section.

### Affiliates

- Admins create affiliates manually or promote an existing student. Commission
  is a percentage (1–100%) and can be changed later; **changes apply only to
  future transactions**.
- Affiliate links append a unique affiliate code. A cookie is set when someone
  arrives through the link. The attribution window is configurable (1–365 days;
  Teachable examples use 30–60 days).
- Teachable's current affiliate docs say the **first** affiliate link clicked
  is credited by default, while the supplied product FAQ (and older Teachable
  docs) say **last touch**. This spec follows the product owner's FAQ:
  **last touch**.
- Commission is calculated on transaction amount **after tax**, and recurring
  subscriptions pay commission on **each recurring payment**, not just the
  first. Refunds reverse the commission.
- Affiliates can be restricted to specific products. That is **not** in v1
  here because Language Player sells one Pro product family.
- Affiliates have their own dashboard: Dashboard, Sales/Transactions, Links &
  Resources, Resources (promotional materials), Statements, Settings.
  Statements are monthly; the supplied screenshots show `Pending` / `Paid`
  status and a one-month payout delay.
- Verified Teachable behavior: [Manage affiliate and author earnings](https://support.teachable.com/en/articles/15628287-manage-affiliate-and-author-earnings)
  says school owners are responsible for paying affiliates manually, and that
  automated affiliate payouts and tax-form collection are "coming soon". This
  spec uses manual PayPal payouts and no minimum threshold.

### Coupons

- A coupon has a code, an internal name, a discount (percentage or amount), an
  expiry date/time, and a number available. The number decrements with each
  use.
- A coupon is used **once per purchase**; multiple coupons cannot be stacked.
- Coupon codes are letters and numbers only (no special characters), and the
  code is case-insensitive in practice.
- Teachable distinguishes school-wide coupons (percentage only) from
  product/pricing-plan coupons (percentage or amount). It can apply a
  percentage coupon to **all payments** or **first payment only** for a
  subscription; an amount coupon applies to the first payment only.
- Editing a code or discount is not supported: the admin archives the coupon
  and creates a new one.
- The "Display coupon expiration or availability on sales pages and at
  checkout" option is **not needed** in this spec.
- Affiliates and coupons are independent, but a URL can carry both
  `affcode=...` and `coupon_code=...`; the affiliate commission is calculated
  on the discounted amount.

### Research sources

- [Add and Manage Students and Affiliates](https://support.teachable.com/en/articles/11682527-add-and-manage-students-and-affiliates-in-your-school)
- [School Affiliates Overview](https://support.teachable.com/en/articles/11682544-school-affiliates-overview)
- [Affiliate Links and Resources](https://support.teachable.com/en/articles/11682546-affiliate-links-and-resources)
- [Manage affiliate and author earnings](https://support.teachable.com/en/articles/15628287-manage-affiliate-and-author-earnings)
- [Coupons](https://support.teachable.com/en/articles/11682479-coupons) (the
  article currently returns a login wall to unauthenticated fetchers)
- [Schoolwide coupons changelog](https://changelog.teachable.com/now-available-schoolwide-coupons-17242)
- [Earnings statements changelog](https://changelog.teachable.com/earnings-statements-71564)

## Current Architecture (as built)

Relevant facts before designing this:

1. **`apps/admin` is admin-only at the source.** `auth.ts` rejects any login
   whose `isAdmin` claim is false; `proxy.ts` protects every route; every Flask
   admin endpoint calls `require_admin()`. There is no affiliate role.
2. **`public.user_subscriptions` has no amount or currency.** It stores one row
   per user with plan metadata and the latest payment reference/date. The
   Transactions screen estimates prices from `data/prices.csv` and historical
   sale windows (SPEC-101); it is not a payment ledger.
3. **There is no refund or chargeback table.** Stripe `charge.refunded` and
   PayPal refunds are not recorded.
4. **Checkout is processor-specific.** Web sends a Stripe `price_id` to
   `/create-stripe-checkout-session`; PayPal accepts only
   `PAYPAL_LIFETIME_AMOUNTS` (`169.00`, `84.50`); CNY uses prebuilt Stripe
   Payment Links; Apple IAP/Play Billing charge console-defined prices and
   cannot accept our coupon.
5. **Coupon model exists (v1).** Coupons live in `public.coupons`; SPEC-112 added
   the public-sale fields (`featured`, `public_title`, `public_title_i18n`,
   `expires_timezone`) and `GET /coupons/featured`. Sale pricing in
   `data/prices.csv` / `packages/shared/src/sale.ts` is legacy.
6. **`apps/web` has a Next.js proxy** that can set cookies, and GoTrue login is
   proxied through Flask. The Flask API is a different origin, so the checkout
   client must forward the affiliate token in the request body.
7. **`zerotohero-nuxt/` is reference-only** under `AGENTS.md`. It is live, but
   editing it requires an explicit exception (as was done for SPEC-039).

## Conflicts and Required Amendments

These are the architectural changes the implementation must carry.

### 1. Affiliate login conflicts with ADR-0032 / SPEC-060

ADR-0032 says the admin app is admin-only at login and every route is guarded.
The request is for affiliates to log in through `apps/admin` and get their own
dashboard. That is a direct contradiction unless the app becomes a
**two-surface console**.

**Decision:** keep one Next.js app but make it role-aware:

- `/login` accepts admins and active affiliates.
- Admin routes (`/users`, `/analytics`, `/transactions`, `/content/*`) require
  `isAdmin`.
- Affiliate routes (`/affiliate/*`) require `isAffiliate` and an active
  `affiliates` row.
- Flask admin endpoints remain `require_admin()`; new affiliate endpoints use
  a separate `require_affiliate()` that re-checks the database.
- ADR-0032 must be amended; SPEC-060's "admin-only at the source" statement
  becomes "admin-only routes, plus a distinct affiliate surface".

A separate `apps/affiliate` app would be a safer boundary and a smaller public
bundle, but it duplicates auth/UI scaffolding and deployment. It is **not**
chosen for v1.

### 2. Classic integration conflicts with AGENTS.md

The request says the work may touch Classic/Nuxt. `AGENTS.md` says
`zerotohero-nuxt/` is reference-only. **Decision: Classic is out of scope.**
The reference-only rule is not lifted for this feature, so affiliate/coupon
traffic on Classic checkout is not attributed/discounted. The web app remains
the supported purchase surface.

### 3. Affiliate commissions require a real payment ledger; SPEC-101 has only estimates

SPEC-101 explicitly says `user_subscriptions` has no charged amount and its
Transactions screen is an estimate. Affiliate commissions and statements
cannot be based on an estimate. **Prerequisite:** start writing a
`payment_events` row **when each purchase completes** — Stripe checkout
completion/invoice webhooks and the PayPal capture path — recording the amount,
tax, discount, currency, coupon, affiliate and processor event id. Historical
subscription rows get **no retroactive commissions** and no invented ledger
rows; they remain estimates.

This is deliberately also a financial-analytics upgrade: after the cutoff, the
Transactions screen and the Analytics Revenue chart can use actual collected
amounts instead of the pricing-table heuristic, and we gain exact revenue by
day, plan, processor, coupon and affiliate, plus refund/chargeback and
commission reporting. See [Why log at purchase completion](#why-log-at-purchase-completion).

**Wired on 2026-11-26:** `routes/admin_transactions.query_transactions()` now
prices each row from its latest `payment_events` payment, so the Transactions
table (and the Revenue chart that reuses it) shows the charged amount for a
coupon purchase instead of the list price. Pre-ledger rows remain estimates —
see [SPEC-101 § Charged amount (ledger)](101-admin-transactions.md#charged-amount-ledger).

### 4. Processor limitations

| Path | Can apply coupon? | Can record exact amount? | Affiliate commission v1? |
|---|---|---|---|
| Stripe Checkout USD (card) | Yes | Yes (webhook) | Yes |
| PayPal lifetime USD | Yes, server-computed | Yes (capture) | Yes |
| Stripe Payment Link CNY (WeChat/Alipay) | No (prebuilt link) | Yes, via webhook, but currency CNY | **No** |
| Apple IAP | No | Hard to normalize | **No** |
| Google Play Billing | No | Not implemented | **No** |
| Admin/manual grant | No | No actual charge | **No** |

This is why v1 is scoped to USD web purchases. The affiliate FAQ and coupon
UI must say so explicitly.

### 5. Teachable documentation itself disagrees on attribution

Current Teachable docs say first-touch by default; the supplied FAQ and older
docs say last-touch. This spec chooses **last-touch**, because that is the
behavior the product owner described and the FAQ we must reproduce.

## Decisions (approved 2026-10-17)

| Topic | Decision |
|---|---|
| Portal location | **Two-surface `apps/admin`** (admin routes + `/affiliate/*`); ADR-0032 must be amended. No separate app in v1. |
| Classic | **Out of scope.** No attribution or discounts on Classic; the reference-only rule is not lifted. |
| Attribution model | **Last-touch**, with first-touch fields retained for a future policy change. |
| Attribution window | **Fixed 60 days.** No admin configuration. State this clearly in the affiliate FAQ and checkout/cookie copy. |
| Commission base | Net product revenue after tax and after coupon. |
| Commission timing | Every successful payment (initial + renewals) for monthly/annual; one payment for lifetime. |
| Currency | **USD web purchases only** in v1. CNY/IAP commissions are deferred. |
| Refunds | Reverse commission; negative adjustment if already paid. |
| Payout method | **Manual PayPal mark-paid** in v1. No PayPal Payouts API. |
| Payout timing | Monthly, one-month delay; statement available ~20 days after month end; paid on the first business day of the following month. |
| Minimum payout | **None.** Every positive statement is payable; no balance is held back. |
| Coupon scope | **Lifetime Pro, USD only.** No monthly/annual coupons in v1. |
| Coupon stacking | One coupon per purchase. The public sale is itself a coupon (SPEC-112), so there is no separate sale to stack with. |
| Coupon editing | Code/discount immutable; archive and recreate. |
| Affiliate portal language | English in v1 (same as admin app). |
| Affiliate invitation email | **Not in v1.** The admin tells the affiliate out-of-band; onboarding starts on first login. Email is a deferred follow-up. |
| Tax forms | Out of scope; admin responsibility. |
| Affiliate-surface PII | **No purchaser email/payment id.** Admins use the existing admin transactions screen. |
| Cookie consent | **Explicit opt-in.** Treat `lp_aff` as non-essential affiliate attribution; set it only after the user accepts “Affiliate cookies” in a consent banner. No pre-consent tracking. See [Cookie consent](#cookie-consent). |

## Data Model

All tables live in `public` (Supabase). Use integer cents for money, never
floats. Add `created_at`/`updated_at` defaults and indexes as noted.

Create in dependency order: `affiliates` → `user_affiliate_attributions` →
`coupons` → `affiliate_statements` →
`payment_events` → `affiliate_commissions` → `coupon_redemptions` → alter
`user_subscriptions`. The DDL below is grouped by purpose, not execution order.

### `affiliates`

```sql
create table public.affiliates (
  id bigint generated by default as identity primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  code text not null,
  commission_bps integer not null default 1500 check (commission_bps between 0 and 10000),
  active boolean not null default true,
  paypal_email text,
  onboarded_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index affiliates_code_lower_key on public.affiliates (lower(code));
```

- `commission_bps`: 1500 = 15.00%. UI edits percentage, API stores bps.
- `code`: 8–40 chars, uppercase letters/digits, no ambiguous `0/O/1/I`;
  immutable once created. Generated from the user's name + random suffix if
  the admin does not supply one.
- `active=false` stops future attribution and future renewal commissions;
  historical commissions/statements remain payable.
- `paypal_email` is required before a statement can be marked paid.

There is no `affiliate_settings` table: the attribution window is fixed at
**60 days** and the default commission is a server constant
`DEFAULT_COMMISSION_BPS = 1500` (15%). Admin can change an individual
affiliate's commission, but there is no global window/commission setting in v1.

### `user_affiliate_attributions`

Persists the last-touch attribution for a logged-in user, so a cleared cookie
does not lose a still-valid referral.

```sql
create table public.user_affiliate_attributions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- Last-touch (v1 policy)
  affiliate_id bigint not null references public.affiliates(id) on delete cascade,
  attributed_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- First-touch, retained so the policy can change without a new table
  first_affiliate_id bigint references public.affiliates(id) on delete set null,
  first_attributed_at timestamptz,
  first_expires_at timestamptz,
  source text not null default 'cookie' check (source in ('cookie','signup','manual')),
  updated_at timestamptz not null default now()
);
```

### `payment_events`

The ledger that affiliate commissions and (later) exact transaction amounts
are built from.

```sql
create table public.payment_events (
  id bigint generated by default as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id bigint references public.user_subscriptions(id) on delete set null,
  processor text not null check (processor in ('stripe','paypal','app-store','play','manual')),
  processor_event_id text not null,
  kind text not null check (kind in ('payment','refund','chargeback','adjustment')),
  amount_cents integer not null,             -- amount actually collected
  tax_cents integer not null default 0,
  discount_cents integer not null default 0, -- coupon portion
  commission_base_cents integer not null,    -- amount - tax (after discount)
  currency text not null default 'usd',
  coupon_id bigint references public.coupons(id),
  affiliate_id bigint references public.affiliates(id),
  occurred_at timestamptz not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (processor, processor_event_id, kind)
);
```

- `processor_event_id`: Stripe session/invoice/charge id, PayPal capture id, or
  a generated id for a manual adjustment.
- Refund rows use `kind='refund'` and a `metadata.original_payment_event_id`;
  they are never counted as sales.
- `commission_base_cents` is the source of truth for commission math; it is
  after coupon and excludes tax.

### `affiliate_commissions`

```sql
create table public.affiliate_commissions (
  id bigint generated by default as identity primary key,
  payment_event_id bigint not null unique references public.payment_events(id) on delete cascade,
  affiliate_id bigint not null references public.affiliates(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id bigint references public.user_subscriptions(id) on delete set null,
  rate_bps integer not null,
  base_cents integer not null,
  commission_cents integer not null,
  currency text not null default 'usd',
  status text not null default 'pending' check (status in ('pending','paid','reversed')),
  statement_id bigint references public.affiliate_statements(id),
  reversal_of_commission_id bigint references public.affiliate_commissions(id),
  created_at timestamptz not null default now()
);
```

- One commission per payment event. `rate_bps` is a snapshot of the affiliate
  rate at that payment; a later rate change does not alter old rows.
- Refund/chargeback: mark the original commission `reversed` and insert a
  negative `commission_cents` adjustment for the next statement. If the
  original statement is still `pending`, simply reduce it; if it is already
  `paid`, the negative row goes into the next statement.
- Rounding: `round(base_cents * rate_bps / 10000)` to the nearest cent.

### `affiliate_statements`

```sql
create table public.affiliate_statements (
  id bigint generated by default as identity primary key,
  affiliate_id bigint not null references public.affiliates(id) on delete restrict,
  period_start date not null,
  period_end date not null,
  statement_number text not null unique,
  status text not null default 'pending' check (status in ('pending','paid','void')),
  currency text not null default 'usd',
  total_commission_cents integer not null,
  paypal_email text,
  paid_at timestamptz,
  paid_by uuid references auth.users(id),
  payment_reference text,
  notes text,
  created_at timestamptz not null default now(),
  unique (affiliate_id, period_start, period_end)
);
```

- One statement per affiliate per month (USD only in v1).
- `statement_number` format `AFF-YYYY-MM-<zero-padded id>`; generated at
  creation.
- `paypal_email` is snapshotted when the statement is marked paid.
- Statement total = sum of pending commissions for the period; `void` is for
  admin mistakes only.

### `coupons`

```sql
create table public.coupons (
  id bigint generated by default as identity primary key,
  code text not null,
  internal_name text not null,
  discount_type text not null check (discount_type in ('percent','amount')),
  percent_off numeric(5,2),
  amount_off_cents integer,
  currency text not null default 'usd',
  applies_to text not null default 'lifetime' check (applies_to in ('lifetime','monthly','annual','all')),
  duration text not null default 'once' check (duration in ('once','forever')),
  max_redemptions integer not null default 10000 check (max_redemptions between 1 and 10000),
  expires_at timestamptz,
  active boolean not null default true,
  -- SPEC-112 public sale fields (migration 202611250001)
  featured boolean not null default false,
  public_title text,
  public_title_i18n jsonb not null default '{}'::jsonb,
  expires_timezone text not null default 'UTC',
  stripe_coupon_id_live text,
  stripe_coupon_id_test text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index coupons_code_lower_key on public.coupons (lower(code));
-- At most one public sale at a time.
create unique index coupons_single_featured_idx on public.coupons ((featured)) where featured;
```

v1 constraints enforced by the API:

- `applies_to = 'lifetime'`, `duration = 'once'`, `currency = 'usd'`.
- code: 1–40 chars, letters/digits only, case-insensitive uniqueness.
- `internal_name`: required, 1–120 chars.
- percent: `0 < percent_off <= 100`; amount: `0 < amount_off_cents <= lifetime
  price` (checked at validation/redemption, since prices can change).
- `max_redemptions`: 1–10,000 (Teachable's maximum).
- `expires_at`: UTC in the database; the admin enters local time plus an IANA
  zone and the server stores the resolved instant (`expires_timezone` keeps the
  zone for the form).
- code/discount fields are immutable after creation; internal name, expiry,
  max redemptions, `featured` and the public title are editable. Archive instead
  of deleting.
- A featured coupon must be active, lifetime, USD, a percentage discount, have
  a public title and an expiry in the future; it is the one public sale served
  by `GET /coupons/featured` (SPEC-112).

### `coupon_redemptions`

```sql
create table public.coupon_redemptions (
  id bigint generated by default as identity primary key,
  coupon_id bigint not null references public.coupons(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'reserved' check (status in ('reserved','confirmed','released')),
  reserved_until timestamptz,
  payment_event_id bigint references public.payment_events(id) on delete set null,
  discount_cents integer not null default 0,
  currency text not null default 'usd',
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unique (coupon_id, user_id)
);
create index coupon_redemptions_active_idx on public.coupon_redemptions (coupon_id, status);
```

- A user may redeem a given coupon at most once, even if it is multi-use.
- Checkout creates a `reserved` row (30-minute hold). Payment success flips it
  to `confirmed`; expiry/cancellation flips it to `released`.
- Available uses = `max_redemptions − confirmed − active reservations`, checked
  under a row lock on `coupons` (or an advisory lock keyed by coupon id).
- A background sweep (script or admin endpoint) releases expired reservations.

### Alter `user_subscriptions`

```sql
alter table public.user_subscriptions
  add column if not exists affiliate_id bigint references public.affiliates(id),
  add column if not exists affiliate_attributed_at timestamptz;
```

Because the current model is one row per user, setting these on the row is
enough for renewal commissions. If the product later supports multiple
concurrent subscriptions per user, move the attribution to a
`subscription_affiliates` table.

## Attribution Design

### Link format and cookie

- Primary link: `https://languageplayer.io/?affcode=CODE`
- Signup link: `https://languageplayer.io/register?affcode=CODE`
- Any internal page may carry `?affcode=CODE`; external URLs are rejected by
  the link generator in v1.
- A small client capture component reads `affcode` on GET/HEAD, validates
  shape (`^[A-Z0-9]{3,40}$`), checks `lp_consent`, and calls
  `POST /api/affiliate/consent`; that route sets:

  ```text
  name:     lp_aff
  value:    v1.<CODE>.<issued_at_unix>.<hmac_sha256>
  maxAge:   60 days (fixed attribution window; no admin configuration)
  path:     /
  domain:   .languageplayer.io in production; host-only locally
  sameSite: lax
  secure:   production only
  httpOnly: false   // the checkout client must forward the token to Flask
  ```

- The HMAC uses a dedicated `AFFILIATE_COOKIE_SECRET`, not `AUTH_SECRET`.
- The token is signed, not encrypted. The code is public; the signature stops a
  client from extending an expired timestamp or inventing a code.
- **Consent gate:** `lp_aff` is set only when `lp_consent` says the affiliate
  category was accepted. Merely landing with `?affcode=` must not set it.
- Last touch: every valid, consented `affcode` click overwrites `lp_aff`.
- The same middleware may accept `coupon_code` but **must not** set a coupon
  cookie; coupon codes are applied at checkout only.

### First-touch vs last-touch (the attribution policy)

Both policies use the same cookie window; they differ in **which affiliate owns
a purchase when a user clicked more than one affiliate link**.

| Policy | Who gets the sale? | Example: A's link Monday, B's link Friday, purchase Sunday |
|---|---|---|
| **First-touch** | The first affiliate link recorded inside the window | **A** gets it |
| **Last-touch** | The most recent affiliate link before purchase | **B** gets it |

- **First-touch** rewards the affiliate who introduced the customer. It is
  stable: a later link cannot take credit. It can feel unfair to an affiliate
  whose link is the one that actually converted the customer, and it lets an
  early, low-effort referrer keep credit forever.
- **Last-touch** rewards the affiliate closest to the purchase. It matches the
  "last click wins" model most ad platforms use and the supplied Teachable FAQ.
  It can be gamed by coupon/deal sites that add a link just before checkout, and
  it can take credit from the original discoverer.
- Teachable's current documentation says first-touch is the default, while the
  supplied FAQ and older docs say last-touch. **This spec chooses last-touch**,
  matching the product owner's FAQ.
- To keep a future policy change cheap, `user_affiliate_attributions` stores
  both the first valid touch (`first_*`) and the latest valid touch (the main
  columns). The cookie itself only carries the most recent code. Switching to
  first-touch later means changing the checkout resolver and UI copy, not the
  table shape.
- Neither policy is retroactive: a completed payment's affiliate is fixed.

### Persistence for logged-in users

- On page load / login / signup, the web app posts the token to
  `POST /affiliate/attribute` (authenticated) or includes `affiliate_token` in
  `/auth/register`.
- The server verifies the token, resolves an active affiliate, and upserts
  `user_affiliate_attributions`:
  - the first valid touch sets `first_affiliate_id` / `first_attributed_at` /
    `first_expires_at` if unset;
  - every valid touch updates the last-touch `affiliate_id` / `attributed_at` /
    `expires_at`;
  - `expires_at = now + 60 days`.
- If the token is invalid/expired, the stored attribution is not extended.

### Resolving attribution at checkout

Precedence:

1. Valid, unexpired `affiliate_token` in the checkout body (current browser,
   last touch) → use it and upsert the stored attribution.
2. Valid, unexpired `user_affiliate_attributions` last-touch row for the
   authenticated user → use it.
3. Otherwise no affiliate.

The first-touch columns are populated but are **not** used by the v1 resolver.
A future policy change to first-touch would resolve step 2 from
`first_affiliate_id` / `first_expires_at` instead.

Additional guards:

- If `purchaser_user_id == affiliate.user_id`, no commission (self-referral).
- If the affiliate is inactive, no commission.
- The server sets `user_subscriptions.affiliate_id` and
  `affiliate_attributed_at` on the purchase; renewals use that id.
- Attribution is never retroactive: a purchase already recorded cannot be
  reassigned.

### Limitations to document in the affiliate FAQ

- Cookie/token attribution is per browser/device. A purchase on another device
  after clearing cookies is not attributed unless the stored attribution is
  still valid for the logged-in user.
- Ad blockers, private windows, cookie consent refusal, and browser storage
  clearing can lose attribution.
- A user can spoof a public affiliate code; the guard is self-referral plus
  server-side validation. This is the same trust model as a public referral
  link.
- Mobile IAP purchases cannot be attributed in v1. Affiliate links should open
  the web purchase page. Deferred deep links are a later phase.

### Cookie consent

**Best-effort compliance position (not legal advice):** treat `lp_aff` as a
**non-essential affiliate-attribution cookie** and set it only after explicit
opt-in. This is stricter than Teachable's own classification but safer across
the jurisdictions Language Player can be accessed from.

- **Canada (PIPEDA / BC PIPA):** cookies that can identify or track a person
  require meaningful knowledge and consent. The OPC's [cookie tracking
  guidance](https://www.priv.gc.ca/en/privacy-topics/technology/online-privacy-tracking-cookies/cookies/02_05_d_49/)
  and [cookie FAQ](https://www.priv.gc.ca/en/privacy-topics/technology/online-privacy-tracking-cookies/cookies/frequently-asked-questions-about-cookies/)
  say tracking is acceptable when people know what is going on and agree; BC
  PIPA has a similar consent model. Opt-in is the conservative reading.
- **EU/UK (GDPR + ePrivacy):** non-essential tracking requires prior consent.
  Affiliate attribution is commonly treated as marketing/analytics, not
  “strictly necessary” for the checkout the user requested. Opt-in avoids the
  argument.
- **California (CCPA/CPRA):** disclose the cookie and provide a cookie-
  preferences/opt-out path. Even if affiliate attribution is not a “sale” or
  “share” for cross-context behavioral advertising, a preferences link and
  disclosure are low-cost and safer. See the [California AG CCPA
  page](https://oag.ca.gov/privacy/ccpa).
- Teachable's Cookie Policy calls affiliate attribution an essential/performance
  cookie and does not gate it behind its checkout banner. **This spec does not
  follow that classification** because it is contestable and we are optimizing
  for best-effort compliance rather than maximum attribution.

**Implementation**

1. Show a first-visit cookie banner with equally prominent **Accept all**,
   **Reject non-essential**, and **Manage preferences**. No pre-checked boxes,
   no cookie wall, no dark patterns. Link to the Cookie/Privacy Policy.
2. Store the choice in a first-party `lp_consent` cookie: category flags,
   policy version, timestamp. No PII. Keep it for about 6 months, then re-ask
   if the policy changes.
3. `lp_aff` is set **only** when the affiliate category is accepted:
   - If the user accepts while `affcode` is in the URL, call
     `POST /api/affiliate/consent` with the code; the Next.js route validates
     the shape and sets the signed `lp_aff` cookie.
   - On later affiliate clicks, the client capture component calls
     `/api/affiliate/consent`, which sets `lp_aff` only if `lp_consent` says
     affiliate cookies are accepted.
   - If the user rejects, no `lp_aff`; no attribution. Rejection must be as
     easy as acceptance.
4. “Cookie preferences” in the footer lets users change their mind. Withdrawing
   affiliate consent deletes `lp_aff` and stops any new attribution. Already
   completed payments keep their recorded commission; future ones do not.
5. Update `packages/docs/content/privacy-policy.md` to name `lp_aff`, its
   purpose, first-party status, 60-day retention, the consent mechanism, and how
   to withdraw/clear it.
6. If the user previously accepted affiliate cookies in this browser, an
   `affcode` click can set `lp_aff` without re-prompting; otherwise the banner
   is where consent happens. A user who accepts later, after leaving the
   affiliate link, has no stored code to attribute — that is an accepted
   limitation and must be stated in the affiliate FAQ.
7. Do not use `lp_aff` for advertising, profiling, cross-site tracking, or
   sharing with ad networks.
8. [SPEC-161](161-v3-product-analytics.md) adds a separate, default-off Analytics choice; legacy v1 affiliate consent never authorizes V3 Google Analytics. Cookie preferences are also reachable from the Privacy Policy and Profile. Affiliate rules remain unchanged.

**Affiliate-facing consequence:** only buyers who accept affiliate cookies are
attributed. The FAQ must say this plainly, because an affiliate can otherwise
see “missing” sales that were never tracked.

**Legal review (recommended, not a blocker for this opt-in design):** have a
privacy lawyer review the banner text, cookie policy, and consent record. If
they prefer a different classification, the opt-in implementation is already
the stricter path; changing to an essential/functional model would require an
explicit legal sign-off and a policy update.

## Commission and Payment Ledger

### When a payment event is created

| Trigger | Processor | Event |
|---|---|---|
| Stripe `checkout.session.completed` (mode=payment) | stripe | `payment` with session amount/subtotal/tax |
| Stripe `invoice.paid` | stripe | `payment` for the renewal |
| Stripe `charge.refunded` / dispute | stripe | `refund` / `chargeback`; reverse commission |
| PayPal capture success | paypal | `payment`; commission if USD |
| Admin manual grant | manual | **no payment event**; no commission |
| Apple/Google purchase | app-store/play | optional ledger event later; **no affiliate commission in v1** |

### Why log at purchase completion

The ledger write must happen at the moment the processor confirms money was
collected, not from a later reconciliation of the subscription row:

- It captures the **actual amount, tax, discount, currency and processor**
  while the provider still has them. `user_subscriptions` keeps only the latest
  payment reference and is overwritten on renewal.
- It makes affiliate commission math auditable and idempotent: a commission is
  tied to one immutable payment event, not to a mutable subscription row.
- It is the basis for exact financial analytics after the cutoff:
  - revenue by day/week/month, plan, processor, currency, coupon and affiliate;
  - refunds, chargebacks and net revenue;
  - coupon ROI and affiliate ROI (sales driven vs commission paid);
  - recurring revenue, renewal counts, ARPU/ARPL and refund rates;
  - reconciliation against Stripe/PayPal settlement reports.
- SPEC-101's Transactions and Analytics → Revenue screens can prefer ledger
  amounts for post-cutoff rows and keep the pricing heuristic only for
  historical rows. No estimate is ever turned into a commission.
- Existing rows are **not** backfilled with invented amounts. The cutoff is the
  first successful payment after the ledger ships.

### Requirements

- Idempotency: unique `(processor, processor_event_id, kind)`; webhook replays
  must not double-pay commissions.
- **Stripe subscription dedup:** for `mode=subscription`,
  `checkout.session.completed` creates/links the subscription but must **not**
  create a payment event; `invoice.paid` is the authoritative payment event.
  For `mode=payment` (lifetime), `checkout.session.completed` creates the one
  payment event. This avoids double commission on the first invoice.
- Amounts come from the processor object, never from the client. For Stripe,
  use `amount_subtotal` / `total_details.amount_tax` (or the invoice
  equivalent); for PayPal, the capture amount.
- Currency: v1 commissions only when `currency == 'usd'`. Other currencies are
  recorded in the ledger but produce no commission and are visible in the
  affiliate FAQ as unsupported.
- `commission_base_cents = amount_cents - tax_cents` (coupon discount is
  already reflected in `amount_cents`; also store `discount_cents` for
  reporting).
- `commission_cents = round(base_cents * rate_bps / 10000)`.
- Rate source: the affiliate's current `commission_bps` at payment time. Store
  it on the commission row.
- Renewals: look up `user_subscriptions.affiliate_id`; if null/inactive, no
  commission.
- Refunds: mark the original commission `reversed`; if the statement is
  pending, reduce its total; if paid, insert a negative adjustment for the next
  statement. Partial refunds reverse the same proportion of the commission.
- Chargebacks and manual adjustments use the same negative-adjustment path.
- No commission on taxes, shipping (none), or the affiliate's own purchase.

### Worked examples

- Lifetime $169, 15%: base $169.00 → **$25.35**.
- Lifetime sale $84.50, 15%: **$12.68** (rounded).
- Lifetime $169 with 20% coupon: customer pays $135.20 → **$20.28** at 15%.
- Monthly $10, 15%: **$1.50 per successful monthly payment**, not just the
  first.
- Refund of the $135.20 purchase before payout: commission reversed; statement
  excludes it.

## Statements and Payouts

### Statement lifecycle

1. **Collect** pending commissions whose `occurred_at` falls in the statement
   month (UTC month; display in the affiliate's timezone).
2. **Generate** a statement for each affiliate with a positive net total. The
   statement number is `AFF-YYYY-MM-<id>`; status `pending`. If the net is zero
   or negative (for example, a post-payout refund adjustment), do not emit a
   statement; carry the balance into the next period.
3. **Review/pay**: admin opens the statements queue, checks the PayPal email,
   sends the PayPal payment, and marks the statement `paid` with the PayPal
   transaction id and optional notes.
4. **Affiliate view**: sees period, statement ID, status (`pending`/`paid`),
   and earnings; can open a detail view listing the underlying commissions.

Timing (confirmed, matching the supplied screenshot/FAQ):

- Earnings for March 1–31 are collected into the March statement.
- The statement is generated/available in April (Teachable says ~20 days after
  month end); it remains `pending`.
- Payout is made on the **first business day of May** (one-month delay to allow
  refunds).
- If a refund lands after the statement was paid, a negative adjustment appears
  in the next statement. Statements are never edited retroactively after
  `paid`.

Generation can be a Flask admin endpoint and/or a script:
`POST /admin/affiliates/statements/generate?period=YYYY-MM` plus
`scripts/generate_affiliate_statements.py` for cron. There is no scheduler in
the repo today; the spec should not assume one.

### Payout rules

- PayPal only. No Stripe Connect, bank transfer, or store credit in v1.
- Admin must set `affiliates.paypal_email` before marking paid; validate with a
  basic email format check.
- Manual payout only; record `payment_reference` for audit.
- **No minimum payout threshold.** Every positive statement is payable; there
  is no carry-forward holdback. Teachable's school-owner feature also does not
  publish a platform-enforced minimum.
- Tax forms (W-9/W-8BEN/1099) are out of scope; the admin is responsible for
  compliance. Document this in the affiliate FAQ/terms.

### Manual payouts vs the PayPal Payouts API

**Manual mark-paid (v1)**

- The admin logs into PayPal, sends the affiliate their statement total, then
  records the PayPal transaction id and marks the statement `paid`.
- No PayPal API credentials, funding setup, webhook handling, or payout
  reconciliation code.
- Matches Teachable's current **school-owner** affiliate feature: [Manage
  affiliate and author earnings](https://support.teachable.com/en/articles/15628287-manage-affiliate-and-author-earnings)
  says school owners are responsible for paying affiliates manually and that
  automated affiliate payouts and tax-form collection are "coming soon."
- Cost: admin time, manual errors, no automatic retry/status sync.

**PayPal Payouts API (future)**

- `POST /v1/payments/payouts` sends one or many payments to PayPal emails from
  a business account, with synchronous batch status and webhook notifications.
- Requires a PayPal business account with Payouts enabled, API credentials,
  sufficient funding, idempotency keys, webhook verification, failure/retry
  handling, and reconciliation against statements.
- It is the right automation once volume makes manual payments painful; it is
  not needed for the first release and adds operational/compliance surface.

Teachable's **own** affiliate program (promoting Teachable, a different program
from the school-owner feature in the screenshots) has separate published terms;
they do not govern this feature. This spec uses the manual model for the
school-owner feature, with no minimum threshold.

## Admin UI

### User management

Add an **Affiliate** card to `/users/[id]` Overview:

- If not an affiliate: “Make affiliate” button → modal with commission
  percentage (default 15%) → creates profile, generates code, sets
  `active=true`. No email is sent in v1; show a copyable onboarding link for
  the admin to share.
- If an affiliate: code, commission %, active toggle, PayPal email,
  onboarding status, lifetime sales, lifetime commission, pending statement
  total; “Edit commission” and “Deactivate affiliate” actions.
- Deactivation does not delete the user or historical commissions. Reactivation
  re-uses the same code.
- Preserve the existing admin privilege control and subscription manager.

Search results should show an `Affiliate` badge.

### No invitation email in v1

The admin promotes the user and tells them out-of-band (or shares the
copyable link). The affiliate sees the welcome/onboarding flow on their next
login. An automated branded invitation email, using the same template/SMTP
path as the verification emails, is deferred to a later phase; see
[Phase 5](#phase-5--deferred).

### Affiliates list

Route `/affiliates` (Users group), admin-only:

- Summary cards (from screenshot): Sales by affiliates, Total affiliate
  earnings, Average affiliate sales, plus number of active affiliates.
- Search by name/email/code; filters active/inactive; pagination; Export CSV.
- Table: Name, Email, Code, Commission %, Sales, Earnings, Pending, Status,
  Last activity, Actions (View user, Edit commission, Deactivate).
- Tabs: **Affiliates**, **Statements**. There is no Settings tab in v1:
  commission is per affiliate and the attribution window is fixed at 60 days.
- Statements tab: period, affiliate, statement ID, status, total, PayPal email,
  actions (Mark paid, View detail, Export CSV).

### Coupons

Route `/coupons` (Insights group or a future Commerce group), admin-only:

- Header: “Your Coupons”, “Create and manage coupons to provide discounts.”
- Add New Coupon button.
- Summary/table columns: Type (`Lifetime Pro`), Internal name, Coupon code,
  Discount (`25% off` / `$50 off`), Expires, Used / Available, Status, Actions.
- Search by code/name; pagination; no “School Coupons / Product Coupons” tabs
  because Language Player has one product family.
- Create modal fields:
  - Coupon applies to: `Lifetime Pro` (read-only in v1)
  - Type of coupon: Percentage / Amount
  - Discount value (% or USD)
  - Coupon code (max 40, letters/digits)
  - Internal name
  - Expires date + time (default `America/Vancouver`; show timezone)
  - Number available (1–10,000)
  - No “display coupon expiration” toggle
- Edit modal:
  - Internal name, expiry, number available (cannot go below used count)
  - Code, type, and discount are read-only with the note: “Need to change the
    code or discount? Archive this coupon and create a new one.”
- Archive instead of delete; archived coupons cannot be redeemed but remain in
  history.
- Statuses: active, expired, exhausted, archived.

### Admin API surface

All routes admin-gated with `require_admin()`:

| Method | Route | Purpose |
|---|---|---|
| GET | `/admin/affiliates` | List/filter/summary |
| GET | `/admin/affiliates/export` | CSV |
| GET | `/admin/users/<id>/affiliate` | Profile + metrics |
| POST | `/admin/users/<id>/affiliate` | Make affiliate |
| PATCH | `/admin/users/<id>/affiliate` | Commission/active/PayPal |
| GET | `/admin/affiliates/statements` | Statement queue |
| POST | `/admin/affiliates/statements/generate` | Generate a period |
| POST | `/admin/affiliates/statements/<id>/pay` | Mark paid + reference |
| POST | `/admin/affiliates/commissions/<id>/reverse` | Manual refund/chargeback adjustment |
| GET | `/admin/affiliates/commissions` | Audit ledger (optional) |
| GET | `/admin/coupons` | List/search |
| POST | `/admin/coupons` | Create |
| PATCH | `/admin/coupons/<id>` | Edit allowed fields / archive |
| GET | `/admin/coupons/<id>/redemptions` | Redemption audit |

## Affiliate Portal (in `apps/admin`)

### Routing and shell

- `/affiliate` — Dashboard
- `/affiliate/welcome` — “Let's get started”
- `/affiliate/payouts` — PayPal email setup/edit
- `/affiliate/links` — Links & Resources
- `/affiliate/faq` — FAQ
- `/affiliate/transactions` — own attributed transactions
- `/affiliate/statements` — own statements
- `/affiliate/statements/[id]` — statement detail

Use a dedicated `AffiliateShell` (not the admin nav) with: Dashboard, Links &
Resources, Transactions, Statements, Payouts, FAQ. The affiliate area is
English in v1, matching the admin app, but all strings still go through
`useT()` so it can be localized later.

### Onboarding

1. First login with no `affiliates.onboarded_at` → `/affiliate/welcome`.
2. Welcome screen: “Let's get started”, copy explaining commission on purchases
   through affiliate links, “Continue”.
3. Payout setup: “Set up your payouts”, PayPal email input, Save, “Complete this
   step later”.
4. Saving the email sets `paypal_email`; Continue/Skip sets `onboarded_at` and
   sends the affiliate to `/affiliate`.
5. The dashboard shows a “Finish payout setup” card if `paypal_email` is null.

### Screens

**Dashboard**

- Commission rate, affiliate code, link attribution window.
- Lifetime earnings, last 7 days, last 30 days.
- Lifetime revenue generated, last 7/30 days.
- Products table: Pro plans; each row has an affiliate link/copy action.
- Quick links: primary link, signup link, link generator.

**Links & Resources**

- Primary link (homepage) and signup link, both with copy buttons.
- “Generate a link using a URL” input. Internal URLs only in v1; append
  `affcode` preserving existing query params. Show a validation error for
  external hosts.
- No promotional materials/uploads in v1.

**FAQ**

Render the supplied FAQ content:

- How attribution works (cookie, 60-day window, same browser/device). Buyers
  who reject affiliate cookies are not attributed, so some sales may be
  missing from your dashboard.
- When payouts happen (monthly, one-month delay, PayPal, first business day).
- First-touch vs last-touch: **last touch**; a new affiliate link overrides the
  previous cookie. (Note the Teachable doc conflict in a footnote.)
- Recurring plans: commission on each monthly/annual payment while active.
- Refunds: commission reversed.
- Supported purchases: USD web purchases in v1; App Store, Play, and CNY web
  checkouts are not commissionable.
- Tax forms: not handled by the platform in v1.

**Transactions**

- Do **not** reuse `/admin/transactions`; that screen remains admin-only and
  returns school-wide rows. Affiliates use `/affiliate/transactions`, whose
  query is permanently scoped to the caller's affiliate id.
- Server-filtered to the signed-in affiliate; no affiliate id query parameter
  is accepted from the client.
- Columns: Date, Product, Sale amount, Commission rate, Commission, Status.
- No student name/email/PII. Admins use the admin-only transactions
  screen for purchaser details.
- Filters: date range, product, status; pagination; Export CSV optional.
- A caller with affiliate A’s token must get zero rows for B’s data even if it
  tampers with request parameters. Add an explicit regression test.

### Why affiliates do not see purchaser PII

**Definitions**

- **PII (personally identifiable information):** information that can identify
  a person directly or indirectly — name, email, phone, postal address, payment
  id, account id, IP address, device id, or combinations of those. A buyer
  email or Stripe/PayPal payment id is PII.
- **GDPR (General Data Protection Regulation):** the EU/UK privacy law (the UK
  has a retained version). It requires a lawful basis, data minimization,
  transparency, security, and honoring data-subject rights (access, deletion,
  etc.) for people in the EU/UK.
- **CCPA/CPRA (California Consumer Privacy Act / California Privacy Rights
  Act):** California's privacy law. It gives California residents rights to
  know, delete, correct, and opt out of certain sharing/sales, and imposes
  notice/minimization duties on covered businesses.

The affiliate needs enough information to verify their commission: date,
product, sale amount, rate, commission, and status. A buyer’s name, email, and
payment id are not needed for that calculation and create avoidable risk:

- **Data minimization/privacy:** affiliates are external users; exposing buyer
  contact/payment identifiers turns the dashboard into a customer list and
  increases GDPR/CCPA exposure.
- **Abuse:** an affiliate could use buyer emails for off-platform marketing or
  contact buyers about refunds, which the school should handle.
- **Least privilege:** the admin already has the full `/admin/transactions`
  screen (admin-gated) for support investigations. If an admin needs to find a
  specific commission, they can search by affiliate/statement in the admin
  area; the affiliate endpoint never needs to join buyer PII.
- **Breakage radius:** if an affiliate token leaks, the attacker gets sales
  amounts and commissions, not buyer identities.

Admin affiliate detail can show aggregate sales/commission and statement
history; purchaser email/payment id remain visible only in the admin-only
transactions screen.

**Statements**

- Columns: Period, Statement ID, Status (`Pending`/`Paid`), Earnings.
- Detail: commission line items, payment reference if paid, payout email.
- No statement editing by affiliates.

**Payouts**

- Show and edit PayPal email.
- Explain monthly one-month-delay payout schedule.
- Changing the email affects future payouts; a pending statement uses the email
  at the time it is marked paid. Keep an audit trail.

## Coupons: Lifecycle and Checkout

### Lifecycle

1. Admin creates a coupon (code, internal name, type/value, max uses, expiry).
2. A customer enters the code at checkout (or arrives with `coupon_code` in the
   URL).
3. The server validates the coupon against the plan/currency and reserves a
   redemption.
4. Checkout is created with the discount applied by the processor (Stripe
   coupon; PayPal amount). The displayed final amount must be server-derived.
5. On successful payment, the reservation is confirmed and linked to the
   payment event.
6. On failure/cancellation/expiry, the reservation is released.
7. An admin can archive the coupon; history remains.

### Validation rules

- Code exists, is active, and has not expired.
- `applies_to` includes the selected plan; v1 only `lifetime`.
- `currency == 'usd'` for amount coupons; percentage coupons are currency-safe
  but v1 still restricts to USD lifetime.
- Available uses > 0 (confirmed + active reservations < max).
- The user has not already redeemed this coupon.
- Discount does not exceed the current regular price. If a sale is active, the
  coupon is rejected (`sale_active`) and the UI shows the sale price; no
  stacking.
- The final amount must be ≥ $0.50 (or the processor minimum); otherwise reject
  with a clear error.

### Checkout integration

- **Web go-pro:** add a coupon input for lifetime; “Apply” calls
  `POST /coupons/validate`; show discount and final price; include
  `coupon_code`, `affiliate_token` in the checkout request.
- **Stripe Checkout:** server creates/uses a Stripe Coupon with
  `duration='once'`, `percent_off` or `amount_off` + currency, and passes
  `discounts: [{ coupon: stripe_coupon_id }]` to the Checkout Session.
  Store `stripe_coupon_id_live/test` on the local coupon; create lazily when
  first used. Pass `metadata: { user_id, coupon_id, affiliate_id }`.
- **PayPal:** server validates/reserves the coupon, computes the discounted
  USD amount, and creates the PayPal order with that amount. Remove the
  client-supplied amount/`PAYPAL_LIFETIME_AMOUNTS` trust path; validate against
  the server-computed price. Pass coupon/affiliate ids in `custom_id` or
  metadata.
- **Apple IAP / Play / CNY Payment Links:** no coupon field and no coupon
  discount. Since coupons are lifetime-only and web-only, both apps state the
  limit **at the spot where the coupon box would otherwise appear** instead of
  offering an input that would fail:
  - Web, monthly/annual selected: `msg.coupon_lifetime_only` — "Coupon codes
    cannot be used for this plan." (the lifetime plan keeps the input).
  - Mobile (all plans, since the app only sells lifetime via store billing):
    `msg.coupon_mobile_unavailable` — "Coupon codes cannot be applied for
    purchases through the mobile app."
- **Sale interaction:** no stacking. If a lifetime sale is active, coupons are
  disabled for that purchase; show the sale price. Document in admin UI.
- **Affiliate interaction:** a purchase may have both an affiliate and a
  coupon; commission is on the discounted net amount.

### Coupon API surface

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/coupons/validate` | user JWT | Preview code, discount, final amount, expiry, remaining |
| POST | `/coupons/reserve` | user JWT | Reserved internally by checkout; not public |
| POST | `/create-stripe-checkout-session` | user JWT | Accepts `coupon_code`, `affiliate_token` |
| POST | `/create-paypal-order` | user JWT (flag-dependent today) | Accepts `coupon_code`, `affiliate_token` |

`/coupons/validate` must be rate-limited (e.g. 10 attempts/minute/user/IP) to
prevent code brute-forcing.

## Auth, Roles, and Security

### Roles

- `is_admin` remains the GoTrue `app_metadata.is_admin` claim and the existing
  `require_admin()` guard.
- Affiliate status is **not** an `app_metadata` claim. It is the
  `affiliates.active` row; this avoids stale JWTs and lets deactivation take
  effect immediately on the server.
- Add `require_affiliate()` in Flask: verify the JWT, look up
  `affiliates.user_id = sub and active`, return 401/403 otherwise.
- Add `isAffiliate`/`affiliate` to the `/auth/login` client payload for
  NextAuth routing. The server still re-checks the table on every affiliate
  request.
- NextAuth admin app:
  - authorize accepts admin or active affiliate; rejects neither.
  - session/JWT carries `isAdmin`, `isAffiliate`.
  - `proxy.ts` route guards: admin paths require admin; `/affiliate/*`
    requires affiliate; login redirects based on role.
  - Demotion/deactivation leaves a stale UI until re-login but APIs fail
    immediately.
- If an account is both admin and affiliate: **admin shell by default**, with
  an explicit “View affiliate dashboard” link.

### Server-side guards

- All `/affiliate/*` endpoints derive the affiliate from the JWT; **never**
  trust an `affiliate_id` request parameter.
- `/affiliate/transactions` query includes
  `where affiliate_commissions.affiliate_id = :caller`.
- `/affiliate/statements` filters by caller.
- Admin endpoints for an affiliate accept the target id, but only admins.
- Tests must attempt IDOR: affiliate A requests B’s statement/transactions with
  forged ids/query params and gets 403/404, not data.
- Coupon validation/redemption is server-side; the client cannot dictate the
  discount amount.
- Payment amounts are always processor/server-derived, never client-supplied.
- Cookie token is HMAC-signed and timestamp-checked.
- PayPal email is validated and only self-editable.
- Audit log every admin affiliate/commission/statement mutation.

### Privacy

- Affiliate transaction rows must not expose student names/emails/payment ids.
- Admin affiliate list/detail shows aggregate sales and statements, not buyer
  PII. Full purchaser data stays in the admin-only `/admin/transactions`
  screen.
- Use the explicit-opt-in `lp_aff` model, disclose it in the privacy/cookie
  policy, and accept that declined users are not attributed.

## Apps and Files Impacted

### Supabase

- New tables: `affiliates`, `user_affiliate_attributions`, `payment_events`,
  `affiliate_commissions`, `affiliate_statements`, `coupons`,
  `coupon_redemptions`; `DEFAULT_COMMISSION_BPS = 1500` is a constant.
- Alter `user_subscriptions` (`affiliate_id`, `affiliate_attributed_at`).
- Indexes/uniques listed above; RLS is not used by Flask (service role), but
  policies should at least deny anon access.

### Flask (`zerotohero-python-server`)

- New modules: `routes/affiliates.py` (admin), `routes/affiliate_portal.py`
  (self-service), `routes/coupons.py`, `utils_affiliate.py`.
- `routes/auth.py` / `utils_auth.py`: enrich login user with affiliate status;
  `require_affiliate`.
- `routes/payments.py` / `app_stripe_checkout.py`: coupon/affiliate params,
  ledger writes, refund webhook, Stripe coupon creation.
- `app_paypal_checkout.py`: server-computed coupon amount, ledger writes,
  affiliate metadata.
- `utils_subscription.py`: set affiliate columns on grant/renewal; avoid
  circular imports with ledger helpers.
- `utils_payment_events.py` or `utils_affiliate.py`: idempotent event creation,
  commission math, statement generation.
- `scripts/generate_affiliate_statements.py` (cron/admin).
- Tests: access control/IDOR, attribution, coupons, commissions, statements,
  refunds, idempotency.

### `apps/admin`

- `auth.ts` / `proxy.ts`: allow affiliates, role-based routing.
- `components/layout/affiliate-shell.tsx`, affiliate nav.
- `app/affiliate/*` screens.
- `app/affiliates/page.tsx` admin list/statements (no settings tab).
- `app/coupons/page.tsx` admin coupon list/create/edit.
- `app/users/[id]/page.tsx`: affiliate card.
- `types/affiliate.ts`, `types/coupon.ts`, API clients.
- i18n keys via `translations.csv` + all 18 locales.
- Tests/typecheck/build checks.

### `apps/web`

- Add the cookie-consent banner/`lp_consent` cookie, a client `AffiliateCapture`
  component, and `/api/affiliate/consent` which sets the signed `lp_aff` only
  after acceptance.
- `src/app/register/page.tsx`: forward `affiliate_token` on signup.
- `src/app/[l1]/[l2]/go-pro/page.tsx`: coupon input, affiliate token,
  discounted amount preview, processor availability.
- `src/app/login` / session bootstrap: persist attribution for logged-in users.
- `src/lib/prices.ts`: coupon-aware final price helper (or server-only).
- Add/update the cookie notice/privacy-policy disclosure for `lp_aff`.
- Tests: cookie set/overwrite/expiry, signup attribution, checkout body.

### `apps/mobile`

- v1: **no coupon/affiliate support for IAP**; hide/disable UI and explain web
  purchase. If affiliate deep links are desired later, add deferred deep link /
  referral code capture. No changes strictly required for the first release.
- If web checkout remains available inside mobile, it can carry the token; but
  store policy forbids external purchase links for digital goods, so do not add
  one.

### Classic (`zerotohero-nuxt`)

- Out of scope until the reference-only rule is lifted. If approved later:
  same cookie/params, checkout forwards token/coupon, and the Classic
  subscription flow writes the same ledger/commission rows. Treat as a separate
  repo commit.

### Privacy docs

- Update `packages/docs/content/privacy-policy.md` with the `lp_aff` cookie
  purpose, 60-day retention, and first-party status.

### Shared packages

- Add shared types for affiliate/coupon previews only if web/mobile need them.
- Keep money/commission math server-side; do not duplicate commission rules in
  clients.

## Phased Implementation Plan

### Phase 0 — Ledger and schema prerequisite

- Add tables/migrations and `user_subscriptions` columns.
- Write `payment_events` **at purchase completion** for Stripe checkout,
  Stripe renewals, and PayPal captures; add Stripe refund/dispute webhooks.
- Backfill: **no historical payment events and no invented amounts**. The
  ledger cutoff is the first successful payment after deployment; existing
  rows remain estimates.
- Update SPEC-101 Transactions and Analytics → Revenue to prefer ledger amounts
  where present, and expose exact revenue/refund/coupon/affiliate reporting.
- Tests: idempotency, amounts, tax/discount handling, refund events, currency,
  and no double event on the first subscription invoice.

### Phase 1 — Admin affiliate and coupon management

- Affiliate profile creation/edit/deactivate from user detail.
- Affiliates list/summary/settings.
- Coupon CRUD/archive/list.
- Auth `isAffiliate` login payload; no portal yet.
- Tests: admin-only, commission validation, coupon constraints.

### Phase 2 — Attribution and checkout

- `lp_aff` cookie/middleware, signup/login persistence.
- Checkout bodies accept `affiliate_token`/`coupon_code`.
- Stripe coupon creation + discounts; PayPal server-computed amount.
- Coupon reservation/confirmation/release; rate limiting.
- Ledger writes set affiliate/coupon; commission rows.
- Tests: last touch, expiry, self-referral, no stacking, race for last
  redemption, amount match.

### Phase 3 — Affiliate portal

- Two-surface auth/routing; AffiliateShell.
- Welcome → payouts → dashboard; links; FAQ; transactions (server-filtered);
  statements; payout email.
- Tests: route guards, IDOR, onboarding state, PII absence.

### Phase 4 — Statements and payouts

- Statement generation, admin queue, mark-paid, PayPal email snapshot,
  negative adjustments.
- Tests: period math, pending/paid, refund after payout, one statement per
  affiliate/month, audit.

### Phase 5 — Deferred

- Classic integration (requires approval).
- Mobile deferred deep links/referral capture.
- CNY/IAP commissions (requires FX/processor ledger decisions).
- Affiliate application forms, product restrictions, promotional materials,
  affiliate invitation emails, automated PayPal Payouts, tax forms.

## Migration and Rollout

- Additive migrations only; no existing rows are changed except adding nullable
  columns to `user_subscriptions`.
- No historical affiliate attribution or commissions. Existing subscriptions
  remain Pro; no one is retroactively owed money.
- Feature flags:
  - `AFFILIATES_ENABLED` (Flask) — reject affiliate endpoints cleanly when off.
  - `COUPONS_ENABLED` — hide coupon UI and reject redemptions when off.
  - Admin app can gate nav/route visibility, but server must enforce.
- Deploy order: schema → Flask ledger → Flask affiliate/coupon admin →
  web attribution/checkout → affiliate portal → statements.
- Rollback: disable flags; new tables remain (no destructive rollback). If a
  live coupon has issued discounts, do not delete it; archive it.
- Monitoring: log attribution resolution (affiliate id, source, window),
  coupon reservation/confirmation/release, commission creation/reversal, and
  statement generation. Never log PayPal emails or full payment ids at info
  level.

## Testing / Acceptance Criteria

### Unit

- HMAC token sign/verify, expiry, malformed tokens, last-touch overwrite.
- Attribution precedence: token > stored > none; expired token ignored.
- Self-referral rejected; inactive affiliate rejected.
- Commission rounding, rate changes, tax/coupon base, refund reversal.
- Coupon: percent/amount, max uses, expiry boundary, one per user, archive,
  amount > price, sale-active rejection, reservation expiry.
- Statement: month boundaries, pending/paid transitions, negative adjustment,
  idempotent generation.
- Auth: `require_affiliate` accepts active, rejects inactive/non-affiliate;
  admin endpoints still reject affiliates.

### Integration / security

- Affiliate A cannot fetch B’s transactions/statements by changing ids or query
  params; response is 403/404 and no rows.
- A non-admin cannot call `/admin/affiliates/*` or `/admin/coupons/*`.
- An affiliate cannot call admin endpoints; an admin without affiliate status
  cannot call `/affiliate/*` unless also an affiliate.
- Webhook replay does not duplicate payment events/commissions.
- Concurrent use of the last coupon redemption yields one confirmed and one
  rejected reservation.
- Stripe test checkout with coupon/affiliate produces the expected event and
  commission; PayPal sandbox lifetime does the same.
- Refund before/after payout produces the documented adjustment.
- Payout mark-paid requires PayPal email and records reference.

### Manual QA

- Admin makes an existing user an affiliate, changes commission, deactivates
  and reactivates.
- Affiliate logs into `apps/admin`, sees onboarding, saves PayPal email, lands
  on dashboard.
- Link generator produces links; clicking sets cookie; signup and purchase
  attribute; last-touch overwrite works.
- Affiliate transactions show only their own commissions, no PII.
- Statements show pending/paid and are payable in PayPal.
- Coupon create/apply/redeem/expire/exhaust/archive; no stacking with sale.
- Mobile hides coupons/IAP attribution and explains web purchase.

## Risks and Limitations

- **Admin app boundary**: allowing affiliates into the admin app increases
  attack surface; server-side route guards are mandatory. Separate app remains
  the safer alternative.
- **Attribution is best-effort**: cookies, ad blockers, cross-device, consent,
  and client clocks can lose or spoof attribution. Document; do not promise
  perfect attribution.
- **No historical commissions**: existing subscriptions cannot be attributed
  retroactively.
- **Ledger accuracy**: Apple/Google amounts and CNY are not normalized in v1;
  commissions are USD web-only. Refund coverage for PayPal/IAP is manual or
  absent.
- **Statement timing**: one-month delay and manual PayPal payout; no automated
  tax handling. The admin bears payout/tax compliance.
- **Coupon scope**: lifetime-only means no subscription discounts. If product
  wants subscription coupons later, add `applies_to`/`duration` handling and
  first-payment vs all-payments rules.
- **Classic**: no attribution/discount on Classic until the reference-only rule
  is lifted.
- **Teachable behavior drift**: the docs disagree on first/last touch; this spec
  fixes last touch for our product.

## Implementation Status (2026-10-17)

Shipped in this pass:

- Supabase migration `202610170001_affiliates_coupons.sql` with the affiliate,
  attribution, coupon, payment-event, commission, statement, and redemption
  tables; `user_subscriptions.affiliate_id`/`affiliate_attributed_at`.
- Flask admin APIs: affiliate list/detail/promote/update, CSV export,
  statements generate/list/detail/mark-paid, commission reversal; coupon
  list/create/update/redemptions.
- Flask affiliate APIs: dashboard, payout email/onboarding, transactions,
  statements, statement detail, signed-token attribution, consent withdrawal.
- Auth/session now exposes `isAffiliate` and the affiliate profile; login
  accepts admins and active affiliates.
- `apps/admin` two-surface routing, affiliate shell/pages (dashboard, welcome,
  links, payouts, transactions, statements, FAQ), user-detail affiliate card,
  admin affiliates/statements page, and admin coupons page.
- Web consent banner and first-party `lp_consent`; signed `lp_aff` is set only
  after affirmative affiliate consent (via `/api/affiliate/consent`), and the
  checkout forwards the token. Coupon validation and application on the
  lifetime Stripe checkout.
- Stripe lifetime checkout metadata + ledger/commission write; subscription
  affiliate attached for `invoice.paid` renewals.
- Stripe refund/dispute webhook (`/webhook-stripe-refund`): maps
  `charge.refunded`, `charge.refund.updated`, and `charge.dispute.created` back
  to the original payment via stored charge/payment_intent ids, writes a
  negative commission proportional to the refund, and is idempotent per
  refund/dispute id.
- Next.js PayPal Orders v2 checkout (`PayPalButton`), using
  `NEXT_PUBLIC_PAYPAL_CLIENT_ID`; create-order passes coupon/affiliate data and
  the existing Flask success handler captures and grants.
- Tests: `test_affiliates_coupons.py` (token HMAC/expiry/tampering, commission
  math, coupon math, route guards); `scripts/test_stripe_recurring.py` uses a
  Stripe sandbox test clock to create two paid monthly invoices, verifies two
  commissions, and verifies duplicate-delivery idempotency.

Known gaps / deliberately deferred:

- Affiliate invitation emails (decided out of v1).
- Classic/Nuxt integration (decided out of scope).
- Automated PayPal Payouts and tax forms.
- Stripe refunds are wired, but there is no automatic re-credit if a dispute is
  later won; that remains a manual admin adjustment.
- Next.js PayPal checkout requires `NEXT_PUBLIC_PAYPAL_CLIENT_ID` (and a
  matching `PAYPAL_MODE`/backend credentials). It is hidden when the client id
  is unset; there is no hardcoded fallback.
- No persistent footer "Cookie preferences" link yet; the banner stores the
  choice, and clearing `lp_consent`/`lp_aff` re-prompts/withdraws.
- Admin/affiliate new UI keys were added with English fallback in the shared CSV;
  admin is English-only by design, and web falls back to English for these keys
  until translated.

## Open Questions

1. **Legal review (recommended)**: have privacy counsel review the opt-in banner
   text, cookie policy, and consent record before broad EU/UK promotion. The
   opt-in design is the conservative default, so this is not a blocker for
   implementation.

### Admin reporting boundary

SPEC-101 reads the existing payment ledger including partial reversals, retaining the original payment link. Replayed webhook deliveries use the existing processor/event/kind uniqueness rule. Reporting performs no payment, commission, entitlement or webhook writes. Missing provider events require independent reconciliation.

Stripe refund capture uses dedicated signed `refund.created` and `refund.updated` events, recording only successful refunds with their provider creation time. Legacy event handlers remain compatible. The ledger deduplicates by processor refund ID.
