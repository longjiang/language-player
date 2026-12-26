# SPEC-132 — Popup Dictionary Looks Up Every Lemma Analysis

## Metadata

- **Spec ID**: SPEC-132
- **Feature**: The token popup dictionary looks every lemma analysis up, in the tokenizer's order, instead of stopping at the first one — so French `fréquente` shows both `fréquent` (adjective) and `fréquenter` (verb), not just the first. Applies to every popup surface: web, mobile and the Chrome extension.
- **Status**: complete (web + mobile, 2026-12-08; Chrome extension, 2026-12-09 in `d1cb34943`) — extension items SPEC-135 EXT-1 / EXT-2
- **Created**: 2026-12-08
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Governing decisions**: [ARCH-007](../arch/007-nextjs-dictionary-architecture.md) (§ Lemmatizer Schema — `lemmas[]` is always an array and exists precisely to carry homograph analyses such as French `lit` → `lire` | `lit`; § Popup Entry Selection), [ARCH-017](../arch/017-tokenization-batch-lookup-pipeline.md) (batch lookup pre-fetches every lemma and surface form), [ARCH-016](../arch/016-server-tokenization.md) (token schema — "the first lemma in the array is the primary analysis")
- **Related specs**: [SPEC-125](125-popup-dictionary-surface-entry.md) (the popup also shows the clicked surface form's own entries — this spec extends the same selection rule to the other lemma analyses), [SPEC-135](135-chrome-extension-web-parity.md) (Chrome extension parity program — the extension's popup is EXT-1/EXT-2)
- **Files**:
  - Shared: `packages/utils/src/popup-entries.ts` (+ `popup-entries.test.ts`)
  - Web: `apps/web/src/components/dictionary-popup.tsx`
  - Mobile: `apps/mobile/components/dictionary/DictionaryPopup.tsx`, `apps/mobile/components/TokenizedText.tsx`
  - Chrome extension (`d1cb34943`): `apps/chrome-extension/src/components/DictionaryCard.tsx`

## Overview

> **Update (2026-12-11, SPEC-139):** Spanish now exercises this path with a
> second analysis for audited adjectival participles (`estampado` →
> `estampado` + `estampar`, `disecada` → `disecado` + `disecar`). The popup
> already looks up every entry in `lemmas[]`; no popup change was needed.


The popup resolved a tapped token to **one** lookup text and showed that text's
entries. Since SPEC-125 it also appends the clicked surface form's own entries,
but the lemma side still stopped at the first text that produced results.
`lemmas[]` is not a ranked list of one word's spellings — it is a list of
different words the token can be, and the popup dropped all but the first.

Reported case (French, 2026-12-08, web popup):

| | |
|---|---|
| Tapped token | `fréquente` |
| Popup header | `fréquente`, `Lemma: fréquent, fréquenter` |
| Cards shown | `fréquent` — *frequent* (adj); `fréquente` — *… of fréquenter* (verb) |
| Missing | `fréquenter` — *to frequent, to go to (a place)* (verb) |

The header already named two lemmas while only one of them had been looked up.

## Evidence (2026-12-08, local Flask on `127.0.0.1:5001`)

```
POST /lemmatize-normalized {text:"La presse fréquente ces lieux.", l2:"fr"}
  token "fréquente" → lemmas: ["fréquent", "fréquenter"]
```

Both are real dictionary heads, so the missing card is not a data gap:

```
POST /dictionary/lookup-batch {words:[fréquent, fréquenter, fréquente] (l2:fr)}
  fréquent   → w2033322249  adj   exact
  fréquenter → w752724218  verb  exact   ← never requested by the popup
  fréquente  → w2760018035  verb  exact
```

Root cause, read from the code and confirmed by those two responses: the web
popup built `[...lemmas, token.text]` and then **broke out of the loop at the
first text with entries** (`break; // use first matching cached result`, and the
same break after the network lookup). `fréquent` is queued by `TokenizedText`,
so it always won and `fréquenter` was never queried. Mobile had the same gap
for a different reason: `TokenizedText` passed only `lemmas[0]` to
`DictionaryPopup` as a single `lemma` string, so the other analyses never
reached the popup at all.

## Decision

The popup looks up **every lemma analysis** and then the clicked surface form,
and renders the groups in that order.

