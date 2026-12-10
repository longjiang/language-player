# SPEC-119: Grammar Browser (Chinese only)

## Metadata

- **Spec ID**: SPEC-119
- **Feature**: A browse/search surface for Chinese grammar points, switching
  between the HSK 2025 item list and the HSK 2010 pattern bank, with a detail
  view that tokenizes examples and hands off to the dictionary tabs
- **Status**: implemented
- **Mobile**: ported 2026-12-10 — see § [Mobile port](#mobile-port-appsmobile)
- **Created**: 2026-11-30
- **ROADMAP Phase**: Phase 5: Content Features
- **See also**:
  - [SPEC-117](117-hsk-2025-grammar-items.md) — the atomic 2025 items table this
    browser lists
  - [SPEC-118](118-hsk-2025-grammar-item-matching.md) — the 2010 payload attached
    to each item (gloss, example, lecture URL)
  - [SPEC-116](116-hsk-grammar-point-matching.md) — archived; explains the two
    syllabi's shapes
  - `zerotohero-nuxt/components/GrammarChart.vue`,
    `pages/_l1/_l2/grammar/index.vue`,
    `pages/_l1/_l2/grammar/view/_id.vue`, `components/GrammarPoint.vue` — the
    Classic implementation this replaces
  - [SPEC-095](095-interactive-textbook.md) — the Study section this joins
  - [SPEC-114](114-tokenized-dictionary-surfaces.md) — tokenized surfaces
  - [SPEC-120](120-grammar-study-progress.md) — the per-row checkbox and the
    detail page's Mark complete button
  - [SPEC-121](121-focus-on-form-chips.md) — the detail view reused as a dialog
    behind the textbook's Focus on Form chips (the extraction of
    `GrammarPointPanel` from this spec's detail page is recorded there)

## Overview

Chinese learners need to look up "how do I say X" and "what is this pattern
called". Today that knowledge exists in two places, neither reachable from the
app: the HSK 2025 item list (SPEC-117/118, 1,144 atomic items with 2010 payloads)
and the HSK 2010 pattern bank (1,016 rows, referenced by the lecture courses).

This spec adds **Study → Grammar** for Chinese: a browser with a scale switch
(HSK 2025 / HSK 2010), filters, category browsing for 2025, and a detail view
modelled on Classic's grammar page — tokenized examples, a "Watch lecture"
button, and the dictionary component so a learner can go from a pattern to the
words inside it without leaving the page.

## Non-goals

- **No non-Chinese L2s.** Grammar data exists for Chinese only; the Study nav
  item is hidden for other L2s (`baseCode(l2) !== 'zh'`) rather than pointing at
  an empty page.
- No editing or authoring. Both datasets are read-only artifacts.
- **No mobile app work in the original web-only scope.** That was the recorded
  follow-up, and it has landed: § [Mobile port](#mobile-port-appsmobile) is the
  as-built description of `apps/mobile`. The rest of this spec still describes
  the web surface, which the mobile port mirrors rather than replaces.
- No drill/practice section. Classic showed Directus `drills`; that data does not
  exist in this codebase.

## Data sources

| Scale | Source | Rows |
|---|---|---|
| HSK 2025 | `data/grammar/hsk-2025-grammar-items-matched.csv` | 1,144 items |
| HSK 2010 | `data/grammar/source/hsk-2010-grammar.csv` + `corrections.csv` | 1,016 rows |

**One scale at a time.** The pill chooses the dataset; a level filter always
refers to that scale's own bands (2025: 1–6, 7 = the 7-9 band; 2010: 1–6, 7-9).
Mixing them is meaningless — the same number means different content.

The 2010 view reads the **raw source** and applies `corrections.csv`, so the
typos fixed for the matched table (`untill`, `to job`, `句公斤`…) are fixed here
too, and `review` keeps the bank's own codes.

## Routes

| Route | Purpose |
|---|---|
| `/[l1]/[l2]/grammar` | Browser (list, filters, category tree) |
| `/[l1]/[l2]/grammar/[id]` | Detail for one point |

Filter state lives in the query string (`?scale=2025&level=3&q=…&category_1=…`) so
a filtered view is shareable and survives back/forward. `scale` defaults to
`2025`.

## Browser page

### Scale switch

A two-pill segmented control at the top: **HSK 2025** (default) · **HSK 2010**.
Switching resets scale-specific filters (category tree only exists for 2025) and
keeps the keyword.

### Filters

| Control | Behaviour |
|---|---|
| Level | Chips for the active scale's bands, plus "All". 2025 shows 1–7 (7 = 7-9); 2010 shows 1–6 and 7-9. |
| Keyword | Substring across **all** fields of the active scale (see below), case- and tone-insensitive for pinyin-free text. |

Keyword fields per scale:

- **2025**: `id`, `grammar_point`, `source_grammar_point`, `examples`,
  `2010_code`, `2010_structure`, `2010_structure_english`, `2010_wildcard`,
  `2010_review`, `2010_example`, `2010_example_english`.
- **2010**: `id`, `code`, `structure`, `pattern`, `pinyin`, `english`, `review`,
  `example`, `exampleTranslation`.

### Advanced search

A collapsible panel with:

| Field | Behaviour |
|---|---|
| Keyword in field | Keyword plus a field selector, so `example` can be searched without matching `english`. |
| Level | Same bands as the chip row; kept in sync with it. |
| Category | **2025 only** — three cascading selects for `category_1` → `category_2` → `category_3`, each disabled until its parent is chosen. Hidden entirely on 2010. |
| Lecture | `Has lecture` · `No lecture` · `Any`, resolved **within the active scale**: 2025 reads `2010_lecture_url`, 2010 reads `url`. `No lecture` on 2025 therefore also matches items with no 2010 payload at all (nothing to link to), which is the intended reading. |

Filters combine with AND; the keyword is a case-insensitive substring test per
field. Empty result shows a "no grammar points match" state with a **Clear
filters** action.

**Every filter is scoped to the picked scale.** Nothing cross-queries the other
dataset, so a lecture filter can never mix "2025 item with no match" and "2010
row with an empty URL" into one ambiguous bucket — on each scale the answer is
simply "this scale's lecture cell".

### Category browsing (2025 only)

On the 2025 scale the list can be grouped instead of flat: a nested accordion
three levels deep (`category_1` → `category_2` → `category_3`), collapsed below
level 1. Group headers are tokenized Chinese with the muted translation below,
matching the row typography.

**The innermost level expands into the list of points itself** — the leaf is not
a link to elsewhere, it is where the rows appear. A branch shows its point count,
so a user can see the size before opening it, and opening a branch applies the
equivalent category filter so the tree and the flat table always describe the
same set.

When any filter other than category is active, the tree collapses to the flat
list — grouping a filtered result duplicates rows across branches and confuses
the count.

**Leaving Categories drops the category filter the tree applied.** Drilling into
a branch is how you navigate the tree, not a filter the reader set, so switching
back to the flat list shows the whole level again instead of the twelve points
left over from the last branch opened.

### Table

A responsive table, 50 rows per page with **Load more** (Classic used infinite
scroll; an explicit button is cheaper and keyboard-reachable).

| Col | Content |
|---|---|
| 0 | A **completion checkbox** (SPEC-120) marking the point as studied. Toggling it must not navigate. |
| 1 | The `id` (2025) or `code` (2010) as a **button** — opens the detail view. It is a button, not a link, so the lecture is not reachable from here by accident. |
| 2 | A **play** icon button when a lecture URL exists; disabled/hidden when not. Opens the lecture in a new tab. |
| 3 | The point itself: **tokenized Chinese**. 2025 shows the CSV's `title` (e.g. `能愿动词 需要`); 2010 shows `structure`. |
| 4 | English gloss: 2025 `2010_structure_english` (dash when unmatched); 2010 `english`. |
| 5 | Level badge for the active scale. |
| — | 2025 only: category breadcrumb (muted, second line). |

**Tap targets.** Tapping anywhere on the row except a token opens the detail
view. Tapping a token opens the dictionary popup (existing `TokenizedText`
behaviour) — the row's click handler must ignore events that originate inside a
token so a word lookup never navigates away.

Below `sm`, the table becomes stacked cards (one card per point) with the same
tap behaviour; the level badge and category move to a sub-line.

## Detail page

### Header

```
[ ‹ ]   HSK (2025) Grammar 218 (Level 3)   [ › ]
```
```
[ ‹ ]   HSK (2010) Grammar 6.16.1          [ › ]
```

The title links back to the browser **with the filters preserved**. `‹` / `›`
move through the **currently filtered list** (the sequence the user arrived
from); when there is no filter context (direct visit), they move through the
active scale's full order. First/last disable their arrow rather than wrapping.

**Returning to the list is always one click away and never loses state.** The
filters live in the query string, the detail link carries them as its `return`
parameter, and the header title plus a visible **Back to list** button both use
it. Browser back works too, because each navigation pushes a history entry
rather than replacing it.

### Body

1. **The point** — tokenized Chinese `title`, with the English gloss beneath.
   **2025 additionally shows the full breadcrumb**
   `category_1 › category_2 › category_3 › source_grammar_point` (omitting empty
   levels), and — when the item is matched — the **matched 2010 grammar point**
   as a labelled link to that bank row's detail. The breadcrumb is the audit
   trail from the syllabus category down to the source cell this item was split
   from, so a reader can see where the row came from.
2. **Example sentences** — each sentence tokenized on its own line, with the
   pattern highlighted, and its translation below in muted italic.
   - 2025: `examples` is a `\n`-separated list, already attributed to the item by
     SPEC-117.
   - 2010: `example`, a single sentence.
   - Highlight: pass the pattern's literal words to `TokenizedText`
     (`highlightForms`) so the tokens that realise the pattern are ringed.

   **Translations come from the LLM, never from the CSV.** `2010_example_english`
   is the *2010 row's* translation and usually describes a different sentence,
   and the learner's L1 is not necessarily English. Each sentence is translated
   into the active `l1` with `translateText(text, l1, l2)`
   (`apps/web/src/lib/translate.ts`, which calls the backend `/translate` and is
   revalidated daily), rendered in muted italic under the sentence.

   Failure is silent and honest: if the call fails the sentence is shown without
   a translation rather than with the wrong one.
3. **Watch Video Lecture** — primary button when a lecture URL exists; omitted
   otherwise (Classic rendered the button only when `url !== ''`).
4. **Dictionary** — the existing `DictionaryEntryTabs` with
   `showDefinitionTab`, giving **Dictionary · Video Examples · Let DeepSeek
   explain · External · Corpus**, and **no Inflection tab** (the component
   already hides it for Chinese via `isInflectable`).
5. **Study progress** — a **Mark complete** button below the dictionary panels
   that turns into **Unmark complete** once saved (SPEC-120).

### Which term the dictionary looks up

`grammar_point` / `structure` is a pattern, not a word, so the lookup term is
derived:

1. take the matched 2010 `pattern` if present, else `structure`;
2. cut at the first placeholder (`……`, `*`, `+`, `／`);
3. keep the leading CJK run; if it is shorter than 1 char, fall back to the
   2025 `grammar_point` with the same cut.

Examples: `即使*也*` → `即使`; `把 + O + V + result` → `把`;
`主语+把+宾语+动词+了` → `主语` (a poor term — the panel is **hidden** when the
derived term is a mere slot label such as 主语/谓语/宾语, since no dictionary
entry exists for it).

Two refinements found while implementing:

- The bank's `pattern` column is the **wildcard** form (`*好`, `一*也不*`), while
  `structure` is the human-readable one (`V 好`). A wildcard-first pattern has
  no CJK run before its placeholder, so cutting and keeping the leading run would
  yield no term for every such row. The derivation therefore falls back to the
  first CJK run of the whole string (`*好` → `好`).
- The dictionary panel renders only when the lookup returns an entry. A derived
  term that no dictionary knows has no Dictionary/Video/Corpus tabs to fill, so
  the panel is omitted rather than opening five empty ones.

### DeepSeek context

"Let DeepSeek explain" preloads the point's example sentences into the prompt so
the model sees the realisation, not just the name. The existing `AiExplanation`
accepts surrounding context (`contextText`); this page passes the concatenated
examples.

## API

Two read-only endpoints on the Flask server, because the data lives in that
repository and `apps/web` must not read it from disk across repositories:

| Endpoint | Returns |
|---|---|
| `GET /grammar/items` | The 1,144 matched items, field names as in the CSV. |
| `GET /grammar/bank` | The 1,016 bank rows after `corrections.csv`, with `review` verbatim. |

- Responses are JSON arrays, cached in-process, served with a strong `ETag`.
- The bank renames the CSV's `example_translation` to `exampleTranslation` so the
  payload matches the field list above; the items payload carries the 22 columns
  the browser reads rather than all 28 (scorer diagnostics stay behind).
- The page fetches **server-side** and passes the rows to the client component,
  which filters and paginates locally — the whole corpus is 754 KB raw and both
  filters are instant at this size. If the corpus grows past ~5 MB, move the
  filtering server-side and add query parameters; that is a follow-up, not a
  pre-optimisation.

## Mobile port (`apps/mobile`)

Ported 2026-12-10. This was the follow-up the original Non-goals recorded: full
parity with the web surface — both syllables, every filter, the category tree,
the 50-row pages, the detail view with prev/next, and SPEC-120 progress. Only the
rendering primitives differ (ADR-0003: no shared UI); the domain logic is a port
of `apps/web/src/lib/grammar.ts`, not a second implementation.

### Routes and navigation

| Route | Purpose |
|---|---|
| `/(tabs)/(vocab)/grammar` | Browser (list, filters, category tree) |
| `/(tabs)/(vocab)/grammar/[id]` | Detail; `id` is the 2025 item id or the 2010 bank row id, and the `scale` + `return` query parameters are the web ones |

`(vocab)` is the tab group every Study item lives in (Dictionary, Word List,
Level Test, Learning Path, Review, Tasks, AI Chat). The Study → Grammar item is
no longer web-only: `packages/shared/src/nav.ts` (ADR-0060 — the single nav
source) resolves `grammar` on both platforms and keeps `requiresChinese`, so the
item appears for `zh`, `zh-Hans` and `zh-Hant` and nowhere else.

### Layout

Mobile has no table: every point is the card layout this spec already defines
below `sm` for web. The chrome is the app's standard primitives (`Pill`/`Pills`,
`SearchBar`, `Pressable`, `PageContainer`) — the same controls the Study → Word
List screen (SPEC-126) uses, because the two browsers carry the same controls.

- **Scale pills** in the header row: HSK 2025 (default) · HSK 2010.
- **Level pills** in a horizontal scroller; **keyword** field beside the
  Advanced search toggle. The advanced panel opens field / level / lecture
  filter groups, plus the 2025-only category groups.
- **List / Categories** toggle on 2025 only; the three-level accordion renders
  branch rows with their point counts and expands its leaves into the same point
  cards the flat list uses. Opening a branch applies its category filter and
  switching back to List drops it, exactly as on web.
- **Load more** is an explicit button after each 50 rows.
- **Filters are screen state, not a URL.** A native screen has no shareable
  query string, and the stack keeps the browser mounted underneath the detail, so
  back returns to the exact filter state. The detail route still receives
  `scale` and `return` (the encoded filter state) so a deep link orders the
  neighbours and back-to-list can rebuild the filters even if the list unmounted.

### Data loading

The browser fetches `GET /grammar/items` and `GET /grammar/bank` from Flask once
per app session (one module-level promise, like mobile's corrective-feedback
catalog fetch in SPEC-122) and filters locally. No new endpoint: it is the same
payload web downloads (~1.2 MB) and filtering is instant at this size. A failed
load renders the error state with Retry rather than a blank list, and the
per-row `/grammar/items/<id>` endpoint SPEC-121 added stays for the task dialog.

### Detail view

The detail body is the mobile `GrammarPointPanel` SPEC-121 extracted, extended
with web's `scale` prop: it renders the 2025 item and the 2010 bank row alike
(gloss, examples, lecture, dictionary lookup term) and now shows the matched 2010
point as a **link** into that bank row's detail — the one difference SPEC-121
recorded as impossible before this route existed. The route adds the page chrome
the Focus-on-Form dialog has no use for: back-to-list, the title, and `‹`/`›`
through the filtered order, disabled at the ends.

### Differences from web (deliberate)

- Cards instead of a table; no column header. The study-progress control is a
  checkbox on each card and the Mark complete button on the detail (SPEC-120),
  same record as web. The hook gained a module-level subscription, so marking a
  point on the detail flips the card behind it instead of leaving one view stale.
- **The card is the one press target.** The id and level badge are labels inside
  it, not a separate id button: on web the id button exists because a table row
  is not a button, while a card is. The checkbox and the lecture button stay
  siblings (different actions, never nested), and a token tap opens the
  dictionary before the card's press is considered.
- Filters are not in the URL (see above); everything else about them matches.
- Loading is a centered spinner rather than the web skeleton table (a skeleton
  of 8 card-shaped rows on a phone is more noise than signal), and a failed load
  shows a localized line + Retry with the technical reason logged, not the
  endpoint's error string.
- Responsive scaling comes from `useResponsive`/`gridColumnCount` where the
  layout needs it; iPad keeps a readable max width through `PageContainer`.

### Acceptance criteria (mobile)

13. Study → Grammar appears for `zh`/`zh-Hans`/`zh-Hant` and for no other L2,
    and opens the browser on the HSK 2025 scale.
14. Both scales render from Flask; 2010 shows no category tree, category filter
    or List/Categories toggle; level, keyword, field-scoped keyword and lecture
    filters narrow the same rows as the equivalent web filters.
15. Tapping a card opens the detail; tapping a token opens the dictionary and
    does not navigate; the checkbox and the lecture button act on their own.
16. The detail header reads `HSK (2025) Grammar <id> (Level <n>)` or
    `HSK (2010) Grammar <code>`; `‹`/`›` follow the filtered order and disable at
    the ends; back-to-list restores the filters the reader came from.
17. Mark complete on a card and on the detail writes the same SPEC-120 record
    the web reads, and the Focus-on-Form dialog shows the matched 2010 point as a
    link into the bank detail.
18. `cd apps/mobile && ./node_modules/.bin/tsc --noEmit` passes and the mobile
    domain tests (`apps/mobile/lib/grammar.test.ts`, run by the root `vitest`)
    cover the ported derivations.

## Components

| Component | Change |
|---|---|
| `GrammarBrowser` (new) | Pill switch, filters, advanced panel, category tree, table |
| `GrammarRow` (new) | Tokenized point, id button, play button, tap-or-token behaviour |
| `GrammarDetail` (new) | Header arrows, examples, lecture button, dictionary panel |
| `GrammarBrowser` (mobile, new) | The same controls and tree with the app's primitives; stacked cards instead of a table |
| `GrammarRow` (mobile, new) | One point card: checkbox, id button, lecture button, tokenized title, gloss, level badge, breadcrumb |
| `GrammarDetailScreen` (mobile, new) | Route-level chrome: back-to-list, title, `‹`/`›`; body is `GrammarPointPanel` |
| `GrammarPointPanel` (mobile, extended) | Gained `scale` (2010 bank rows) and the matched-2010 **link**; still the Focus-on-Form dialog body |
| `TokenizedText` | Reused unchanged (`highlightForms`, token popup) |
| `DictionaryEntryTabs` | Reused unchanged (`showDefinitionTab`, Chinese hides Inflection) |
| `ui/tabs` / `TabbedPanel` | Reused for the advanced-search and category panels (web); pills on mobile |
| `TokenSpan` | Reused for row highlighting |

## i18n

Added (17 keys, all 18 locales, per AGENTS.md):

`title.grammar`, `label.scale`, `label.keyword`, `label.keyword_in_field`,
`label.all_fields`, `label.has_lecture`, `label.no_lecture`, `label.lecture`,
`label.any`, `label.id`, `label.list`, `label.categories`, `label.back_to_list`,
`label.matched_point`, `action.watch_video_lecture`, `action.clear_filters`,
`msg.no_grammar_matches`.

Reused rather than duplicated: `action.advanced_search`, `label.category`,
`label.level`, `label.all`, `action.load_more`, `action.retry`, `action.open`,
`action.close`, `action.previous`, `action.next`, `title.examples`,
`action.grammar_points`, `title.dictionary`, `title.corpus`.

`label.scale` reads **Syllabus** in English (the pill chooses which syllabus is
shown, not a number scale). `msg.grammar_chinese_only` was dropped: a
non-Chinese L2 404s exactly like `/tasks` (SPEC-095 § "Initial L2 scope"), and
the nav item is hidden, so the notice had no surface to appear on.

The mobile port adds **no keys**: it reads the same 17 added keys, and the
Strings it reuses are the same list, because both platforms draw from
`translations.csv`.

## States

- **Loading**: skeleton table (8 rows) while the server fetch resolves; the page
  is SSR so this is only the client transition after a scale switch.
- **Empty**: "No grammar points match" + Clear filters.
- **Error**: the fetch failing renders the page with an error notice and a Retry
  button — never a blank table.
- **Edge cases**: item with no 2010 payload (dash in gloss, no lecture button,
  dictionary term from `grammar_point`); item whose examples are empty (the
  detail still renders the point and dictionary); 2010 row whose `review` is
  free text (shown verbatim); item text containing a line break (rendered as
  separate lines, not one run-on).

## Accessibility

- The scale switch is a `radiogroup` with two radios, arrow-key navigable.
- Row tap is a real `<button>` spanning the row for keyboard users; the id and
  play buttons are nested, so the row button must not wrap them in `<button>`
  (use a stretched-link pattern with the row's `onClick` guarding on
  `target.closest('button')`).
- Focus ring on the row, the id button, and the play button.
- The detail `‹`/`›` carry `aria-label`s including the target's id.

Mobile (`apps/mobile`) uses the platform's accessibility model instead: the
scale/level/filter groups are `radiogroup`s with checked state, every card and
control carries an `accessibilityRole` and a label (the id button's names the
point it opens, the lecture button's names the lecture), and the detail arrows
label the target's code. Token taps keep the dictionary popup, which announces
the looked-up word.

## Acceptance criteria

1. Study → Grammar appears when `baseCode(l2) === 'zh'` (i.e. `zh`, `zh-Hans`,
   `zh-Hant`) and is absent for every other L2. `baseCode` splits on `-`, so the
   variants are one check, not three.
2. Default view is HSK 2025, level "All", 50 rows, sorted by level then id.
3. Switching to HSK 2010 re-renders from the bank with no 2025-only controls
   (category tree and category filter absent).
4. Keyword search matches across every field listed above; a keyword present only
   in `2010_example_english` still finds the row.
5. Advanced search: field-scoped keyword, level, category (2025 only), lecture
   tri-state all narrow the same result set as the equivalent quick filters.
6. Row click opens the detail; clicking a token opens the dictionary popup and
   does **not** navigate; the id button opens the detail; the play button opens
   the lecture URL in a new tab.
7. Detail header shows `HSK (2025) Grammar <id> (Level <n>)` or
   `HSK (2010) Grammar <code>`; arrows follow the filtered order and disable at
   the ends.
8. Examples are tokenized, the pattern's words are highlighted, and translations
   appear only where they correspond to the sentence shown.
9. Dictionary tabs render Dictionary · Video Examples · DeepSeek · External ·
   Corpus; no Inflection tab; DeepSeek receives the examples as context.
10. Filters survive reload and back/forward via the query string.
11. Below `sm` the table renders as cards with the same tap behaviour.
12. `npx turbo typecheck` and `npm run build:check -w apps/web` pass.

## Workplan

### 1. Serve the data

`zerotohero-python-server/routes/grammar.py` with `GET /grammar/items` and
`GET /grammar/bank` (corrections applied), plus cached loading and ETags.

- **Acceptance**: both endpoints return the expected row counts (1,144 / 1,016);
  spot-checked rows match the CSVs; a `curl` of each is fast (<100 ms) and
  cacheable.
- **Commit** (backend repo): `routes: serve HSK grammar items and bank`

### 2. Browser page and table

Route, pill switch, filters, advanced panel, category tree, responsive table,
query-string state.

- **Acceptance**: criteria 1–6, 10, 11 pass by hand at 375 px, 768 px and 1440 px.
- **Commit**: `web: add the Chinese grammar browser`

### 3. Detail page

Header navigation, tokenized examples with highlighting, lecture button,
dictionary tabs with DeepSeek context, lookup-term derivation.

- **Acceptance**: criteria 7–9 pass; the slot-label guard hides the dictionary
  for `主语…` rows.
- **Commit**: `web: add the grammar detail view`

### 4. Nav, i18n, verification

Study → Grammar nav entry (Chinese only), the new translation keys in all 18
locales, typecheck and build check.

- **Acceptance**: criterion 12 passes; no hardcoded English strings.
- **Commit**: `web: wire grammar into Study and add translations`

### 5. Mobile port

Domain logic, browser screen, detail screen, shared nav entry and the
Focus-on-Form matched-point link (the follow-up the original § Non-goals
deferred).

- **Acceptance**: criteria 13–18 pass.
- **Commits**: `docs: record the grammar browser's mobile port` ·
  `mobile: port the grammar browser's domain logic` ·
  `mobile: add the grammar browser` · `mobile: add the grammar detail view` ·
  `mobile: wire grammar into the shared Study nav`

## Resolved decisions

| # | Question | Decision |
|---|---|---|
| 1 | What does "blank (both)" mean for the lecture filter? | A tri-state (`Has lecture` / `No lecture` / `Any`) whose meaning is **scoped to the picked scale**, so no cross-scale bucket exists to be ambiguous about. |
| 2 | Category leaf: filtered list or detail? | **The leaf is the list.** The tree is a nested accordion and the innermost level expands into the points themselves. |
| 3 | Prev/next scope? | Filtered-then-global, plus a **Back to list** affordance that restores the filters exactly. |
| 4 | Example translations for 2025? | **LLM translation into the user's L1**, never the CSV's English. |

## Implementation notes

Shipped as:

| Piece | Path |
|---|---|
| Endpoints | `zerotohero-python-server/routes/grammar.py` (`GET /grammar/items`, `GET /grammar/bank`) |
| Domain logic | `apps/web/src/lib/grammar.ts` (field maps, filters, tree, lookup term) |
| Scale helpers | `apps/web/src/lib/grammar-scale.ts` |
| Server fetch | `apps/web/src/lib/grammar-data.ts` |
| Browser | `apps/web/src/components/grammar/grammar-browser.tsx`, `grammar-row.tsx` |
| Detail | `apps/web/src/components/grammar/grammar-detail.tsx` |
| Mobile domain logic | `apps/mobile/lib/grammar.ts` (the same field maps, filters and tree, scale-aware) |
| Mobile session data | `apps/mobile/lib/grammar-data.ts` (one cached fetch of items + bank) |
| Mobile browser | `apps/mobile/components/grammar/GrammarBrowser.tsx`, `GrammarRow.tsx` |
| Mobile routes | `apps/mobile/app/(tabs)/(vocab)/grammar/index.tsx`, `[id].tsx` |
| Mobile detail body | `apps/mobile/components/grammar/GrammarPointPanel.tsx` (extended with `scale`) |

Decisions worth knowing:

- **The 2010 detail is keyed by the bank row `id`, not by `code`.** A code is not
  unique — `3.06.1` has four rows — so a code-keyed URL could not say which
  structure to show. The browser lists rows (1,016 of them), displays the `code`
  in column 1 and in the header, and the URL carries the row id.
- **The pages keep the static shell.** They read `params` only, never
  `searchParams`, and load the data through a cached fetch
  (`next: { revalidate: 300 }`); the client child owns the query string. This is
  the constraint the `[l1]/[l2]` layout documents (SPEC-108 Phase 2), and it is
  why the filter state lives in the browser rather than on the server.
- **A failed data load is rendered, not thrown.** At prerender time the Flask
  API may be unreachable; the page then shows the error state and Retry
  (`router.refresh()`) instead of failing the build.
- **Payload size.** The items payload is ~876 KB and the bank ~380 KB of JSON,
  both passed as props, because filtering is local. Comfortably inside the
  spec's stated ceiling, but it is the reason the "move filtering server-side"
  follow-up exists.
- **The proxy had to learn the route.** `/grammar` was still in SPEC-071's
  Classic-only table, so every visit was 308'd to the Nuxt app at
  `v2.languageplayer.io` — the nav item looked wired to v2 even though the page
  existed. Both `/grammar` and `/grammar/:id` are web routes now; Classic's
  `/grammar/view/:id` (two segments, no web equivalent) still redirects.
- **Category filtering follows the compacted path, not the raw columns.** The
  syllabus leaves a level blank in places — under `动作的态` the `category_2`
  column is empty and `变化态` sits in `category_3` — so the tree's nodes and
  the filter both work on the compacted `[category_1, category_2, category_3]`
  list. A positional column comparison matched nothing and emptied the list
  (the reported "flash then No grammar points match"); the browser test asserts
  every node's filter returns exactly its own count.
- **A filter change applies to the list before the URL follows.** The state is
  set optimistically and `router.replace` then records it; waiting for the
  router round-trip made Clear filters look like it had switched views.
- **Group-header translations are lazy.** Category names are Chinese data with no
  English column, so they are translated through `translateText` one name at a
  time, cached per L1 for the page's life, and only for nodes actually expanded.
- **The mobile domain module is the web one, rather than a second implementation.**
  `apps/mobile/lib/grammar.ts` gained the scale-aware field maps, filters, tree,
  natural sort and lookup-term derivation that web has; the SPEC-121 single-row
  helpers are now thin 2025 conveniences over the same functions. Both
  `apps/mobile/lib/grammar.test.ts` and the web browser test pin the derivations,
  so the two platforms cannot disagree about which word the dictionary looks up.
- **Mobile downloads the corpus once per session.** The browser and the detail
  route share one module-level promise over `/grammar/items` + `/grammar/bank`;
  re-entering the screen does not refetch. This is the same trade SPEC-122's
  mobile catalog fetch already makes, and it is why the "lean mobile catalog"
  follow-up would pay off twice.
- **Mobile filters are screen state, and the stack is the persistence.** Pushing
  the detail keeps the browser mounted, so back restores the exact filters
  without a URL; the detail still receives `scale` + `return` so a deep link can
  rebuild the order and the back target.
- **The mobile detail reuses the Focus-on-Form panel.** Extending
  `GrammarPointPanel` with `scale` and the matched-2010 link was cheaper than a
  second 2010 body, and it means the task dialog and the browser's detail route
  cannot drift — the same reason web extracted the panel in SPEC-121.
- **Study progress is shared across the screen, not per component.** Web reads
  its ticks from one `GrammarProgressProvider`; mobile's SPEC-121 hook had one
  snapshot per call, which was invisible while its only surface was a dialog.
  With a list of 50 cards and a detail button it is not: the hook now keeps a
  module-level subscriber list, and every write (checkbox, detail button,
  server hydration) notifies every mounted instance.
- **The detail's matched 2010 link is resolved from the corpus, not the
  `matched_bank_id` field.** The corpus items do not carry that server-resolved
  id (only the per-id endpoint does), so the route matches `2010_code` (and
  `2010_structure` when the code spans rows) against the bank, exactly as web
  does; the dialogs, which fetch per id, use `matchedBankTarget` instead.

## Open Questions

None blocking.

## Risks

- **Two datasets, two schemas.** Every column is scale-specific; a shared table
  component must take a field map per scale or the two will drift. The field map
  is explicit above and should live in one module.
- **The 1,016-row bank is the broader syllabus**, so 2010-only points (patterns
  the 2025 list dropped) appear in one pill and not the other. That is correct
  but looks like a bug to a user who switches pills — the header should state
  which syllabus is shown, not just which level.
- **Derived lookup terms are guesses.** `即使*也*` → `即使` is right; `主语+把…`
  → `主语` is not a word. The slot-label guard is a heuristic, and a wrong term
  sends the learner to a useless dictionary entry.
- **The mobile browser holds the whole corpus in memory.** ~1.2 MB of JSON plus
  the filtered/tree projections is fine on any phone this app supports, but it is
  downloaded on first use rather than paged, so a very slow connection pays for
  the whole corpus once. The session cache absorbs repeats; a lean endpoint is
  the follow-up if it ever becomes visible.
