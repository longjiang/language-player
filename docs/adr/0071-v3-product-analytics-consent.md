# ADR-0071 — Separate V3 analytics property with consent-gated minimal measurement

## Metadata
- **Date:** 2026-12-30
- **Status:** Accepted for implementation; activation and native verification pending
- **Governing feature:** [SPEC-161](../specs/161-v3-product-analytics.md)
- **Related:** [SPEC-102](../specs/102-affiliates-and-coupons.md), [SPEC-108](../specs/108-web-function-invocation-budget.md), [ARCH-023](../arch/023-l1-interface-language-analysis.md)

Use one dedicated GA4 property for V3. Its web stream uses a public measurement ID; Firebase iOS and Android apps correspond to app streams in that property. Never reuse Classic's historical property or expose service-account credentials. No analytics server or account joins; existing Flask financial/learning metrics stay separate.

No analytics before explicit affirmative consent. Do not use advanced consent mode or cookieless pings. Allow only fixed, sanitized screen names/page categories, no content/PII, no advertising ID, no ad storage, personalization, or signals. Legacy web cookie's coupled analytics boolean is invalid for new collection. Keep affiliate state and re-ask analytics independently; permit withdrawal. Web remains static and client-only; native collects only after explicit device-local opt-in, with SDK collection disabled before JS initialization. Disable GA4 enhanced measurement. Make analytics optional, network failure must never obstruct study.

Rejected: mixing V2 and V3, reusing the affiliate opt-in, sending raw route URLs or content names, native measurement via a web ID, server-side Measurement Protocol shared secret, enabling analytics globally without consent, or collecting ads identifiers. Production activation must follow evidence and explicit release approval.

Native implementation: a separate explicit build opt-in gates app configuration and React Native autolinking. Only supported App and Analytics modules may be present in opted-in binaries. Missing, mismatched, or unapproved service configs fail the opted-in build; ordinary builds require neither file. Native consent is device-local, collection disabled before JS, manual allowlisted screen names, iOS IDFA-free linkage and Android AD_ID blocked. No campaign/deep-link collection added. No new Firebase products.
