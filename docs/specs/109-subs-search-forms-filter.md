# Feature Specification: Subs Search Forms Filter

## Metadata
- **Spec ID**: SPEC-109
- **Feature**: Subs search forms filter — All forms / lemma pills + multi-select dialog
- **Status**: complete
- **Created**: 2026-11-08
- **Revised**: 2026-12-07 — added "Result replacement" (one search per word,
  in-place enrichment refresh) after a duplicate-search / results-vanish bug.
- **ROADMAP Phase**: Media — Subtitle Search
- **See also**: [ARCH-038 — Inflectors](../arch/038-inflectors.md) — the `/inflect-*` engines that produce the Conjugations group, and the languages/limits behind them

## Overview
The subs-search quick filter bar (above the result list, on the dictionary entry's
Examples tab) has a forms filter. It shows **All forms** first, then the
dictionary lemma itself, then a **…** button. The button opens a multi-select
dialog — styled like the advanced search's category checklist — offering
**All forms**, **Lemma**, **Kana** (Japanese only), and **Conjugations**. The
selection decides which surface forms are sent as `terms` to `/subs-search`, so
a learner can search only a dictionary form, only its kana spelling, only its
conjugated forms, or any combination.

The filter replaces the old two-way "lemma / All forms" toggle, whose order and
binary model could not express partial form sets.

## User Stories
- As a learner, I want "All forms" first in the bar so the default choice is the
  leftmost, easiest target.
- As a learner, I want to search only the dictionary lemma so results aren't
  polluted by unrelated inflected forms.
- As a Japanese learner, I want to search only the kana reading of the head so
  kana-only subtitle lines are found.
- As a learner, I want to search only conjugated forms (without the lemma) so I
  see the word in actual use.

## How It Works in Classic (Nuxt)
Classic has no forms filter and no equivalent dialog; its subs search takes a
single term (`components/SearchSubsComp.vue`). The two-way exact-match toggle
was introduced in the Next.js rebuild.

## How It Works in GO (React Native)
Not applicable (legacy). The fresh mobile app ports the same forms filter in
`apps/mobile/components/video/SubsSearchResults.tsx`.

## Implementation Plan

### Route
No route changes. The filter lives inside `SubsSearchResults`, embedded in the
dictionary entry tabs (`apps/web/src/components/dictionary-entry-tabs.tsx`,
`apps/mobile/components/dictionary/DictionaryEntryTabs.tsx`).

### Data Flow
1. The entry's forms are built once per word by `useInflectedSearchTerms`
   (`apps/web/src/hooks/use-inflected-search-terms.ts`,
   `apps/mobile/hooks/use-inflected-search-terms.ts`): head + written variants
   (alternate script, Japanese kana, Chinese scripts), plus conjugated forms
   from the Python `/inflect-*` endpoints.
2. The hook exposes the form groups the dialog needs: `headTerm`, `kanaTerm`
   (Japanese only, null when absent or identical to the head), and
   `inflectedTerms` (conjugations + corpus-discovered surface forms). `allTerms`
   stays the fully pruned list used for "All forms" and highlighting.
3. Selecting forms runs `buildFormSearchTerms(allTerms, groups, selected)`
   (`packages/utils/src/search-terms.ts`): an empty selection returns
   `allTerms`; otherwise the union of the chosen groups is pruned with the same
   substring rules as `reduceSearchTerms`, and the head is only forced in when
   the learner selected it.