- **Order: lemmas in the tokenizer's order, surface last.** `lemma[0]` is the
  lemmatizer's primary analysis (ARCH-016), so the leading card of every word is
  unchanged. SPEC-125's surface-after-lemma rule still holds.
- **Each lemma is looked up exactly** (`/dictionary/lookup-batch` on web; the
  offline exact table, then the batch, on mobile) so a lemma that is not a
  dictionary head adds nothing instead of a generated card. Mobile keeps its two
  existing SPEC-125 divergences for the same texts: the offline substring
  fallback for scriptio-continua languages, and the rich single-word lookup for
  the surface form.
- **The rich chain (exact → lemma → fuzzy → LLM) runs on the primary analysis
  only**, so a word missing from the dictionary still gets a card, but a popup
  never fires one LLM generation per alternative analysis.
- **Deduplication by entry id stays.** An entry that is both a lemma and the
  surface form (`mètre` → `mètres`) renders once. The merge is now
  `mergePopupEntryGroups([...])` in `packages/utils/src/popup-entries.ts`, which
  replaced SPEC-125's two-group `mergePopupEntries`; ordering and dedupe live in
  one tested place so web, mobile and the Chrome extension cannot drift.
- **Non-English L1:** the background upgrade translates every group that
  contributed cards from the cache/batch (each lemma as well as the surface
  form), and still never blocks the cards.

### Web (`dictionary-popup.tsx`)

1. Cache pass over every lemma text and the surface text — no short-circuit.
   The cache is read under the mounted L2 code and its base code, because
   `TokenizedText` enqueues under `baseCode(l2Code)`.
2. One `/dictionary/lookup-batch` request for the texts still missing (exact,
   SQL-only, negative-cached on a miss).
3. The primary lemma keeps the rich single-word chain when it still has no
   entries; secondary analyses never run it.
4. Groups are merged with `mergePopupEntryGroups` and logged in `POPUP-LOOKUP`.

### Mobile (`DictionaryPopup.tsx`, `TokenizedText.tsx`)

1. `TokenizedText` now passes `lemmas` (all analyses of the tapped token) in
   addition to `lemma`; the popup keeps `lemma` for callers that only have the
   primary form.
2. The offline exact lookup, the segmentation fuzzy fallback, and the batch
   request all run over the same text list (lemmas, then surface), so every
   analysis gets a group.
3. The primary analysis keeps the rich fallback; the surface form keeps
   mobile's existing rich fallback (SPEC-125 § Open questions, unchanged).
4. The header's `Lemma:` line lists every analysis, joined with `, ` — the same
   wording the web popup already showed.

### Chrome extension (`DictionaryCard.tsx`) — implemented (`d1cb34943`, SPEC-135 EXT-1/EXT-2)

The extension has the bug this spec fixed on web: `DictionaryCard` iterates
every lemma text but keeps only the first text that returns entries (a `break`
on the first cache hit and another on the first network hit), then dedupes that
one group locally. The second analysis is never rendered even though the token
carries it, and the same card backs both the transcript and the page reader.

Required when implemented — detail in SPEC-135 §EXT-1/§EXT-2:

1. One entry group per lemma text, in tokenizer order, then the surface form's
   group (SPEC-125).
2. Merge with `mergePopupEntryGroups`; dedupe by entry id.
3. Secondary analyses resolve from the exact batch only; the rich chain runs on
   the primary analysis alone.
4. Translate every contributing group for a non-English L1.
5. `POPUP-LOOKUP` logs `lemmas=` and the per-text `groups=`.

## Accepted trade-off — extra cards for alternate analyses

Any token whose lemmatizer returns several analyses now shows cards for each of
them. That is the point (`fréquente`), but it also means a language whose
lemmatizer reports alternative morphological readings (Arabic, Turkish, Russian,
Persian) shows those alternatives too. They are ordered after the primary
analysis and deduplicated by id, so the leading card never changes; the extra
cards are visible below it. This is accepted knowingly — the alternative was to
guess which analyses are "the same word", which is language-specific work with
no data to support it today.

## Non-goals

- Not changing the tokenizer or the lemma data/lemmatization tables.
- Not reordering cards within a group, filtering form-of/letter-name entries, or
  re-ranking analyses (still open in SPEC-125).
- Not changing the rich chain itself (`exact → lemma → fuzzy → LLM`).
- Not the Chrome extension's *other* popup surfaces (AI explanation, context
  sentence, external search, phrase cards, saved words) — the extension's
  remaining popup parity work is tracked in SPEC-135, not here.

