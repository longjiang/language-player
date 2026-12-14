# ADR-0063 — Every authenticated request acquires the session token through one primitive

**Date**: 2026-12-14
**Status**: accepted
**See also**: [ADR-0023 (proxy Supabase Auth through Flask)](0023-proxy-supabase-auth-through-flask.md), [SPEC-062 (saved-words sync debugging)](../specs/062-saved-words-sync-debugging.md), [SPEC-065 (EPUB progress sync)](../specs/065-epub-progress-sync.md), [SPEC-090 (image reader)](../specs/090-image-reader.md)
**Source**: `apps/web/src/lib/auth-tokens.ts`, `apps/web/src/lib/authenticated-fetch.ts`, `apps/web/src/components/api-client-provider.tsx`, `apps/web/src/auth.ts`

## Context

Web keeps the Supabase/GoTrue token pair in NextAuth's JWT cookie and mirrors it
client-side in `lib/auth-tokens.ts`, so raw `fetch` callsites (the reader's
progress pull, the shelf, watch history, subscription status, channel
preferences, AI chat, PayPal capture) can attach `Authorization` without going
through the axios api-client.

**NextAuth resolves the session asynchronously.** On the first commit
`useSession()` reports `status: 'loading'`, so the mirror — populated during
render from `session.user.accessToken` — is still empty. A mount effect that
fires in that commit therefore read `accessToken === null` and sent the request
anyway. Observed on `/[l1]/[l2]/epub` (2026-12-14):

```
GET /epub-books   → request carried NO Authorization header
                  → 401 {"error": "Missing or invalid Authorization header"}
GET /books        → 200   (this caller waits for the session: 352ac7787)
```

Two consequences, both silent:

1. **The first request of every page load is unauthenticated.** For the reader's
   progress pull that is the *only* attempt in a load, so a position saved on
   another device was never adopted on a fresh load — the feature SPEC-065
   exists for simply did not run.
2. **The per-caller fix does not scale.** Every new callsite had to learn the
   same lesson: saved words (SPEC-062), the shelf (SPEC-090 / `352ac7787`), and
   then the epub pull. Each fix was correct and each left the next caller
   exposed.

A second, smaller failure sat next to it: with no way to see `exp`, an idle tab
that outlived its access token sent an already-expired token, ate the 401, and
only then refreshed and retried — one guaranteed failed request per expiry
window.

## Decision

**One acquisition point: a callsite never has to know about session timing.**
`authenticatedFetch()` owns the whole problem.

1. **Wait for the session, do not guess.** `lib/auth-tokens.ts` gains
   `waitForAccessToken()` and `setSessionLoading()`. When the mirror is empty
   and NextAuth is still resolving, the request waits — bounded by
   `SESSION_TOKEN_WAIT_MS` (5 s) — and is then sent with the token. The wait
   settles immediately when the session is not loading, so a signed-out visitor
   is never delayed and still gets the anonymous request it always got.
2. **Publish the session status where the token is already published.**
   `ApiClientProvider` calls `setSessionLoading(status === 'loading')` next to
   the `setAuthTokens()` it already runs during render (the same pattern that
   fixed the axios race, documented in that file).
3. **Refresh before expiry, not after the 401.** The mirror records `exp`
   (decoded from the token), and `authenticatedFetch` renews a token within
   `TOKEN_REFRESH_SKEW_MS` (60 s) of expiry through the provider's existing
   single-flight refresh. The 401 → refresh → retry path stays as the backstop
   for a token the client believes is valid and the server does not.
4. **`ApiClientProvider` remains the only token owner.** It is the only writer
   of the mirror and the only implementation of the refresh grant; nothing else
   may decode a token, call `/auth/refresh`, or wait for `useSession` in order to
   make a request.

## Consequences

### Gained

- The whole class is fixed at once, including callsites not yet written: any
  code that uses `authenticatedFetch` is race-free by construction. Verified on
  `/[l1]/[l2]/epub`: the mount pull went from `401` (no header) to
  `200 {"count":6}`, so the remote position is adopted on the first frame.
- No new failed requests per expiry window: the proactive renewal means a
  long-lived dev tab stops producing the 401/refresh/retry dance every hour.
- The bound is explicit, so a stuck NextAuth session read cannot hang a request
  (`SESSION_TOKEN_WAIT_MS`), and a flapping refresh cannot loop (one attempt
  per request, plus the single 401 retry).
- Signed-out behaviour is unchanged, including for the anonymous paths that
  legitimately call these endpoints.

### Costs / limits

- A request issued before the session resolves now waits (up to 5 s) instead of
  returning a 401 immediately. That is the intended trade: a request that would
  have failed now succeeds.
- The client still cannot see a *server-side* revocation (a token GoTrue no
  longer accepts keeps a valid-looking `exp`); that still costs one 401 +
  refresh + retry.
- **Not addressed: cross-tab refresh races.** GoTrue rotates refresh tokens, so
  two tabs (or the server-side `jwt` callback plus a tab) refreshing with the
  same token can make the second grant fail with `invalid_grant`; the provider
  currently treats that as a dead session and signs out. It has not been
  observed in practice, so it is recorded here as a follow-up to instrument
  first (add logging around a failed grant and a re-check of the session before
  `endSession()`), not something to change blind.

## Alternatives rejected

- **Let each callsite wait for the session** (the `useShelf` approach, repeated).
  Correct per caller, and the bug keeps coming back — that is the pattern this
  ADR exists to end.
- **Treat the mount 401 as normal** and rely on a later retry. That is exactly
  how the remote reading position came to be silently skipped on every load.
- **Long-lived or non-expiring tokens in development.** The failure is an
  *absent* token during session resolution, not an expired one, so this would
  not fix it — and a dev-only token lifetime is a configuration difference that
  hides production behaviour.
- **A client-side refresh timer.** It burns refresh grants against a rotating
  token, and with several tabs open it makes the rotation race worse. Renewing
  at request time (and on the existing 401 path) is enough.
- **Fixing only the axios api-client.** Half the callsites in the readers use
  raw `fetch`; the race would remain on exactly the paths that matter here.