4. The component joins the result with commas into the existing
   `terms=` query parameter of `GET /subs-search`. Selecting a subset of the
   last fetched term set is served from a local cache (no request); a wider
   selection re-queries. The first query waits until step 1 has resolved, and a
   term set that only grows afterwards refreshes the results in place — see
   [Result replacement](#result-replacement-one-search-per-word).

### Selection Semantics
Category-list semantics (matching `label.all_categories` behavior):

- An **empty selection means All forms**, and the "All forms" checkbox shows
  checked.
- Checking a group unchecks "All forms". Unchecking the last group restores it.
- Checking **every available group** normalizes back to All forms, so the
  summary never says "all" while the data says otherwise.
- The dialog edits a **draft**: checkboxes only change the draft. **Apply**
  commits the draft and closes; **Reset** restores All forms immediately; closing
  without Apply discards the draft.
- Changing to a different word resets the selection to All forms.

### Components
- `apps/web/src/components/video/subs-search-results.tsx` — `selectedForms`
  state, `formsFilterGroup` (All forms / lemma / **…**), `formsDialog`
  (checkbox list with per-group term counts, Reset/Apply), subset cache.
- `apps/mobile/components/video/SubsSearchResults.tsx` — the same filter and
  dialog using the native sheet dialog.
- `apps/web/src/hooks/use-inflected-search-terms.ts` — exposes `kanaTerm`,
  `inflectedTerms`; imports the shared inflection-endpoint map.
- `apps/mobile/hooks/use-inflected-search-terms.ts` — now fetches conjugations
  (previously written forms only), matching web.
- `packages/utils/src/search-terms.ts` — `INFLECTION_ENDPOINTS`,
  `inflectionEndpoint`, `entryKanaForm`, `SearchFormGroup(s)`,
  `buildFormSearchTerms`; covered by `search-terms.test.ts`.

### API Endpoints
- No new endpoints. Reuses `GET /subs-search?terms=…&l2=…` with the selected
  forms as the comma-separated `terms` value, and the existing `/inflect-*`
  endpoints to build the conjugations group.

### States
- **Loading**: the forms group is hidden until the form list resolves
  (`formsLoading` or fewer than two forms); the content pills stay usable.
- **Empty**: the nav bar (forms group + content pills) stays visible so the
  learner can widen the selection.
- **Error**: unchanged (error text only). A failed *refresh* of results that
  already belong to the current word keeps those results on screen (the failure
  is logged); only a failed first search replaces the results with the error.
  Keep the text inset from the panel edges, with no second error card. The
  filters stay available. On narrow mobile screens, give forms, content
  filters, and advanced search room to wrap without competing for one row.
- **Edge cases**: a selected group with no terms (e.g. conjugations before they
  load) falls back to the head so the request never stalls; only Japanese shows
  the Kana row, and only when the kana differs from the head; the Conjugations
  row appears only when the language has conjugated forms; the **…** button is
  highlighted whenever a custom (non-all, non-lemma) selection is active.

## Result replacement (one search per word)
The Examples tab must not replace a result set the learner is already reading.
Two rules produce that guarantee:

1. **No search before the form list resolves.** `SubsSearchResults` waits while
   `formsLoading` is true. Searching earlier can only query the entry's head
   (`terms=rituels`), and the resolved list would immediately trigger a second,
   wider search — two requests and a skeleton flash for a word the learner never
   changed. The inflection fetch is therefore bounded (10 s) so `loading` always
   resolves and the examples can never be stuck on the skeleton.
2. **A term set that only grows is an enrichment refresh, not a new search.**
   When the resolved conjugations arrive, or `TokenizedText` reports a
   corpus-discovered surface form (SPEC's "other" category), the new `terms`
   set is a superset of the fetched one. The refreshed pool replaces the visible
   one in place: the list stays on screen (no skeleton), the playback modal stays
   open, and the selected video is restored by `youtube_id` because the new
   matches can re-rank the pool. A failed enrichment keeps the previous results.

Everything else — a different word, a form selection, advanced filters — is a
new search: the playback modal closes and the selection goes back to the top of
the new list. The skeleton only appears when the panel has no results for the
current word, so even a user-initiated re-search of the *same* word keeps the
previous results up until the new ones land.

Diagnostics (info level, `NEXT_PUBLIC_LOG_LEVEL=3`): `[subsSearch] search
deferred until forms resolve`, `[subsSearch] forms resolved`,
`[subsSearch] forms filter` (with `enrichment`), `[subsSearch] results applied`.

## Internationalization
- New key: `label.forms_to_include` ("Forms to include") — dialog title and the
  **…** button's accessible name.
- Reused keys: `msg.all_forms` ("All forms"), `label.lemma` ("Lemma"),
  `word.kana` ("Kana"), `title.conjugations` ("Conjugations"). No new strings
  for the pill labels, so the quick bar and dialog share one source.

## Testing
- Unit: `packages/utils/src/search-terms.test.ts` covers `entryKanaForm`,
  `inflectionEndpoint`, and `buildFormSearchTerms` (all/lemma/kana/conjugated,
  pruning, empty-group fallback).
- Manual web: open a Japanese entry → toggle lemma → open **…** and select Kana
  only → Apply; results only match kana lines; Reset restores All forms.
- Manual mobile: same flow in the sheet dialog; confirm conjugations appear for
  inflectable languages (e.g. English, Japanese) and that the row is absent for
  Chinese.
- Manual web (result replacement): open a French entry's Examples tab with
  `NEXT_PUBLIC_LOG_LEVEL=3` and watch the console — exactly one
  `/subs-search` request, sent after `[subsSearch] forms resolved`, and no
  skeleton flash after the rows appear. When a corpus-discovered form arrives
  the console shows `enrichment: true` and a second request while the rows stay
  on screen.

## Open Questions
- None.


## Advanced search checklist correction (2026-12-22)

- The accordion heading (Shows/Categories to include) only expands or collapses
  its list. The right-side master is a separate text action button (Deselect all when
  unrestricted, Select all otherwise) that toggles selection even while the
  list is collapsed, without changing expansion. Only individual options use
  checkboxes. No duplicate master row.
- Unrestricted (All) is distinct from an explicit empty selection (None).
  Deselect all clears every explicit choice and yields zero results, without
  sending an empty filter to the server. Select all restores unrestricted
  results and checks every listed row. Clicking an individual row from All
  deselects only that ID; reselecting the final missing listed row restores
  unrestricted. Partial selection shows the Select all action.
  Explicit partial filters include selected known IDs only; unrestricted All
  additionally includes uncategorized or unlisted results. No selection means
  zero results, not an omitted API constraint.
- Applying/resetting a filter may never reuse cached results fetched under a
  different show, category, exclusion, learning language, entry or result limit.
  Checklist category options stay available while the result pool is narrowed.
- Keep the forms/content pills compact and Advanced as an accessible icon-only
  button with an active indicator; wrap naturally on narrower layouts.
- Keep All forms and the ellipsis in the visible forms group; Lemma, kana,
  and conjugations remain in the existing checklist with count badges. When
  a custom selection is active, show the selected literal form next to the
  ellipsis for one form (e.g. *pasé*), or the selected/available unique form
  count for multiple or zero forms (e.g. 2/41 or 0/41). The dialog button's
  accessible label includes that summary. Keep the left All forms pill as a
  one-tap reset; it remains inactive while the summary is active. A full
  selection restores the plain ellipsis. The summary is presentation only and
  never changes the selected terms, query, or cache key (2026-12-23 polish).


## Individual form selection (2026-12-22)

This revision supersedes the original group-only selection semantics and inline lemma pill above.

- The visible "All forms" count is the actual unique literal forms available,
  including forms optimized out of the default substring query. The optimized
  default remains an internal detail. Use the actual headword instead of "Lemma".
- Accordion groups expose actual form checkboxes. Group master checkboxes
  union/remove the group's terms (mixed when partially selected); overlapping
  strings share selection state. Apply sends the explicitly selected literal
  strings exactly once rather than pruning them. Subtitle matching remains
  the endpoint's existing substring matching.
- Reset or the toolbar default restores the dynamic optimized set. No selected
  literal forms means zero results/no query, not a hidden fallback to default.
  Closing without Apply discards the draft, as before.


## Script variant grouping (2026-12-22)

- A written variant is not a conjugation. The headword checkbox follows the current display-script preference.
  An expandable Writing variants group underneath provides the actual simplified
  and traditional spellings, labelled by script when dictionary metadata (or
  canonical CEDICT/CC-Canto fields) identifies them. Default includes both. Identical spellings are represented
  once because they are the same literal subtitle term.
- Other actual written variants and Japanese kana are direct spellings;
  only the inflection endpoint's forms belong in Conjugations. Corpus-only
  discoveries that aren't known script variants or inflections are Other.
- A restricted literal-form selection is a separate cache scope. Selecting
  感觉 alone or 感覺 alone sends only that spelling and gets its own result
  limit, while All forms searches both. Backend continua n-gram matching and
  literal line recheck preserve the characters without script conversion.