## Acceptance criteria

| # | Criterion |
|---|---|
| G1 | Tapping `fréquente` in a French line renders a `fréquenter` card (verb) in addition to the `fréquent` card, with `fréquent` still first. |
| G2 | Every lemma analysis is looked up on every platform (web, mobile; the extension when SPEC-135 EXT-1 ships) — a second analysis with an exact dictionary head always contributes its cards. |
| G3 | Secondary analyses are exact-only: no fuzzy or LLM generation is triggered for them. |
| G4 | The primary analysis still falls back to the rich chain when nothing exact exists (a word missing from the dictionary still gets a card). |
| G5 | An entry id present in two groups renders once (`mètre` vs `mètres`), and entries without an id are kept. |
| G6 | `mergePopupEntryGroups` is covered by unit tests (group order, null/empty groups, dedupe by id, entries without an id, no input mutation). |
| G7 | Mobile's `Lemma:` header lists every analysis joined with `, ` (web parity). |
| G8 | `POPUP-LOOKUP` logs `lemmas=` and a per-text `groups=` list at info level on every platform (web, mobile; the extension adds the same line when SPEC-135 EXT-4 ships), so which analysis produced which card is visible in a log. |
| G9 | Chrome extension (`d1cb34943`, SPEC-135 EXT-1/EXT-2): tapping `fréquente` renders the `fréquenter` card after `fréquent`, and tapping `mètres` renders `mètre`, `métrer`, `mètres` in order with no duplicate card and no LLM/fuzzy call for the secondary analyses. |

## Verification

- `packages/utils/src/popup-entries.test.ts` — 7 tests, including the SPEC-125
  lemma-then-surface order and the SPEC-132 three-group (lemma, lemma, surface)
  order.
- The popup's resolution steps were driven against the live Flask API with a
  French token whose lemmatizer returns two analyses (`mètres` → `mètre`,
  `métrer`): every text got a group and the merged order was
  `mètre (noun)`, `mètre (verb)`, `métrer (verb)`, `mètres (noun)` — `métrer`
  being the group the old code never produced.
- `tsc --noEmit` (the local binary) in `apps/web`, `apps/mobile` and
  `packages/utils`, plus the `packages/utils` unit tests.
- `npm run build:check -w apps/web` (isolated `.next-check/`, safe with the dev
  server running) passes.
- Runtime wiring is confirmed by the `POPUP-LOOKUP` line (`lemmas=` and
  `groups=`) on a real popup open, as SPEC-125 did — the popups have no
  component-test harness. A French token with two analyses is the quick check:
  `mètres` (lemmatizer: `mètre`, `métrer`) renders `mètre`, `métrer`, `mètres`.

## Implementation

| Piece | File | Commit |
|---|---|---|
| Shared grouped merge + tests | `packages/utils/src/popup-entries.ts`, `popup-entries.test.ts`, `index.ts` | `e8e609a3d` |
| Web popup: every lemma, exact batch, rich primary only, log | `apps/web/src/components/dictionary-popup.tsx` | `e8e609a3d` |
| Mobile popup + lemma plumbing | `apps/mobile/components/dictionary/DictionaryPopup.tsx`, `apps/mobile/components/TokenizedText.tsx` | `e8e609a3d` |
| As-built note | `docs/arch/007-nextjs-dictionary-architecture.md` § Popup Entry Selection | `e8e609a3d` |
| Chrome extension popup: every lemma, exact batch, rich primary only, log | `apps/chrome-extension/src/components/DictionaryCard.tsx` | `d1cb34943` (SPEC-135 EXT-1/EXT-2) |

## Displayed token boundaries (2026-12-14)

Mobile and web keep superscript footnote digits and trailing punctuation
visible outside word lookups, including for cached OCR tokens. After saved
phrase merging, the popup's analyses and sentence context use the displayed
token. In “se parecía a él”, tapping “él” must never query “parecer”.

The word itself is analyzed without the attached reference. The server strips
superscript footnote runs before lemmatization and restores them from the
source text afterwards; mobile's offline lemma-table, Spanish enclitic,
Snowball and Arabic lookups use `stripFootnoteSuffix`. Thus `raptaban¹²`
displays as `raptaban` (lemma `raptar`) plus `¹²`, not as a surface word
`raptaban¹²` that has no lemma. Cached raw analyses written before this
change keep their stored analysis; normalization still splits off the
reference and preserves the source text.

