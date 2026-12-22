# SPEC-126: Word List

## Metadata

- **Spec ID**: SPEC-126
- **Feature**: Study → Word List — browse the vocabulary of one proficiency level
  as a grid of word cards, with an HSK 2025 / HSK 2010 (or CEFR) scale switch,
  level pills, keyword search, an advanced panel, and a list/category view that
  folds by part of speech
- **Status**: in-progress (web, mobile and Flask implemented; live pass pending)
- **Created**: 2026-12-04
- **ROADMAP Phase**: Phase 5 — Content Features (Study)
- **See also**:
  - [SPEC-119 — Grammar Browser](119-grammar-browser.md) — the surface this
    mirrors: scale switch, level chips, keyword + advanced search, list/category
    toggle, query-string state. This spec reuses those interaction patterns and
    deliberately drops the completion checkbox (SPEC-120).
  - [SPEC-124 — Word Frequency Bands](124-word-frequency-bands.md) — the CEFR
    band family and the `word_frequency.db` artifact every non-HSK language
    reads.
  - [SPEC-034 — Saved Words](034-saved-words-supabase-migration.md),
    [ARCH-014 — Saved Words Data Flow](../arch/014-saved-words-data-flow.md) —
    the card, save button and entry navigation the grid reuses.
  - [ADR-0046 — China-blocked hosts](../adr/0046-china-blocked-third-party-hosts.md)
    (2026-12-04 amendment) — why the compact card keeps only Bing Images.
  - `zerotohero-nuxt/pages/_l1/_l2/levels.vue`, `components/CourseBrowser.vue` —
    Classic's "Levels" page, the feature this replaces. Its UI (a course-browser
    chart) is **not** reused; only the intent to browse words per level is.

## Overview

The app can tell a learner what a word means, but not *which words to learn
next*. The dictionary is a lookup box, saved-words is a scrapbook, and the
grammar browser reads the syllabus while the vocabulary half of the syllabus
stays invisible. This spec adds **Study → Word List**: pick a syllabus (HSK 2025
or HSK 2010 for Chinese; CEFR bands elsewhere), pick a level, and browse that
level as the same word cards the saved-words page already renders.

The surface is the grammar browser's chrome with a vocabulary payload: scale
pills, level pills, keyword, advanced panel, and a List / Categories toggle where
Categories folds the words by part of speech. There is **no "mark as complete"
checkbox** — this is a browsing surface, not a course tracker.

## Non-goals

- **No study progress.** No completion checkbox, no per-word state. SPEC-120's
  grammar progress stays grammar-only.
- **No editing.** The word lists are read-only artifacts.
- **No new dictionary data.** Words come from the dictionaries that already
  exist; the Word List only re-slices them by level.
- **No new card design.** The card *is* `DictionaryEntryCard` (compact), the
  component the saved-words grid uses. This spec changes its footer (see below),
  not its layout.
- **No CEFR list for a language whose bands have not been imported.** The nav
  item is hidden and the route 404s rather than showing an empty grid.

## Data sources

| Family | Languages | Source | Rows |
|---|---|---|---|
| HSK 2025 | `zh`, `lzh` | `data/dictionaries/hsk_3.0_2025.csv` (the syllabus roster: head, pinyin, level, POS), each word matched to its CEDICT entry | 11,000 syllabus rows → 10,959 cards (300 at level 1 … 5,578 at 7-9) |
| HSK 2010 | `zh`, `lzh` | `data/dictionaries/hsk_2010.csv` (same roster role), each word matched to its CEDICT entry | 5,000 rows → 4,989 cards (levels 1–6 only) |
| CEFR | 36 languages: `ar`, `bg`, `bn`, `ca`, `cs`, `da`, `de`, `el`, `en`, `es`, `fa`, `fi`, `fr`, `he`, `hu`, `id`, `is`, `it`, `ja`, `ko`, `lt`, `lv`, `mk`, `ms`, `nb`, `nl`, `pl`, `pt`, `ro`, `ru`, `sk`, `sl`, `sv`, `tr`, `uk`, `vi` | `word_band` in `data/word_frequency.db` (serving ladder `cov-2026-12`), collapsed to the easiest band per lemma | 1,104 (bn) – 26,949 (ko) after the dictionary-headword filter |

