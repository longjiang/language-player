# SPEC-125 — Popup Dictionary Shows the Clicked Word's Own Entry

## Metadata

- **Spec ID**: SPEC-125
- **Feature**: The token popup dictionary also looks up — and shows — the clicked surface form's own dictionary entries, not only its lemma's, so a homograph is not silently replaced by its lemma's sense. Applies to every popup surface: web, mobile and the Chrome extension.
- **Status**: complete (web + mobile, 2026-12-04; Chrome extension, 2026-12-09 in `d1cb34943`) — extension items SPEC-135 EXT-1 / EXT-3
- **Created**: 2026-12-04
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Governing decisions**: [ARCH-007](../arch/007-nextjs-dictionary-architecture.md) (dictionary lookup + lemmatizer schema), [ARCH-017](../arch/017-tokenization-batch-lookup-pipeline.md) (batch lookup, which already pre-fetches surface forms)
- **Related specs**: [SPEC-114](114-tokenized-dictionary-surfaces.md) (tokenized L2 text inside dictionary surfaces — unrelated surfaces, same popup), [SPEC-084](084-mobile-selection-dictionary.md) (the mobile popup's other feature work), [SPEC-132](132-popup-dictionary-all-lemmas.md) (extends this selection rule to every lemma analysis, and replaces `mergePopupEntries` with `mergePopupEntryGroups`), [SPEC-135](135-chrome-extension-web-parity.md) (Chrome extension parity program — the extension's popup is EXT-1/EXT-3)
- **Files**:
  - Web: `apps/web/src/components/dictionary-popup.tsx`
  - Mobile: `apps/mobile/components/dictionary/DictionaryPopup.tsx`
  - Chrome extension (`d1cb34943`): `apps/chrome-extension/src/components/DictionaryCard.tsx` (rendered by `page-dictionary-frame.tsx` for both the transcript panel and the page reader)
  - Shared: `packages/utils/src/popup-entries.ts` (+ `popup-entries.test.ts`)

## Overview

The popup looks a tapped token up **through its lemma**. That is right for the
common case — `manges` → `manger`, `食べます` → `食べる` — but a surface form can
also be a dictionary head in its own right, with an unrelated sense. The
lemmatizer resolves it to the lemma and the popup then shows only the lemma's
entry, silently replacing the word the learner is reading.

The reported case (French, 2026-12-04):

| | |
|---|---|
| Tapped token | `liasse` in *la liasse de billets que lui tend Cécile* |
| Popup header | `liasse`, `Lemma: lier` |
| Cards shown | `lier` — *to link; to associate; to thicken* (verb) |
| Missing | `liasse` — *wad, bundle (e.g. money)* (noun) — the sense actually in the sentence |

Cause, confirmed against the live API and the data — not a hypothesis:

- `POST /dictionary/lookup {text:"liasse", l2:"fr"}` returns **two** exact
  entries for `liasse`: `w2168170835` (noun, *wad, bundle (e.g money)*) and
  `w1131297675` (verb, *first-person singular imperfect subjunctive of lier*).
  `lier` is `w1592463628` (verb).
- `data/lemmatization-lists/lemmatization-fr.txt` maps the surface `liasse` to
  a single lemma, `lier` (line `lier	liasse`) — the imperfect-subjunctive
  reading. Wiktionary's separate noun head is never reported as a lemma.
- The web popup built its lookup list as `[...lemmas, token.text]` and stopped
  at the **first** text that produced entries, so `lier` won and `liasse` was
  never queried. Mobile already merged the surface form's results, but appended
  them after the lemma's with no mention in the docs.

## Decision

When the primary lookup resolved through a lemma, the popup **also** looks the
clicked surface form up and **appends** its entries below the lemma's cards,
deduplicated by entry id.

- **Ordering: lemma first, surface appended.** The wording, the header's
  `Lemma:` line, and the leading card of every word stay exactly as they were.
  This is mobile's existing order, now deliberate and documented. (A
  surface-first order was considered and rejected: it would put noise cards
  ahead of the right sense for very common homographs.)
- **No sense filtering.** Every exact entry for the surface form is shown,
  including Wiktionary form-of entries. This is what mobile showed already, and
  it keeps the rule simple and predictable. The cost is accepted below.

## Behavior

### Web (`dictionary-popup.tsx`)

