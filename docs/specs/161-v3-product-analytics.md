# SPEC-161 — Language Player V3 product analytics

## Metadata
- **Spec ID:** SPEC-161
- **Feature:** Google Analytics/Firebase product usage across V3 web, iOS, Android
- **Status:** in-progress; web implementation first; production activation and native release pending
- **Created:** 2026-12-30
- **ROADMAP Phase:** Phase 10: Admin Console and product analytics
- **Decision:** [ADR-0071](../adr/0071-v3-product-analytics-consent.md)

## Scope
The dedicated Language Player V3 GA4 property is 571991391 (account 1846573); its verified web stream is 16655556962 with measurement ID G-D6FRLE4N2J and enhanced measurement off. Separate iOS and Android streams are planned, pending verified Firebase app IDs/config. Classic V2's historical property and existing read-only GA data API remain untouched (ARCH-023 §3.8). No Chrome extension, admin console, personal learner analytics, ads or cross-product tracking. Existing account, financial and study-time reporting remains authoritative and does not depend on GA4. This is not an authentication or data-store migration.

## Consent and privacy
- Default denied everywhere; no Google tag load, native Analytics SDK collection or cookieless pings before independent explicit Analytics opt-in. Affiliate consent remains independent under [SPEC-102](102-affiliates-and-coupons.md#cookie-consent). The v1 cookie coupled its analytics flag to affiliate; it is not a valid Analytics opt-in. Preserve the affiliate selection and ask again for v2 analytics when configured.
- Web users may reopen preferences from the Privacy Policy and profile. Consent v2 is first-party with two booleans and timestamp; no PII. Reject non-essential and manage/save are separate choices. Revocation blocks further analytics immediately, disables the Google tag, clears GA analytics cookies; it does not withdraw affiliate consent or retroactively remove prior events.
- Native uses an explicit device-local preference with collection disabled at native startup, including initial install before JS executes. No Advertising ID/IDFA, Google signals, ad personalization, ad user data or ad storage. No account identifier/email, document or video title, transcript, translation, search or query, URL, referral, task answers, saved words, AI content, file names, exact media IDs, location or free-form text.
- Only sanitized, fixed route-category screen/page names and standard SDK-generated aggregate usage metadata. No raw path, document title, query/fragment or referrer. The initial web event family is manual page_view with synthetic site path and safe screen name; native screen_view analog planned. No custom product event until separately reviewed/allowlisted.
- Google processing, retention and usage disclosures: update privacy policy and all 18 locale versions before production enablement. On native release review App Store privacy nutrition label, manifest, Play Data Safety and no-advertising-ID declaration. Do not enable GA4 enhanced measurement, automatic link/search/form tracking, Google signals or advertising features on this web stream. Ensure app collection configuration doesn't enable advertising IDs.

## Web implementation
`NEXT_PUBLIC_GA4_MEASUREMENT_ID` is public build-time configuration (empty/invalid means off). Restrict collection to production languageplayer.io; local, preview, staging, test and netlify origins are disabled. Root layout remains static; client-only bridge reads consent. Only after v2 consent analytics=true, configure gtag with send_page_view=false, safe location/title/referrer, ads and signals denied, then load tag. Route allowlist maps actual paths to fixed page categories, strips all query/fragment and dynamic data. Use synthetic events/mocks only in tests. Browser back/forward/navigation and revoke/re-enable should work; no double page views in React strict effects. If tag/network blocked, core learning experience unaffected.

## Native implementation (pending)
The current Expo 57 app uses bundle identifier and Android package `ca.zerotohero.go`. Register both in the one authorized Firebase project linked to new GA4 property. Verify actual platform app IDs; no guess or copying Classic credentials. Retain existing auth and Flask architecture. Use official supported Firebase native SDK via compatible RN Firebase analytics/app Expo integration (see Expo and Firebase docs), explicit startup disable and collection preference, per-platform no-ad-ID configuration, screen allowlist identical to web. Native dependency/config changes and new iOS/Android builds require separate verification and build authorization. Do not use a web measurement ID in native. See [Expo Firebase guide](https://docs.expo.dev/guides/using-firebase/), [Firebase iOS Analytics](https://firebase.google.com/docs/analytics/ios/get-started), [Android Analytics](https://firebase.google.com/docs/analytics/android/get-started), [Google basic consent mode](https://developers.google.com/tag-platform/security/guides/consent?consentmode=basic).

## Acceptance and release gates
- Unit-test consent v1 migration, separate choice persistence, no tag when denied/missing ID/other host, allowlisted route classification, safe pageview and revocation; test no user records.
- Web only: verify live production stream ID is actual V3, disable enhanced measurement/admin sharing and ad settings, verify privacy notice all locales, isolated build (requires authorization), test browser no pre-consent network, opt-in/revoke, duplicate navigation and GA DebugView using synthetic demo data. Never submit real learner private content. No deploy until approved.
- Native both platforms: validate app configuration actual V3 Firebase project app IDs; verify first launch SDK collection off, affirmative/revoked toggles and no Ad ID/IDFA, screen events in DebugView on actual fresh test builds; update store disclosure with approved data categories, privacy manifest and data safety; no release until approved.

## Implementation verification (2026-12-30)
- Web source and privacy notice/18 locales prepared; nine synthetic unit/UI tests, workspace typechecks, documentation scan and changed-file lint pass (two pre-existing profile warnings). No actual Google network requests or learner data used in tests.
- Isolated production build and live browser/GA DebugView not tested on the Mini because disk is critically low (~1 GiB free; existing .next alone ~12 GiB); use authorized remote build infrastructure and verify prior to activation. Not deployed; measurement environment variable still requires explicit configuration at production release. Native SDK not yet installed.
