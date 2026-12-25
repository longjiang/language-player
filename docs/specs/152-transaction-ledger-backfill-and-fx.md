# SPEC-152 — Historical transaction ledger reconciliation and USD reporting

## Metadata

- **Status**: Incremental implementation complete locally; identified historical data repairs applied to the live shared reporting ledger. Full Stripe historical payment import and future Apple ingestion remain proposed. Admin and FX reporting code not yet deployed.
- **Created**: 2026-12-24 (owner local date; 2026-12-25 UTC).
- **Related**: [SPEC-101 — Admin Transactions](101-admin-transactions.md), [SPEC-100 — Signup Analytics](100-admin-signup-analytics.md), [SPEC-102 — Affiliates and Coupons](102-affiliates-and-coupons.md), [SPEC-060 — Admin Console](060-admin-console-user-management.md).
- This specification supersedes older assumptions in SPEC-100/101 about subscription-row pricing, refunds, USD-only chart eligibility, and financial totals.

## 1. Purpose and accounting boundary

The admin console is an operational history of verifiable Language Player payments and reversals, not a report of processor payouts, recognized revenue, or cash settlement. Customer prices are before processor fees and, for Apple, before commission and applicable taxes. Net before fees = gross settled payments − successful refunds − recorded chargebacks + signed adjustments. Never estimate Stripe fees at 3% or treat Apple customer price as net proceeds. Apple financial reports are the authoritative source for accounting and final proceeds; provider customer-price estimates are operational reporting only.

- An immutable payment event represents a capture, invoice payment, refund, dispute, or adjustment; it is not the subscription or entitlement.
- Preserve original date, currency, amount, provider reference and verified purchaser linkage. Dates come from payment providers, not migration time.
- Never infer a charge from the current regular price, a refund from a downgrade, or ownership from a similar email/name. Legacy rows without verified payments are visible as unverified context and excluded from financial totals.
- Include actual historical renewals and discounts when independently verified. Existing events must never be duplicated, even if a webhook and backfill identify the same transaction using different provider identifiers.
- No backfill creates a new charge, issues a refund, grants/revokes access, modifies a subscription, emails a customer, or retroactively creates affiliate commission on previously untracked payments. Known linked refund commission reversals use the existing idempotent ledger policy only.

## 2. Completed data reconciliation (2026-12-24 local)

### Stripe refunds

The previous duplicate lifetime purchase had two distinct captures, but the reporting ledger lacked the successful USD 169 refund. Reconciled the exact Stripe refund by provider refund ID, charge/payment intent, original ledger event and provider occurrence date; existing lifetime access was preserved.

After the dedicated refund endpoint was added, a full account refund audit found 242 successful refunds and one canceled refund. One successful refund was already in the ledger; six more uniquely matched Language Player ledger payments (USD 358) and were imported with their original dates and no affiliate impact. The other 235 lacked an original ledger capture: two have direct historical subscription references, 74 have a known customer reference only, and 159 lack direct/customer matches. These counts are account-wide, not evidence that all 235 are Language Player transactions. They remain unresolved until the original charge and product are established. Do not subtract refunds from missing gross payments.

Production endpoint: the dedicated signed Stripe refund webhook accepts modern `refund.created` and `refund.updated` events, writes succeeded refunds only, preserves provider time and deduplicates by provider refund ID. Legacy handler event compatibility retained. Signing secret installed server-side without exposing credentials; existing checkout/invoice webhooks unchanged. Flask commit `deefff5` deployed, signed replay of the already-recorded USD 169 refund returned HTTP 200 and retained exactly one refund.

### App Store backfill

Owner generated a dedicated In-App Purchase key; the private key is stored locally with restricted permissions and is excluded from git. Never log the key, signed claims or customer identifiers. Existing App Store Connect upload key is a different credential.

195 historical Apple subscription rows; 174 distinct numeric transaction IDs. Lookup the transaction against both public app bundle/product combinations (`ca.zerotohero.app/pro`, `ca.zerotohero.go/pro_go`), validate Apple signature, exact transaction ID, production environment, purchase ownership, token if present, recognized product, currency, price and purchase timestamp. Apple reports price in milliunits; convert losslessly to ledger hundredths of the currency unit (price / 10), or omit unsupported precision. No use of current list price or guessed store currency.