1. Primary lookup unchanged: lemma texts first, then the surface text, through
   the cache and, on a miss, the single-word `/dictionary/lookup` (which may
   fall back to fuzzy/LLM and translates definitions to L1). The text that
   produced the entries is recorded as `primaryText`.
2. **New:** when `primaryText` is a lemma (`primaryText !== token.text`), the
   surface text is looked up **exactly**:
   - read the shared cache (`baseCode(l2Code)` key — the key `TokenizedText`
     populates);
   - on a miss, `bulkLookupWords([{ text, l2Code: baseCode }])` →
     `/dictionary/lookup-batch`, which is SQL-exact: no fuzzy match, no LLM
     generation. A confirmed miss is negative-cached, so the next popup does
     not re-request it.
3. The two lists are merged by the shared merge helper — `mergePopupEntries`
   at the time of this change, since replaced by `mergePopupEntryGroups`
   (SPEC-132) — lemma entries, then surface entries, deduplicated by id.
4. **L1 translation:** surface entries always come from the batch cache, which
   is English-only. When `l1 != en`, the popup's existing background upgrade now
   translates the surface text too (`lookupL1Text`), merging translations by
   entry id, and skips the request when every displayed id is already cached.
   Translations never block the cards.
5. The `POPUP-LOOKUP` info-level log gains `primary=` and `surface=` (entry ids
   and heads), so which list a card came from is visible in a console log
   rather than inferred.

When no lemma entry exists, the surface form is the primary lookup and the
existing rich path (exact → fuzzy → LLM) is unchanged — a word missing from the
dictionary still gets a generated card.

### Mobile (`DictionaryPopup.tsx`)

Behavior is **unchanged**: the popup already merges the surface form's results
after the lemma's (`primaryResults` then `surfaceResults`) and translates the
merged list. This spec records that as the intended behavior, switches the merge
to the shared `mergePopupEntries` helper (so ordering/dedupe cannot drift), and
extends the popup's `POPUP-LOOKUP` log with the surface group.

One deliberate divergence is left in place: mobile's surface contribution falls
back to the rich single-word chain (`fuzzy`/LLM) when the batch has no exact
entry, while web is exact-only. Web must not run an LLM generation on every
popup of an inflected word; mobile keeps its existing fallback untouched.

### Chrome extension (`DictionaryCard.tsx`) — implemented (`d1cb34943`, SPEC-135 EXT-1/EXT-3)

The extension is **not yet at parity**: it builds the right text list
(`[...token.lemmas, token.text]`) but stops at the first text whose cache or
network lookup returns entries, so the lemma's cards replace the surface form's
instead of preceding them. The same `DictionaryCard` serves both the transcript
side panel and the page reader (through `page-dictionary-frame.tsx`), so one fix
covers both surfaces.

Required when implemented — detail in SPEC-135 §EXT-1:

1. Cache pass over every text with no short-circuit, then one exact
   `/dictionary/lookup-batch` request (`bulkLookupWords`, negative-cached) when
   the surface text is still missing.
2. Merge the lemma groups and the surface group with the shared
   `mergePopupEntryGroups` (SPEC-132): lemma order preserved, surface last,
   deduped by entry id.
3. Translate every contributing group for a non-English L1 (SPEC-135 EXT-3).
4. Extend the `POPUP-LOOKUP` log with `surface=` (SPEC-135 EXT-4).

## Accepted trade-off — extra cards on inflected words

Because the surface lookup is unfiltered, any surface form that Wiktionary
indexes as its own head gains cards **below** the correct lemma card. Wiktionary
indexes *most* inflected forms, so this is common on Latin-script languages, not
just on homographs:

| Token | Lemma card (stays first) | Appended surface cards |
|---|---|---|
| `liasse` | `lier` — to link | `liasse` — wad, bundle; *imperfect subjunctive of lier* |
| `porte` | `porter` — to carry | `porte` — door, gate |
| `fait` | `faire` — to do | `fait` — fact; *past participle of faire* |
| `manges` | `manger` — to eat | `manges` — *second-person singular present indicative/subjunctive of manger* |
| `a` | `avoir` — to have | `a` — letter A; name of the letter A; *alternative form of elle*; *form of avoir* |
| `est` | `être` — to be | `est` — east |

