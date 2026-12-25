# Payment Methods — Supported Plans & Renewal Strategy

## Metadata
- **Arch ID**: ARCH-015
- **Feature**: Payment methods, supported subscription plans, and auto-renewal behavior
- **Type**: reference
- **Status**: accepted
- **Created**: 2026-07-13
- **Last Updated**: 2026-12-24
- **ROADMAP Phase**: Cross-cutting (payment infrastructure)
- **Scope**: Nuxt Classic (legacy), GO (legacy), Python Backend (active), Next.js Web (active), React Native Mobile (active)
- **Supersedes**: ADR-0005
- **See also**:
  - `docs/arch/015-payment-methods-plan-support.md` — this document (absorbed ADR-0005)
  - `zerotohero-nuxt/components/Pricing.vue` — Plan selection UI with sale logic
  - `zerotohero-nuxt/components/PaymentMethods.vue` — Routes to correct payment component per plan
  - `zerotohero-nuxt/components/PurchaseStripe.vue` — Stripe Checkout + WeChat/Alipay via Payment Links
  - `zerotohero-nuxt/components/PurchasePayPal.vue` — PayPal button (lifetime-only gate)
  - `zerotohero-nuxt/components/PurchaseiOS.vue` — iOS IAP (non-consumable, lifetime-only)
  - `zerotohero-nuxt/plugins/ios-in-app-purchase.js` — Capacitor IAP plugin wrapper
  - `zerotohero-nuxt/plugins/stripe.js` — Stripe Checkout plugin
  - `zerotohero-nuxt/store/subscriptions.js` — Vuex subscription store
  - `apps/mobile-go-legacy/contexts/SubscriptionContext.tsx` — GO app subscription status
  - `apps/mobile-go-legacy/app/go-pro.tsx` — GO Go Pro screen
  - `apps/mobile-go-legacy/components/IOSPaymentMethods.tsx` — Stubbed (removed for SDK 57)
  - `apps/mobile/app/(tabs)/(me)/go-pro.tsx` — Mobile Go Pro screen
  - `zerotohero-python-server/app_stripe_checkout.py` — Stripe checkout, webhooks, auto-renewal
  - `zerotohero-python-server/app_paypal_checkout.py` — PayPal verification (lifetime hardcoded)
  - `zerotohero-python-server/app_in_app_purchase.py` — iOS receipt validation (lifetime hardcoded)
  - `zerotohero-python-server/utils_subscription.py` — CRUD for Supabase `public.user_subscriptions` (Directus-era names kept)
  - `zerotohero-python-server/data/prices.csv` — Price definitions (USD + CNY)

---

## Canonical pricing, platforms and renewal rules (2026-12-24)

ARCH-015 is the canonical human-readable pricing and renewal reference. The versioned backend `data/prices.csv` is the machine-readable Stripe price-ID catalog; App Store Connect and Google Play Console determine actual localized store prices. SPEC-014 describes implementation; SPEC-112 covers coupons; SPEC-152 describes historical transaction reconciliation. Do not maintain independent pricing histories in those documents.

| Processor / payment method | Monthly | Annual | Lifetime | Automatic renewal | Purchase platform |
|---|---|---|---|---|---|
| Stripe card (USD) | $10 | $90 | $169 | Monthly and annual only | Web / legacy Classic web checkout |
| WeChat Pay via Stripe (CNY) | ¥73 | ¥653 | ¥1,227 | No, repurchase on expiry | Web / legacy Classic web checkout |
| Alipay via Stripe (CNY) | ¥73 | ¥653 | ¥1,227 | No, repurchase on expiry | Web / legacy Classic web checkout |
| PayPal (USD) | — | — | $169 | No | Web direct Orders v2; legacy Classic |
| Apple App Store IAP | — | — | US base $169; localized storefront price | No | LP2 `ca.zerotohero.app` / `pro`; LP3 `ca.zerotohero.go` / `pro_go` |
| Google Play Billing | — | — | US base $169; localized storefront price | No | LP3 Android `ca.zerotohero.go` / `pro_go` (one-time option `lifetime-pro`) |

The active native LP3 app offers only store-native Lifetime Pro; previously purchased website entitlements sync on login. Web uses Stripe card and CNY payment links plus direct PayPal (`apps/web/src/components/checkout/paypal-button.tsx`). Legacy Classic/GO descriptions elsewhere in this document are historical, not current native purchase instructions. The Apple and Google products are one-time purchases; a recurring monthly/annual record does not imply automatic billing if originally purchased through a CNY payment link. [SPEC-068](../specs/068-google-play-billing-implementation.md) documents Google Play implementation. No Google Play billing product is documented for LP2.

