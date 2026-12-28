# SPEC-039: Full Database Migration — Directus → Supabase (Remaining Workstreams)

> ADR-0068 and [SPEC-155](../specs/155-settings-fields.md) govern V2 field writes. Whole-object PUT and row LWW below describe legacy clients only.

## Metadata
- **Spec ID**: SPEC-039
- **Feature**: Complete the Directus → Supabase migration: auth/users, remaining user-data columns, watch history/likes/playlists, notes, subscriptions/payments, content read-path cutover, Classic consolidation, and decommission
- **Status**: in-progress
- **Created**: 2026-08-04 (split out of SPEC-034)
- **ROADMAP Phase**: Phase 9: Backend Consolidation (cross-cutting)
- **See also**: [SPEC-034 (Saved Words, complete)](034-saved-words-supabase-migration.md), [SPEC-038 (Video Content, complete)](038-video-content-supabase.md), [ADR-0021 (Video Content)](../adr/0021-migrate-video-content-to-supabase.md), [ADR-0023 (Proxy GoTrue Through Flask)](../adr/0023-proxy-supabase-auth-through-flask.md), [SPEC-024 (Consolidate Directus Calls)](024-consolidate-directus-calls.md), [SPEC-054 (Subscription & Payment Testing)](054-subscription-payment-testing.md), [SPEC-060 (Admin Console)](060-admin-console-user-management.md), [SPEC-041 (Delete Account)](041-delete-account.md), [ARCH-022 (Payment, Subscription & MailerLite)](../arch/022-payment-subscription-mailerlite.md)

## Overview

Two major pieces are already done and verified:

- **Saved words** (SPEC-034, complete): all three apps on the row API,
  backfilled + reconciled, mirror/reconciler/sweep live.
- **Video content data** (SPEC-038, complete): all shards consolidated into
  Supabase with the ID-prefix contract; the Flask read path still needs
  cutover.

This spec covers everything that remains before Directus can be decommissioned:
auth/users, the remaining `user_data` JSON columns, watch history, likes,
playlists, channel preferences, notes, subscriptions/payments, the content
read-path cutover, Classic's remaining Directus calls, scaffolding teardown,
and the final decommission.

Directus is sunset **30 days after everything is transferred and thoroughly
tested** (T-complete + 30) — the window is an observation period, not a
countdown from the saved-words switch.

### Terminology

- **Classic (a.k.a. Nuxt/Classic)**: the legacy Vue 2/Nuxt 2 web app at
  `zerotohero-nuxt/`.
- **Old-Classic bundle**: a stale, pre-rollout browser bundle of that app —
  e.g. one that still PATCHes `user_data` blobs to Directus. It is not a
  separate app or codebase. The current Nuxt/Classic source has zero Directus
  calls since 5.8; "old-Classic" appears only in rollout-monitoring and
  scaffolding-teardown contexts (SPEC-034, WS-8).

## Decisions

1. **Classic will be edited** (already started; the AGENTS.md reference-only
   rule is lifted for this migration).
2. **Directus sunset = T-complete + 30 days.** T-switch (saved words on the row
   API) is a milestone but does not start the clock. T-complete = every
   workstream here migrated AND the full cross-app test cycle passed.
3. **Auth = Supabase Auth (GoTrue) proxied through Flask** (ADR-0023). Clients
   never call GoTrue directly and do not import `supabase-js` during the
   transition.
4. **The saved-words blob mirror/reconciler/sweep are transitional
   scaffolding**, torn down at WS-8.
5. **PostgREST/RLS is not used during the migration** — Flask uses the
   service-role key; RLS later is a separate ADR.

### Migration Rules (2026-08-04)

1. **No legacy Flask endpoints for shape compatibility.** When the canonical
   API shape (e.g. `channelId`, new video ids) is what web/mobile use, Classic
   is updated to match — legacy duplicate endpoints are deleted once all
   clients are on the canonical route. Remaining legacy routes
   (`/user-watch-history`, `/save-watch-history`, `/user-likes`,
   `/watch-history/delete`) are deprecated and removed with WS-5/WS-8.
2. **Consolidated video ids everywhere.** `new_video_id = prefix(l2) *
   10^10 + old_video_id` is used consistently across APIs and clients; the
   only exception is the Flask video-lemmatization cache loader, which rebinds
   old cache keys via the deterministic transform (ADR-0021 / SPEC-038).
3. **Channel preferences are saved with `PUT /channel-preferences`** across
   web, mobile, and Classic (JWT auth, `channelId` key).
4. **Classic never reads Directus directly.** Every Classic data access goes
   through Flask; remaining Directus reads in Classic are migration debt and
   are removed by WS-5/WS-7/5.8 (currently videos/channels/tv shows/subs search
   + the zero-data saved-hits/collocations stores).

## Migration Scope (Remaining)

| Source (Directus) | Rows (approx.) | Target (Supabase) | Workstream |
|---|---|---|---|
| `directus_users` | 75,176 | `auth.users` + `auth.identities` (GoTrue) + `user_id_map` | WS-1 |
| `email_verification` | — | replaced by GoTrue email flows | WS-1 |
| `user_data` remaining columns (`progress`, `srs_progress`, `settings_v2`, `settings`, `saved_phrases`, `saved_hits`, `saved_collocations`, `bookshelf`, `history`) | ~106k rows | `user_progress`, `user_srs_cards`, `user_settings`, `user_saved_phrases`, etc. | WS-2 |
| `user_watch_history` | ~256k | `user_watch_history` (video-ID remap) | WS-3 |
| `user_likes` | ~7.7k | `user_likes` (remap) | WS-3 |
| `playlists` | ~3.2k | `user_playlists` (CSV → jsonb, video-id remap) | WS-3 |
| `user_channel_preferences` | ~176 | `user_channel_preferences` (user-id remap) | WS-3 |
| `text` (user notes) | ~20k | `user_notes` | WS-4 |
| `youtube_videos` + `video_embeddings` (already in Supabase, SPEC-038) | 1,045,422 each | read path switched from Directus to Supabase (no row migration) | WS-5 |
| `subscriptions` | ~31k | `user_subscriptions` | WS-6 |
| `user_acquisition` | small | `user_acquisition` | WS-6 |

Already in Supabase: video content family (SPEC-038) and saved words
(SPEC-034). Directus system tables (`directus_*`) are dropped at decommission.

## Current Architecture (As-Built)

| Layer | Auth | Data access |
|---|---|---|
| **Classic (Nuxt)** | nuxt-auth `local` strategy → Directus | Directus API directly: videos, channels, tv shows, subs search, PHP tools, legacy `user_data` blob PATCHes (removed 5.8/WS-8), likes, watch history, notes, subscriptions |
| **Web (Next.js)** | NextAuth → Flask `/auth/login` (Directus proxy) | Flask; three Next.js API routes still query Directus (`/api/videos/*`, `/api/channels/*`) per SPEC-024 |
| **Mobile (Expo)** | `AuthContext` → Flask `/auth/login` (Directus proxy) | Flask; one direct Directus call for watch-history delete (SPEC-024) |
| **Flask** | accepts Directus JWT; **base64-decodes without signature verification** (safe only because Directus validates downstream) | Directus for: auth, user_notes (`items/text`), subscriptions/payments, videos/channels/tv shows, plus `utils_subscription.py` and payment apps |

Flask's remaining Directus dependencies: `routes/auth.py`,
`routes/user_notes.py`, `routes/video.py`, `utils_directus.py`,
`utils_subscription.py`, `app_stripe_checkout.py`, `app_paypal_checkout.py`,
`app_in_app_purchase.py`, `app_directus.py`.

## Target Architecture

Transition (until T-complete): Flask is the single gateway; Directus stays
alive only as auth import source and not-yet-cut-over paths (the saved-words
blob store was removed with the scaffolding, WS-8). Permanent (after
decommission): Flask → Supabase +
GoTrue (proxied); no Directus, no client SDKs.

## Workstreams

### WS-0 — Saved Words (pilot) — COMPLETE

See [SPEC-034](034-saved-words-supabase-migration.md). The mirror/reconciler/
sweep scaffolding remains until WS-8.

### WS-1 — Auth & Users (ADR-0023) — COMPLETE

**Target**: all three apps authenticate via Flask → GoTrue; Directus JWTs gone.

**Investigation findings (2026-08-04):**

- Directus has **75,176 users**, all `$2y$10$` bcrypt (60 chars); statuses:
  29,691 active, 45,199 draft, 281 inactive, 5 suspended.