`liasse`, `porte`, and `fait` are the wins this spec is for. `manges` (a
redundant form-of card on an ordinary verb form), `a` and `est` are the cost,
accepted knowingly: the leading card is unchanged, and the learner can ignore
the extras. Mobile has shipped this behavior for French since the surface merge
landed; web now matches it. Filtering the appended list (drop form-of and
letter-name entries, or require a different part of speech) is listed as an
open question rather than guessed at here — it would remove the `manges`/`a`/
`est` noise while keeping `liasse`/`porte`/`fait`.

## Non-goals

- Not reordering the popup or leading with the surface form.
- Not filtering or ranking the appended entries.
- Not changing the `Lemma:` header line, the AI explanation, the context
  sentence, external search, phrase cards, or saved words.
- Not changing the single-word `/dictionary/lookup` chain (exact → fuzzy → LLM)
  or the lemma data/lemmatization tables.
- Not the Chrome extension's *other* popup surfaces (AI explanation, context
  sentence, external search, phrase cards, saved words) — the extension's
  remaining popup parity work is tracked in SPEC-135, not here.

## Acceptance criteria

| # | Criterion |
|---|---|
| G1 | Tapping `liasse` in a French line renders a `liasse` card (noun, *wad, bundle*) **in addition to** the `lier` card, with `lier` still first. |
| G2 | The appended cards are exact head matches only on web and the Chrome extension: a surface form that is not a dictionary head adds no card and triggers no fuzzy/LLM call (the batch endpoint is exact SQL; a miss is negative-cached). Note that Wiktionary indexes most inflected forms as heads, so many inflections do add a form-of card — that is the accepted behavior, not a miss. |
| G3 | An entry id present in both lists renders once. |
| G4 | When the lemma lookup finds nothing, the surface form is still looked up through the existing rich path — behavior unchanged. |
| G5 | With a non-English L1, appended cards are shown with L1 definitions (background upgrade), and the cards render immediately without waiting for it. |
| G6 | `POPUP-LOOKUP` logs `primary=` and `surface=` (ids + heads) at info level on every platform (web, mobile; the extension adds the same line when it ships — SPEC-135 EXT-4). |
| G7 | Mobile order and behavior are unchanged: lemma cards, then surface cards. |
| G8 | The shared merge helper (`mergePopupEntryGroups`, SPEC-132) is covered by unit tests (order, dedupe by id, entries without an id, no input mutation). |
| G9 | Chrome extension (`d1cb34943`, SPEC-135 EXT-1/EXT-3): tapping `liasse` in a tokenized page or transcript renders the `liasse` card after the `lier` card from an exact batch lookup, and a non-English L1 sees every contributing group translated. |

## Implementation

| Piece | File | Commit |
|---|---|---|
| Shared merge helper + tests | `packages/utils/src/popup-entries.ts`, `popup-entries.test.ts` | `a1764fcbd` |
| Web popup: surface lookup, merge, L1 upgrade, log | `apps/web/src/components/dictionary-popup.tsx` | `a1764fcbd` |
| Mobile popup: shared merge, surface-group log, comments | `apps/mobile/components/dictionary/DictionaryPopup.tsx` | `8e5fa2521` |
| Chrome extension popup: surface group, exact batch, merge, L1 upgrade, log | `apps/chrome-extension/src/components/DictionaryCard.tsx` | `d1cb34943` (SPEC-135 EXT-1/EXT-3) |

Web and mobile typecheck (`npx turbo typecheck --filter=@langplayer/web`,
`--filter=@langplayer/mobile`, `--filter=@langplayer/utils`) and the helper's
unit tests pass. The popups have no component-test harness, so their wiring is
verified by the `POPUP-LOOKUP` log (`primary=` / `surface=`) on a real popup
open rather than by an automated test.

## Open questions

1. **Filtering the appended list.** Dropping `… of <lemma>` form-of entries and
   single-letter letter-name entries would remove the `a`/`est` noise while
   keeping `liasse`/`porte`/`fait`. Needs a rule that survives non-English
   definitions and CJK, and a decision on whether a homograph's rare sense is
   worth showing at all.
2. **Aligning mobile on exact-only.** Web is strict (`/dictionary/lookup-batch`);
   mobile keeps its rich fallback. Aligning would remove mobile's fuzzy/LLM
   surface cards for words no dictionary contains.

The Chrome extension parity question that used to sit here is now in scope: the
extension popup's surface group is SPEC-135 EXT-1/EXT-3, and its implementation
status is tracked there rather than as an open question.
