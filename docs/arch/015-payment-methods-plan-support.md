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