- **GoTrue verifies Directus `$2y$` hashes natively** (end-to-end test with
  Mary's real hash → login 200). **No forced password reset needed**.
- `public.user_id_map(directus_user_id bigint PK, auth_user_id uuid UNIQUE,
  email, imported_at)` created.
- Schema notes: `auth.users.confirmed_at` and `auth.identities.email` are
  generated columns; `auth.users` requires only `id` — but GoTrue scans
  `confirmation_token`, `recovery_token`, `email_change_token_new`, and
  `email_change` as strings, so they must be `''`, not NULL, or login fails
  with "Database error querying schema". `auth.identities.provider_id` is the
  user id (not the email), and `identity_data` should include
  `email_verified`/`phone_verified`.
- **Import policy resolved:** draft → `email_confirmed_at = NULL` (must verify
  before login); active → confirmed; inactive/suspended →
  `banned_until = 'infinity'`; admin = Directus role 1 (4 users) →
  `raw_app_meta_data.is_admin`. Roles 0/2/3/4 → regular (role 4's legacy "Pro"
  is superseded by subscriptions).
- Importer: `zerotohero-python-server/tmp/supabase-auth-import.py` — dry-run by
  default, idempotent, bulk inserts; 50-user smoke import applied and verified
  (auth.users = identities = user_id_map = 50). **Full import applied
  (2026-08-04): 75,177 users, counts match Directus; Mary/Bob login through
  GoTrue with existing passwords verified (200 + access token).**
- **Email-uniqueness audit (complete)**: 75,177 emails, zero case-insensitive
  duplicates; `auth.users` distinct count matches exactly.
- **Draft-user UX (decided)**: GoTrue rejects unconfirmed logins
  (`email_not_confirmed`); Flask surfaces that error and clients show a
  "verify your email" state with resend; Supabase email template/SMTP config is
  a 5.7 prerequisite.
- **`is_admin` consumption (decided)**: Flask `@admin_required` reads
  `app_metadata.is_admin` from the verified Supabase JWT; `/auth/login`
  includes `isAdmin` in the user payload for Classic `VideoAdmin.vue`.

**Sub-phase 5.1 is COMPLETE.**

**Cutover work (5.7):**

1. ✅ Full user import (`--apply`), then `--verify` (counts + Mary/Bob login).
2. ✅ Flask `/auth/*` endpoints forward to GoTrue (keep `{ token, user }` shape).
3. ✅ PyJWT verification middleware (HS256, `SUPABASE_JWT_SECRET`, `exp`) — remove
   the base64-decode-without-verify pattern from `user_data.py`, `auth.py`,
   `user_notes.py`.
4. ✅ Clients: web keeps NextAuth; mobile keeps AuthContext; Classic retargets
   nuxt-auth to Flask.
5. ✅ **One-time user-id remap** of `user_saved_words` and all WS-2/3/4/5 tables
   from Directus ids to `auth.users.id` via `user_id_map`.
6. ✅ Email verification flows → GoTrue; delete-account → GoTrue admin delete +
   cascade.

**Progress (2026-08-05):** All six cutover steps are done. The one-time remap
is **applied and verified** — `mapped_numeric = 0` on every user table; only
980 legacy orphan rows remain (deleted users, `owner=0`, users with no
`auth.users` row), which are preserved intentionally. The saved-words
sweep/reconciler now resolves Directus owner ids → auth UUIDs via
`user_id_map` before writing `user_saved_words`/`user_saved_word_sync`, so no
new numeric-keyed rows appear after the Flask server is restarted with the
patched code. **Sub-phase 5.7 is COMPLETE.**

**Email-verification UX (2026-08-05):** Supabase's "Confirm signup" template
can include both `{{ .ConfirmationURL }}` and `{{ .Token }}` (the 8-digit OTP)
in the same email. The button uses the **default `{{ .ConfirmationURL }}`**
link so it works for every client: GoTrue verifies the token and redirects to
the Site URL with the session in the hash fragment
(`#access_token=...&type=signup`). Classic's `plugins/main.js` catches that
fragment and shows `/login?verified=1`; the new web app's root-layout handler
exchanges it through NextAuth and lands on `/auth/verified`. The
`{{ .SiteURL }}/auth/confirm?token_hash=...` custom link is only usable when
the Site URL is owned by the new web app — Classic has no `/auth/confirm`
route and would 404. Keep `{{ .Token }}` in the body for manual code entry. A
ready-to-paste branded template is in
`docs/email-templates/confirm-signup.html`. Unverified logins now redirect to
the same 8-digit code verification screen on web and mobile instead of showing
a generic "invalid credentials" error.

**Verification-link fix (2026-08-05):** the web confirm page now forwards the
link's `type` query param (`email`) through NextAuth to Flask, so GoTrue
receives the same type the link carried instead of a hardcoded `signup`. It
also omits unset credential fields (`token`, `email`, `accessToken`,
`refreshToken`) instead of serializing them as literal `"undefined"` — that
previously made NextAuth pick the session-exchange branch and fail with
`CredentialsSignin` while the `token_hash` was never sent to GoTrue. Flask now
strips literal `"undefined"`/`"null"` values defensively and defaults the
8-digit code OTP verification to `type=email` per the GoTrue contract.

**Confirmation URL fragment handling (2026-08-05):** the default
`{{ .ConfirmationURL }}` email link verifies on Supabase's side and redirects
to the site root with the session in the hash fragment
(`/#access_token=...&refresh_token=...&type=signup`). A root-layout handler
now exchanges that fragment through NextAuth and sends the user to
`/auth/verified` (the "You're all set!" page), which then forwards to
`/language-select` — the same post-verification flow as manual code entry.
The template's button uses `{{ .ConfirmationURL }}` for this flow, since the
custom `token_hash` link would 404 on Classic; `/auth/confirm` remains for
token-hash links and redirect-session fragments when the Site URL is owned by
the new web app. Both link formats now log the user in directly.

**Password-recovery (type=recovery) link handling (2026-08-05):** reset-password
emails use `{{ .ConfirmationURL }}`, so a recovery link redirects to the Site
URL with a `type=recovery` session fragment — the same shape as signup, but it
must land on a **password form**, not "email verified". Both apps now detect it:

- **New web app**: `supabase-session-handler.tsx` reads `type` from the fragment;
  on `type=recovery` it routes to the new **`/password-reset`** page (added to
  `proxy.ts` AUTH_PATHS) with the recovery JWT in `?token=`, instead of
  exchanging through NextAuth to `/auth/verified`. The page POSTs
  `/auth/password-reset` with `{ token, password }`.
- **Classic**: `plugins/main.js` routes a `type=recovery` fragment to the
  existing `pages/password-reset.vue` with `?token=<access_token>` (instead of
  `/login?verified=1`); that page already POSTs `/auth/password-reset`.

Flask `/auth/password-reset` consumes the recovery JWT directly: it verifies the
token, reads `sub`, and updates the password via the GoTrue admin API
(`PUT /auth/v1/admin/users/{id}`). The one shared template + client-agnostic
fragment approach works for both apps without per-app link URLs.

**Supabase signup vs Directus (2026-08-05):** GoTrue does not treat an
unverified email as occupied. `POST /auth/v1/signup` with an existing
unconfirmed email returns 200 with the original user (`identities` intact), so
Flask's `email_already_registered` 409 only fires for confirmed duplicates —
the same email can be "registered" again before verification. The stored
password remains the first one, even if the second signup used a different
password. This is different from Directus, where an unverified email still
blocked re-registration. Unconfirmed login attempts still return
`email_not_confirmed`, so the login redirect to the verify screen remains
necessary.

### WS-2 — Remaining User-Data Columns

Follow the SPEC-034 row pattern:

| Column | Target table | Notes |
|---|---|---|
| `progress` | `user_progress(user_id, l2, level, time_ms, weekly_hours jsonb, updated_at)` | One row per (user, language) |
| `srs_progress` | `user_srs_cards(user_id, l2, word_id, state jsonb, updated_at)` | Same word-id scheme as saved words |
| `settings_v2` + Classic `settings` | `user_settings(user_id, settings jsonb, updated_at)` | Merge legacy Classic settings |
| `saved_phrases` | `user_saved_phrases` row table | Same CRUD pattern as WS-0 |
| `saved_hits`, `saved_collocations` | row tables or JSONB per user | Verify Classic usage first |
| `bookshelf` | `user_bookshelf` | Small; JSONB acceptable |
| `history` | folded into `user_progress` or own rows | Verify Classic `store/history.js` |

`GET /user-data` / `POST /user-data/sync` stayed alive until every field moved;
each field was removed from `_USER_DATA_SYNC_FIELDS` as its client switch
landed. With `saved_words` as the last field, both routes were removed with
the WS-8 scaffolding teardown (2026-08-10).

**Progress (2026-08-04):**

- ✅ Schema created (7 tables) and **full backfill applied + verified**:
  `user_progress` 53,024, `user_settings` 39,705, `user_saved_phrases` 61,295,
  `user_history` 16,790, `user_bookshelf` 2,019, `user_srs_cards` 573,
  `user_srs_settings` 2. Mary spot-check passed (settings row + 3 progress
  rows).
- Tool: `zerotohero-python-server/tmp/supabase-user-data-migrate.py`
  (idempotent, dry-run/apply/verify; dedupes in-batch duplicates, coerces
  bigint-safe numerics, md5 functional index on phrases for >1KB entries).
- **Known loss (source-side)**: users 19015, 35423, 35424, 35428 have Classic
  `settings` truncated at the MySQL TEXT limit (65,528 chars → invalid JSON in
  Directus itself); not recoverable from the source.
- `saved_hits` / `saved_collocations`: zero data in production — not migrated.
- ✅ Flask row endpoints (progress/SRS/settings/phrases/bookshelf/history)
  deployed; web, mobile, and Classic all hydrate/write through them; `meta`
  jsonb preserves Classic's full phrase objects; `_USER_DATA_SYNC_FIELDS`
  trimmed to `("saved_words",)`.
- ✅ Classic history + bookshelf stores switched to Flask (their data was
  already backfilled). `saved_hits`/`saved_collocations` remain Directus-only
  (zero data in production) and are dropped/deferred at 5.8.

**Sub-phase 5.2 is COMPLETE.**

### WS-3 — Watch History, Likes, Playlists, Channel Preferences

`user_watch_history` and `user_likes` carry old per-shard video ids and need
the SPEC-038 remap:

```text
new_video_id = prefix(l2) * 10^10 + old_video_id
```

Targets:

- `user_watch_history` — `(user_id, video_id bigint remapped, last_position,
  date, unique(user_id, video_id))`.
- `user_likes` — `(user_id, video_id bigint remapped, l2 text, created_on,
  unique(user_id, video_id))`.
- `user_playlists` — `(user_id, title, l2 text, videos jsonb, created_on)`.
  The Directus `videos` column is **not a plain id CSV** — it is a header CSV
  (`id,youtube_id,title,duration`, CRLF, RFC4180-quoted titles, one row per
  video, verified on 2,605 playlists). Backfill parses it with the Python `csv`
  module into a JSONB array of `{ id, youtube_id, title, duration }`, remapping
  `id` via the SPEC-038 formula when numeric (missing ids stay `null`).
  Classic's playlist store gets a CSV↔JSON adapter at WS-7; the Flask
  `/playlists` endpoint speaks JSONB.
- `user_channel_preferences` — `(user_id, channel_id text, l2 text, status,
  unique(user_id, channel_id, l2))`. **No video-ID remap**: `channel_id` is a
  YouTube channel handle string (e.g. `UCzXjPL7zo0bxhOYDxLJ9YEg`), not a
  `youtube_channels.id` — stored as-is. (Note: `youtube_channels` itself was
  copied with original IDs per SPEC-038 — it is **not** id-prefixed — so any
  genuine channel-id references need no transformation either.)

Flask endpoints: `/watch-history` GET/POST/DELETE, `/likes` PUT/DELETE/GET,
`/playlists` CRUD. The authenticated read-only `/user-library-counts?l2=...`
summary returns unique history and subscribed-channel totals without
serializing the collections (added 2026-12-27; SPEC-040).

**Progress (2026-08-04):**

- ✅ Schema + **full backfill applied + verified**: `user_watch_history`
  204,368 (deduped to latest per user+video), `user_likes` 7,170,
  `user_playlists` 2,609 (CSV → JSONB, ids remapped; 1,062 legacy entries with
  missing ids preserved as null), `user_channel_preferences` 179.
- ✅ Flask endpoints (`/watch-history`, `/likes`, `/playlists`,
  `/channel-preferences`) with legacy-id remap (ids < 10^10 remapped via
  `prefix(l2) * 10^10 + old_id`); the existing client-facing routes
  (`/user-watch-history`, `/save-watch-history`, `/user-likes`,
  `/user-channel-preferences`, `/save-channel-preference`,
  `/watch-history/delete`) are **repointed at Supabase**, so web/mobile call
  sites are unchanged.
- ✅ Classic `watchHistory.js` and `userLikes.js` switched to the row
  endpoints (old per-shard ids remapped server-side).
- ✅ Classic `store/playlists.js` switched to Flask `/playlists` (l2-filtered
  GET, create/update/delete, single-playlist GET; videos are JSONB arrays —
  CSV↔JSON conversion dropped).
- ✅ **Channel preferences moved to canonical `GET/PUT /channel-preferences`
  on web, mobile, and Classic** (`channelId` key, JWT auth, PUT to save);
  legacy `/user-channel-preferences` + `/save-channel-preference` routes
  deleted (Migration Rule 1 & 3).
- ✅ **WS-3 `l2` normalization (2026-08-04)**: the backfill stored Directus
  language ids as text (`'1824'`, `'2780'`) in `user_likes` (7,170 rows),
  `user_playlists` (2,609), and `user_channel_preferences` (179). All three
  were converted to ISO codes so code-keyed APIs (recommendations'
  not-interested/subscribed filtering, likes, playlists) match. Defensive
  numeric-id handling added to the data layer for any stragglers.
- ⏳ Legacy watch/likes GET routes (`/user-watch-history`, `/user-likes`)
  remain with old-id projections until WS-5 (Rule 2); web/mobile recorder +
  watch-history pages still use `/save-watch-history` and
  `/watch-history/delete` until WS-5.

**Sub-phase 5.3 is COMPLETE.**

### WS-4 — Notes / User Texts — COMPLETE

`routes/user_notes.py` now serves CRUD from Supabase `user_notes(id, user_id,
l2, title, text, translation, created_on, updated_at)` with the same API shape
as the old Directus `items/text` proxy (`l2` returned as the Directus internal
language id; `owner` = Directus user id until the 5.7 remap).

**Progress (2026-08-04):**

- ✅ `user_notes` DDL + **full backfill applied + verified** (16,594 notes;
  NUL-stripped; Directus ids during transition). Tool:
  `zerotohero-python-server/tmp/supabase-notes-migrate.py`.
- ✅ Flask `/user-notes` GET list / GET one / POST / PATCH / DELETE on Supabase
  (JWT auth identical to `user_data_columns.py`); `test_notes.py` covers auth,
  validation, and CRUD paths.
- ✅ Classic `store/savedText.js` retargeted to Flask `/user-notes`
  (web/mobile were already calling Flask through `@langplayer/api-client`).

**Sub-phase 5.4 is COMPLETE.**

### WS-5 — Content Read-Path Cutover (SPEC-038 completion) — COMPLETE

**Progress (2026-08-04):**

1. ✅ New `utils_content.py` Supabase read layer (videos, channels, tv_shows,
   talks, counts, subs search, recommendation joins). Response shapes keep the
   old Directus fields (`youtube_id`, `channel_id`, `l2` as Directus id) with
   **consolidated `id`s**; old per-shard ids (< 10^10) are accepted and remapped
   when `l2` is supplied.
2. ✅ `routes/video.py` + `routes/tv_shows.py` serve `/videos`,
   `/videos/subtitles`, `/search-videos`, `/subs-search`,
   `/channels/<id>/videos`, `/tv-shows`, `/talks`, episode lists, `/channels`,
   `/videos/count`, `/videos/random`, and `/videos/id/<id>` from Supabase.
3. ✅ Recommendations (`app_recommendations.py`) read Supabase: liked videos,
   viewed ids, channel preferences, and the discovery pool (random + popular +
   unique-channel modes).
4. ✅ Web/mobile watch-history recorder + pages switched to canonical
   `GET/POST /watch-history` and `DELETE /watch-history/<id>`; Classic
   `watchHistory.js` and `userLikes.js` switched to canonical
   `/watch-history` + `/likes` (joined video metadata included so the row API
   is self-sufficient). Legacy routes `/user-watch-history`,
   `/save-watch-history`, `/user-likes`, `/watch-history/delete` **deleted**.
5. ✅ Classic video reads move to Flask: `plugins/directus.js` (`getVideo`,
   `getVideos`, `checkShows`, `countShowEpisodes`, `getRandomEpisodeYouTubeId`
   with a Directus-filter → `/search-videos` adapter), `store/shows.js`,
   `store/channels.js`, `store/stats.js`, `show/_type/_id.vue`,
   `discover-shows.vue`, `feed.vue`, `lesson-videos.vue`,
   `tutoring/lesson/_id.vue`, `Shows.vue`, `MediaSearchResults`, and the
   browse/subscriptions pages (all through the adapter). Admin-only Directus
   reads (VideoAdmin, db-audit, ngram, analytics, count-all.php) remain as 5.8
   debt.
6. ✅ PHP tools replaced: `count.php` → `/videos/count`; `video/{suffix}/{id}`
   → `/videos/id/<id>`; `videos` (PHP) → `/search-videos` + `/subs-search`.
7. ✅ Subs-search runs on Postgres `ILIKE` and the **pg_trgm GIN index on
   `subs_l2` is built and valid (2026-08-04, ~2h46m concurrent build on a
   direct connection)**. Caption searches use the trigram index (verified via
   EXPLAIN; the 17-term ja conjugation query dropped from >90s timeout to
   ~1s). Classic is back on `/subs-search`; the temporary
   `/subs-search-classic` (MySQL) route was retired on 2026-10-16 (`4f114f9`)
   along with `app_subs_search.py`, once it was confirmed that no client
   referenced it.
8. ✅ **Vector recommendations switched on (2026-08-04).** `/recommend-videos`
   and `/recommend-music-entertainment` use the pgvector pipeline
   (`video_embeddings`, `gemini-embedding-2@1024`, HNSW cosine) ported from the
   `tmp/supabase-test/recommend.py` prototype: user preference vector from
   likes/watch history (Supabase), difficulty-band widening via
   `DIFFICULTY_PROFILE`, pool-size tiering, per-channel cap, cold-start seeds
   per category mode. The legacy SQL pipeline is retained as a fallback; the
   old pipeline can be restored by flipping the wrapper functions. The same
   day, `video_embeddings` gained an `l2` column (backfilled + before-insert
   trigger) and per-language partial HNSW indexes replaced the single global
   HNSW index, letting the neighbor query filter by `ve.l2` directly.
9. ✅ **Subs-search performance (2026-08-05).** Common-term searches were still
   ~42s cold on the Postgres path: `subs_l2 ILIKE '%term%'` on the 10 GB table
   triggers a trigram bitmap whose recheck reads ~41k full subtitle blobs
   (~4.8 GB of TOAST) and sorts all 17.6k matches. Fix (all in
   `zerotohero-python-server/`; strategy documented in
   [SPEC-044](044-subs-search-db-optimizations.md)):
   - Two-phase query: matching ids ordered by views first, then full rows
     fetched only for the limited result set.
   - Composite `(l2, views DESC NULLS LAST)` index so the sort can walk in
     views order and stop after `limit` matches.
   - Full-text matching via `to_tsvector(public.subs_tsv_config(l2), subs_l2)
     @@ websearch_to_tsquery` (`public.subs_tsv_config` = per-language
     text-search config; CJK/no-space scripts return NULL and keep the
     ILIKE/trigram path). Migration: `tmp/supabase-subs-search-fts.sql`.
   - Query uses `websearch_to_tsquery(config, 'a OR b')` (word-based matching;
     note `|` is NOT the OR operator in websearch syntax).
   - tsvector GIN expression index (`youtube_videos_subs_tsv_idx`, built
     2026-08-05, ~96 min concurrent) over
     `to_tsvector(public.subs_tsv_config(l2), subs_l2)`; after ANALYZE the
     planner uses it directly for rare/zero-match terms (e.g. `zygote` ~1s)
     and the `(l2, views)` walk for common terms (`fly` ~0.6s, `marry`
     ~1.3s). A 6s walk-timeout → GIN-bitmap retry remains as a safety net;
     Vietnamese keeps the pg_trgm ILIKE retry, continua scripts use the
     ILIKE/trigram path directly. No full-corpus scan, and timeouts are not
     cached as "no matches".
   - Shared subs_search Redis cache, namespaced `pg` so it never collides with
     the Classic MySQL cache keys.
   Measured: `fly,flies,flew,flown&l2=en` 42s → ~4s cold, ~0.001s cached.

### WS-6 — Subscriptions & Payments

`subscriptions` (~31k rows) gates Pro features → `user_subscriptions` (same
fields); `user_acquisition` as-is. Cut over `utils_subscription.py`,
`/user-subscription`, and the Stripe/PayPal/IAP apps; webhooks keep writing via
Flask; verify Pro gating before T-complete.

**Progress (2026-08-04):**

- ✅ `user_subscriptions` + `user_acquisition` DDL created; **full backfill
  applied + verified** — 30,669 subscriptions and 28,229 acquisitions (counts
  match MySQL exactly). Tool:
  `zerotohero-python-server/tmp/supabase-subscriptions-migrate.py`.
- ✅ `utils_subscription.py` rewritten on Supabase (same function names and
  response shapes; `owner` = Directus user id until 5.7; `user_id_map` for
  email→user lookups with Directus fallback). `/user-subscription`,
  admin update/check, Stripe/PayPal/IAP flows, webhook upserts, free trial,
  and acquisition survey all write through it. **Note (M1/M2):** the free-trial
  and MailerLite subscriber-creation entry point is now the GoTrue
  `/auth/verify-email` path (resolved 2026-08-10); the legacy
  `/verification_email` HTTP flow was removed in M5 — see the
  [Post-Migration Audit](#post-migration-audit--missed-items--follow-ups-2026-08-09).
- ✅ Verified read paths: user 1 (14 subs, lifetime) returns through
  `/user-subscription`; `get_subscription_by_id` and
  `get_subscription_by_payment_customer_id` resolve.
- ⏳ Paid-event regression (Stripe/PayPal/IAP test transactions, free-vs-Pro
  matrix) runs as part of the 5.9 cross-app test cycle — see SPEC-054 2.6 for
  the backend/data-layer rows (B1–B90), including id allocation, webhook
  idempotency, free-trial/GoTrue, MailerLite sync, and delete-account cleanup
  (M1–M4, M6–M7).

### WS-7 — Classic Directus Call Consolidation

Auth (`nuxt.config.js`), user-data stores (`savedPhrases`, `settings`,
`history`, `watchHistory`, `userLikes`, `savedText`, `directus.js`), video
components (`MediaSearchResults`, `YouTubeVideoCard`, `VideoAdmin`, `stats`),
subscriptions, and `delete-account` — each retargets to Flask.

**Progress (2026-08-05) — WS-7/5.8 COMPLETE:** Classic no longer calls
Directus. The `$directus` plugin is now a Flask-only adapter; every `items/…`
call site was retargeted to the new Supabase-backed Flask endpoints, the
Directus blob machinery (`fetchOrCreateUserData`, `dataId`, `users/me`) was
removed, `delete-account` goes through Flask → GoTrue, and
`DIRECTUS_URL`/`DIRECTUS_API_URL`/`LP_DIRECTUS_TOOLS_URL` were deleted from
Classic. See the 5.8 sub-phase for the endpoint inventory.

### WS-8 — Scaffolding Teardown & Decommission

1. ✅ **Teardown implemented 2026-08-10.** Old Nuxt/Classic bundle precondition
   satisfied: current `zerotohero-nuxt` source uses only the row API and has
   zero blob I/O, so no rollout signal is needed. Code changes: mirror +
   reconciler + sweep removed from `routes/saved_words.py` and
   `utils_saved_words.py`; `routes/user_data.py` (`GET /user-data`,
   `POST /user-data/sync`) deleted; `saved_words` removed from
   `_USER_DATA_SYNC_FIELDS` (module removed); the legacy API-client wrapper and
   web/mobile UserDataProvider fetches removed. Deployed: sweep cron stopped
   (commented out on the VPS), gunicorn restarted on the new code, and
   `tmp/supabase-saved-words-teardown.sql` ran against production —
   `user_saved_word_sync` (6,475 rows) and `saved_words_sweep_state` (1 row)
   backed up as `*_backup_20260810` and dropped.
2. Freeze Directus writes; final full export archived off-box.
3. Zero Directus traffic for 7 consecutive days.
4. Cut DNS; remove Directus credentials and `directus_*` code paths.

## Phased Migration Plan

### Definitions

- **T-switch** = saved words fully on the row API (SPEC-034, achieved). A
  milestone, not a deadline.
- **T-complete** = every workstream here migrated AND the full cross-app test
  cycle passed. The 30-day sunset window starts here.
- **T+30** = decommission deadline = T-complete + 30 days.

### Phases 0–4 (Saved Words) — COMPLETE

See SPEC-034. T-switch achieved 2026-08-04.

### Phase 5 — Remaining Workstreams (T-switch → T-complete)

No fixed calendar, and workstreams run **sequentially** (5.1 → 5.2 → … → 5.9)
so each is fully verified before the next starts:

| Sub-phase | Workstream | Timing | Dependency |
|---|---|---|---|
| 5.1 | Auth investigation + import prep (bcrypt test, `user_id_map`) | **COMPLETE** — full import applied + verified | None |
| 5.2 | Remaining user-data columns | **COMPLETE** | 5.1 |
| 5.3 | Watch history / likes / playlists | **COMPLETE** | 5.2 |
| 5.4 | Notes | **COMPLETE** | 5.3 |
| 5.5 | Content read-path cutover (WS-5) | **COMPLETE** | 5.4 |
| 5.6 | Subscriptions & payments (WS-6) | **COMPLETE** | 5.5 |
| 5.7 | Auth cutover (GoTrue tokens in all apps; one-time user-data remap) | **COMPLETE** | 5.1, 5.2–5.6 |
| 5.8 | Classic Directus consolidation | **COMPLETE** | 5.7 + 5.5 |
| 5.9 | Full test cycle → 30-day sunset window → scaffolding teardown + decommission | Last | All of the above |

### Sub-phase details

#### 5.1 — Auth investigation + import prep — COMPLETE

**Goal**: remove every unknown from the auth migration before the cutover.

Steps:
1. ✅ Inventory (75,176 users, all `$2y$10$`), ✅ bcrypt compatibility test
   (COMPATIBLE — no forced reset), ✅ `user_id_map` created, ✅ importer
   written + 50-user smoke applied.
2. Audit email uniqueness (Directus duplicates / case variants) against the
   `auth.users` unique index; decide handling (skip duplicates, report list).
3. Decide draft-user verification UX: GoTrue rejects unconfirmed logins — the
   Flask login response and web/mobile/Classic flows must surface "verify your
   email" and offer a re-send.
4. Define `is_admin` consumption: Flask route guard + Classic `VideoAdmin.vue`
   gate read `raw_app_meta_data.is_admin` (set during import).
5. Full import (`--apply`) + `--verify` (counts, Mary/Bob mapping, real GoTrue
   login for both).

**Acceptance**: 75,176 auth.users + identities + user_id_map rows; count
matches; Mary/Bob log in through GoTrue with their existing passwords; zero
duplicate-email import errors.

**Rollback**: import is additive (no client impact until 5.7) — delete the
imported rows via `user_id_map` and rerun later.

#### 5.2 — Remaining user-data columns

**Goal**: move `progress`, `srs_progress`, `settings_v2` (+ Classic `settings`,
`saved_phrases`, `saved_hits`, `saved_collocations`, `bookshelf`, `history`)
to row tables, one field at a time.

Steps:
1. DDL for `user_progress`, `user_srs_cards`, `user_settings`,
   `user_saved_phrases`; decide JSONB-vs-rows for the small Classic-only
   columns (open question 3).
2. Idempotent backfill scripts (MySQL → Supabase, SPEC-034 pattern) keyed on
   Directus user ids (remap at 5.7).
3. Flask row CRUD per field (GET/PUT/DELETE), same shape as WS-0.
4. Client switch per field: web hooks (`use-srs`, `use-progress`,
   `use-settings`), mobile equivalents, Classic stores (`settings.js`,
   `progress.js`, `savedPhrases.js`).
5. Remove each migrated field from `_USER_DATA_SYNC_FIELDS` after its switch.

**Acceptance per field**: counts match Directus; Mary/Bob regression on the
field across web/mobile/Classic; old blob path removed for that field.

**Rollback**: revert the client + keep `/user-data/sync` for fields not yet
migrated.

#### 5.3 — Watch history / likes / playlists / channel preferences

**Goal**: migrate the video-referencing user tables with the SPEC-038 ID remap.

Steps:
1. Backfill `user_watch_history` (~256k), `user_likes` (~7.7k),
   `user_playlists` (~3.2k, remap ids inside `videos` JSON), and
   `user_channel_preferences` (~176) with
   `new_video_id = prefix(l2) * 10^10 + old_video_id`.
2. Validate the remap: zero collisions, zero unmapped l2 codes, join checks
   against `youtube_videos`.
3. Flask endpoints: `/watch-history` GET/POST/DELETE (extends the existing
   `/watch-history/delete`), `/likes` PUT/DELETE/GET, `/playlists` CRUD,
   channel-preferences endpoints.
4. Client switches: mobile watch-history delete (SPEC-024 M7 removal), Classic
   `watchHistory.js`, `userLikes.js`, `store/stats.js` where it reads likes.

**Acceptance**: counts match; every remapped video id resolves to an existing
`youtube_videos` row; delete/add propagate across apps.

**Rollback**: revert endpoints; old Directus paths stay until cutover.

#### 5.4 — Notes / user texts

**Goal**: point the notes feature at Supabase.

Steps:
1. `user_notes` DDL; backfill ~20k rows from Directus `text` (Directus ids
   during transition).
2. Point `routes/user_notes.py` CRUD at Supabase with the same API shape.
3. Classic `store/savedText.js` retargets to Flask.

**Acceptance**: create/read/update/delete notes works on Classic and web
(notes reader); counts match; Mary/Bob round-trip.

**Rollback**: revert `user_notes.py` to the Directus proxy.

**Progress (2026-08-04):** all steps ✅ — 16,594 notes backfilled + verified;
Flask `/user-notes` CRUD on Supabase (shape-compatible, `l2` → Directus id,
`owner` = Directus user id); Classic `savedText.js` on Flask; web/mobile were
already on Flask. **Sub-phase 5.4 is COMPLETE.**

#### 5.5 — Content read-path cutover (SPEC-038 completion / WS-5)

**Goal**: Flask serves videos/channels/tv shows from Supabase.

Steps:
1. `routes/video.py`, `routes/tv_shows.py`, and channel/talk lookups read
   Supabase; old→new id mapping helper (accept old ids during transition).
2. Web Next.js API routes (`/api/videos/*`, `/api/channels/*`) call Flask
   (SPEC-024), keeping `next: { revalidate }` caching.
3. Update web watch URLs, mobile routes, and Classic video pages to the
   consolidated ids.
4. Subs-search: pg_trgm on `subs_l2` (interim) or embeddings; Flask
   `/subs-search` reads Postgres.
5. Replace PHP tools (`count.php`, `video/{suffix}/{id}`, `videos`) with Flask
   endpoints (`/videos/count`, `/videos/{id}`, etc.).

**Acceptance**: watch page, channel pages, tv-show pages, and subs-search work
from Supabase; old ids still resolve during transition; row counts match.

**Rollback**: revert the Flask read layer to Directus (data stays dual-write
until decommission).

**Progress (2026-08-04):** all steps ✅ (pg_trgm GIN index built and valid —
see WS-5 note). Content reads,
recommendations, subs-search, PHP-tool replacements, and all three clients are
on Supabase/Flask with consolidated ids; legacy watch/likes routes deleted.
**Sub-phase 5.5 is COMPLETE.**

#### 5.6 — Subscriptions & payments (WS-6)

**Goal**: Pro gating no longer depends on Directus.

Steps:
1. `user_subscriptions` + `user_acquisition` DDL and backfill (~31k rows).
2. Cut over `utils_subscription.py` and `/user-subscription`.
3. Cut over Stripe/PayPal/IAP apps (`app_stripe_checkout.py`,
   `app_paypal_checkout.py`, `app_in_app_purchase.py`); webhooks write via
   Flask into Supabase.
4. Free-vs-Pro regression matrix on web/mobile/Classic (limits, saved-words
   transcript access, dictionary features).
5. Port the free-trial + MailerLite subscriber-creation hooks from the legacy
   `/verification_email` flow into the GoTrue signup/verify path (M1/M2) —
   **done 2026-08-10** (`/auth/verify-email` → `grant_trial_and_enroll_mailerlite`).
6. Verify `user_subscriptions`/`user_acquisition` id allocation (both now
   identity — done 2026-08-09), concurrent-grant idempotency (M3 — unique key
   still open), and delete-account cascade (M6).

**Acceptance**: `/user-subscription` returns correct state for Mary/Bob and
paid test accounts; webhook events upsert rows exactly once; new GoTrue users
receive the free trial and MailerLite enrollment; no payment regressions; the
SPEC-054 2.6 backend matrix (B1–B90) passes against a disposable schema.

**Rollback**: revert payment modules; keep Directus subscriptions until the
cutover is proven.

**Progress (2026-08-04):** all steps ✅ — DDL + backfill (30,669 subs / 28,229
acquisitions, counts match), `utils_subscription.py` + `/user-subscription`
on Supabase, Stripe/PayPal/IAP + webhooks via the Supabase helpers, acquisition
survey on Supabase. **Sub-phase 5.6 is COMPLETE** (paid-event regression is part
of 5.9).

#### 5.7 — Auth cutover (the remap step)

**Goal**: all three apps authenticate through Flask → GoTrue, and every
user-data row is re-keyed to `auth.users.id`.

Steps:
1. ✅ Prereq: full import complete (5.1).
2. ✅ Flask `/auth/login|register|password-*|verify-email|delete-account` →
   GoTrue (same `{ token, user }` shape).
3. ✅ PyJWT middleware: verify Supabase JWT signature (HS256,
   `SUPABASE_JWT_SECRET`) + `exp` on every authenticated request; remove the
   base64-decode-without-verify pattern from `user_data.py`, `auth.py`,
   `user_notes.py`.
4. ✅ Clients: web NextAuth (same Flask URL), mobile AuthContext (same Flask
   URL), Classic nuxt-auth retargeted to Flask.
5. ✅ **One-time remap**: `UPDATE user_saved_words` and every WS-2/3/4/5 table
   `user_id` → `auth_user_id` via `user_id_map`; orphan check (0 unmapped).
6. ✅ Email verification flows → GoTrue; delete-account → GoTrue admin delete +
   cascade; `is_admin` gating live.

**Acceptance**: login/register/reset/verify/delete work on all apps; Mary/Bob
see their existing saved words after the remap; old Directus tokens are
rejected by Flask.

**Progress (2026-08-05):** all steps ✅. The remap ran with the
`tmp/supabase-user-remap.py` tool (dry-run → apply → verify): 2,312
Directus-keyed `user_saved_words` duplicates were merged into their existing
UUID twins (forms/instances unioned with the production merge semantics) and
deleted, 1 `user_watch_history` duplicate was dropped (newer date/position
pulled into the twin), stale `user_saved_word_sync` rows with PK conflicts
were removed, and every remaining mapped row was re-keyed to `auth.users.id`.
`--verify` reports `mapped_numeric = 0` on all 16 tables; the 980 remaining
numeric rows are unmapped legacy owners (deleted users / `owner=0`) with no
`auth.users` row and are intentionally preserved. Mary/Bob spot-check:
saved words all UUID-keyed (Mary 2,186, Bob 4). Subscription/email lookups in
`utils_subscription.py` now return auth UUIDs (with an `auth.users` fallback
for post-GoTrue registrations) and tolerate legacy numeric ids. The saved-words
sweep/reconciler resolves Directus owners → UUIDs before writing, closing the
post-remap orphan gap. End-to-end verification (2026-08-05): email
confirmation/resend works, and Classic (Nuxt) registers new users through
Flask → GoTrue successfully. **Sub-phase 5.7 is COMPLETE.**

**Rollback**: revert Flask auth + client token sources; remap is reversible via
`user_id_map` (map back to Directus ids).

#### 5.8 — Classic Directus consolidation

**Goal**: Classic has zero Directus calls.

Steps:
1. Auth (done in 5.7), then user-data stores (`savedPhrases`, `settings`,
   `history`, `watchHistory`, `userLikes`, `savedText`), video components
   (`MediaSearchResults`, `YouTubeVideoCard`, `VideoAdmin`, `stats`),
   subscriptions, `delete-account` — one area at a time.
2. Each switch: retarget to the Flask endpoint, Mary/Bob regression.
3. Remove `DIRECTUS_URL`/`LP_DIRECTUS_TOOLS_URL` usage; monitor Classic
   traffic.

**Acceptance**: zero Directus references in Classic source; full feature
regression passes.

**Rollback**: revert the individual store/component.

**Progress (2026-08-05) — COMPLETE:**

New Flask endpoints (all Supabase, `is_admin`-gated except the public stats
and content reads):

- `routes/admin.py` — `GET/POST /admin/videos`, `PATCH/DELETE
  /admin/videos/<id>` (Directus-shaped rows, `tv_show`/`talk` objects,
  `filter[l2][eq]`/`[tv_show][eq]`/`[talk][eq]`/`[nnull]` filters),
  `POST/PATCH/DELETE /admin/tv-shows` + `/admin/talks`. Replaces VideoAdmin,
  YouTubeVideoCard admin actions, db-audit, ngram, phrase-survey,
  assign-lesson-videos, shows.js CRUD, ShowCard toggles.
- `routes/content.py` — Directus-compatible wrapper over the SPEC-038 content
  tables (`phrasebooks`, `resources`, `exams`, `pages`, `tutoring_kit`,
  `reading`, `drills`, `articles`, `subreddits`) with `filter[field][op]`,
  `sort`, `fields=*,tv_show`, `meta=filter_count`, `{ data: […] }` shapes, and
  admin-gated phrasebook CRUD.
- `routes/stats.py` — `GET /stats/video-counts` (`{ langCounts }`, replaces
  `count-all.php` for StatsComp) and `GET /stats/content-counts?l2=`
  (analytics page counts incl. Music/Movies/News).
- `routes/classic.py` — `/classic/dictionary/{edict,kengdic,hsk_cedict,wiktionary}`
  serving Directus-shaped rows from the local SQLite `dictionaries.db` (the
  same source the web/mobile dictionary API uses), and `/classic/feedback`
  storing the feedback form in a new `public.feedback` table (renamed in
  SPEC-156 §4.1.1 to `public.feedback_reports_youtube_videos`, with the old relation
  name temporarily retained as a security-invoker compatibility view during
  backend rollout; the HTTP adapter remains unchanged).
- `/video-tags` was ported from Directus to `youtube_videos.tags` (search tag
  cloud on all three apps).

**Added later (2026-10-16, SPEC-096):** `routes/admin.py` also carries the
video *ingestion* endpoints — `/admin/videos/add`, `/admin/videos/add-batch`,
`/admin/channels/resolve`, `/admin/channels/add`, `/admin/playlists/add` —
which fetch YouTube metadata, download the L2 transcript, populate the
lemmatization cache and score difficulty before writing the row. See
[SPEC-096](096-admin-video-ingestion.md).

Classic side: the `$directus` adapter is Flask-only (content/classicDict/stats/
adminVideo*/createShow/patchShow/deleteShow/postFeedback/deleteAccount helpers,
Flask-retargeted password reset); raw `get/post/patch/delete`, blob machinery,
`youtubeVideosTable*` helpers and `LP_DIRECTUS_TOOLS_URL` removed; every call
site updated; `directus_id` route/prop renamed to `db_id`.

**Known limitations (documented):** SPEC-038 did not migrate Directus *file*
assets, so `resources.thumbnail`/`drills.file` remain numeric file ids —
Classic falls back to no image for those two legacy pages. The `$directus`
injection name and `plugins/directus.js` filename are kept as legacy naming
(zero `DIRECTUS_URL`/`directusvps` references in source).

**Regression & follow-up fixes (2026-08-05, verified live on local dev +
production):**

- **Production `PYTHON_SERVER` regression**: a local-dev `127.0.0.1:5001`
  override from the 5.8 working tree was shipped, breaking every user-data
  call with loopback/CORS errors. Fixed by making `PYTHON_SERVER`
  environment-overridable with the production default
  (`lib/utils/servers.js` + nuxt.config `env`); local dev sets it in a
  gitignored `.env`.
- **Expired access-token storm**: restored sessions 401'd on every user-data
  call because stores/adapter used plain `axios` with a manual token,
  bypassing `@nuxtjs/auth-next`'s refresh interceptor. All authenticated
  calls now go through `$nuxt.$axios`/`app.$axios` (token auto-attached,
  expired tokens auto-refreshed from the stored refresh token). Plain axios
  remains only for public endpoints.
- **User name display**: Flask's GoTrue user shape only had camelCase
  `firstName`/`lastName`; Classic reads snake_case `first_name`/`last_name`
  (profile, top bar, dashboard, welcome toast). Both spellings are now
  returned, and `plugins/auth-user.js` (registered under `auth.plugins` so it
  runs after auth init) self-heals restored sessions from JWT `user_metadata`.
- **Logout links** in the top bar/cogwheel were gated on
  `$auth.user.first_name` existing — now gated on `loggedIn` only.
- **Notes rename/delete**: TextCard's action menu compared
  `Number($auth.user.id) === text.owner` (NaN for UUIDs) — now a string
  compare; same pattern fixed in Playlist.vue.
- **`user_notes_id_seq` drift**: the 5.4 backfill inserted explicit Directus
  ids, leaving the identity sequence at ~3 vs max(id)=20393, so note creation
  failed with a PK collision. One-time `setval(max(id))` applied; the backfill
  script now syncs the sequence. Audited all sequence-backed tables — only
  `user_notes` was affected.

**Verification status (2026-08-05):** grep gate clean (zero
`DIRECTUS_URL`/`directusvps`/`items/…`/raw `$directus` calls in Classic, web,
mobile source); endpoints exercised via Flask test client (admin gate 401/403,
video/phrasebook/show CRUD round-trips, stats, content wrapper, classic
dictionary, feedback, tag cloud); live regression on local dev + production —
login, profile (name display), notes CRUD incl. rename, watch history,
subscription check, explore-media page loads.

**Decision (2026-08-10):** admin-page browser regression (VideoAdmin, db-audit,
ngram, phrase-survey, assign-lesson-videos, phrasebook admin) is **not
required** and is removed from the 5.9 gate — Classic admin pages are out of
scope (the admin console, SPEC-060/ADR-0032, is the replacement path).

Remaining for full acceptance: the formal 5.9 cross-app matrix.

#### 5.9 — Test cycle → 30-day sunset window → teardown + decommission

**Goal**: prove the migration, observe it, then turn Directus off.

Steps:
1. **T-complete gate**: full cross-app test matrix (login, saved words, SRS,
   progress, settings, watch history, likes, playlists, notes, subscriptions,
   videos, search) on web/mobile/Classic with Mary/Bob + paid test accounts,
   **plus** the payment matrix in [SPEC-054](054-subscription-payment-testing.md)
   (S/W/P/A provider flows and backend/data-layer rows B1–B90), including
   free-trial/GoTrue enrollment, MailerLite sync, subscription id allocation
   and webhook idempotency, and delete-account cleanup (M1–M4, M6–M7).
2. **30-day window**: monitor error rates, reconcile diffs, and Directus
   traffic; require 7 consecutive days of zero Directus traffic.
3. **Teardown**: saved-words scaffolding teardown **complete** 2026-08-10 —
   sweep cron stopped, mirror/reconciler code removed, `user_saved_word_sync`
   + `saved_words_sweep_state` dropped (backed up), `saved_words` removed from
   `_USER_DATA_SYNC_FIELDS`.
4. **Decommission**: freeze writes, final full MySQL export archived off-box,
   cut DNS, remove Directus credentials from Flask `.env`, delete
   `directus_*`-dependent code paths.

**Acceptance**: sunset readiness checklist all green; decommission at T+30 with
an archived backup.

**Rollback**: not applicable (point of no return) — the archived backup and
`user_id_map` are the recovery artifacts.

**Sunset readiness checklist (all must pass during the 30-day window,
T-complete → T+30):**

- [ ] All three apps authenticate through Flask → GoTrue (no Directus auth).
- [ ] Every remaining table migrated with matching counts; user-data remapped
  to `auth.users.id`.
- [ ] Full cross-app test cycle passed (Mary/Bob + regression on all apps).
- [ ] Payment test matrix passed (SPEC-054 S/W/P/A + B1–B90), including
  free-trial/MailerLite enrollment for new GoTrue users.
- [ ] `user_subscriptions` / `user_acquisition` id allocation and webhook
  idempotency verified; duplicate grants impossible (M3/M4).
- [ ] Delete-account verified to remove subscription, acquisition, and
  `user_id_map` rows and to GDPR-forget the MailerLite subscriber
  (M6, resolved 2026-08-10).
- ✅ Legacy `/verification_email*` routes and `app_email_verification.py`
  removed; `auto_verify_email.py` (`verify_email@zerotohero.ca` support pipe)
  migrated to GoTrue admin + `grant_trial_and_enroll_mailerlite` (M5,
  resolved 2026-08-10).
- [ ] Zero `DIRECTUS_URL` / `directusvps` references in any app source.
- [ ] Zero Directus traffic for 7 consecutive days.
- ✅ Saved-words scaffolding removed (code + cron + tables, 2026-08-10;
  `user_saved_word_sync` / `saved_words_sweep_state` backed up as
  `*_backup_20260810` and dropped).
- [ ] Final Directus backup archived off-box; credentials removed from `.env`.

### Phase 6 — Post-Sunset

Embedding-based video search (pgvector), optional RLS (separate ADR), drop
legacy columns and old-id accept-and-map code.

## Edge Cases

- Old Nuxt/Classic stale blobs: no longer possible — current Nuxt/Classic
  source is on the row API and the blob reconciler was removed (WS-8,
  2026-08-10).
- User-id remap: every user table joins through `user_id_map`; orphan check
  (unmapped user ids = 0) after each migration.
- Video-ID remap: deterministic prefix function; count/join verification; keep
  old-id mapping view until decommission.
- Draft users must verify email before login (GoTrue blocks unconfirmed).
- Payments/Pro gating must be verified before decommission.
- New GoTrue signups must still receive the free trial and MailerLite
  enrollment (M1/M2).
- Delete-account must clean subscription/acquisition/`user_id_map` rows and
  GDPR-forget the MailerLite subscriber (M6, resolved 2026-08-10).
- Concurrent first purchase (success callback + webhook) must not create
  duplicate subscription rows (M3).

## Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Migration drags on / testing gaps | Medium | High | Parallel workstreams; T-complete gated on the test cycle; no fixed calendar |
| Auth import breaks passwords | Low (tested) | High | `$2y$` verified compatible; `user_id_map` for recovery; smoke import applied |
| Payments/Pro gating broken at sunset | Low | High | WS-6 before T-complete; SPEC-054 S/W/P/A + B1–B90 regression; id-allocation/idempotency fixes (M3/M4) |
| New users lose free trial / MailerLite enrollment after GoTrue cutover | High (already occurring) | High | Port trial + MailerLite hooks into the GoTrue flow (M1/M2) — **resolved 2026-08-10** on `/auth/verify-email`; SPEC-054 regression rows cover it |
| Delete-account leaves orphan rows or MailerLite subscribers | Medium | Medium–High | FK cascades verified 2026-08-09; MailerLite GDPR-forget added 2026-08-10 (M6, B55) |
| Legacy Directus verification code breaks decommission | Medium | Medium | Resolved 2026-08-10: routes + module removed; `auto_verify_email.py` migrated to GoTrue/Supabase (M5) |
| Video-ID remap errors | Medium | Medium | Deterministic prefix; count/join verification; old-id mapping view until decommission |
| Classic regressions while consolidating | Medium | High | One area at a time; Mary/Bob regression per sub-phase |
| Subs-search replacement not ready | Medium | Medium | pg_trgm interim; ship before WS-8 |
| Old Nuxt/Classic browser bundles linger | Low (resolved 2026-08-10) | Low | Current Nuxt/Classic source is on the row API (5.8); SPEC-034 verified zero blob I/O; no rollout signal needed — scaffolding teardown unblocked |

## Success Criteria

1. Every remaining table in Supabase with matching counts and zero orphaned
   user ids (after the 5.7 remap).
2. All three apps authenticate and use every migrated feature through Flask.
3. Zero Directus traffic for 7 consecutive days; decommission at T+30 with an
   archived final backup.
4. Zero planned downtime; every phase rolls back with a revert.
5. New GoTrue signups receive the free trial and MailerLite enrollment;
   payment/subscription backend rows (SPEC-054 B1–B90) pass against a
   disposable schema; delete-account cleans all user data (M1–M4, M6–M7).

## Dependencies

- `docs/specs/034-saved-words-supabase-migration.md` — pilot, scaffolding,
  conflict semantics
- `docs/specs/038-video-content-supabase.md` +
  `docs/adr/0021-migrate-video-content-to-supabase.md` — content data + ID
  contract
- `docs/adr/0023-proxy-supabase-auth-through-flask.md` — auth decision
- `docs/specs/024-consolidate-directus-calls.md` — Flask-as-single-gateway
- `docs/specs/054-subscription-payment-testing.md` — subscription/payment backend matrix
- `docs/specs/060-admin-console-user-management.md` — admin API + operational notes
- `docs/specs/041-delete-account.md` — delete-account flow to extend with cleanup
- `docs/arch/022-payment-subscription-mailerlite.md` — payment/subscription/MailerLite as-built
- `tmp/supabase-test/supabase-migrate.py`, `tmp/db-backup/`, and the SPEC-034
  migration tools — patterns and verification reference

## Operational Notes (post-migration learnings)

These are the Supabase-specific gotchas discovered while building SPEC-060's
admin console against the migrated database. They are the first things to
check when a new feature misbehaves against Supabase data.

### Identity has two layers — always resolve both

- `auth.users.id` (the JWT `sub` claim) is the canonical user id.
- `public.user_id_map` maps legacy Directus numeric ids ↔ auth UUIDs (plus
  email) for the ~75k imported users. Users registered after the GoTrue
  cutover exist only in `auth.users`.
- New endpoints must accept **both** forms (see
  `routes/admin_users.py::_resolve_user_id` and
  `utils_subscription.py::_user_by_email`). A UUID passes through; a numeric
  id is looked up in `user_id_map` first.

### `user_progress.l2` is ISO codes since 2026-08-04, but legacy rows may be numeric

The WS-3 backfill originally stored Directus language ids; the
2026-08-04 normalization switched the column to ISO codes (`'zh'`, `'ja'`…).
Do **not** pass `user_progress.l2` straight into `languages.id` lookups —
numeric rows must be mapped via `utils_user_data.lang_code_by_id`, and ISO
codes pass through untouched (`routes/admin_users.py::_progress_l2_code`
handles both). The same dual-form assumption applies anywhere else that
accepts legacy ids.

### `user_subscriptions.id` / `user_acquisition.id` converted to identity (2026-08-09)

The WS-6 backfill copied Directus ids explicitly, and both columns were
originally created without `bigserial`/identity — so inserts that omitted
`id` failed with `null value in column "id" ... violates not-null constraint`
(the acquisition-survey 500). Both are now `GENERATED BY DEFAULT AS IDENTITY`
with sequences set to `max(id)` (31,120 and 29,565). The `max(id)+1` manual
allocation and `pg_advisory_xact_lock` in `utils_subscription.add_subscription`
were removed; the database now assigns ids.

### Reference tables converted to identity (2026-08-09)

The following read/reference tables were converted from bare `bigint` id
columns to `GENERATED BY DEFAULT AS IDENTITY`, with each sequence set to
`max(id)` (empty tables start at 1): `articles`, `communities`, `drills`,
`exams`, `heroes`, `languages`, `pages`, `reading`, `resources`,
`subreddits`, `tutoring_kit`, `unavailable_videos`, and `youtube_channels`
(2026-08-09).

`youtube_videos` (1,045,422 rows) was converted the same day; the alter is
metadata-only (no table rewrite), and the sequence was set to `max(id)` =
140,000,015,875. `utils_content.create_video` now lets the identity column
assign ids instead of allocating `max(id)+1` manually.

`tv_shows`, `talks`, and `phrasebooks` were converted the same day, and
`utils_content.create_show` / `create_phrasebook` likewise let the identity
column assign ids. `user_subscriptions` and `user_acquisition` were converted
last; `utils_subscription.add_subscription` no longer allocates ids manually,
and `add_user_acquisition` (which already omitted `id`) now works.

No app-written tables remain pending.

In total, 19 tables were converted (13 read/reference + 6 app-written), each
with its sequence set to `max(id)` at conversion time.

### CORS is per-origin and server-side calls bypass it

Flask-CORS only adds headers for origins in `app.py`'s allowlist. Browser
fetches from a new client origin fail with a CORS error even when the request
would have succeeded; server-side fetches (e.g. NextAuth `authorize()`) have
no CORS and can mask this. When adding a client app (the admin console uses
`http://localhost:3100`), add its origin to the allowlist **and** verify the
browser request actually carries `Authorization` — the two failures look
identical from the console.

### JWT verification, admin gating, and refresh rotation

- Flask verifies Supabase access tokens on every authenticated request
  (ES256 via JWKS, HS256 fallback via `SUPABASE_JWT_SECRET`) — see ADR-0023.
- Admin routes gate on `app_metadata.is_admin` through
  `utils_auth.require_admin()`; never rely on client-side flags alone.
- Access tokens expire (~1h) and GoTrue refresh tokens rotate: concurrent
  refreshes with the same token 401, so a single-flight refresh is required
  (see `apps/web/src/components/api-client-provider.tsx` and
  `apps/admin/src/components/session-token-mirror.tsx`). A dead refresh token
  should clean-logout instead of retrying forever.
  On web, a 401 for the current bearer token with no refresh token follows
  the same cleanup path as a rejected grant. Anonymous requests and late
  responses from an older session cannot trigger that cleanup. Subscription
  checks keep the last confirmed plan only for the same signed-in account.

### psycopg2 placeholder errors are literal

`IndexError: tuple index out of range` from `cursor.execute` means the SQL has
more `%s` placeholders than the params tuple — not a data problem. After
fixing the count, verify **column order** too: a past bug cast `notes` as a
`timestamptz` because the second `coalesce(..., now())` sat on the wrong
column. Fake-cursor tests should assert both placeholder count and positional
alignment (see `test_admin_users.py::test_add_subscription_sql_matches_params`).

## Post-Migration Audit — Missed Items & Follow-ups (2026-08-09)

An audit of the payment/subscription pipeline after the WS-6/5.7 cutover found
several gaps that are not covered by the original workstreams, acceptance
criteria, or sunset checklist. Fixes/decisions are required before T-complete.

### M1 — Free trial is not granted in the GoTrue signup/verify flow (resolved 2026-08-10)

**Resolved 2026-08-10:** `/auth/verify-email` now calls
`utils_subscription.grant_trial_and_enroll_mailerlite(email)` after a
successful GoTrue verification (token-hash, email+token, and valid
access-token paths). The trial is granted only when the user has no
subscription row of any type (active, lifetime, or expired), and is inserted
with `status = 'active'` (2026-08-10).

The original caller of `give_free_trial_if_no_subscription_exists` was
`app_email_verification.process_verified_user`, reached only through the
legacy `POST /verification_email` routes and the DreamHost
`auto_verify_email.py` script. Those routes were removed and the support pipe
was migrated to GoTrue/Supabase in M5 (2026-08-10). Active clients register
and verify through `POST /auth/register` and `POST /auth/verify-email`
(GoTrue), which **did not grant a trial** before M1 was fixed.

**Impact**: new users who sign up after the GoTrue cutover get no 7-day free
trial.

**Required**: move the trial grant into the GoTrue signup/verify path (e.g.
after `/auth/verify-email` or on first confirmed login), or explicitly decide
to drop the free trial.

**Completed 2026-10-30:** both paths now grant it. `/auth/verify-email` covers
code entry; `POST /auth/session` covers confirmation-link signups, which GoTrue
confirms server-side and the web app then exchanges for a session. The link
path runs the same hook only when the user has no subscription row, so a
returning customer is never re-enrolled (that would rewrite their MailerLite
`role` from signup metadata). Measured before the fix: 373 of 1,483 confirmed
signups since 2026-09-01 (25%) had no subscription row and no MailerLite
subscriber. See ARCH-022 § Free Trial.

### M2 — MailerLite is absent from the migration scope (partially resolved 2026-08-10 — see audit below)

**Resolved 2026-08-10:** verified users are enrolled through the same
`/auth/verify-email` hook with `user_id` = auth.users UUID; the group is
`trial` when a trial was granted. MailerLite failures are logged and never
fail verification. The Directus-role `role` field has no GoTrue equivalent
for new users (falls back to metadata if present).

`SPEC-039` never mentions MailerLite. The mailing list is coupled to the
migrated code in three ways:

- New subscriber creation happens only in `process_verified_user` (same dead
  legacy path as M1), so **new GoTrue users are never added to MailerLite**.
- Existing MailerLite subscribers store `user_id` as a Directus numeric id;
  post-GoTrue users have auth UUIDs. No plan exists to migrate/reconcile the
  `user_id` custom field.
- `assign_mailer_lite_subscriber_to_group` only works for emails that already
  exist as MailerLite subscribers; for everyone else it fails silently.

**Required**: define MailerLite as part of the migration (subscriber creation
on GoTrue signup/verify, `user_id` field strategy, group sync verification,
and behavior when a subscriber does not exist).

#### M2 audit (2026-08-10) — MailerLite subscribers still have no GoTrue user ids

A full MailerLite audit of all nine Language Player groups (including
unsubscribed, bounced, and junk members) shows the M1/M2 hook is not
end-to-end yet:

- **16,067 unique subscribers** in the Language Player groups (17,499
  memberships before dedupe): **16,041 have a numeric Directus `user_id`,
  0 have a GoTrue UUID, and 26 have no `user_id` at all**.
- The `trial` group contains **5,223 members**: 897 active, 3,269
  unsubscribed, 1,044 bounced, 13 junk. Fourteen subscribers were created
  into `trial` between 2026-06-06 and 2026-08-04 — all via API with numeric
  Directus IDs, all now unsubscribed. Only `tester.mary@zerotohero.ca`
  (bounced, `user_id = null`) was created after the 2026-08-10 fix.
- **1,398 subscribers were created into LP groups between 2026-06-05 and
  2026-08-04**, all with numeric Directus IDs — the legacy pipeline kept
  running until the GoTrue cutover.
- Since the 2026-08-05 cutover, **no real Language Player signup has been
  added to MailerLite**: the only LP-group subscriber at cutover was
  one pre-cutover address (00:08, numeric ID `86190`, `disengaged`; address
  omitted — this repo is public),
  and the only post-fix one is the bounced test account.
- Root cause: the MailerLite `user_id` field is a **NUMBER** type, so it
  cannot store an `auth.users` UUID. The M1/M2 hook passes the UUID, but
  MailerLite drops it (`tester.mary` has `user_id = null`).

**Gap**: Language Player users on MailerLite are keyed by legacy Directus
numeric ids (or nothing), not GoTrue UUIDs, so MailerLite records cannot be
joined to the migrated identity layer.

**Backfill completed 2026-08-10:**

- Added a TEXT `auth_user_id` field in MailerLite (field id `1420757`) so
  `auth.users` UUIDs can be stored alongside the legacy NUMBER `user_id`.
- Wrote `zerotohero-python-server/backfill_mailerlite_auth_user_id.py`:
  sources the nine Language Player groups only (CZH groups are never used as
  a source; a subscriber in both an LP and a CZH group is still updated
  because they are also an LP user), across all statuses (active,
  unsubscribed, bounced, junk, unconfirmed), deduped by subscriber id.
- Mapping: numeric Directus `user_id` → `auth_user_id` via
  `public.user_id_map`, with a `lower(email)` fallback to `user_id_map` +
  `auth.users` (covers post-GoTrue signups).
- Counts: **58,185 memberships** across the nine LP groups → **51,840 unique
  subscribers**; **51,647 mapped via `user_id`**, **91 via email**,
  **51,738 updated** (batched `PUT`s to `connect.mailerlite.com`, 50 per
  call, 0 failures), **61 already correct** before the run. **41 remain
  unresolved** (test accounts such as `test.*@zerotohero.ca`, junk emails
  like `you@you.com`, and addresses absent from `auth.users`/`user_id_map`)
  — see the backup JSON under `/tmp/mailerlite_auth_user_id_backup_*.json`.
- `new_mailer_lite_subscriber` now writes `auth_user_id` (UUID) and keeps
  the legacy numeric `user_id` only when a Directus id is known;
  `grant_trial_and_enroll_mailerlite` passes `auth_user_id=user["id"]`.
- SPEC-054 B60 payload unit tests added; the live GoTrue trial smoke (new
  signup → MailerLite `trial` with a UUID) still needs a disposable user.

**Recommended fixes (needed before T-complete):**

1. ✅ Add a TEXT `user_id` / `auth_user_id` field in MailerLite (or convert
   the existing field) so UUIDs can be stored — done (`auth_user_id`).
2. ✅ Backfill existing subscribers via `public.user_id_map` (email
   fallback); 51,738 updated, 41 unresolved remain for manual review.
3. ✅ Update `new_mailer_lite_subscriber` to write the UUID (legacy numeric
   `user_id` kept only when known); group assignment verified by existing
   B61–B65 tests.
4. ⚠️ Reconcile LP groups after backfill (overlaps are documented in
   ARCH-022) and add a SPEC-054 regression asserting a new GoTrue signup
   appears in MailerLite `trial` with a UUID — unit payload tests added;
   live smoke still pending a disposable user.
5. ✅ Keep CZH subscribers out of the backfill scope — only the nine LP
   groups were enumerated; shared LP+CZH subscribers were updated via their
   LP membership.

### M3 — `user_subscriptions.id` allocation and webhook idempotency are not tested (resolved 2026-08-09)

**Resolved 2026-08-09:** `user_subscriptions.id` and `user_acquisition.id`
are `GENERATED BY DEFAULT AS IDENTITY` and `add_subscription` no longer uses
`max(id)+1` or the advisory lock. A partial unique index on
`user_subscriptions(payment_id)` (`where payment_id is not null and
payment_id <> ''`) is the idempotency key, `add_subscription` upserts with
`ON CONFLICT`, and `update_or_add_subscription` looks up an existing row by
`payment_id` first. Six pre-existing duplicate payment groups were resolved
(latest row kept, duplicates unlinked; backup:
`/tmp/subscription_idempotency_backup_20260810.json`).

The operational note documented `max(id)+1` with an advisory lock, but:

- The lock only guarded the id select inside `add_subscription`; the
  check-then-insert in `update_or_add_subscription` is not atomic, so two
  concurrent first purchases (success redirect + webhook) can still create
  duplicate rows.
- No unique constraint or idempotency key on `payment_id` /
  `payment_customer_id` is visible in the migration tooling or data layer
  (verify the DDL).
- Neither the WS-6 acceptance nor the 5.9 test cycle covers id allocation,
  concurrency, or duplicate webhook delivery.

**Required**: add these cases to the 5.9 cycle (see SPEC-054 B10–B14/B20–B29)
and decide on a unique index/idempotency key before relying on webhook retries.

### M4 — `user_acquisition.id` default is unverified (resolved 2026-08-09)

**Resolved 2026-08-09:** `user_acquisition.id` is now identity (sequence set
to `max(id)` = 29,565). `add_user_acquisition`'s id-less insert works;
`test_acquisition_survey_endpoint` passes against live Supabase, and the stale
Directus duplicate-key fixture was replaced with the Supabase success shape.

The WS-6 backfill inserts explicit Directus ids into `user_acquisition`
(`tmp/supabase-subscriptions-migrate.py`), but
`utils_subscription.add_user_acquisition` inserts without an `id`. If the
column has no `bigserial`/identity default (like `user_subscriptions`),
every acquisition-survey submission after the migration will fail with a null
violation. Verify the DDL and add a test.

### M5 — Legacy Directus-backed email-verification code still exists (resolved 2026-08-10)

**Resolved 2026-08-10:** the `/verification_email*` HTTP routes and
`app_email_verification.py` were removed — no active client used them.
`auto_verify_email.py` (the `verify_email@zerotohero.ca` DreamHost support
pipe) was rewritten to look up the user in `auth.users`, confirm their email
through the GoTrue admin API (`email_confirm: true`), and call
`grant_trial_and_enroll_mailerlite` so the trial + MailerLite enrollment
behave exactly like `/auth/verify-email`. `/acquisition_survey` now imports
`add_user_acquisition` from `utils_subscription` directly, and the legacy
fixture tests/template were deleted. No remaining code path writes to
Directus for verification. `test_auto_verify_email.py` covers the GoTrue
admin confirm + trial/MailerLite enrollment paths of the support pipe.

The removed module generated and stored verification codes in Directus
(`items/email_verification`) and activated users through `utils_directus`.
It was unused by active clients and would have written to a dead source
during decommission.

### M6 — Delete-account cleanup is not verified (resolved 2026-08-09/2026-08-10)

**Resolved 2026-08-09:** `user_subscriptions.user_id` and
`user_acquisition.user_id` were converted from `text` to `uuid`, orphan rows
(users not present in `auth.users`) were removed, and all three tables now
have `ON DELETE CASCADE` FKs to `auth.users`. `DELETE /auth/delete-account`
also cleans `user_id_map` explicitly. `utils_subscription` resolves legacy
numeric owner ids through `user_id_map` (with a payment-email fallback) so
Classic success callbacks keep working. MailerLite unsubscription is still
undefined — **resolved 2026-08-10**: `DELETE /auth/delete-account` now
GDPR-forgets the MailerLite subscriber via the connect API
(`/api/subscribers/{id}/forget`) before deleting the GoTrue user. The call is
best-effort: a MailerLite failure is logged and never blocks account
deletion.

`DELETE /auth/delete-account` only deletes the GoTrue user. SPEC-039/SPEC-041
assume “cascade” but there is no verification that:

- `user_subscriptions`, `user_acquisition`, and `user_id_map` rows are removed
  (FK cascade may not exist for all tables).
- The MailerLite subscriber is GDPR-forgotten (resolved 2026-08-10 — see
  above; B55 tests cover the forget call and failure isolation).

**Resolved 2026-08-10**: MailerLite cleanup semantics are GDPR-forget
(SPEC-041); a delete-account regression is added to SPEC-054 (B55) and the
5.9 cycle still needs the full cross-app run.

### M7 — 5.9 does not reference the payment test matrix (resolved 2026-08-10)

**Resolved 2026-08-10:** the 5.9 T-complete gate now references
[SPEC-054](054-subscription-payment-testing.md) (S/W/P/A provider flows +
B1–B90 backend/data-layer rows) as a prerequisite, including free-trial/
MailerLite enrollment, id allocation/idempotency, and delete-account cleanup.

### M8 — Sunset checklist is missing backend/mailer items (resolved 2026-08-10)

**Resolved 2026-08-10:** the sunset readiness checklist now includes the
payment test matrix (SPEC-054), free-trial/MailerLite enrollment, id
allocation/idempotency, delete-account cleanup + MailerLite unsubscribe, and
legacy `/verification_email*` removal.

## Open Questions

1. Subs-search replacement: pg_trgm interim or embeddings before sunset?
2. Classic PHP tools: which `LP_DIRECTUS_TOOLS_URL` endpoints are still used?
3. Classic legacy columns (`saved_hits`, `saved_collocations`, `bookshelf`,
   `history`): row-level or JSONB until Classic retires?
4. **Resolved 2026-08-10:** GoTrue owns email verification; trial +
   MailerLite hooks live on `/auth/verify-email` (M1) and in the migrated
   `auto_verify_email.py` support pipe (M5). (M1/M5)
5. **Resolved 2026-08-10:** rollout signal for old Nuxt/Classic browser
   bundles (for scaffolding teardown). Current Nuxt/Classic source is fully on
   the Flask row API since 5.8, and SPEC-034 verification found zero blob I/O /
   `user_data` PATCH calls in `zerotohero-nuxt` — old bundles are no longer
   tracked and scaffolding teardown is unblocked.
6. Anonymous-local merge on web first login: ship or keep server-wins?
7. **Resolved 2026-08-10:** the free trial is granted after `/auth/verify-email`
   via `grant_trial_and_enroll_mailerlite`; any existing subscription blocks it. (M1)
8. **Resolved 2026-08-09:** `user_acquisition.id` (and `user_subscriptions.id`)
   now have identity defaults; `add_user_acquisition` does not supply an id
   and works. (M4)
9. **Resolved 2026-08-09:** deleting an `auth.users` row cascades to
   `user_subscriptions`, `user_acquisition`, and `user_id_map` via `ON DELETE
   CASCADE` FKs. (M6)
10. Should MailerLite `user_id` custom-field values be migrated from Directus
    numeric ids to auth UUIDs, or replaced by email-only segmentation? (M2)
11. **Resolved 2026-08-10:** legacy `/verification_email*` routes +
    `app_email_verification.py` removed; `auto_verify_email.py` migrated to
    GoTrue/Supabase. (M5)