Two deliberate data decisions:

1. **Only one scale is live at a time.** The 2025 and 2010 syllabi number the
   same words differently; mixing them in one list would be meaningless. The
   pill chooses the dataset and the level pills follow it (same rule as
   SPEC-119 § "One scale at a time").
2. **HSK words come from the syllabus roster, not from every CEDICT row that
   carries the band.** CEDICT tags every homograph and variant of a head at the
   same level — `台`, `臺`, `檯` and `颱` all say `hsk_2025:4`, and `着` has four
   readings — so a level taken straight from `cedict.level` showed 380 "words"
   at HSK 2025 level 1 instead of the syllabus' 300, with `着` repeated up to
   eight times. The roster (CSV) is the authority; each row is matched to the
   CEDICT entry whose reading matches its pinyin (variants and surname rows
   deprioritised), and duplicates within a band collapse to one card. A roster
   word the dictionary does not have is dropped — 41 of 11,000 today.
3. **Banded lemmas are filtered to dictionary headwords.** The band table also
   carries inflected forms and corpus noise (`auszuruhen`, `l&#39;indiqu`).
   A word list whose cards have no definition is not a word list, so an index
   row survives only if the language's dictionary has an entry for it. That is
   what makes the CEFR totals (22k French) lower than the raw band counts (37k).

## Routes

| Route | Purpose |
|---|---|
| `/[l1]/[l2]/word-list` | The browser (scale, filters, list/category, card grid) |

Filter state lives in the query string — `?scale=hsk_2025&level=3&q=…&pos=verb`
— so a filtered view is shareable and survives back/forward, exactly like
SPEC-119. `scale` defaults to `hsk_2025` for HSK languages and `cefr` otherwise.

The route 404s for an L2 that is not in `WORD_LIST_HSK_L2S` /
`WORD_LIST_BAND_L2S` (`@langplayer/shared`), mirroring `/grammar`.

## Browser page

### Scale switch

A two-pill segmented control, **HSK 2025** (default) · **HSK 2010**, shown only
for HSK languages. Switching resets scale-specific filters (the level band and
the POS category, which only exists on 2025) and keeps the keyword. CEFR
languages have one scale, so no switch is rendered.

### Filters

| Control | Behaviour |
|---|---|
| Level | Pills for the active scale's bands plus "All". HSK: 1–6 and 7-9 (the 2010 list has no 7-9 band, so that pill is absent there). CEFR: Pre-A1, A1, A2, B1, B2, C1, C2. |
| Keyword | Case-insensitive substring of the headword; for HSK it also matches tone-less pinyin (`ai` finds 爱 and 买). |
| Advanced | Collapsible panel: field-scoped keyword (All fields / Headword / Pinyin — pinyin is HSK-only, since the banded datasets have no reading field), level select, and the POS select. Filters combine with AND. |
| View | **List** (flat grid) / **Categories** (POS accordion). Categories is hidden when the scale has no POS data (HSK 2010). |

Facets are computed against the *other* filters, so a level pill never reads
"0" because of the filter it is about to clear. The count line above the grid
(`N words`) reflects the current result set.

### Category view

A flat accordion (not a tree): one section per POS key with its word count,
collapsed by default, the innermost level being the cards themselves — the same
"the leaf is the list" rule as SPEC-119. Opening a section applies the matching
POS filter in List view, so the two views always describe the same set.

POS keys are stable (`noun`, `verb`, `measure_word`, …) and localised with
`pos.*` translation keys. The HSK 2025 CSV writes Chinese labels (`名`, `动`,
`形`, `动、名`); only the **first** POS is used, because a word placed in every
category it can take makes the fold useless.