### Versioned historical Stripe pricing catalog

All ten catalog price IDs were retrieved read-only from Stripe on 2026-12-24; amount, currency and interval matched `data/prices.csv`. Dates below are actual creation dates of provider price objects, **not** proof of customer-facing launch or end dates. Preserve old IDs and status classifications in the CSV even after they stop being offered; provider `active` does not mean a price is offered for new checkout.

| Price created (UTC) | Catalog status | Method / currency | Monthly | Annual | Lifetime |
|---|---|---|---:|---:|---:|
| 2023-04-08 | Legacy / grandfathered | Stripe card USD, recurring | $6 | $59 | — |
| 2024-06-16 | Current standard | Stripe card USD | $10 | $90 | $169 |
| 2024-06-16 | Current standard | Stripe WeChat/Alipay CNY, one-time | ¥73 | ¥653 | ¥1,227 |
| 2024-11-20 | Archived sale price IDs | USD / CNY lifetime, one-time | — | — | $84.50 / ¥608 |

Pre-subscription era: verified captured Stripe sales exist since June 2022; surviving subscription rows begin April 2023. Historical Pro/free toggles and older payments do not establish a standardized list price. Use provider evidence; do not infer a plan from an amount alone. Since 2026-11-25, public sales use featured coupons under SPEC-112/ADR-0054 rather than archived sale-price rows. USD lifetime web Stripe/PayPal coupons may reduce the actual amount (e.g. 50% $84.50); CNY payment links and native IAP/Play Billing do not redeem web coupons. Localized prices and historic store discounts come from the store's price/transaction records, not USD list prices. Keep coupon dates/rules and actual checkout receipts separate from list prices.

When pricing changes, append dated provider IDs/rates and status transitions to the versioned catalog, record actual launch/retirement dates when known, document applicable channels, currency, billing cadence and discount policy here, and link the change in release/spec history. Never overwrite historical prices or backfill customer payments from catalog values. SPEC-152 reconciles actual captured amount, currency and occurrence date; the catalog is supporting classification evidence only.

### Historical regular prices by effective era (reconstructed 2026-12-24)

The owner confirms that **all historical public promotional events discounted Lifetime Pro only**; monthly and annual plans were never promotionally discounted. PayPal has always been a USD lifetime-only payment method. Stripe legacy recurring customers may keep their original rates after a list-price change. Native prices, taxes and any independently administered store repricing are storefront-specific. These are historical offered base prices, not a guarantee that every payment exactly equals a list price.

| Effective era | Monthly USD / CNY | Annual USD / CNY | Lifetime USD / CNY | Source |
|---|---:|---:|---:|---|
| Jun 2022–2023-04-09 (pre-subscriptions) | — | — | $89 / ¥598 | Classic `66e42e93`, `fc2a2fb7` legacy comments; Stripe regular objects created Jun 15 2022. First captured payments Jun 12; pricing before first known object is not established. |
| 2023-04-10–2024-05-22 | $6 / ¥39 | $59 / ¥399 | $119 / ¥799 | Classic `fc2a2fb7` (new prices), `3b7f5b7d`; Stripe live lifetime objects created Apr 8 2023. |
| 2024-05-23–2024-06-15 | $6 / ¥39 | $59 / ¥399 | $129 / ¥908 | Classic `2bed3597`, backend `75658b8`, `d886f13`, verified live objects created May 23. |
| 2024-06-16 onward | $10 / ¥73 | $90 / ¥653 | $169 / ¥1,227 | Backend `ad83468`, present catalog; verify actual provider price ID, grandfathered renewals remain $6/$59. |

### Historical Lifetime Pro promotion calendar

