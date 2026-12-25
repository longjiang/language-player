# SPEC-060: Admin Console — User Management

## Metadata
- **Spec ID**: SPEC-060
- **Feature**: Admin console web app (`apps/admin`) with user management
- **Status**: complete
- **Created**: 2026-08-09
- **Updated**: 2026-11-10 — email-verification status and a manual "Verify
  email" action; accounts with no user-data rows (no `user_settings` row)
  render instead of failing with a 500
- **Previously updated**: 2026-11-03 — permanent user deletion (Danger zone) added
- **Previously updated**: 2026-10-22 — `/` redirects to `/analytics` (SPEC-100)
- **ROADMAP Phase**: Phase 10: Admin Console
- **See also**:
  - `docs/adr/0032-admin-console-app.md` — why a separate admin app
  - `zerotohero-nuxt/pages/admin/manage-subscriptions.vue` — Classic's subscription admin page (reference)
  - `zerotohero-python-server/routes/admin_users.py` — new backend API

## Overview

Language Player previously had no dedicated admin surface in the new stack:
Classic had a small `/admin` area for subscriptions and content, but the
Next.js app had no equivalent, and there was no way to look a user up by
arbitrary information or see their learning data in one place. This spec adds
a standalone admin console at `apps/admin` that is only reachable by
administrators (`app_metadata.is_admin = true` in Supabase Auth). It starts
with user management: search, profile overview, subscriptions, learning
progress, saved words, watch history, likes, playlists, notes, phrases,
bookshelf, SRS, settings, and acquisition source — plus grant / change /
remove actions for subscriptions.

## User Stories

- As an admin, I want to search users by email, name, phone, auth UUID,
  legacy Directus id, payment email/id/customer id, or subscription id, so I
  can find any account without knowing their exact email.
- As an admin, I want to see a user's subscriptions, progress, saved words,
  history, and library data on one page, so I can answer support questions
  quickly.
- As an admin, I want to grant, change, or remove a user's subscription, so I
  can fix billing issues without touching the database.
- As an admin, I want to permanently delete a user account (and everything it
  owns) from the user page, so I can honour erasure requests and clean up
  spam/test accounts without touching the database.
- As an admin, I want to be the only kind of user who can log in, so the
  admin surface never leaks to regular accounts.

## How It Works in Classic (Nuxt)

Classic's admin tools (`zerotohero-nuxt/pages/admin/*`) are plain pages gated
by a client-side `$adminMode` flag. `manage-subscriptions.vue` calls
`POST /admin/update_or_add_subscription` and
`GET /admin/check_user_subscription?email=…` with the user's own auth token —
those two legacy endpoints are **not** gated by `require_admin()` server-side.
The new admin console does **not** use those endpoints; it uses new routes in
`routes/admin_users.py` that verify the Supabase JWT `app_metadata.is_admin`
claim on every request.

> Security note: the two legacy subscription endpoints in
> `zerotohero-python-server/routes/subscriptions.py` are still unauthenticated
> at the server level for Classic compatibility. Gating them (or retiring
> them once Classic is archived) is tracked as follow-up work in ADR-0032.

## Backend API (`routes/admin_users.py`)

All routes require `Authorization: Bearer <Supabase access token>` with
`app_metadata.is_admin = true`; otherwise Flask returns 401/403.