### Grid

The word cards are laid out like the saved-words grid: one column on phones,
2 at `sm`, 3 at `lg`, 4 at `xl`. Paging is **Load more** in batches of 60
(server-side `offset`/`limit`). There is no infinite scroll and no completion
checkbox.

**Rows are equal height on both clients.** A web CSS grid stretches its items
to the row; mobile does the same by giving each card the row's height (the
`DictionaryEntryCard` `grow` opt-in inside a stretched cell), so one long
definition no longer leaves the neighbouring card's bottom edge ragged
(amended 2026-12-11).

Mobile keeps that rule in one component, `components/word-list/WordGrid.tsx`
(`WordGridRow` + `chunkWordGridRows`), and **both** grids render through it:
the Word List (list and categories views) and the saved-words grid. Each cell
is `flex: 1`, the row's cells stretch to the tallest one, and the card opts in
with `rootStyle={{ flexGrow: 1 }}`; trailing empty cells are spacers so a
partially filled last row keeps its column width. The saved-words grid used to
build its own `width: 100 / numColumns` cells and never passed the opt-in, which
is why its cards stayed ragged until it adopted the shared row (amended
2026-12-11).

Grid rows are keyed by their first card (`wordGridRowKey`), not by position. A
position key re-identifies every later row when an earlier one disappears,
which unmounts and remounts every card below it — expensive, because a card
mount hydrates the SRS deck and enumerates TTS voices (ARCH-014 § Mobile
saved-words grid).


## Word card

The grid renders `DictionaryEntryCard` in its compact variant, fed by the entry
the endpoint resolved for each word. Two footer changes apply **to this card
only** (saved-words grid included, since it is the same card):

- **No dictionary name.** The "HSK CEDICT" label is removed — the card is the
  word, not an advertisement for its source. The full entry page and the
  dictionary search results keep it.
- **Bing Images only.** The Google Images link is removed from the card footer;
  Bing stays because it is reachable from mainland China. `external.google_images`
  remains in the catalogue for the External Search panel and the entry page.

Both are opt-in props (`hideSourceName`, `hideGoogleImages`) on the shared card,
recorded as a scoped amendment to ADR-0046's 2026-10-05 amendment.

Tapping a card opens the entry detail page (`/[l1]/[l2]/dictionary/entry/…`)
with the word list as the sidebar's nav source, matching saved-words.

## API

One read-only endpoint on the Flask server, because the level data lives in that
repository and the clients never read its files (AGENTS.md § Architecture Rules):

`GET /dictionary/word-list?l2=zh&scale=hsk_2025&level=3&q=&field=&pos=&offset=0&limit=60`

| Field | Meaning |
|---|---|
| `available` | False when the L2 has no level data; the page shows its empty state. |
| `scale`, `scales` | Active scale and the pills for it (`hsk_2025`, `hsk_2010`, or `cefr`). |
| `levels` | `{value, label, numeric, count}` per band present in the scale. |
| `hasPos`, `posGroups` | Whether the scale has POS data, and `{key, count}` per POS. |
| `total`, `offset`, `limit` | Paging; `limit` is clamped to 200. |
| `words` | `{head, pronunciation, level, numeric, pos, entry}` — `entry` is the enriched `DictionaryEntry` the card renders. |

`q` is a case-insensitive substring match; `field` scopes it to `head` or
`pinyin` (empty = both). Definitions are deliberately **not** searchable here:
they live behind the dictionary loaders, not in the level index, and pulling
every definition into the index would multiply its memory for a filter nobody
asked for.