Sources: Git history of [Classic Nuxt](https://github.com/longjiang/zerotohero-nuxt) (`pages/go-pro.vue`, `components/Pricing.vue`, `PurchaseStripe.vue`, `PurchasePayPal.vue`, `lib/utils/variables.js`), backend `data/prices.csv` history, archived live Stripe price objects verified read-only, and LP3 [ADR-0048](../adr/0048-client-side-sale-window-gating.md)/[SPEC-112](../specs/112-coupon-driven-sales.md) and production featured-coupon records. All cited Classic campaign commits are ancestors of `origin/master`. Earlier 2021, Jan–Feb 2022 and Apr 2022 banners promote **Chinese Zero to Hero courses**, not Language Player Pro, and are excluded. First explicit LP campaign found is Aug 2022. A commit date or configured client-local date is evidence of intended availability, not a deployment log; comments with stale dates or discount values are superseded by executable `new Date(...)`/`SALE_DISCOUNT` values. Before May 2024, `SALE` was manually toggled. From May 2024 dates were client-local inclusive windows, with midnight/end-of-day bug corrected in `b4202ee1`. Observed counts below are positive captured payments matching the specified sale price on UTC calendar dates in the indicated window (existing provider snapshots; refunds not subtracted); they corroborate the offer, but are **not** exact campaign attribution or complete campaign sales. PayPal counts only previously attributable captures. Client timezone and deployment/old links can produce purchases outside the configured period.

| Promotion / name | Advertised or configured dates | Discount | USD lifetime / CNY | Stripe / PayPal observed matching captures | Evidence and caveats |
|---|---|---:|---|---:|---|
| Fall 2022 | Aug 24–28 (off Aug 29) | 50% | $44.50 / ¥299 | 39 / 27 | Classic `66e42e93`, `58d475ad`; Stripe USD price object created Aug 25; CNY observed. |
| Black Friday 2022 | Nov 24–29 (off Dec 3) | 30% | PayPal US$62.30; **Stripe C$62.30** / ¥418 | 23 / 29 (through Dec 2) | Classic `f4a25ef0`, `9afb7ce0`; live Stripe price `price_1M7c8BG5EbMGvOafC1NmkFYf` is CAD, not USD; 22 CAD + 1 CNY captures. |
| Valentine's Day 2023 | Feb 11–14 (off Feb 14) | 50% | $44.50 / ¥299 | 17 / 18 | Classic `244cd479`, `e1779aff`; actual time of switch not known. |
| Summer 2023 | Jun 27–Jul 5 (off Jul 6) | 30% | $83 / ¥559 | 26 / 16 | `3b7f5b7d`, `f982ce16` month correction, `8f820523`; live Stripe objects created Jun 28. |
| Back to School 2023 | Aug 28–Sep 3 (off Sep 4; beta re-enabled Sep 4, off Sep 7) | 30% | $83 / ¥559 | 15 / 16 | `0e351a14`, `14a0d054`, `fd66e4a5`, `2d4b6e10`; additional four USD $83 captures Sep 4–7; separate extension evidence, not another public campaign. |
| Black Friday 2023 | Nov 22–28 (off Nov 29) | 30% | $83 / ¥559 | 43 / 33 | `cec310b6`, `e1ba5af8`. |
| Year End 2023 | Dec 23–Jan 1 2024 (off Jan 5) | 30% | $83 / ¥559 | 20 / 13 (through Jan 4) | `02a7da75`, `2d57979b`; USD sale captures continued after advertised Jan 1. |
| Summer 2024 | May 14–21 (off May 22) | 30% | $83 / ¥559 | 30 / 18 | `94f15d6f`, `6e69453e`; legacy $119 base. |
| Dragon Boat 2024 | Jun 10–12 | 20% | $103 / ¥726 | 7 / 1 | `2bed3597`, backend `75658b8`/`d886f13`; $129 base. |
| Vacation 2024 | Jul 15–21 | 25% | $127 / ¥920 | 5 / 3 | `d089af28`, backend `ad83468`; $169 base. |
| Back to School 2024 | Aug 24–31 | 45% | $93 / ¥675 | 33 / 12 | `997df57f` + `7bcde63f` actual start override, `b4202ee1`, backend `e15b4d4`. |
| Mid-Autumn 2024 | Sep 17–20 | 35% | $110 / ¥798 | 5 / 7 | `e9eddd21` committed Sep 18, backend `328a3c2`; provider prices created Sep 13. |
| Chongyang 2024 | Oct 11–14 | 35% | $110 / ¥798 | 12 / 0 | `e7f54ecd`, same backend price rows. |
| Black Friday 2024 | Nov 24–Dec 3 | 50% | $84.50 / ¥608 | 51 / 38 | `5b06c813`, backend `a9d8be2`. |
| New Year 2025 | Jan 1–5 | 50% | $84.50 / ¥608 | 19 / 10 | `d07ee377`; reused Black Friday prices. |
| Chinese New Year 2025 | Jan 25–31 | 50% | $84.50 / ¥608 | 24 / 7 | `16f28203`. |
| Spring 2025 | Apr 15–20 | 50% | $84.50 / ¥608 | 29 / 22 | `6f8664e0`. |
| Back to School 2025 | Aug 25–31 | 50% | $84.50 / ¥608 | 27 / 15 | `df914028` executable Aug 25, stale comment ignored. |
| Mid-Autumn 2025 | Oct 1–7 | 50% | $84.50 / ¥608 | 23 / 14 | `0d62a0c4`. |
| Singles Day 2025 | Nov 11–14 | 50% | $84.50 / ¥608 | 4 / 0 | `0b47d0be`. |
| Black Friday 2025 | Nov 24–Dec 1 | 50% | $84.50 / ¥608 | 36 / 18 | `1fe05c79` initially Nov 26, `0bb5c8bc` moved start to Nov 24. |
| Chinese New Year 2026 | Feb 9–20 | 50% | $84.50 / ¥608 | 36 / 14 | `4bb10b3f`. |
| Mid-Autumn 2026 (LP3) | Sep 21–27, client-local window | 50% | $84.50 / ¥608 | 8 / 0 | LP3 `24bcfc826`, `13ef78ee4`, ADR-0048; commits Sep 22, storefront prices individually managed. |
| Black Friday 2026 (LP3) | Public feature deployed Nov 25; stored coupon expiry Dec 10 10:59 UTC (Pacific/Niue); exact unfeature time not logged | 50% | $84.50 USD, no web CNY coupon | 47 / 0 | SPEC-112, ADR-0054, `e5f57b0ba`; live public coupon created Nov 23 22:25 UTC, updated Dec 2 14:41 UTC, currently unfeatured, 47 confirmed redemptions Nov 25 21:04 UTC–Dec 5 05:01 UTC. Coupon creation/expiry do not establish entire featured interval. |

Historical provider price IDs for old lifetime prices, verified against live Stripe API 2026-12-24 (amounts are actual native units, creation dates not promotion dates): 2022-06-15 `$89` `price_1LArBtG5EbMGvOaflIKUthub`, `¥598` `price_1LAr9NG5EbMGvOafz1UBoihK`; 2022-08-25 `$44.50` `price_1LaUOfG5EbMGvOaf3HQLg8sL`; 2022-11-24 **C$62.30** `price_1M7c8BG5EbMGvOafC1NmkFYf`; 2023-04-08 `$119` `price_1Muh8kG5EbMGvOafeKMCODAG`, `¥799` `price_1MuhBrG5EbMGvOafqwjKPV0I`; 2023-06-28 `$83` `price_1NNm6ZG5EbMGvOafFZS7kEBO`, `¥559` `price_1NNm9cG5EbMGvOafNU70TOrS`; 2024-05-23 `$129` `price_1PJXzFG5EbMGvOafUQQsWQds`, `¥908` `price_1PJY5tG5EbMGvOafcuY2KHsq`, `$103` `price_1PJYNdG5EbMGvOafjNbWU2CV`, `¥726` `price_1PJYOLG5EbMGvOafx7KQD30V`; 2024-06-16 `$127` `price_1PSNC7G5EbMGvOafa8HfWTjn`, `¥920` `price_1PSNCaG5EbMGvOafKeCRYvKI`; 2024-08-22 `$93` `price_1PqaguG5EbMGvOafDaj4D7Ri`, `¥675` `price_1PqahRG5EbMGvOafa9XTVgZ9`; 2024-09-13 `$110` `price_1Pyf54G5EbMGvOaf8tHsww3u`, `¥798` `price_1Pyf7xG5EbMGvOaffhfkhSEl`. Existing current and archived 2024-Nov prices remain in `data/prices.csv`. Keep historical IDs as evidence; do not activate them in checkout. Early CNY sale amounts are observed captured values; their individual historical price IDs were not retrieved.

### Applying the calendar to historical PayPal attribution

The owner confirms PayPal never handled monthly or annual subscriptions. For otherwise unlabeled incoming completed USD sale-like records, compare the exact historical lifetime base or promotional amount on the transaction date (allow separately flagged client timezone boundaries and observed delayed switch-off; never assume a discount outside the evidence window). Exact payer email plus a contemporaneous verified historical subscription/payment date can corroborate a candidate. A price/date match alone is not definitive product attribution because this merchant account contains unrelated income; known non-LP items, transfers, payouts, expenses, invoices/bills without a capture, currency conversions and refund-only rows are excluded. Keep unverified candidates separate from verified/explicitly tagged sales and do not create user entitlements, affiliate commissions, or ledger entries from the heuristic alone. Do not discard exact provider-reference/product-tag evidence merely because the price deviates from the historical list price; investigate taxes, discounts or other valid price exceptions.

Read-only comparison with the eight historical PayPal CSVs and existing 522 high-confidence capture IDs: 117 remaining completed positive credits, of which 102 Mass Pay credits and 6 currency conversions are excluded, and 4 other item-titled checkout payments are outside the unlabeled scope. Five unlabeled USD sale-like General/Mobile Payments remain. One $83 payment on 2023-11-26 matches the 2023 Black Friday window. Two more $83 payments on Dec 1 and Dec 3 are near but after the advertised Nov 28/off Nov 29 end; require additional evidence. The remaining $85 (Mar 2022, before known LP captured-payment history) and $94 (Sep 25 2024) do not match an established contemporaneous LP price. No confirmed additions or writes; the 522 captured payments/16 refunds preview remains unchanged pending specific candidate review. The price calendar is a screening tool, not a new source of financial events.

---

## Why Some Methods Are Lifetime-Only

### PayPal

Current direct web PayPal checkout uses Orders v2; legacy payment IDs remain retrievable via Payments API v1 (`/v1/payments/payment/{pay_id}`), for reconciliation only. The backend (`app_paypal_checkout.py`) hardcodes `type: 'lifetime'` with `expires_on: None`. The frontend (`PurchasePayPal.vue`) only fetches the lifetime USD price.

PayPal supports recurring subscriptions via its newer Subscriptions API, but this was never implemented. The current one-time payment flow was simpler and matched early product needs.

### iOS In-App Purchase

Apple IAP is a **non-consumable** product on both public iOS apps:
Classic uses `IOS_IAP_PRODUCT_ID = "pro"` (`PurchaseiOS.vue`); the new
mobile app uses `pro_go` (`apps/mobile/lib/iap.ts`). Non-consumables are
purchased once and persist forever — they cannot be used for auto-renewable
subscriptions (which require a different product type).

The Nuxt frontend (`PaymentMethods.vue:8`) explicitly gates `PurchaseiOS` behind `v-if="selectedPlan.name === 'lifetime'"` and shows a warning for non-lifetime plans.

The backend (`app_in_app_purchase.py`) validates receipts via Apple's
`verifyReceipt` endpoint against **both** public bundles
(`ca.zerotohero.go` first, then `ca.zerotohero.app`) and hardcodes
`type: 'lifetime'` with `expires_on: None`.

### WeChat Pay & Alipay

Both use **Stripe Payment Links** — one-time payment URLs that redirect to Stripe-hosted pages supporting WeChat/Alipay as payment methods. Payment Links are one-shot by nature:

- They generate a single `checkout.session.completed` event
- There is no mechanism to set up recurring billing through a Payment Link
- Stripe does not support creating subscriptions via Payment Links for WeChat/Alipay
- The user must manually re-purchase when their monthly/annual plan expires

If recurring support is needed in the future, the options are:
- Implement Stripe Checkout Sessions with WeChat/Alipay as payment method types (requires additional Stripe configuration)
- Use a different payment processor that supports WeChat/Alipay recurring billing

---

## Auto-Renewal

Only **Stripe Credit Card** (USD) monthly and annual subscription mode supports automatic renewal:

1. User purchases via Stripe Checkout → `checkout.session.completed` webhook creates subscription
2. Subscription has a `payment_customer_id` (Stripe customer ID)
3. Each billing cycle, Stripe charges the card and fires `invoice.paid` webhook
4. Python backend (`app_stripe_checkout.py`) extends `expires_on` by 32 days (monthly) or 367 days (annual)

The GO app's `SubscriptionContext` exposes `subscriptionWillAutoRenew()` which checks:
```ts
["monthly", "annual"].includes(subscription.type) &&
subscription.payment_customer_id !== ""
```

Renewal UI requires monthly/annual, an attached recurring customer reference, active/unexpired status; canceled plans lose the customer association. Older non-Stripe references may exist but do not prove automatic renewal.

---

## Subscription Record Structure

All methods write a subscription record to the Supabase `public.user_subscriptions` table (the Directus `subscriptions` collection is gone; the helper names were kept):

| Field | Description |
|---|---|
| `user_id` | Supabase auth UUID (legacy Directus numeric ids resolve through `user_id_map`) |
| `type` | `monthly`, `annual`, `lifetime`, or `trial` |
| `expires_on` | Expiry date (or `null` for lifetime) |
| `payment_processor` | `stripe`, `paypal`, `app-store`, or `play-billing` |
| `payment_customer_id` | Stripe recurring customer ID; historical rows may contain other identifiers |
| `payment_id` | Payment ID (PayPal order/legacy payment ID, Stripe session/payment ID, Apple transaction ID, Google purchase token/order reference) |
| `payment_date` | Date of payment |
| `payment_email` | User's payment email |

---

## Frontend Payment Components

### Nuxt Classic

| Component | File | Purpose |
|---|---|---|
| `Pricing` | `zerotohero-nuxt/components/Pricing.vue` | Plan selection UI with sale logic |
| `PaymentMethods` | `zerotohero-nuxt/components/PaymentMethods.vue` | Route to correct payment component per plan |
| `PurchaseStripe` | `zerotohero-nuxt/components/PurchaseStripe.vue` | Stripe Checkout + WeChat/Alipay via Payment Links |
| `PurchasePayPal` | `zerotohero-nuxt/components/PurchasePayPal.vue` | PayPal button (lifetime-only gate) |
| `PurchaseiOS` | `zerotohero-nuxt/components/PurchaseiOS.vue` | iOS IAP (non-consumable, lifetime-only) |
| `SubscriptionStatus` | `zerotohero-nuxt/components/SubscriptionStatus.vue` | Active subscription display |

### GO Legacy

| Component | File | Purpose |
|---|---|---|
| `SubscriptionContext` | `apps/mobile-go-legacy/contexts/SubscriptionContext.tsx` | Subscription state + auto-renew check |
| `PaymentMethods` | `apps/mobile-go-legacy/components/PaymentMethods.tsx` | Buttons: Credit Card, Apple Pay, PayPal, Alipay, WeChat Pay |
| `IOSPaymentMethods` | `apps/mobile-go-legacy/components/IOSPaymentMethods.tsx` | **Stub** — `react-native-iap` removed for SDK 57 |

### React Native Mobile

| Component | File | Purpose |
|---|---|---|
| Go Pro screen | `apps/mobile/app/(tabs)/(me)/go-pro.tsx` | Native store billing, lifetime only |
| IAP | `apps/mobile/lib/iap.ts` | ✅ iOS and Android `pro_go` (lifetime) — purchase + restore |

---

## Backend Files

| File | Purpose |
|---|---|
| `zerotohero-python-server/app_stripe_checkout.py` | Stripe checkout, webhooks, auto-renewal |
| `zerotohero-python-server/app_paypal_checkout.py` | PayPal verification (lifetime hardcoded) |
| `zerotohero-python-server/app_in_app_purchase.py` | iOS receipt validation (lifetime hardcoded) |
| `zerotohero-python-server/utils_subscription.py` | CRUD for Supabase `public.user_subscriptions` (names kept from the Directus era) |
| `zerotohero-python-server/data/prices.csv` | Price definitions (USD + CNY) |

---

## Known Limitations

- **WeChat/Alipay users on monthly/annual plans must manually re-purchase** when their plan expires. No recurring billing.
- **iOS users cannot purchase monthly/annual plans** in-app. They must use the web (Stripe) for recurring plans. On the React Native app, non-lifetime iOS plans show an `OnlyLifetimePlan` message.
- **PayPal users cannot purchase recurring plans.** Lifetime is the only option.
- **React Native mobile uses Apple IAP and Google Play Billing** (`pro_go`, lifetime); no in-app web checkout.

---

## Sale pricing

Current promotional pricing is coupon-driven under [SPEC-112](../specs/112-coupon-driven-sales.md). The Mid-Autumn sale and ADR-0048 describe historical sale-window behavior. Two points matter
for the plan/payment-method matrix above:

- **A sale never changes which plans or payment methods are available.** It only
  changes the amount. Lifetime remains the only discounted plan, and the payment
  methods available per platform are unchanged.
- **A sale cannot apply to Apple IAP or Google Play Billing**, because those
  prices live in App Store Connect / Play Console and the app cannot change them.
  On mobile the app therefore reports the store's own price instead of a
  discounted one; during a sale the console price itself is repriced by hand.
  Classic had the same constraint — see the commented-out notice in
  `zerotohero-nuxt/components/PaymentMethods.vue`.