| Method | Route | Description |
|---|---|---|
| GET | `/admin/users/search?q=&limit=` | Substring search across auth.users (id, email, phone, first/last name), user_id_map (legacy id, email), and user_subscriptions (id, payment email/id/customer id, notes). Returns compact user rows with subscription summary, saved-word count, watch count, and total hours. |
| GET | `/admin/users/<user_id>` | Full profile (auth + legacy ids, admin flag, dates, email-verification state as `emailConfirmedAt`) plus subscriptions, per-L2 progress, saved words (totals, per-L2 counts, recent 50 with contexts), watch history (recent 30), likes, playlists, notes, phrases, bookshelf, history, SRS, settings, and acquisition survey. Accepts a legacy Directus numeric id too. |
| POST | `/admin/users/<user_id>/subscriptions` | Grant a subscription. `type` is required (`monthly` / `annual` / `lifetime` / `trial`); `expires_on` is auto-computed from the plan when omitted; optional `status`, payment fields, and `notes`. |
| DELETE | `/admin/users/<user_id>` | Permanently delete the account: GoTrue admin delete (cascades every `auth_user_id`-owned row) + best-effort MailerLite GDPR-forget. Four guards can refuse it — see § Danger zone. Accepts a legacy Directus numeric id too. Returns `{success, userId, email}`. |
| POST | `/admin/users/<user_id>/verify-email` | Confirm the user's email on their behalf via the GoTrue admin API (`email_confirm`), then run the trial + MailerLite hook. Idempotent. See § Manual email verification. |
| PATCH | `/admin/users/<user_id>/admin` | Grant (`{"isAdmin": true}`) or remove (`{"isAdmin": false}`) a user's admin privilege. Fetches the current GoTrue `app_metadata`, merges `is_admin`, and persists via the GoTrue admin API. Admins cannot demote themselves (400). |
| PATCH | `/admin/subscriptions/<id>` | Change subscription fields. When `type` changes and `expires_on` is not supplied, the expiry is recomputed from the new plan. |
| DELETE | `/admin/subscriptions/<id>` | Remove a subscription entirely. |

Subscription writes reuse `utils_subscription.add_subscription` /
`update_subscription` / `delete_subscription`, so MailerLite group assignment
and the existing `user_subscriptions` row shape are preserved.
### Manual email verification

Admins can confirm a user's email address from the Overview tab instead of
waiting for the user to click the confirmation link. `POST
/admin/users/<user_id>/verify-email` calls the GoTrue admin API with
`{"email_confirm": true}`, then runs the same trial + MailerLite hook as
`/auth/verify-email` and the `verify_email@zerotohero.ca` support pipe
(`auto_verify_email.py`, SPEC-039 M5). A manually verified account therefore
ends up in the state of one that used the link: email confirmed, 7-day trial
when the user has no subscription of any type, MailerLite enrollment.

The action is idempotent. The endpoint checks `auth.users.email_confirmed_at`
first: an already-confirmed address returns `alreadyVerified: true` with no
GoTrue call and no enrollment. The trial hook is self-limiting too — it only
grants when the user has no subscription — so a retry cannot double-grant.

The profile shows **Email status** from `emailConfirmedAt`, which is
`auth.users.email_confirmed_at`. Do not use `confirmedAt` for this: Supabase
generates that column as `LEAST(email_confirmed_at, phone_confirmed_at)`, so a
phone-verified user would read as email-verified.

`verify_user_email()` returns `{success, userId, email, emailConfirmedAt,
alreadyVerified}`; 404 when the user does not exist, 400 when the account has
no email address (phone-only signup), 500 when GoTrue refuses or is
unreachable. The route logs the target email, `already_verified`, and the
calling admin.


## Admin App (`apps/admin`)

### Stack

- Next.js 16 + Turbopack, React 19, Tailwind v3 with the shared semantic
  design tokens (CSS variables copied from `apps/web`).
- NextAuth v5 (beta.31) with a single Credentials provider. Login calls
  Flask `POST /auth/login`; the authorize step rejects any user whose
  `isAdmin` claim is false (`admin_only` error), so only administrators can
  establish a session.
- Login separates **"the backend failed"** from **"the credentials were
  rejected"**. A `5xx` from Flask (or a network failure reaching it) raises
  `auth_unreachable`; only a `4xx` renders `error.invalid_credentials`. This
  is safe because Flask passes GoTrue's status through — a bad password is
  `400` and a rate limit is `429`, never a `5xx`. Before this, every non-OK
  response was `return null`, so an unreachable Supabase Auth (`502`) was
  displayed as a wrong password; see ADR-0046 § Amendment 2026-09-25.
- `src/proxy.ts` (Next.js 16 proxy, the renamed middleware) protects every
  route and redirects unauthenticated visitors to `/login`.
- `next-intl` with `useT()` for every UI string. Admin-only keys live in
  `translations.csv` (source of truth) and are regenerated into
  `packages/shared/locales/*.json`; the app currently renders English.
- Logging goes through `src/lib/logger.ts` with the `[LP Admin]` prefix and a
  `NEXT_PUBLIC_LOG_LEVEL` switch, matching the project-wide convention.

### Pages

- `/login` — credentials form; shows a specific message when the account is
  valid but not an administrator, and a distinct one when the auth backend
  (Flask → GoTrue) cannot be reached.