Why server-side filtering and paging instead of SPEC-119's client-side model:
the HSK lists are ~11k rows and the banded lists ~22k, which is too much to
ship as a prop. The index is built per (language, scale), cached in the process
*and* on disk (`cache/word_list/<l2>-<scale>-<hash>.json.gz`), and invalidated
when `dictionaries.db` / `word_frequency.db` change. A cold build is ~1.2 s for
the biggest language and a cached read 0.03 s — see § Risks for the
measurements and the 2026-12-11 fix that replaced the 5–28 s build.

A language whose bands are missing returns `available: false` with HTTP 200
rather than a 500, so a data rollback degrades to the empty state.

## Production verification (2026-12-11)

Direct `curl` against the deployed Flask backend
(`https://pythonvps.zerotohero.ca/dictionary/word-list?l2=<l2>&limit=60`) for
every language the app offers. The data is correct everywhere; the 504 in the
bug report was **latency**, not a bad payload.

| L2 | Offered | Scale | HTTP | `available` | `total` |
|---|---|---|---|---|---|
| `zh` | yes | `hsk_2025` | 200 | true | 10,959 |
| `lzh` | yes | `hsk_2025` | 200 | true | 10,959 |
| `de` | yes | `cefr` | 200 | true | 21,583 |
| `en` | yes | `cefr` | 200 | true | 15,723 |
| `es` | yes | `cefr` | 200 | true | 16,008 |
| `fr` | yes | `cefr` | 200 | true | 15,693 |
| `it` | yes | `cefr` | 200 | true | 15,817 |
| `ja` | yes | `cefr` | 200 | true | 25,358 |
| `ko` | yes | `cefr` | 200 | true | 26,949 |
| `pt` | yes | `cefr` | 200 | true | 15,872 |
| `ru` | yes | `cefr` | 200 | true | 15,670 |
| `th` | no bands | — | 200 | false | 0 |

Also checked: `zh&scale=hsk_2010` (200, 4,989 rows), a level filter
(`ru&level=B1` → 990), offset paging (`ru&offset=60` starts at `идти`, disjoint
from page 0 which ends at `уже`), and an unknown `l2` (200, `available: false`).

Two findings from the same run:

1. **A cold index build is the latency source, and it is per worker.** The
   response time depends on whether the worker that answers has that language
   cached, not on the query: the same `/fr` request measured 0.22 s (warm) and
   12.1 s (cold), and cold requests on production reached `it` 14.2 s,
   `pt` 22.7 s and `nl` 27.5 s. A fresh local process reproduced the same range
   (see § Risks for the breakdown and the tie to the 504). The payload itself is
   correct in every case.
2. **The endpoint serves more languages than the app offers.** The serving
   ladder has band slices for 39 languages (`ar`, `bg`, `nl`, `tr`, `vi`, … —
   all `available: true` with real rows, e.g. `nl` 16,108, `tr` 7,068, `ar`
   7,860, `vi` 9,936), but `WORD_LIST_BAND_L2S` only rolls out nine, so the nav
   item and the route stayed hidden (and the route 404ed) for the rest. This
   is a historical finding (superseded by the 2026-12-22 rollout below); the shared registry's comment
   claimed it was "kept in step" with the database — corrected in
   `packages/shared/src/word-list.ts`. Widening the list is a product decision,
   not a data one.

## Components

| Component | Change |
|---|---|
| `WordListBrowser` (new, web) | Scale pills, level pills, keyword, advanced panel, view toggle, grid, Load more |
| `WordListCard` (new, web + mobile) | Renders `DictionaryEntryCard` from the API's entry; click → entry page with the list as nav source |
| `DictionaryEntryCard` | New `hideSourceName` / `hideGoogleImages` props (compact card); default behaviour unchanged |
| `SavedWordEntryCard` (web + mobile) | Passes both props, so saved-words matches the Word List |
| `WordListScreen` (new, mobile) | The same controls as `WordListBrowser`, with the mobile primitives (SearchBar, pill row, FlatList grid) |
| `TokenizedText`, `TokenSpan` | Not used: word heads are data, not sentences — the card already renders the head in the L2 script |