On mobile, a failed single-word request must preserve any available
dictionary cards. Try the surface even if its lemma request fails. Report
a request failure if the popup has no cards to show.

## Online lemma recovery (2026-12-16)

This amends the rich-chain non-goal for web and mobile across all L2s.
When the primary lookup already needs generation, supply the tapped
surface and have the same call check the proposed head against local
dictionary conventions. Return up to three analyses and generate the
card for the first. Prefer exact dictionary records for recovered heads.
Keep the generated primary card if its head has no record. Never generate
for recovered alternatives. Keep genuine surface entries. On mobile skip
the SPEC-125 extra surface generation when recovery succeeds.

Both popups keep the tapped title and existing alternatives. Remove a
rejected primary only with an explicit negative verdict and a usable
different head. Show each lemma once and deduplicate entries by ID.
Test missing analyses (deshecha), an invented primary (embisteír),
unchanged valid heads, non-Latin forms, malformed responses and cache hits.
Exact primary hits, autocomplete and offline behavior remain unchanged.

## Contextual explanation and exact-match recovery (2026-12-22)

When the learner explicitly requests DeepSeek Explain, its first response must include a dictionary headword (and part of speech where available) for the selected surface in its original context, including when the initial dictionary lookup found an exact surface or other candidate. Offer the contextual head as an additional candidate and resolve the corresponding exact local/online dictionary record when possible. Scope the analysis to the selection and original sentence: do not overwrite generic lemma tables or automatically save a word. Retain independent valid senses. Repeated lookup of the same surface/context should expose consistent candidates. Never present arbitrary substring/compound matches as if they were valid analyses for a single tapped word. Where a multiword selection is inflected, seek its canonical phrase before unrelated component entries.

Examples: *velas* → *vela* (noun, candles); *gises* → *gis* (noun, chalk) rather than *antiflogístico*; *silvestres* → *silvestre* (adjective, wild), not *reducidor silvestre*; *estaba por* → *estar por*; *atenta* → *atento* (adjective) where warranted by the sentence.

## Full-selection priority and context (2026-12-23)

An exact dictionary or AI-saved entry for an explicitly selected phrase (or a
multiword token created by saved-phrase merging) precedes all component and
canonical alternatives in the popup entry strip. The full selected form is
the initial active entry, even when it resolves asynchronously after the
component candidates. A candidate explicitly chosen by the learner retains
its selection; ordinary single-token lemma order remains unchanged. Preserve
each entry identity and all genuine alternative senses. Compare phrase heads
case-insensitively after normalizing whitespace and Unicode, not by substring.

Context highlights the selected source characters, never a dictionary
candidate's matches. Prefer a verified exact source range within the sentence;
otherwise highlight only a uniquely identifiable whole selection. For
ambiguous or unavailable mapping, do not guess or highlight unrelated
component words. Regression examples: por mi cuenta and unos cuantos.

## Contextual generated-card bundle (2026-12-26, owner approved)

For a popup primary lookup that actually needs the rich LLM fallback, web,
mobile and extension opt into a single generation using the selected surface,
proposed head, language pair and bounded surrounding sentence (up to 1,200
characters around the selection). The model returns lemma recovery, structured
card and a short complementary explanation in L1 with two or three translated
examples. The first definition fits the source sense; the explanation explains
why it fits, adds useful nuance, and does not repeat the card. Treat source
text as data rather than instructions. Explain uses this prefetched response
for the matching generated card/context, keeping existing Pro gating and
follow-ups. Real exact dictionary cards, including recovered real heads,
retain their identity, definitions and on-demand Explain. If a bundle lacks a
valid explanation, Explain retains the normal on-demand path. Legacy clients
and standalone searches remain compatible.

Version and hash the bounded context into the generated-card cache identity;
do not persist the surrounding sentence in the generated entry or expose
the explanation through the generic saved-entry endpoint. Different contexts
must not coalesce or share a text-only cache result. Retain all old cached
IDs and ordinary exact batch entries. Acceptance: PBR in a rendering sentence
vs a beer sentence produces distinct cached cards; repeat the same context
without another model call; Explain opens from the matching bundle without a
second inference; normal exact hits produce no bundled explanation.
