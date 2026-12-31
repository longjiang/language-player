# SPEC-100: Admin Console — Analytics (New Signups & Revenue)

> **2026-12-24/25 reporting and reconciliation update:** [SPEC-152 — Historical transaction ledger reconciliation and USD reporting](152-transaction-ledger-backfill-and-fx.md) is authoritative for the current ledger backfills, converted currency reporting, refund capture, verified baseline and proposed historical Stripe migration.

> **Current revenue definition** — [Ledger revenue](#ledger-revenue-supersedes-estimated-revenue-above) replaces the historical estimates below.

> **Amendment 2026-10-17:** the screen is now named **Analytics** and toggles
> between **New Signups** and **Revenue**. The original single-metric behavior
> is described below; see [Amendment 2026-10-17](#amendment-2026-10-17--analytics-metric-toggle).

> **Amendment 2026-10-22:** **Analytics is the console's home.** `/` now
> redirects to `/analytics` (was `/users`), and the Insights nav group
> (Analytics, Transactions) is the first group in the sidebar. The proxy's
> post-login and wrong-surface redirects land on `/analytics` for admins.

> **Amendment 2026-11-26:** Revenue amounts are no longer all estimates. The
> metric calls `query_transactions()`, which now prices each row from its latest
> `payment_events` payment (see
> [SPEC-101 § Charged amount (ledger)](101-admin-transactions.md#charged-amount-ledger)).
> Rows with no USD ledger payment keep the price-list estimate, so the note copy
> distinguishes the two.

## Metadata

- **Spec ID**: SPEC-100
- **Feature**: Daily analytics chart in the admin console, with last 7 days /
  this month / this year / last 30 days / all time ranges, toggling between
  new signups and estimated revenue
- **Status**: complete (2026-10-17)
- **Created**: 2026-10-17
- **Updated**: 2026-10-22 — `/` and post-login land on `/analytics`; Insights
  is the first nav group
- **Implemented**: 2026-10-17.
  `zerotohero-python-server` — `e1ba33f` (signup endpoint + tests),
  `207c1df` (generic metric endpoint + revenue series).
  `apps/admin` — `dac11a34` (i18n), `d54c56d5` (screen + chart),
  `19a95c52` (chart narrow-screen fix), `bc13da8e` (metric-toggle i18n),
  `13c737d8` (screen + chart toggle).
- **ROADMAP Phase**: Phase 10: Admin Console
- **See also**:
  - [ADR-0032 — Admin Console as a Separate Next.js App](../adr/0032-admin-console-app.md)
  - [SPEC-060 — Admin Console: User Management](060-admin-console-user-management.md) — app, auth, token mirror, CORS, i18n conventions
  - [SPEC-099 — Admin Content Management](099-admin-content-management.md) — the Users / Content nav shell this extends
  - [SPEC-101 — Admin Transactions](101-admin-transactions.md) — the inclusion rules and price heuristic the Revenue metric reuses
  - [SPEC-039 — Full Database Migration](039-full-database-migration-supabase.md) § 5.1 / 5.7 — the Directus → Supabase auth import and cutover
  - [ARCH-003 — Python Backend Architecture](../arch/003-python-backend-architecture.md) — blueprint/route map

## Overview

The admin console could find and inspect individual users, but it had no
aggregate view of **how many accounts are being created**. This spec adds an
`/analytics` screen with a Teachable-style range picker and an area chart of
new signups per day.

The metric is deliberately scoped to the Supabase auth era. The 2026-08-04
Directus import copied 75,177 legacy accounts into `auth.users` and stamped
`created_at` with the **import time**, not the original signup date. Counting
`auth.users` naively would therefore show a single fake 75k-signup spike on
import day and hide every real trend. Imported accounts are identified by
`public.user_id_map` and excluded, so “all time” means *every genuinely
post-cutover signup*.

## User Stories

- As an admin, I want to see how many new accounts were created each day, so I
  can tell whether growth is up or down without writing SQL.
- As an admin, I want to switch between the last 7 days, this month, this
  year, last 30 days, and all time, so I can zoom out without losing context.
- As an admin, I want the chart to use my local day boundaries, so a signup
  late at night is counted on the day I experienced it.
- As an admin, I want to see the total, daily average, and best day for the
  selected range, so I can summarize the chart in one sentence.
- As an admin, I want to know that legacy imported accounts are excluded, so
  the numbers are not mistaken for a drop in growth.

## Metric Semantics

### Source

`auth.users`, restricted to rows with `deleted_at is null`. Unverified
accounts count: a GoTrue signup creates the row before email confirmation, and
the question this screen answers is “how many people signed up”, not “how many
confirmed their email”.

### Why imported accounts are excluded

`zerotohero-python-server/tmp/supabase-auth-import.py` inserts every legacy
Directus account with:

```python
now = datetime.now(timezone.utc)
# ...
user_rows.append((..., now, now))  # created_at, updated_at
```

It also inserts one `public.user_id_map` row per imported account. Post-cutover
GoTrue signups never get a `user_id_map` row. The endpoint therefore uses:

```sql
from auth.users u
where u.deleted_at is null
  and not exists (
    select 1 from public.user_id_map m where m.auth_user_id = u.id
  )
```

This is the only reliable “post-cutover” marker. A hardcoded cutoff date would
also work today, but would silently break if the import were ever re-run.

### Ranges (inclusive, in the caller's timezone)

| `range` | Window |
|---|---|
| `last_7_days` | today − 6 days → today |
| `this_month` | first day of the current month → today |
| `this_year` | 1 January of the current year → today |
| `last_30_days` | today − 29 days → today |
| `all_time` | first post-cutover signup day → today (today if there are none) |

“Today” is today in the requested IANA timezone, not UTC. Day buckets are
computed with `(created_at at time zone tz)::date`, so an 11:30pm signup in
Vancouver stays on that Vancouver day. The admin app sends
`Intl.DateTimeFormat().resolvedOptions().timeZone`; an unknown zone is rejected
with `400` rather than silently falling back to UTC.

Every day in the window is returned, including zero-signup days, so the chart
has a continuous x-axis. The response also includes `total`,
`averagePerDay` (one decimal), and `bestDay` (null when the total is zero).

## Backend API

`GET /admin/analytics/signups?range=<range>&tz=<IANA>`

| Query | Required | Default | Notes |
|---|---|---|---|
| `range` | no | `last_7_days` | One of the five keys above; anything else is `400`. |
| `tz` | no | `UTC` | IANA name (`America/Vancouver`); invalid is `400`. |

Response:

```json
{
  "range": "last_7_days",
  "timezone": "America/Vancouver",
  "start": "2026-10-11",
  "end": "2026-10-17",
  "days": [
    { "date": "2026-10-11", "count": 3 },
    { "date": "2026-10-12", "count": 0 }
  ],
  "total": 3,
  "averagePerDay": 0.4,
  "bestDay": { "date": "2026-10-11", "count": 3 },
  "excludesImportedUsers": true
}
```

Implementation: `zerotohero-python-server/routes/admin_analytics.py`, a new
`admin_analytics_bp` registered in `routes/__init__.py`. The blueprint uses a
`before_request` hook calling `require_admin()`, mirroring `admin_bp`: every
route added to it is admin-only by construction. CORS preflight (`OPTIONS`) is
exempt. The existing dynamic test in `test_app.py` that enumerates every
`/admin/*` URL therefore covers this route too.

No schema change and no new index are required: `public.user_id_map.auth_user_id`
is unique, so the anti-join can use it, and `auth.users` is only ~75k rows.

## Admin App

- Route `/analytics`, added to the new **Insights** nav group in
  `components/layout/nav-items.ts`. The existing Users and Content groups are
  unchanged.
- `app/analytics/page.tsx` — client page. Waits for `useAuthReady()` (the
  session token mirror), fetches on range change with an `AbortController`,
  and keeps the previous chart dimmed while the next range loads.
- `lib/analytics-api.ts` — typed `fetchSignupAnalytics(range, timezone)`
  through `authenticatedFetch`; `browserTimeZone()` supplies the IANA zone.
- `types/analytics.ts` — response types and the ordered range list.
- `components/analytics/signup-chart.tsx` — hand-rolled SVG area chart. No
  chart dependency was added; colors come from semantic tokens
  (`stroke-primary`, `fill-muted-foreground`, `stroke-border`), and the fill is
  a gradient of `hsl(var(--primary))`. The curve uses monotone cubic
  interpolation so a non-negative series can never dip below zero between
  points.
- Header: range picker. KPI cards: total signups, daily average, best day.
  Chart card: new signups per day with y-axis ticks and up to seven x-axis
  labels; pointer hover shows the exact date and count. Below the card:
  “imported Directus accounts are excluded” and the timezone used.
- States: loading spinner, inline error with Retry, empty range (zero line plus
  “No new signups in this range.”).

Logging uses `log()` / `logerr()` from `lib/logger.ts`, so every line carries
the `[LP Admin]` prefix and respects `NEXT_PUBLIC_LOG_LEVEL`.

## i18n

15 keys were added through `scripts/add-translation-key.mjs` and
`scripts/sync-translations.mjs csv-to-json`, in all 18 locales:

`title.insights`, `title.signup_analytics`, `msg.signup_analytics_hint`,
`label.new_signups`, `range.last_7_days`, `range.this_month`, `range.this_year`,
`range.last_30_days`, `range.all_time`, `label.total_signups`,
`label.daily_average`, `label.best_day`, `msg.no_signups_range`,
`msg.signups_exclude_imported`, `msg.signups_timezone`.

`msg.signups_timezone` uses the `{timezone}` placeholder. No existing range
keys existed, so all five were added.

## Verification

- `python3.10 -m pytest test_admin_analytics.py -q` — 10 passed.
- `python3.10 -m pytest test_app.py -q -k "admin_url or admin_endpoints"` —
  4 passed (the new route returns 401 without a token and 403 for a non-admin).
- `apps/admin`: `tsc --noEmit` clean, `eslint .` clean, and
  `npm run build:check -w apps/admin` compiled `/analytics` successfully.
- Not exercised against production data from this environment (that needs a
  running Flask server and an admin session). The queries were verified against
  fake connections; the shape and exclusion filter are covered by the tests.

## Limitations / Follow-ups

- Daily buckets only. The screenshot’s Daily / Weekly / Monthly toggle is not
  implemented; ranges already provide the zoom-out. If “all time” grows past a
  couple of years, add weekly/monthly aggregation rather than sending 1,000+
  points.
- Unverified signups are included by design. A “confirmed only” series would
  need `email_confirmed_at` and is a separate metric.
- No acquisition-source breakdown. `public.user_acquisition` (SPEC-042) could
  power a stacked chart later.
- No caching. The query is small and the screen is admin-only.
- Accounts with `deleted_at` set are excluded, matching the admin user search.
  Deleting an account therefore removes its historical signup from these
  counts. If signup history must be immutable, count deleted rows and flag them
  separately instead.

---

## Amendment 2026-10-17 — Analytics metric toggle

The screen was renamed **Analytics** (nav item and page title) and gained a
metric picker before the range picker:

- **New Signups** — the original cutover-aware daily signup series.
- **Revenue** — estimated USD revenue per day from the **same rows the
  Transactions screen lists** (SPEC-101).

### API

The generic route is:

```text
GET /admin/analytics?metric=signups|revenue&range=<range>&tz=<IANA>
```

`metric` defaults to `signups`; an unknown metric is `400`. The response uses a
common `{date, value, count}` day shape so the chart does not care which metric
it is rendering:

```json
{
  "metric": "revenue",
  "range": "last_7_days",
  "timezone": "America/Vancouver",
  "start": "2026-10-11",
  "end": "2026-10-17",
  "days": [
    { "date": "2026-10-11", "value": 30.0, "count": 3 }
  ],
  "total": 150.0,
  "averagePerDay": 21.43,
  "bestDay": { "date": "2026-10-13", "value": 50.0, "count": 5 }
}
```

`/admin/analytics/signups` remains as a compatibility alias returning the
original `{date, count}` shape.

### Revenue semantics

Revenue deliberately calls `routes.admin_transactions.query_transactions()`
rather than re-implementing the rules. That guarantees:

- non-trial subscription rows only,
- rows with a `payment_id` or payment processor only (backfilled legacy
  lifetime accounts excluded),
- prices are the exact USD amount from the row's latest `payment_events`
  payment when one exists, otherwise the `data/prices.csv` regular rows
  (SPEC-112 removed the historical `sale_windows.csv` adjustment),
- monthly/annual rows contribute their latest payment, not every renewal.

**Range difference:** signup “all time” starts at the first post-cutover
Supabase account, while revenue “all time” starts at the first included
transaction row (2023-04 in the current data). Revenue also includes legacy
paid subscriptions; the backfilled no-payment accounts remain excluded.

### Chart / UI

`components/analytics/signup-chart.tsx` became `metric-chart.tsx`:

- y-axis and tooltip format as counts for New Signups and USD for Revenue;
- revenue axis uses compact money (`$380`, `$1.5k`), while the tooltip shows
  the exact two-decimal amount;
- both metrics share the same monotone SVG area chart, range picker,
  total/average/best-day cards, and timezone note;
- revenue has its own estimate note and empty state.

Eight i18n keys were added in all 18 locales: `title.analytics`, `label.metric`,
`label.range`, `label.revenue`, `label.total_revenue`, `msg.revenue_hint`,
`msg.revenue_note`, `msg.no_revenue_range`.

### Amendment verification

- `test_admin_analytics.py` — **17 passed** (10 original + 7 metric/revenue
  cases, including local-day grouping and all-time start).
- `test_admin_transactions.py` — **15 passed**.
- `test_app.py -k "admin_url or admin_endpoints"` — **4 passed**; the generic
  route is covered by the dynamic `/admin/*` gate test.
- Read-only production check: last 7 days returned **239 signups** and
  **US$150.00** estimated revenue; all-time revenue started **2023-04-07** with
  a total of **US$183,377.10**.
- `apps/admin`: `tsc --noEmit` clean, `eslint .` clean, and
  `npm run build:check -w apps/admin` compiled `/analytics`.

### Ledger revenue (supersedes estimated revenue above)

The admin home Revenue tab shares SPEC-101 totals by currency. Chart daily USD net on the selected local dates, including negative days. Show other currencies separately without conversion. Preserve signup definitions. Counts refer to events, never unique purchasers.

### Shared reporting window

Analytics and Transactions share a browser-persisted preset, default Last 7 days. Completed calendar years from 2022 onward appear as numeric choices (2025, 2024, 2023, 2022 in 2026), covering Jan 1–Dec 31 for both signups and revenue. New years become available automatically. Both pages share complete custom From/To date windows, including a single day. The Analytics endpoint accepts range=custom with inclusive ISO from/to dates (maximum ten years); incomplete transaction-only date bounds remain local.

### Promotion annotations

Both signup and revenue charts shade the 24 documented lifetime-only promotion windows in ARCH-015 (advertised/configured dates, not assumed deployment logs). The 2026 Black Friday overlay uses the confirmed redemption interval, not the unknown exact featured interval. Bands clip to the selected range; labels read Sale; tapping reveals campaign name, dates, product, discount, native offered prices and evidence caveats. View period sets the shared custom From/To window for both Analytics and Transactions. Annotations do not change any financial or signup calculations. The read-only chart calendar in historical-promotions.ts mirrors ARCH-015 and must be updated when its source changes.

2026-12-25 production verification: custom-date Flask commit `941e0b3` deployed; HTTP 200, unauthenticated reporting HTTP 401. A real read-only single-day Vancouver custom query for 2026-09-14 returned net USD −$422 (four events) and 41 post-cutover signups. Admin frontend commit `65efc3dbe` published as exact verified Netlify admin deploy `6b2e1066954e1ccb82971f8e`. Draft and live login passed HTTP 200, protected Transactions and Analytics HTTP 302, credentials-only provider, and the production static chart asset contains the campaign data and View period action. Nine admin tests, typecheck, 41 backend tests passed. No payment or subscription data changes; public web and mobile untouched.

## V3 activation and retention · December 30, 2026

Admin Analytics gets a separate rolling table for the current UTC signup week
and 12 prior weeks. Its range is independent of the daily revenue/signup chart.
Week starts Monday. Begin Dec 29 UTC, the first full day after general
collection (SPEC-157 §13). Label the shortened first cohort by its actual start.
Include undeleted auth signups without a legacy mapping, including accounts
with no study. This measures recorded activity across the signup population.
There is no reliable compatibility flag for silent clients. Never infer churn
from missing coverage. Resets, deletions and delayed sync can revise history.

For each account, clip disjoint SPEC-157 study-day segments to elapsed 24-hour
windows from creation. Count at least 60,000 ms total within each window.
Activation is [0,7), week one [7,14), month one [28,35). Show counts and rates
among all signups (later windows include late starters), plus the intersection
with activated accounts divided by activated accounts. Withhold each column
until the entire cohort has that follow-up, conservatively using the next
Monday plus 7, 14 or 35 days. Zero denominators and pending windows display
a dash. A mature zero numerator displays 0%. Current signup counts are partial.

Platform and target language filter study segments in every window, never
signups. Acquisition filters signups by recorded survey category, including
unknown. Offer only observed categories. No content, user identifiers, free
text, new telemetry or GA joins. ADR-0032 and SPEC-161 remain unchanged.
GET /admin/analytics/retention accepts optional platform, language, acquisition.
Return aggregate JSON only through the existing verified-admin Flask blueprint
and a restricted, admin-checked SQL function. Deploy migration before Flask,
then admin. No change to owner RLS. Failure must show retry, never false zeros.

Check activation and week one weekly, month one monthly. Establish six to
eight weeks of baseline before setting targets. Compare mature weeks around
releases with identical filters and coverage. Verify exact thresholds, midnight
and window crossings, no-study accounts, import exclusion, partial follow-up,
filter denominators, permission denial and empty/error states.

### Implementation and rollout

Local implementation only. Apply `supabase/migrations/202612310001_admin_retention.sql`
with the migration owner, then integrate Flask change `80b455a` on the current
backend branch and release Admin. Verify anonymous and ordinary accounts
are denied, then compare the first admin row with an independent aggregate.
The function requires the existing verified JWT admin check and reads only
the study-day projection. Test in isolation with the commands at the top of
`supabase/tests/admin_retention.mjs`. Never run the fixture SQL against live data.

For the Dec 29–Jan 3 cohort the three columns mature Jan 11, Jan 18 and
Feb 8, 2027 UTC. The first full signup week starts Jan 4 and matures one
week later for each measure. Review changes in coverage before comparing
to the historical watch/save proxy, which uses a different event definition.
