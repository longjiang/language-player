# ADR-0064 — One shared SRS store per app shell, consumed by the header and pages

**Date**: 2026-12-16
**Status**: accepted
**See also**: [ADR-0040 — Harden the web SRS sync outbox](0040-srs-sync-outbox-hardening.md), [SPEC-066 — SRS Review Page](../specs/066-srs-review-page.md)
**Source**: `apps/web/src/providers/srs-provider.tsx`, `apps/mobile/contexts/SrsContext.tsx`, `apps/web/src/components/layout/saved-words-button.tsx`, `apps/mobile/components/layout/SavedWordsButton.tsx`

## Context

`useSrs()` used to own an independent React state instance at every callsite.
Each instance loaded from the local store and hydrated with its own
`GET /srs`, so the review page, the saved-words page and a dictionary card's
status-dot fallback each saw a different copy of the deck. That was
acceptable while the review data was only displayed by the page that owned
it.

The app-header Saved Words bookmark (formerly the Review button, SPEC-066)
needs the current language's due-card count on every screen. Calling
`useSrs()` inside the header would:

1. add another `GET /srs` to every page load (against ADR-0040's one-time
   hydration rule);
2. never observe a rating submitted by the review page's separate instance,
   so the badge count would be stale; and
3. let the saved-words status dots diverge from the review page's counts.

Sharing only the header's snapshot through storage events would require a
second store implementation on each platform.

## Decision

1. **One provider owns the existing SRS state per app shell.** On web,
   `SrsProvider` is mounted in the `[l1]/[l2]` layout; on mobile, in the
   root layout above both the navigator and `PortalHost` (revised 2026-12-17).
   The mobile dictionary popup renders saved-word status dots at the portal
   host, outside the tabs tree. This shares one deck with the header and
   screens and starts hydration even on non-tab routes. The provider keeps the existing
   `useSrsStore()` implementation (local storage, `GET /srs` hydration,
   pending ops/sync, reconciliation, undo, cap handling) unchanged.
2. **`useSrs()` becomes the provider's context consumer.** The review page,
   the saved-words page and `DictionaryEntryCard`'s status-dot fallback use
   this shared hook. There is no per-header fetch or per-card fetch.
3. **The header Saved Words bookmark reads global state, not a private deck.** It
   combines the shared SRS store with the existing saved-words, review
   settings and subscription contexts, and derives the total due count with
   the existing `useReviewCounts` hook and `countDeckStates` (due-today
   semantics). The bookmark remains actionable when the total is zero;
   its destination is Saved Words (revised 2026-12-27, SPEC-066).

## Consequences

- The SRS data is hydrated once per shell mount, not once per consuming
  surface. Status dots and the header counts update from the same state
  immediately after a rating, undo or sync merge.
- Every `useSrs()` consumer must be rendered inside the shell provider. Tests
  that render a consumer in isolation supply `SrsProvider`.
- The provider is client state only; the web language shell remains static
  (ADR-0051). Changing language pair remounts the shell and re-hydrates, as a
  navigation to a pair's review page did before.
- Sync, storage and reconciliation behavior are unchanged (ADR-0040,
  SPEC-066).