165 verified non-revoked payments inserted atomically, idempotent by Apple transaction ID, preserving original amounts, date and currency. 62 USD purchases (USD 7,767.99); 12 CNY purchases (CNY 10,977); 25 currencies total. Four IDs not found, five revoked transactions require independent refund reconciliation, and 21 historical rows lack usable numeric IDs. Those 30 stay unverified. Do not presume a revocation means a full-price refund without provider evidence. [Apple's signed price documentation](https://developer.apple.com/documentation/appstoreserverapi/price) and [financial reporting](https://developer.apple.com/help/app-store-connect/getting-paid/view-payments-and-proceeds/) distinguish price from proceeds.

Future work: record verified StoreKit transaction price/currency/time at purchase ingestion without disrupting entitlement validation; server notifications and historical fetch reconcile later revocations/refunds. Capture both supported app bundles, never sandbox data, deduplicate across restores and migration. Sales/financial reports may reconcile aggregate activity but must not be used to guess customer-level identifiers.

### Historical exchange rates

User chose consolidated USD totals and chart, using historical rates rather than today's rate. All 103 non-USD events across 24 foreign currencies had usable rates (2023-06-02 through 2026-12-05 UTC); their summed USD equivalent was 12,876.20.

- [Frankfurter v2](https://frankfurter.dev/) reference-rate API, currency → USD, date series; send currency and dates only, never identities, charges or private payment data.
- Date = provider occurrence UTC date; choose the most recent published positive rate on or before that date, within seven days. Do not use future quotes. Missing rates are excluded from consolidated USD rather than guessed, and visibly counted.
- Store immutable `payment_events.metadata.reporting_fx` with source, transaction date, published rate date, numeric USD-per-unit rate as a decimal string, and signed integer USD cents. Use round-half-up once per event. USD events are exact identity conversions. Original financial fields remain unchanged.
- Guard the update by original event ID, amount, date, currency and kind; only fill missing metadata. A rerun must not overwrite an existing rate. Reuse saved rates for identical currency/date pairs. `scripts/sync_reporting_fx.py` defaults to dry-run; `--apply` performs guarded atomic updates.
- Table, CSV, summary and daily graph all use the same signed USD cents; group days in the admin's chosen timezone (America/Vancouver in the verification). Original currency totals still available; amounts converted at reference rates are estimates (not processor settlement FX).

## 3. Reporting UI and behavior

- All currencies share one sortable transaction table: primary USD equivalent (ordinary dollar notation; approximately for foreign currency), original amount/currency below, date and purchaser, product and payment processor. USD-only date ranges do not display duplicate currency summaries; foreign currency breakdown is expandable.
- Gross, refund and net before fees in a compact summary prioritizing net; disclose unverified and missing FX counts. Revenue chart combines all recorded converted currencies, with negative days allowed and refunds assigned to the refund date. Export includes original signed amount/currency and USD equivalent, exchange rate/date/source, immutable event IDs and original charge linkage.
- Remove redundant Charged and Active badges. Current auto-renewal shown by repeat icon beside monthly/annual plans only with valid attached payment customer and unexpired subscription; historical Renewal is distinct. Renewal, Refund, Chargeback, Adjustment and Unverified labels appear below amount; refund amount and label use theme-aware red.
- Responsive filters with date inputs constrained to grid cells (Safari portrait iPad), compact summary, and left menu drawer on phone/portrait tablets. Preserve keyboard interaction, existing filters, app locale labels and CSV parity.

## 4. Proposed comprehensive historical Stripe payment and refund migration

### Current evidence

1,531 Stripe subscription rows, including 749 lifetime, 454 monthly, 49 annual and 279 currently trial. Payment reference coverage: 1,485 Checkout Session IDs, 36 Payment Intent IDs, one Charge ID, five other references, four missing. 1,004 rows have payment customer IDs, 1,003 distinct. Include previously downgraded/expired entitlements if historical purchase is verified. Customer ID is a lookup aid, not alone proof of which charge belongs to Language Player; this Stripe account contains other business transactions.

### Read-only preview (required before bulk write)

1. Enumerate existing payment events (charge, payment intent, checkout session, invoice ID/refund ID) and historical subscription references. Make a private local mapping without exposing user identifiers in logs.
2. Retrieve exact paid Stripe checkout sessions and associated captured charges; retrieve invoices for known Stripe customers/subscriptions. Establish Language Player product using verified line-item price/product IDs, historical price catalog, or exact verified checkout reference. Inspect old product IDs and multi-line invoices; exclude unrelated products, trials/free invoices, failed/uncaptured charges, canceled/pending refunds and test-mode data.
3. Reconcile all successful captures and renewals, including original historical entitlement rows now downgraded. Cross-check charge ID, payment intent, session and invoice IDs to ensure one actual charge maps to one ledger capture. Never double count an invoice and checkout completion representing the same payment. If the customer has multiple entitlements, use exact subscription or product/checkout linkage; ambiguous matches stay unresolved.
4. Use actual collected gross, currency, provider timestamp, and reliable discount/tax metadata; not estimated retail price. Link each successful refund to its exact original capture and use original refund time and amount. Include verified capture and reversal as a complete economic pair; do not import unmatched reversals alone.
5. Dry-run reports counts and sums by processor, currency, plan, event type, year, verified existing, eligible new, ambiguous, unmatched, and any inconsistent sampled values. Compare to Stripe summaries and existing ledger. Protect private preview, hash the plan, verify samples and aggregate totals; review before applying the full bulk import.

### Write/verification contract

- Apply in guarded, idempotent batches or atomic transaction using unchanged local references and provider IDs from preview; conflict checks across charge/payment intent/invoice/session, not reference namespace alone. Preserve existing ledger and entitlement status, never repeat disbursements, refunds or notifications.
- Do not create affiliate commissions on historical imports; separately reconcile known affiliate reversals under explicit policy. Store provider provenance and historical plan in metadata; do not link unrelated charges.
- Run historical FX synchronizer for newly imported non-USD events; unknown or unsupported rates remain explicit. Verify totals per currency and combined USD, original/refund pairing, date boundaries, CSV/analytics parity, and repeated backfill idempotency. Report verified coverage and remaining gaps.
- Long-term: receipt ingestion and Stripe webhooks plus a scheduled reconciliation/FX job; observe real events and ensure no accounting calls happen on the critical purchase path.

## 5. Verified current baseline and rollout status

As of 2026-12-25 02:16 UTC, live shared reporting ledger (local reporting code read-only verification):

| Metric | Result |
|---|---:|
| Verified payments | 356 |
| Verified refunds | 7 |
| Original currencies | 25 |
| Gross USD equivalent | ≈ 26,473.74 |
| Refunds USD | 527.00 |
| Net before fees USD equivalent | ≈ 25,946.74 |
| Missing historical FX rates | 0 |
| Unverified legacy rows | 1,572 |
| Total visible rows including legacy context | 1,935 |

The all-time analytics total exactly matches the Transactions net. These are incomplete operational historical totals until the full Stripe payment backfill and remaining Apple records are reconciled. No original subscription or access records changed. Local commits include UI `1838d3f7f`, `649a45a55`, `d8023f204`, `a37363a9b`, `44d2e46f2`, `dbd358973`, `358fa6493`, and `5e7f4ae0a`; Flask `3577fb9`, `509b776`, `f7fc4c8`. Modern refund webhook `deefff5` is live; subsequent reporting changes remain local. Reporting tests: 39 backend, 11 admin and admin typecheck; real mixed currency, signed refund, graph/CSV parity, no duplicate USD and responsive-grid checks. Owner verified portrait layout.

Before a future production release, run focused regressions, deploy Flask before the admin UI, check authenticated transactions and analytics using identical dates and currencies, and verify no secrets in tracked files. Do not deploy unrelated web/mobile changes as part of the historical backfill unless approved.

### Owner clarification: pre-subscription sales and account scope

Owner confirmed on Dec 24 that the Stripe account has exclusively sold Language Player, with no other products/businesses. Accordingly all genuine live captured Stripe payments and successful refunds are in scope; previous concerns about unrelated products are superseded. Exact amount, currency, payment identity, reversal pairing and duplicate guards still apply. Product/plan classification is desirable for filtering, not a condition for including otherwise verified revenue. Unrecognized plan should be represented as unknown rather than fabricated.

Before subscriptions were introduced in 2023, Language Player used a simple free/Pro account toggle. Live database earliest `user_subscriptions.created_on` is 2023-04-07 (UTC), and earliest recorded subscription payment date is also April 7, 2023. Stripe retains verifiable paid/captured original charges from June 2022. Older one-time Pro purchases are genuine sales even when there was no subscription or no surviving account linkage. Where verified by historical context, use a distinct legacy Pro classification; otherwise leave plan unknown. Do not invent a subscription, user, or entitlement.

The financial ledger currently requires non-null `user_id`, whereas `subscription_id` is nullable. That is an inappropriate barrier to financial completeness when an otherwise verified historical provider charge cannot be matched to a surviving account. Proposed migration: allow nullable purchaser linkage on verified reporting events (with provider customer/charge identifiers as non-entitlement provenance), ensure all authorization and affiliate consumers still require a real owner, keep existing RLS/access controls, and ensure reporting displays an explicit unmatched purchaser state rather than fabricating identity. Alternatively use a separate provider-only historical ledger if nullability cannot be safely introduced; both must contribute to reports exactly once. Reconcile 2022 and later money records directly from Stripe regardless of subscription existence, while matching historical account/customer references where reliable.

Read-only refund age audit: of 235 unreconciled successful Stripe refunds, 234 were before the October 17, 2026 ledger introduction. Counts: 12 in 2022, 70 in 2023, 110 in 2024, 11 in 2025 and 32 in 2026 (one post-introduction, dated December 3). The recorded Stripe capture ledger starts October 18, 2026. This confirms the discrepancy is almost entirely historical coverage, not evidence of a live processing failure. The complete reconciliation must cover the old Pro purchase era as well as the subscription era.

### Completed full read-only Stripe preview (2026-12-25 02:38 UTC)

The owner asked to retrieve/collate Stripe records and report back before any bulk import. No new production ledger writes were made in this preview. Enumerated the complete live account charge history (8,301 charge records, of which 6,560 were successful captured positive-amount charges and 1,741 failed/noncaptured), 2,198 paid completed checkout sessions, 5,223 paid invoice records with payment references, 242 successful refunds plus one canceled, and 10 disputes (six lost, four won). Capture span: June 12, 2022 to Dec 24, 2026 UTC. Stripe account is exclusively Language Player per owner.

Canonical capture match: exact charge ID, payment intent, unique linked checkout and invoice aliases; never treat checkout and invoice as separate payments. All 191 already-recorded Stripe payment events mapped uniquely with matching provider amount/currency; no existing duplicates or mismatches. The proposed new payments number 6,369. Exact historical payment reference mapped 1,471; verified checkout account reference mapped eight; unique Stripe customer mapped 2,336; total 3,815 with a reliable existing user link. Another 2,554 captured charges have no surviving verified owner match; no fabricated user/entitlement. Of new payments, 322 predate the first surviving subscription row. Provider intervals/metadata classify 4,987 monthly and 91 annual; 322 legacy-Pro-era candidates and 969 unknown remain operational sales regardless of classification. Every successful refund linked to an original captured charge and each charge's refunded aggregate exactly matched its successful refund list. Seven refunds already recorded; 235 eligible missing. Six lost disputes, USD 211, did not overlap refunded charges; four won disputes must not be treated as permanent negative sales.

| Original currency | All Stripe captured gross | Successful refunds |
|---|---:|---:|
| USD | 131,883.85 | 5,344.34 |
| CNY | 92,612.00 | 3,464.00 |
| CAD | 1,441.40 | 0.00 |

Historical Frankfurter reference rate preview covered every capture, refund and lost-dispute date/currency. Stripe-only operational sales estimate (not processor settlement/accounting, excludes Apple): USD 146,053.65 gross; USD 5,840.07 refunded; USD 140,213.58 after refunds; USD 211.00 lost disputes; USD 140,002.58 after refunds and lost disputes before fees. Lost-dispute dates are provider dispute creation dates in preview; final import must verify actual reversal/funds-withdrawal timing if different. Yearly gross / refunds / lost disputes (USD equivalents): 2022 16,707.09 / 1,023.00 / 0; 2023 37,852.01 / 1,197.06 / 0; 2024 36,682.57 / 1,337.01 / 26.00; 2025 31,871.30 / 388.00 / 6.00; 2026 through Dec 24 22,940.68 / 1,895.00 / 179.00. Minor differences from sum of annual display can only come from rounding, not records. Preview digest SHA256 `4ddb307d035d1e2bfa8618c9f0545f02b873b03a3665db9bfa214dec4089017b`; private source snapshots and dry-run detail remain local, permission-restricted, out of git.

**Next decision**: review preview; then implement and test nullable historical purchaser linkage (or a separate provider-only ledger), validate legacy-event RLS/entitlement isolation, stage application of captures and paired reversals with exact provider deduplication and FX, and verify all-time and date-filtered totals. No bulk import, schema change or production rollout is authorized merely by this preview.

## 6. Expanded Apple and PayPal completeness assessment (2026-12-24 local)

### Apple: known transaction history and refunds — read-only preview

Using the dedicated In-App Purchase API credential, queried the paginated production [Get Transaction History](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-history) and [Get Refund History](https://developer.apple.com/documentation/appstoreserverapi/get-refund-history) endpoints for all 174 distinct numeric historical subscription references, trying both recognized bundle IDs where needed. Verified every returned transaction signature against the Apple root and checked bundle, product and production environment before including it. Both endpoints succeeded for 170 distinct references; four were not found in either bundle (eight 404 responses per endpoint). The 170 unique transaction IDs in history are all non-consumable lifetime purchases; no additional renewal transactions were found. The previous 165 non-revoked ledger payments all occur in that history. The five excluded revoked purchases are also independently confirmed in refund history, with `revocationPercentage=100000` (100% per [Apple's definition](https://developer.apple.com/documentation/appstoreserverapi/revocationpercentage)), original positive price, currency, purchase timestamp and refund/revocation timestamp. Original refund amounts: USD 288 (two), CAD 149, JPY 25,000 and VND 2,499,000. Validate ownership against original historical references and do not treat Family Sharing revocation or a reversed refund as money; recheck provider refund status before applying. Import each as its own original capture and paired full negative reversal at their respective dates with separate historical FX. Do not double-count restores or refund history and transaction history. No ledger write performed here.

This is complete for the retrievable known references, not proof of all Apple account-wide purchases. The 21 rows lacking usable numeric IDs and four not found remain unresolved; customers without a surviving reference cannot be discovered by this buyer-specific API alone. Compare aggregate App Store Connect Sales and Trends reports across both apps, product IDs and dates, including units and refunds, to identify missing coverage. Apple's signed [transaction payload documentation](https://developer.apple.com/documentation/appstoreserverapi/jwstransactiondecodedpayload) cautions that price/currency are not for accounting revenue recognition or reconciliation; our UI is operational customer-price reporting only, not Apple proceeds or statutory books. Use Apple financial reports for accounting and settlement. Private history/refund preview saved with restricted permissions outside git.

### PayPal: high-confidence targeted backfill, not a full-account import

Owner clarified that PayPal has other sources of income; unlike Stripe, the entire account is **not** Language Player. A transaction list contains unrelated payments, bank transfers, invoices and sales. Recipient email is insufficient attribution; historical sampled payee is the business's custom-domain account rather than the Gmail address suggested in conversation. Do not classify by amount, merchant email, customer name, or proximity of dates. Require exact Language Player stored payment/product evidence; exclude transfers, expenses, unrelated invoices, duplicates, external business income, and ambiguous payments.

Live read-only DB inventory: 379 PayPal subscription rows (377 lifetime, two trial), 376 distinct non-null payment references; 365 legacy PAY/PAYID-format rows, nine 17-character references, two opaque 66-character references, three missing rows. Zero PayPal verified ledger events at audit time. Existing production API credentials authenticate successfully. Legacy payment lookup `/v1/payments/payment/{id}` retrieved all 365 distinct legacy references; modern capture lookup `/v2/payments/captures/{id}` retrieved eight, one remaining 17-character ID was not accessible by the attempted capture/sale/order endpoints; two opaque references were not valid for those endpoints. Total **373/376 known distinct references** resolved to paid transactions, yielding **372 unique** sale/capture IDs (one overlapping alias), gross **USD 36,000.50** before fees/refunds; states: 366 completed, four fully refunded, two partially refunded. Six completed refund records in legacy related resources total USD 485.50 in reversals. These are a preview, not final import totals: independently reconcile each refund against its original sale/capture, check the modern capture refund links and any missing reversals, verify timestamps, sign, ownership, explicit payment scope, and cross-alias dedup before applying. Three distinct references unresolved; missing reference rows remain unverified. No new production ledger writes or permission changes. Private restricted preview retained outside git; never commit buyer identities or API credentials.

Account-wide PayPal Transaction Search currently responds HTTP 403 NOT_AUTHORIZED using existing credentials; do not modify access settings without explicit approval. [Transaction Search API](https://developer.paypal.com/api/transaction-search/v1/search-get) only provides up to three years, in 31-day windows. For broader historical completeness, use business account Activity > All Reports > activity download CSV ([PayPal reports help](https://www.paypal.com/ca/cshelp/article/how-do-i-view-and-download-statements-and-reports-help145): up to seven years, max 12 months per export). Include exact transaction/reference IDs, dates, status, gross, currency, fee, net, linked original refund IDs, invoice and product/item/custom metadata; reconcile only positive in-scope historical captures and associated reversals, distinguish invoice/bill and settlement-transfer rows from actual sale. CSV cross-check can identify older pre-subscription LP captures only if product or exact payment/invoice linkage proves attribution. Never send unrelated income or purchaser details outside authorized local processing. Additional unsupported history remains a visible gap, not estimated revenue. Recommendation: targeted PayPal backfill is highly feasible; comprehensive PayPal business-account coverage is not equivalent to comprehensive LP coverage, and is contingent on export/product evidence. Existing APIs suffice for the first phase.

### Review gates across providers

Stripe full-account preview (section 5) is complete for provider scope and all 6,560 captured charges; Apple history is complete only for accessible known IDs, with five newly confirmed pairs; PayPal targeted preview resolves 373 of 376 stored references with excellent exact-match coverage, but requires export cross-check of refund completeness and attribution before expanding. Freeze input snapshots, review per-provider counts, duplicates, independent totals, FX dates/coverage and unresolved cases. The owner requested feasibility/specification, not bulk data writes; approval and dry-run validation remain required for applying the historical ledger migration, including any schema or production changes. No entitlement, affiliate, payout, charge or refund changes during reconciliation.

### Canonical pricing and plan history reference

[ARCH-015](../arch/015-payment-methods-plan-support.md) now owns dated pricing and renewal policy; backend `data/prices.csv` retains exact historical Stripe price IDs. Stripe provider price objects verify $6/month and $59/year legacy recurring USD prices created 2023-04-08; $10/month, $90/year, $169 lifetime USD and ¥73/month, ¥653/year, ¥1,227 lifetime CNY prices created 2024-06-16; archived one-time sale prices $84.50 and ¥608 created 2024-11-20. Creation dates are not assumed rollout dates. Only Stripe card monthly/annual transactions automatically renew; CNY WeChat/Alipay are manual repurchases; PayPal, Apple and Google Play are lifetime one-time. Coupon-era web USD discounts and storefront-localized IAP prices are legitimate. Earlier pre-subscription Pro prices remain unknown unless provider evidence establishes them. Use catalog IDs/product evidence for classification, actual captured amounts for reporting, never list price to fill a missing charge. Owner confirmed the PayPal business merchant address matches the sampled custom-domain payee.