## i18n

New keys (all 18 locales):

`title.word_list`, `msg.word_list_desc`, `msg.no_words_match`,
`msg.failed_to_load_word_list`,
`label.words`, `label.part_of_speech`, and the POS keys
`pos.noun`, `pos.verb`, `pos.adjective`, `pos.adverb`, `pos.pronoun`,
`pos.numeral`, `pos.measure_word`, `pos.quantifier`, `pos.conjunction`,
`pos.adposition`, `pos.auxiliary`, `pos.determiner`, `pos.particle`,
`pos.interjection`, `pos.onomatopoeia`, `pos.prefix`, `pos.suffix`,
`pos.proper_noun`, `pos.other`.

Reused rather than duplicated: `label.scale`, `label.level`, `label.all`,
`label.keyword`, `label.keyword_in_field`, `label.all_fields`, `label.list`,
`label.categories`, `action.advanced_search`, `action.load_more`,
`action.clear_filters`, `action.save_word`, `action.remove_from_saved`,
`external.bing_images`, `action.retry`.

## States

- **Loading**: the route is a data-free shell and the first page is fetched in
  the browser after hydration, so reaching the page never waits on the API; the
  first paint is a skeleton (`word-list/loading.tsx` plus the browser's own
  first-paint skeleton). A scale/filter change keeps the current cards visible
  with a spinner in the count line until the next page arrives.
  *(Amended 2026-12-11: the page used to await its first page on the server.
  That blocked navigation for the whole round-trip, and a cold index build
  (measured up to ~23 s) could outlive the edge proxy and replace the document
  with a 504 — see § Risks and § Production verification.)*
  **Mobile has no server render**, so before the first response there are no
  usable controls: the first load shows only the centred spinner — no scale or
  level pills, no keyword field, no advanced panel, no count line and no
  view toggle (the pill row used to stretch into a full-height bar while it
  waited). A later filter change keeps the current cards and adds the spinner
  beside the count, same as web.
- **Empty (no matches)**: "No words match" + **Clear filters**.
- **Empty (language unsupported)**: a short notice and a link to the dictionary;
  the nav item is not rendered for that L2 at all.
- **Error**: a failed first fetch renders the page chrome with
  `msg.failed_to_load_word_list` and a **Retry** button — never a blank grid and
  never a server/proxy error document. A failed filter change keeps the cards
  and adds the same notice above the grid.
- **Edge cases**: HSK 2010 (no POS → no Categories toggle); a word with no
  definition (impossible after the headword filter — the API guarantees an
  entry); a keyword that matches pinyin only; a level with more words than one
  page (Load more).

## Accessibility

