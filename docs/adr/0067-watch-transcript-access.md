# ADR-0067 — Migrate watch transcripts to authenticated access in stages

## Metadata

- **Date** 2026-12-23
- **Status** Accepted for additive migration only. Legacy retirement remains pending.

## Why a decision is needed

[ADR-0034 D1](0034-pro-gating-freemium-strategy.md) specifies ten visible lines. It leaves server access and compatibility open. Current Pro and free mobile builds both use anonymous Flask requests in `apps/mobile/app/(tabs)/(media)/watch/[videoId].tsx` (289 and 356). Neither the video request nor its caption fallback identifies a paying account. The web watch page (164) uses a Next video handler with shared caching and an anonymous upstream fetch. Its subtitles handler also revalidates after an hour. Adding a token to that design without removing shared caches risks serving paid content to guests.

Flask exposes raw CSV and parsed captions through several routes. Audit `/videos`, `/videos/id/…`, `/videos/subtitles`, `/get_best_l2_subs`, timed text and search payloads before retirement. Mobile subtitle search also uses the video endpoint for examples. [SPEC-021](../specs/021-unifying-translation-display.md) documents shared free-form translation for readers and subtitles. A text array carries no trustworthy video identity or canonical offset. A ten-item payload could contain any ten lines.

## Options

1. **Recommended staged migration.** Add a separate Flask watch contract. Migrate web and mobile before restricting older routes. Existing paid clients continue working, but anonymous full content remains available through old routes until retirement. Agree on a supported minimum version, treatment of Classic and examples, and a retirement date before claiming enforcement across all paths.
2. **Simultaneous cutoff.** Require verified access on all transcript sources as soon as the new clients launch. This requires a coordinated mandatory update for older paid clients and replacements for other legitimate consumers. A client-provided version or Pro flag cannot authorize access.

## Proposed contract

- Resolve optional guest or verified account using the existing token path ([ADR-0063](0063-one-token-acquisition-primitive.md)) and server subscription rules including valid trials. A failed token refresh or subscription lookup is an unresolved state. Never return paid data on verification failure. Never classify a transient error as confirmed free.
- Select one canonical track and revision, with stable line indices before highlighting, display merging or normalization. Restrict the source before serializing any CSV, metadata, parallel lines, notes, cleanup input or look-ahead. Return the permitted lines and whether more exist. Do not fall back to an unrestricted source.
- For watch translation, resolve the same revision server-side. Accept a bounded offset and count, reject negative or invalid ranges, intersect with the permitted prefix and issue zero upstream translation requests for empty intersections. Do not accept client text as proof of the canonical line. Preserve generic translation for independent reader, dictionary and page uses.
- Use private, no-store responses on Flask and Next and disable Next fetch revalidation and CDN reuse. Partition client state by account generation, access scope, video, track revision and language pair. Clear full lines, derived translations and pending work on account changes or logout.
- [ARCH-019](../arch/019-chrome-extension-architecture.md) describes captions obtained directly from streaming platforms. Limit those cues before extension translation, tokenization and presentation. Flask cannot attest the order of arbitrary local cues. Strong server enforcement there requires a trusted canonical source per platform. Avoid uploading entire third-party tracks as a workaround.

## Acceptance before rollout

Exercise the real watch entries with synthetic responses for guest, confirmed free, immediate Pro, delayed Pro, upgrade, verification failure, switching and logout. Assert the separate full fetch on promotion, no player remount or seek, no upgrade flash, and no stale response commits in either order. Check raw and generated captions, short tracks, lines 10 and 11, oversized batches, late seeks, and cache reuse between accounts. Compare request counts against SPEC-021. Keep reader translation and authorized example playback working. No endpoint retirement is authorized by this proposal.

## Retirement evidence

Use optional `X-LP-Client` and `X-LP-Version` hints on new watch requests and extension cue batches. Neither field affects access. Keep older callers working without them. Count Flask responses by fixed route label, coarse platform, validated three-part release (extension omits its fourth build component) and status class. Unreported releases stay in a separate unknown bucket. Never log raw request data. Treat untagged browser, Apple network stack and OkHttp hints as transport families only.

Sum the per-worker UTC minute deltas in existing application logs. A worker emits on the next tracked request after the minute changes or on clean exit. Abrupt restarts can lose buffered counts. Version cardinality is bounded. Compare successful new transcript requests to legacy subtitle-bearing endpoints separately. Exclude metadata-only calls, preflights and generic translation from migration ratios. Older clients, examples, bot traffic and cache hits complicate attribution. A request count cannot establish active user counts or prove there are no remaining paid installations. Review unknown versions and legacy usage across release cycles before a separate retirement decision.

## Owner-approved amendment (2026-12-25): translation requires authentication

This decision supersedes any guest translation allowance in the original staged watch migration. Guests retain the canonical first ten **original** subtitle rows and existing public video metadata; they cannot request dynamic translation of those rows or arbitrary text. `POST /watch/translate` verifies an authenticated account before reading the requested revision/track, cache or provider work; then applies the existing canonical range and subscription checks. A signed-in free account still receives eligible ten-row translations; signed-in Pro retains full authorized access. `GET /translate`, `POST /translate` and `POST /translate_array` likewise require verified authentication (SPEC-006). Do not use generic translation, untrusted client flags, shared caches or a public service proxy to bypass the gate. Missing/invalid auth returns 401; no fake translation. Client scheduling waits for a verified session, offers sign-in on explicit signed-out translation actions, and clears stale session-derived results and pending work at logout/account switch. Preserve player position and source lines. All apps must attach the existing session credential; legacy clients without it lose translation at the planned coordinated cutoff, not original preview access. Historical guest/free request-count examples refer to the pre-amendment behavior; new guest target is zero translation starts. Implementation and release verification remain separate from this decision.

### Owner-approved staged production compatibility amendment

The final auth-only decision above is unchanged; production cutoff is staged so older installed native/extension clients lacking a bearer still work until compatible Apple, Android and extension updates are distributed. Explicit production-only `LP_TRANSLATION_LEGACY_GRACE_ENABLED=1` allows genuinely absent-header legacy canonical Watch preview only (first ten, at most five requested rows; existing server track/range validation). Full Watch always verified Pro/viewer; present empty/malformed/invalid/expired credential or verifier failure never downgrades; new owner-scoped paragraph context always verified. Default/unset/off/invalid flag is strict. No UA/version/referrer/IP or fake owner. Temporary grace is not auth hardening complete; aggregate legacy usage, review daily and remove flag only on separate owner-approved manual cutoff after compatible distributions, not automatic date expiry. Updated clients/local remain strict and guest original preview remains. See SPEC-154 §8 and SPEC-006.