- `/users` — user search dashboard (was `/` until SPEC-099 added the
  three-group navigation shell; `/` now redirects to `/analytics` per
  SPEC-100's 2026-10-22 amendment). One query box
  searches all supported fields; results show name, email, plan/admin badges,
  saved-word count, watch count, hours, and creation date. Rows link to the
  user page.
- `/users/[id]` — user detail page with four tabs:
  - **Overview**: profile (email, phone, IDs, dates, acquisition source,
    email-verification status with a manual "Verify email" action), subscription
    manager (grant/edit/remove dialogs), SRS summary, settings
    presence, and admin-privilege control (grant/remove admin with a confirm
    dialog; self-demotion is disabled), plus the Danger zone card that
    permanently deletes the account.
  - **Learning Progress**: per-L2 table with level, time watched, weekly goal.
  - **Saved Words**: totals, per-L2 breakdown, and the 50 most recent words
    with their saved contexts.
  - **Recent Activity**: watch history, likes, playlists, notes, phrases,
    bookshelf, and history counts/lists.

### Subscription manager

The grant and edit dialogs expose plan, status, payment processor, payment
id, customer id, payment email, expiry date, and notes. Granting with an
empty expiry auto-computes it from the plan; editing recomputes expiry when
the plan changes and the admin does not override the date. Removal requires
an explicit confirm dialog. All mutations re-fetch the user detail so the
summary badges stay correct.

## Danger zone: permanent user deletion

The Overview tab ends with a **Danger zone** card whose **Delete user** button
opens a confirmation dialog. The admin must type the user's email address
before the destructive button enables — the same type-to-confirm idea as
SPEC-041, but keyed to the account being deleted so a wrong-account click
cannot be confirmed by muscle memory.

Deletion is **permanent** and reuses the user-initiated semantics from
SPEC-041: Flask calls GoTrue `DELETE /auth/v1/admin/users/<id>`, which cascades
to every `public` row whose `auth_user_id` references `auth.users` (learning
data, subscriptions, acquisition, affiliate/payment rows — SPEC-039 M6), and
GDPR-forgets the MailerLite subscriber first, best-effort. Anything that only
referenced the old text `user_id` and has no `auth_user_id` FK is left as an
orphan, exactly as with user-initiated deletion.

Before the irreversible call, Flask enforces four guards. Each refusal returns
`{"error": "<english>", "code": "<code>"}` so the console can render a
translated message (the admin app maps `code`; `error` is the fallback):

| Code | Status | Rule |
|---|---|---|
| `self_deletion` | 400 | An admin cannot delete their own account from this screen (same reasoning as the self-demotion block). |
| `target_is_admin` | 400 | Demote the account first. Prevents accidentally wiping another administrator. |
| `active_subscription` | 409 | A `monthly`/`annual` row with a `payment_customer_id` and a future `expires_on` is still auto-renewing. Remove or cancel it first (SPEC-041 / SPEC-054 B54 parity). Expired and lifetime rows do not block. |
| `affiliate_history` | 409 | The user is an affiliate with commission or statement history. `affiliate_commissions` and `affiliate_statements` reference `affiliates` with `ON DELETE RESTRICT`, so the delete would fail with an FK violation; deactivate the affiliate instead. |

Unlike `/auth/delete-account` (which proceeds when the subscription read
fails, so a database hiccup can never brick a user's own erasure), the admin
endpoint **refuses** when it cannot read the subscription state (500, nothing
deleted): deleting an account Stripe is still billing starts a payment dispute,
and an admin can simply retry.

On success the console shows a toast and navigates back to `/users`, because
the detail page no longer has anything to load. The Flask route logs the
deleted id, its email, and the calling admin; refusals log their code.



69 admin keys were added through `scripts/add-translation-key.mjs`, then
`scripts/sync-translations.mjs csv-to-json` regenerated
`packages/shared/locales/*.json`. Existing keys (`action.search`,
`title.subscription`, `subscription.monthly`, …) are reused where possible.

The Danger zone (2026-11-03) added 9 more keys the same way (`label.danger_zone`,
`action.delete_user`, `msg.delete_user_warning`, `msg.delete_user_type_email`,
`msg.user_deleted`, `msg.cannot_delete_self`, `msg.delete_user_demote_admin`,
`msg.delete_user_cancel_subscription`, `msg.delete_user_affiliate_history`).
Reused: `action.cancel`, `action.confirm_deletion`, `msg.delete_account_irreversible`.

`error.auth_unreachable` was added later by the same route, with all 18
locales (the list was trimmed 31 → 18 by SPEC-063). It is app-agnostic and is
reused by `apps/web` for the same condition, so it lives in the shared locale
files rather than in an admin-only namespace.

## Deployment & Run

```bash
cd apps/admin && nvm use 22 && npm run dev   # port 3100
```

Env vars (see `apps/admin/.env.local.example`):

- `NEXT_PUBLIC_API_URL` — Flask backend (local default `http://127.0.0.1:5001`)
- `AUTH_URL` — `http://localhost:3100` locally
- `AUTH_SECRET` — random string ≥ 32 chars in production

The admin app is part of the npm workspace, so `npx turbo dev`,
`npx turbo typecheck`, and `npm run build:check -w apps/admin` work from the
repo root. Only users whose Supabase `app_metadata.is_admin` is `true` can
log in, and every Flask admin endpoint independently re-verifies that claim.

### Admin development on other LAN devices

The dev server must permit its current LAN hostnames to load Next.js client chunks and HMR, as the web app already does. Detect non-internal local IPv4 addresses at startup and allow explicit bare-host additions via `ALLOWED_DEV_ORIGINS` (comma-separated); never use a blanket wildcard. Without this, a server-rendered login form may appear but hydration is blocked and submission resets the form. In development, browser requests to a loopback Flask base URL use the admin app's same-origin `/api/python` proxy, limited to its admin, affiliate, channels, TV shows, talks, video count and refresh API paths. Auth.js server-side requests still use the configured Flask base directly. Production URLs, cookie isolation, CSRF and all backend role checks remain unchanged. Restart admin dev after changing the network address or settings; use the Mac's current LAN address (not the tablet's localhost).

### Session cookies are namespaced (`lp-admin.*`)

Browsers scope cookies by **host, not port**, so `apps/web` (`localhost:3000`)
and `apps/admin` (`localhost:3100`) share one cookie jar in local development.
Both apps use Auth.js, whose default cookies are named `authjs.*`. Left at the
defaults, the second app to sign in overwrites the first app's session cookie;
because each app has its own `AUTH_SECRET`, the surviving JWT cannot be
decrypted by the other app — so signing into admin silently signs web out (and
vice versa), and admin's log shows
`JWTSessionError: no matching decryption secret`.

`apps/admin/src/auth.ts` therefore overrides the three cookies it uses:

| Purpose | Cookie (HTTP / HTTPS) |
|---|---|
| Session JWT | `lp-admin.session-token` / `__Secure-lp-admin.session-token` |
| CSRF token | `lp-admin.csrf-token` / `__Host-lp-admin.csrf-token` |
| Post-login callback | `lp-admin.callback-url` / `__Secure-lp-admin.callback-url` |

The prefix is derived from `AUTH_URL`, matching Auth.js's own HTTPS defaults.
`apps/web` intentionally keeps the `authjs.*` defaults: existing web sessions
stay valid, and `apps/web/src/proxy.ts`'s cookie-presence check keeps reading
the same name. In production the two apps are on separate hosts, where cookies
are already isolated; this change makes local development match production.
`apps/mobile` is unaffected — it stores its tokens in SecureStore, not in
browser cookies, so its session never shares a jar with either web app.

Restart the admin dev server after changing the auth/cookie config — Next's
HMR does not reload the Auth.js module, so the running server keeps serving the
old cookie names.

**Upgrading with an old admin session:** a browser that signed into admin
before this change still holds an admin-issued `authjs.session-token` (30-day
expiry). `apps/web/src/proxy.ts` only checks that the cookie exists, so it
treats that stale cookie as a web session and redirects `/login` back into the
app. Visit `/logout` on web once after upgrading (or clear the site's cookies)
to remove it; admin itself ignores the old cookie.

## Operational Notes

### Raw fetches need the session token mirror

`authenticatedFetch` reads the access token from `lib/auth-tokens.ts`, which
is populated by `SessionTokenMirror` during render. Without it every admin
API call goes out with no `Authorization` header and Flask answers 401.
The mirror also owns single-flight refresh and clean sign-out on a dead
refresh token.

### Flask CORS must allow the admin origin

`zerotohero-python-server/app.py` allows `http://localhost:3100` and
`http://127.0.0.1:3100` for local dev. A deployed admin origin must be added
to that allowlist, or browser requests will fail with a CORS error while
login (which happens server-side in NextAuth) keeps working.

### Subscription grants hit shared-util pitfalls

Granting a subscription revealed three latent bugs in
`utils_subscription.add_subscription`, all fixed in 2026-08-09:

1. The INSERT had more `%s` placeholders than params → psycopg2
   `IndexError: tuple index out of range`.
2. The second `coalesce(%s::timestamptz, now())` was on `notes` instead of
   `payment_date`, so text notes failed the timestamp cast.
3. `user_subscriptions.id` has no auto-increment default (WS-6 backfill),
   so inserts must assign `max(id)+1` explicitly under an advisory lock.

The endpoint also passes `status` through (default `draft` when absent), so
admin grants persist the status shown in the dialog.

### Progress `l2` values may be codes or ids

`user_progress.l2` stores ISO codes since 2026-08-04, but legacy rows can be
numeric Directus language ids. The detail endpoint maps numeric ids to codes
and passes ISO codes through untouched.

### Accounts with no user-data rows must still render

A newly registered account that has never signed in — commonly one whose
email is still unconfirmed — has no `user_settings`, progress, saved-word,
watch-history, or other `public.*` rows. `utils_user_data.get_settings` returns
`None` for a missing row rather than a `(None, None)` pair, so the detail
endpoint treats it as `{"settingsV2": null, "settingsClassic": null}` and
returns the profile with empty sections; callers must not unpack the helper's
return value directly.

This was a 500 before 2026-11-10: `GET /admin/users/<id>` raised
`cannot unpack non-iterable NoneType object` and the console rendered that
Python message in place of the profile. The blast radius was not limited to
unverified accounts — 36,257 of 78,073 live accounts had no `user_settings`
row at the time, because most accounts never save settings. Regression test:
`test_admin_users.py::test_get_user_detail_for_account_with_no_user_data`.

The detail route now also logs a full traceback (`traceback.print_exc()`) with
its `[admin_users] … failed: …` line, so a future 500 has a stack trace
server-side; the JSON error body still carries the exception text.

### Debug action logging

At `NEXT_PUBLIC_LOG_LEVEL=3` (default in dev), `ActionLoggerProvider` emits
`[LP Admin] action=...` lines for navigation, clicks, form submits (with
entered field values), field changes, and keyboard activation. Password
fields are never captured. See `docs/specs/039-full-database-migration-supabase.md`
for the Supabase-specific operational notes these fixes were learned from.

### Admin privilege changes take effect on the next token

`app_metadata.is_admin` is read from the JWT by `require_admin()`, but JWTs are
issued at login/refresh. After demoting a user, their **current** access token
stays valid until it expires (~1h) or they refresh; a newly signed-in (or
refreshed) session is immediately denied. The UI and endpoint both block
self-demotion so the last admin can't lock themselves out.

## Open Questions

- Should the legacy `/admin/update_or_add_subscription` and
  `/admin/check_user_subscription` endpoints be gated with `require_admin()`
  now, or after Classic is archived? (Tracked in ADR-0032.)
- Which admin surfaces should come next: content moderation (videos/shows),
  dictionary health, payment logs, or the remaining user account actions?
  — content management shipped as [SPEC-099](099-admin-content-management.md);
  analytics shipped as [SPEC-100](100-admin-signup-analytics.md);
  transactions shipped as [SPEC-101](101-admin-transactions.md);
  affiliates and coupons are proposed in [SPEC-102](102-affiliates-and-coupons.md)
  (draft; requires an ADR-0032 amendment for the affiliate login surface);
  permanent user deletion shipped 2026-11-03 (§ Danger zone); the payment log
  viewer and a password-reset action are still open.
- Should the deleted user's MailerLite subscriber be forgotten by the admin
  path with a different (`role`/group) semantic than SPEC-041's GDPR-forget,
  e.g. a "do not contact" suppression instead of an erasure, for accounts
  removed for abuse rather than at the owner's request? Currently the admin
  path reuses the GDPR-forget for parity. (Open — no behaviour depends on it.)