- Scale switch is a `radiogroup` with two radios, arrow-key navigable (reuses
  SPEC-119's pattern).
- Level pills are `aria-pressed` buttons; the view toggle likewise.
- Cards are links to the entry page with the headword as their accessible name;
  the save button and image link stop propagation so they never navigate.
- Category sections are disclosure buttons with `aria-expanded` and the count in
  their label.
- Focus ring on every control; no colour-only state.

## Acceptance criteria

1. Study → Word List appears for `zh`, `lzh`, and every banded L2
   (`de`, `en`, `es`, `fr`, `it`, `ja`, `ko`, `pt`, `ru`); absent for the rest.
2. Default view is the newest scale, level "All", 60 cards, sorted by level then
   headword (HSK) or band then frequency (CEFR).
3. HSK languages show the HSK 2025 / HSK 2010 toggle; switching rescales the
   level pills and drops the POS category on 2010.
4. CEFR languages show no toggle and Pre-A1…C2 pills.
5. Keyword matches the headword and, for HSK, tone-less pinyin; advanced search
   narrows to a field, a level and a POS.
6. Categories folds by POS with per-group counts and opens the matching POS
   filter in List view; the toggle is absent on HSK 2010.
7. Every rendered card has a definition and the compact card's footer shows
   Bing Images only — no dictionary name, no Google Images link.
8. There is no completion checkbox anywhere on the page.
9. Filters live in the query string and survive reload/back/forward.
10. Load more appends the next 60 without duplicating or skipping a word.
11. An L2 with no data 404s (web) / shows the empty notice (mobile).
12. `npx turbo typecheck` passes; the web build check passes when run with the
    user's consent; the Flask tests pass.

## Workplan

### 1. Word card footer

`DictionaryEntryCard` props + both saved-word cards + the ADR-0046 amendment.

- **Commit**: `web, mobile: strip the dictionary name and Google Images from the word card`

### 2. Serve the data

`routes/word_list.py` with `GET /dictionary/word-list`, the HSK/CEFR indexes,
the POS mapping and tests.

- **Acceptance**: both families return words with entries; facets sum to the
  totals; paging is disjoint; `available: false` for an unknown L2.
- **Commit** (backend repo): `dictionary: serve the Study → Word List data (SPEC-126)`

### 3. Web page

Route, browser component, grid, nav entry, translations.

- **Acceptance**: criteria 1–11 pass by hand at 375 px, 768 px and 1440 px.
- **Commit**: `web: add the Study → Word List browser`

### 4. Mobile screen

The same controls with RN primitives, its own card wrapper, and a Study nav entry on
both mobile surfaces (drawer on phones, persistent header nav at ≥768) from the shared
`packages/shared/src/nav.ts` registry (ADR-0060).

- **Acceptance**: the same criteria pass on a simulator.
- **Commit**: `mobile: add the Study → Word List screen`

## Resolved decisions

| # | Question | Decision |
|---|---|---|
| 1 | Which languages? | **All languages that have level data**: HSK for `zh`/`lzh`, CEFR bands for every language with a band slice. No placeholder pages. *(2026-12-22: all 36 CEFR slices in the tracked serving-band artifact are enabled; Chinese continues to use HSK for `zh` and `lzh`. Untracked or not-yet-validated slices remain out of scope.)* |
| 2 | Where does the card change apply? | **The compact word card only** (saved-words grid + Word List). The full entry page and search results keep the dictionary name and both image links. |
| 3 | Route? | `/[l1]/[l2]/word-list` under Study, next to Grammar. |
| 4 | Category source? | **HSK 2025 POS column, first POS only**, localised. HSK 2010 has no POS, so no category view there. |
| 5 | Which level scale? | **HSK for Chinese, CEFR bands elsewhere** — one toggle, never mixed. |
| 6 | Completion checkboxes? | None. Browsing only. |

## Open Questions

None blocking.

## Risks

- **The band data is a frequency inference, not a curriculum.** For every
  language except Chinese, a word's band is speculative (SPEC-124). The card
  badge already says so with its provenance; the Word List inherits that and
  must not imply exam placement.
- **First-request latency — fixed 2026-12-11.** The index used to be built on
  the first request per *process* per (language, scale), by resolving every head
  through its dictionary into a full, enriched entry (`_resolve_entries`),
  and production recycled each of its up to four gthread workers after 1000
  requests (`gunicorn.conf.py` `max_requests`), so the build kept coming back.
  Measured before the fix: a fresh process 1.0 s (ja), 1.3 s (ko), 5.2 s (fr),
  5.4 s (de), 6.8 s (it), 6.9 s (en), 12.3 s (ru), 13.0 s (pt), 22.2 s (es);
  production from a cold worker `it` 14.2 s / 14.7 s, `pt` 22.7 s, `nl` 27.5 s,
  `fr` 12.1 s, `es` 28.2 s. Before the client-fetch change the web page awaited
  that build during its server render, and a 14–28 s build plus render exceeded
  the edge proxy's ~30 s inactivity timeout (the reported 504).
  Two changes, same day:
  1. the index resolves **ids only** (`batch_lookup_ids`, ~0.07 ms per head
     instead of ~0.5 ms building an entry) — 9.3 s → 1.2 s for es, with the
     same head set and the same entry ids on es/de/ja/ko/zh;
  2. the built index is **persisted** (`cache/word_list/…json.gz`, keyed by the
     row shape, language/scale and the source files' change token), so a worker
     reads 0.03 s instead of rebuilding after a recycle or a deploy.
  Residual: a data revision (a new `dictionaries.db` / `word_frequency.db`)
  still costs one rebuild per language and scale — ~1–2 s for a banded
  language, ~0.1 s for HSK — and `ru` still resolves through full entries
  because its enrichment polyfills `part_of_speech`, which the vocabulary test
  reads. `WORD_LIST_INDEX_CACHE=0` disables the file cache; the route logs
  `[word-list] built index …` or `[word-list] index cache hit …` with the row
  count and build time.
- **The endpoint serves more languages than the app offers.** The serving band
  table holds slices for 39 languages (sampled on production: `ar`, `bg`, `nl`,
  `tr`, `vi` all answer `available: true` with rows), while
  `WORD_LIST_BAND_L2S` originally rolled out nine. The 2026-12-22 product
  rollout closes that gap for all tracked CEFR slices; other languages still
  require validated serving data before being exposed.
- **CEFR lists are top-heavy.** Most words land in C2 (7,785 of 15,693 French,
  verified 2026-12-11), which is correct for a frequency tail but makes "C2"
  the least useful pill. A sub-banding of C2 is a data question, not a UI one.
- **The dictionary name is gone from saved-words.** A learner who wants to know
  which dictionary a definition came from must open the entry page.

## Tracked serving-ladder rollout (2026-12-22)

Enable all 27 remaining CEFR languages with a tracked `serving_band_cov-2026-12_<l2>.csv` slice: `ar`, `bg`, `bn`, `ca`, `cs`, `da`, `el`, `fa`, `fi`, `he`, `hu`, `id`, `is`, `lt`, `lv`, `mk`, `ms`, `nb`, `nl`, `pl`, `ro`, `sk`, `sl`, `sv`, `tr`, `uk`, `vi`. Together with the original nine this gives 36 CEFR languages; the 37th tracked slice is Chinese, which continues to offer the HSK rosters (also available to literary Chinese `lzh`). This is a registry rollout, not a re-band, migration, or claim that all catalog languages have validated data.

Production `GET /dictionary/word-list?scale=cefr&limit=1` was verified for each new language: all returned `available: true`, an actual dictionary entry and totals matching the tracked CSVs. Counts: ar 7,860; bg 5,081; bn 1,104; ca 11,797; cs 15,007; da 9,227; el 13,893; fa 5,106; fi 16,418; he 6,154; hu 14,314; id 5,014; is 3,845; lt 2,613; lv 4,870; mk 5,089; ms 2,583; nb 15,174; nl 16,108; pl 15,941; ro 13,571; sk 2,407; sl 2,663; sv 18,745; tr 7,068; uk 5,466; vi 9,936. All seven band levels were represented. The same shared registry drives routes, Study navigation, dashboard shortcuts and mobile offline gating.

### Norwegian route compatibility (2026-12-22)

As specified in SPEC-124, the `no` app language and `nb` lexical alias both expose the same validated Bokmål CEFR dataset. The Word List route, filters, counts, card entries and offline sidecar use that data; the `no` URL and response identity do not become `nb`. No second serving CSV or language migration.

### Literary Chinese reference-only vocabulary coverage (2026-12-22)

The shared Word List gate continues to expose HSK rosters for Literary Chinese (`lzh`) as reference vocabulary; its separate Level Test gate excludes `lzh` (SPEC-127), because modern Mandarin HSK does not support valid historical-language placement. Dictionary, reference lists, HSK labels, manual learner level and previous data remain unchanged.
