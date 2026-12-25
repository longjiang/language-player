# SPEC-049 — Web → Mobile Feature Parity (since `f0bad902a9`)

## Metadata

- **Spec ID**: SPEC-049
- **Feature**: A running list of user-facing features built on `apps/web` (only) that have **not** yet been ported to `apps/mobile`, since the commit `f0bad902a9` — `feat(mobile): replace Linking.openURL with in-app WebViewSheet for image search`
- **Status**: in-progress (living document — append as new web-only features land)
- **Created**: 2026-08-06
- **ROADMAP Phase**: Phase 4 (Dictionary) / Phase 5 (Content Features) / Phase 6 (User Features)
- **Scope**: `apps/web` → `apps/mobile` (the fresh React Native/Expo 57 port per ADR-0010)
- **Method**: `git log f0bad902a9..HEAD -- apps/web` diffed against `-- apps/mobile`, then filtered to user-facing features
- **Related specs**: [SPEC-032 — EPUB Reader Re-engineering](032-epub-reader-re-engineering.md) · [SPEC-047 — Corpus Tab (Sketch Engine)](047-corpus-tab-sketch-engine.md) · [SPEC-030 — Radix UI Migration](030-radix-ui-migration.md) · [SPEC-052 — Mobile Large Screen (iPad) Layout Parity with Web](052-mobile-large-screen-ipad-layout-parity-with-web.md) · [SPEC-053 — Mobile Offline Mode & Offline Sync](053-mobile-offline-mode.md)

## Overview

The web app (`apps/web`) continues to be the feature-velocity driver. Since the
image-search WebViewSheet commit `f0bad902a9`, **292 commits** touched
`apps/web`, of which only **38** also touched `apps/mobile`. This spec tracks
the user-facing web-only features so the mobile team can close the parity gap in
a prioritized order.

Per the project porting rules ([ADR-0010 — Fresh Mobile Port](../adr/0010-port-web-to-mobile-fresh-start.md) · [ADR-0017 — Unified Language Picker](../adr/0017-unified-language-picker.md), and the "Mobile Porting Rules" section of `AGENTS.md`), mobile must eventually match web
feature-for-feature. This document is the inventory to plan against. Features are
grouped by product area; each entry lists the web commits that implemented it and
a mobile status.

**Layout parity** is tracked separately in
[SPEC-052 — Mobile Large Screen (iPad) Layout Parity with Web](052-mobile-large-screen-ipad-layout-parity-with-web.md).
Its 2026-08-08 e2e large pass found iPad layouts are **largely ready for
shipping** — see the
[SPEC-052 e2e test results](052-mobile-large-screen-ipad-layout-parity-with-web.md#e2e-test-results-2026-08-08)
for the per-screen pass/fail matrix and the remaining follow-ups.

**Offline capability** is tracked separately in
[SPEC-053 — Mobile Offline Mode & Offline Sync](053-mobile-offline-mode.md).
Its 2026-08-08 e2e results show offline mode testing is **largely passing and
ready for shipping** — see the
[SPEC-053 test results](053-mobile-offline-mode.md#test-results-2026-08-08)
for the per-check matrix and the items still marked to be performed.

## How to use this spec

- **Update this list** whenever a new web-only feature lands (add a row, don't remove).
- **Mark a row `Ported`** only once the feature (or its documented equivalent) is
  actually present in `apps/mobile`.
- The shared packages (`@langplayer/shared`, `@langplayer/api-client`,
  `@langplayer/utils`) already carry most of the types/helpers these features
  need, so most rows are "port the UI, reuse the shared logic".

---

## 1. Dictionary — Search, Autocomplete & Sidebar

Web-only since `f0bad902a9`:

| # | Feature | Web commits | Status |
|---|---|---|---|
| 1.1 | English-definition lookup in dictionary search + autocomplete | `a6231de7`, `e56b97d7`, `876f0224` | **Ported** — mobile `(vocab)/index.tsx` has a debounced autocomplete dropdown (`dict.autocomplete(term, l2, true)`) surfacing English-definition matches |
| 1.2 | Prev/next buttons in the dictionary sidebar header | `5e9f00eb` | **Ported** — mobile `WordListSidebar` header has prev/next |
| 1.3 | Highlight the currently-viewed entry card in the dictionary sidebar | `78c8b725` | **Ported** — mobile `WordListSidebar` wraps the active card with `ring-2 ring-primary` |
| 1.4 | Related-words list surfaced in the entry sidebar (+ hide dead toggles) | `31b607aa` | **Ported (foundation)** — `SidebarSource.wordlist` gained a `source: 'corpus'` origin → "Related" title; sidebar toggle only renders when `isSidebarAvailable`. Actual related-words fetch lands with the Corpus tab (Section 4). |
| 1.5 | Hide the Conjugations tab for languages without inflections | `86c1427f` | **Ported** — mobile `DictionaryEntryTabs` uses `isInflectable(l2)` to omit the tab |
| 1.6 | Shared Radix sidebar primitive across dictionary/reader/epub/web-reader | `c025cdb5` | **Ported (mobile equivalent)** — sidebar built on `@rn-primitives/dialog` `DrawerContent` (slide-from-right), consistent with the app's interaction primitives |

**Notes:** Mobile's dictionary entry screen (`(vocab)/word/[entryId].tsx`) now has
a slide-in sidebar (`WordListSidebar`) fed by `SidebarSource` (search results,
autocomplete suggestions, saved, or future corpus related-words), with prev/next
navigation and current-entry highlighting. The search screen gained a debounced
English-definition autocomplete dropdown, and the Conjugations tab is hidden for
isolating languages. Item 2.x (saved-words entry cards) is tracked in Section 2.

## 2. Dictionary — Saved Words as Entry Cards

The web saved-words sidebar was rebuilt from a plain list into full dictionary
entry cards with rich metadata. Mobile now renders the same tiled entry cards.

| # | Feature | Web commits | Status |
|---|---|---|---|
| 2.1 | Render saved words as full dictionary entry cards | `eb037b50`, `1f9ecee7` | **Ported** — mobile `SavedWordEntryCard` renders each saved word as a compact `DictionaryEntryCard` (lazily enriched via `refreshEntry`) |
| 2.2 | Show saved-word metadata (date/source/context/form) on entry cards | `6e055336`, `a39bbe11`, `b1232785`, `430d089c`, `ec046c31`, `d395edd5` | **Ported** — compact card shows date · source type+title · context sentence |
| 2.3 | Highlight the saved word form in the entry-card save bar | `69c7f31b`, `fb5a93c2`, `913ac385`, `ea20faba` | **Ported** — `HighlightForm` bolds the saved surface form in the context sentence |
| 2.4 | Tile saved-word cards responsively (like explore) | `4f57d584` | **Ported** — saved-words screen tiles cards via a row-based grid (1–4 columns by width) |
| 2.5 | Remove the sort toggle from the saved-words toolbar | `a155f593`, `46a7aae2` | **Ported** — toolbar is filter-only, always newest-first |
| 2.6 | Cap video titles in the entry-card save bar | `b243f825` | **Ported** — `capSourceTitle` (5 words / 15 chars) applied to source titles |

**Fix log (to-do: "dictionary sidebar entry cards broken / crash")**:
- The compact card's saved-metadata block nested lucide **Svg icons inside an RN
  `<Text>`** (the only such case in the app) — a hard crash on Android and
  dropped icons on iOS whenever a saved entry with a video/text source rendered
  (common in the dictionary sidebar). Icons now render as sibling `View`s next
  to the text (web renders them inline in a DOM `<p>`).
- `WordListSidebar.resolveItemEntry` was a weak port of web's
  `fetchSavedWordEntry`: it did a head **batch** lookup then re-checked the id
  cache, which returns the wrong sense for multi-sense heads, nothing at all for
  LLM entries, and null for ids that don't decompose (no head fallback). It now
  resolves by composite id through the shared id cache → offline dictionary →
  the exact `/dictionary/entry` fetch (same call as the entry detail page) →
  head lookup for legacy ids, normalizes the returned entry's id to the list
  item's id (bookmark/saved-metadata tie), and never throws (failures fall back
  to the clickable head row).
- **Tapping a sidebar card crashed with "Couldn't find a navigation context"**
  on narrow screens: the sheet rendered through the Zustand Dialog portal, whose
  root `PortalHost` (app/_layout.tsx) sits OUTSIDE the expo-router navigator's
  per-screen context. `ui/sidebar.tsx` now renders the narrow-screen drawer in
  an RN `<Modal>` (children keep full React/navigation context) — the same fix
  SPEC-023 applied to `HamburgerDrawer`. Sidebar content also uses the
  context-free imperative `router` instead of `useRouter` so navigation never
  depends on the surrounding rendering context.

## 3. Dictionary — Image Search (popup + entry)

The web image-search experience went through several iterations (Openverse →
LLM-rewritten → Bing → back to Openverse + LLM polyfill) and gained a rich grid.
The shared **types are in `@langplayer/shared`**, so mobile only needs the UI.

| # | Feature | Web commits | Status |
|---|---|---|---|
| 3.1 | Openverse image search tab in the dictionary | `7a827c74` | **Ported** — mobile `ImageSearchResults` (grid variant) added as an Images tab in `DictionaryEntryTabs` |
| 3.2 | LLM-rewritten image search with filter pills | `f5951ae3`, `7d839a0c` | **Ported** — mobile grid fetches LLM queries via `POST /dictionary/image-queries` and shows query pills |
| 3.3 | Scrollable query pills, paginated grid, query relaxation | `1fb1c689`, `a42d5711`, `d2b91511` | **Ported** — scrollable pills, 3-col paginated grid, query relaxation ladder |
| 3.4 | Skeleton loading states + full-row grid placeholders | `a51690cf` | **Ported** — skeleton pills + grid placeholders while loading |
| 3.5 | Compact image strip in the popup dictionary | `f563f091` | **Superseded** — popup gallery removed on web + mobile; a "Search images" button (`t('action.search_images')`) opens Google Images instead (web: external link in a new tab; mobile: in-app `WebViewSheet`, same pattern as `DictionaryEntryCard`) |
| 3.6 | Replace Openverse → Bing via Flask → revert to Openverse + LLM polyfill | `5ea5ffb7`, `43dad42b`, `e9d0166f` | Backend/API — mobile consumes the same Openverse + `/dictionary/image-queries` endpoints |

## 4. Dictionary — Corpus Tab (Sketch Engine)

Fully documented in [SPEC-047](047-corpus-tab-sketch-engine.md). Mobile now has a
Corpus tab with all four Sketch Engine pills.

| # | Feature | Web commits | Status |
|---|---|---|---|
| 4.1 | Corpus tab with Sketch Engine pills (Collocations / Examples / Related / Mistakes) | `85eb7be4`, `10fc9ebf`, `cc19a18a`, `9b419715`, `b831dd04`, `60631ee1`, `60ad84db`, `548c33a2`, `5ad757c0` | **Ported** — mobile `CorpusPanel` (pills row) added as a Corpus tab in `DictionaryEntryTabs`; Collocations/Examples/Related/Mistakes sections consume the same `/sketch-engine/*` endpoints |
| 4.2 | Corpus text rendered as interactive tokenized text + term highlighting | `b7afa7a0`, `416357b9`, `e1e077aa`, `d350a874`, `4febef32`, `be6bfbc4` | **Ported** — collocations/examples render via mobile `TokenizedText` (tappable tokens + dictionary popup) with `highlightTerms`; L1 translations via `/translate` |
| 4.3 | Related words as an infinite-scroll card grid with bookmark + corpus source | `f43efb05`, `bb1a9777` | **Ported** — related words render as compact `DictionaryEntryCard`s (lazy entry fetch) that seed the entry sidebar with `source: 'corpus'` |

Use the shared `Sketch*Response` types from `packages/shared/src/types.ts` (added
in SPEC-047) directly — no new API work needed on the backend. Notes: the corpus
picker dropdown is not ported (auto-resolved default corpus is used); Mistakes is
zh-only as on web.

## 5. Dictionary — AI Explain (DeepSeek)

| # | Feature | Web commits | Status |
|---|---|---|---|
| 5.1 | Embed pro-gated DeepSeek explanation in the full entry card | `aa938b30`, `f3dce79f`, `eea1eed1`, `d1df2dec` | **Ported** — mobile entry DeepSeek tab + popup embed Pro-gate via `useSubscription` |
| 5.2 | Interactive tokenized L2 strings in AI explain responses | `dab49f8c` | **Ported** — new mobile `MarkdownExplanation` renders backticked L2 spans as interactive `TokenizedText` once streaming finishes; prompt appends `prompt.explain_ticks`; spans render plain and bold like web (saved-word highlight, quick gloss, interlinear definitions, byeonggi, phonetics, and quiz blanking all off) |
| 5.3 | Ask DeepSeek for two same-sense usage examples | `9659e1b8` | **Ported** — `prompt.explain_word` already asks for "2 examples with translations" |
| 5.4 | Show "Let AI Explain" instantly + share subscription status app-wide | `e7cc6246` | **Ported** — button + Pro gate present; autoLoad streams instantly for Pro users |

## 6. Review (flashcards)

| # | Feature | Web commits | Status |
|---|---|---|---|
| 6.1 | Show phonetics on highlighted words; reveal on review-card flip | `a31015f4`, `5fb47ebb` | **Ported** — mobile `TokenizedText` gained `phoneticsOnHighlight`; the review context passes `phoneticsOnHighlight={showTabs}` so phonetics appear on the highlighted word after flip |
| 6.2 | Emphasize target form in review translation + render markdown | `a0fb8992`, `0d3df109` | **Ported** — review translation renders the target form in primary color (echoed leading form stripped) and shows the auto-translated context translation that was previously fetched-but-hidden |
| 6.3 | Halve review-card padding on phones, localize source dates | `ad52ca3c`, `28e01935` | **Ported** — mobile card already uses phone padding; `SavedWordSource` gained a `locale` prop and the review passes the L1 locale |
| 6.4 | Remove tap-to-rate zones from the review card | `42a235d3` | **Ported** — mobile review card has no tap-to-rate zones (rating is via the explicit bottom buttons only) |

## 7. Subs-Search & Player Translation Display

| # | Feature | Web commits | Status |
|---|---|---|---|
| 7.1 | Text action menu + translations on subs-search subtitles | `48a4ab92`, `ffcd83ac` | **Ported** — mobile subs-search subtitle is wrapped in `TextActionMenu` (copy/speak/AI explain/translate); translations already stacked via `SimpleSubsForDebug`; AI explain breakdown uses `MarkdownExplanation` (plain, bold, interactive L2 spans) matching web |
| 7.2 | Always stack the subs-search translation below the subtitle | `be6326bc`, `a2439ca1` | **Ported** — `SimpleSubsForDebug` renders the L1 translation below the active subtitle |
| 7.3 | Send target form to the translate API instead of pre-marking text | `faabb254`, `10f0ae7a`, `09d52d97` | **Ported** — `useSubtitleTranslation` gained `highlightForms` and sends per-line `forms` to `/translate_array`; `SimpleSubsForDebug` passes the matched highlight term per line |
| 7.4 | Specific translated YouTube player errors | `3345cb39` | N/A on native — YouTube player errors come from the native webview/player |
| 7.5 | Progressive SPEC-029 caption normalization | `5b0f9950` | Backend — server-side caption normalization; mobile consumes normalized captions via the server-side full mode (`subs_l2=1`). The mobile watch fetch uses a 60s `AbortSignal.timeout` so a cold import (~20s, YouTube fetch + LLM cleanup) isn't cancelled and mis-reported as "video unavailable"; per-video cost is one-time since cleaned captions are cached server-side |

## 8. Native Text Selection & Selection Actions

React Native has no `window.getSelection()`, but the feature is **ported as a
native equivalent** by [SPEC-084](084-mobile-selection-dictionary.md):
`TokenizedText` now hosts real native selection — long-press/drag on the native
ruby paragraph view (iOS `UITextView`, Android `TextView` +
`ReplacementSpan`s) and on the plain path — with the **native edit menu as the
tooltip** (Copy / Read Aloud / Look Up, no Select All). "Look Up" opens the
dictionary popup with the selected text as its lemma-less lookup term. Tap
remains the single-word shortcut. Device verification completed 2026-12-10.

| # | Feature | Web commits | Status |
|---|---|---|---|
| 8.1 | Native text-selection actions on `TokenizedText` | `f8933c22`, `b5ed5433` | **Ported (native equivalent)** — SPEC-084 Tasks 1–4: native paragraph selection on both platforms, the JS bridge and `selectionDictionary` on both host paths; the native context menu carries the actions (rev. 2026-09-07), the selection-release guard stops a one-character selection from also firing a token tap (rev. 2026-09-11), and a tap on the live selection or its handle grab margin no longer opens a token popup, so grabbing a handle can't destroy the selection (rev. 2026-12-10) |
| 8.2 | Selection opens the dictionary popup (instead of the action menu) | `8bcbf886` | **Ported (native equivalent)** — the menu's **Look Up** action opens `DictionaryPopup` for the selection, with the selection's sentence as `context` |
| 8.3 | Canonical phrase cards in the selection dictionary popup | `4dda1406`, `09f99c08`, `4dda1406` | **Ported** — SPEC-084 Task 5 adds the Phrases section (`/extract-phrases` → phrase cards) to the mobile popup |
| 8.4 | Pass the immediate sentence as selection popup context | `9263d87a` | **Ported (equivalent)** — mobile TokenizedText now passes the line text as `context` to its dictionary popup (biases AI explanation + translations) |

Enabled in the same places as web (SPEC-084 Task 6): the paginated readers (notes,
EPUB, web reader) and the single-line subtitle transcript — not the SRS review
card, the tokenizer page or the on-video band.

## 9. EPUB Reader & Bookshelf

Mobile now uses a **whole-book model** (`lib/epub-book.ts`: spine = flow, TOC =
bookmarks resolved to block locations, continuous pagination) with a
multi-book, language-specific bookshelf (`lib/epub-store.ts` + `EpubBookshelf`).
The web EPUB experience (SPEC-032) is fully ported:

| # | Feature | Web commits | Status |
|---|---|---|---|
| 9.1 | Whole-book model re-engineering of the EPUB reader | `78134763` (SPEC-032) | **Ported (mobile equivalent)** — `lib/epub-book.ts` converts every linear spine item once into a global block stream, resolves TOC entries (fragments kept) to `BookLocation { blockIndex, offset }`, paginates continuously across the whole book, and restores by location (no text anchors) |
| 9.2 | Per-book EPUB bookshelf with reading progress | `af91c627`, `204130ba`, `1bd69f54`, `d4af42e6` | **Ported** — `lib/epub-store.ts` (AsyncStorage) keeps one handle per book with `lastLocation`, `readChars`/`totalChars`; `EpubBookshelf` shows cover tiles + progress bars with add/remove actions |
| 9.3 | Language-specific EPUB bookshelf | `d7c987f8` | **Ported** — each book is tagged with the L2 it was uploaded under (no OPF language sniffing); the shelf filters to the current L2. Legacy untagged books still appear everywhere so they never disappear (re-import to assign an L2) |
| 9.4 | In-book search with snippets + chapter navigation | `cec93152`, `f32df70d` | **Ported** — new `BookSearchDialog` searches the current chapter's text blocks with highlighted snippets |
| 9.5 | Highlight EPUB search matches in the reader | `7f11764f`, `e4920f2e` | **Ported** — search results highlight the term and jump to the matching page (`blockPage` added to `use-epub-pagination`) |
| 9.6 | Open EPUBs straight to content + page-number estimates | `08f95227`, `4de9a652` | **Ported** — bookshelf clicks open straight to the saved location (no cover tap); the reader shows continuous whole-book page numbers (`n / total`); page-number estimates N/A |
| 9.7 | In-book back history + in-content link fragments | `3a18d4bf` | **Ported (mobile equivalent)** — reader header Back pops the in-book jump stack (TOC / search / internal links) and closes the book when empty; content links are parsed into link formats and tapping a linked token resolves its fragment via the book model (external links open in the system browser) |
| 9.8 | Dictionary popup spawned from clicked token / internal links | `e7ca8271`, `39f085f9` | **Ported** — mobile reader renders via `TokenizedText` (tap-to-lookup dictionary popup); internal links now navigate via link formats (9.7) |
| 9.9 | PDF bookshelf entries + AI page reader (cover, thumbnails, TOC/thumbnails buttons) | web `2b51c948`, `55f2abd0`, `61c91a67`; mobile `ee25094a`, `6967958` | **Ported (iOS; device pass pending)** — [SPEC-089](089-pdf-and-image-reader.md) § Mobile implementation, [ADR-0061](../adr/0061-mobile-pdf-native-rendering-module.md): local native module (`modules/pdf-render`, PDFKit / `PdfRenderer`), no pdf.js, no standalone screen (embedded in the EPUB reader). Android runs without a TOC until the PdfBox outline lands |

**Notes:** Search (9.4/9.5) and the reader now operate over the whole-book
block stream, so results cover every spine item exactly once and include the
nearest preceding TOC chapter label. Pages are continuous across the entire
book, and progress on the bookshelf is character-based
(`readChars`/`totalChars`), so it never depends on the viewport.

**Import:** a multi-file pick publishes each book to the shelf the moment its
metadata is saved (a per-book `listEpubs` in `use-epub.pickFile`) rather than
holding a single spinner for the whole batch, so books appear one at a time as
they finish copying/unwrapping/parsing — the web `addBook` → `refreshBooks`
per-file behavior, not a screens-wide spinning state.

**Pagination (web parity update):** the EPUB reader now uses the same
web-style lazy measured pagination as `usePaginatedBook` — only a window
around the current page is rendered in the hidden measuring view (160 blocks
at a time), heights are cached for revisits, page breaks use the real reader
viewport height, and the total page count is a chars-per-page estimate
(`n / total`) instead of a whole-book estimate pass. Search/TOC/link jumps
land directly on the target block (`goToBlock`), and translation toggles
re-measure the current layout. Page turns also support swipe left/right: the
page follows the drag, springs back under the threshold, and animates out to
the next/previous page past it.

**Defer-until-settle page flipping:** page turns never block on measurement.
A turn applies instantly — the break is computed from already-measured heights
when the current window covers it, otherwise from a chars-per-page estimate —
so content (plain text via the `TokenizedText` defer path) is visible
immediately with no spinner. The heavy work runs only once flipping stops: at
`SETTLE_MS` (600 ms) after the last turn the background lemmatize/translate
requests and the exact re-measure start (the page still renders plain text),
and at `RENDER_COMMIT_MS` (1500 ms) of continuous idle the heavy tokenized
(ruby/furigana) render is committed. The two-stage gap means a short pause
(~1 s) followed by another flip streak never pays for a tokenized render that
gets thrown away: resuming flipping aborts the in-flight lemmatize/translate
requests (AbortControllers) and bumps the generation counters, so nothing from
the pause leaks into the next streak. Stale in-flight responses are dropped by
bumping the generation counters at navigation time (translations are keyed by
local block index, so a stale response would otherwise land the old page's
text on the new page). Reading-location persistence is debounced (800 ms) and
flushed on close/unmount.

`.epub.zip` / `.zip` wrappers are unwrapped on import (archive itself, single
inner `.epub`, or extracted EPUB folder).

## 10. Web Reader (article/text) — `apps/web` only

The web reader is a separate feature from the EPUB reader. Mobile has a
`(reading)/web-reader.tsx` screen, but the web version has significantly more:

| # | Feature | Web commits | Status |
|---|---|---|---|
| 10.1 | Web search + markdown formatting | `c2c21453` | **Ported** — search results replace suggestions (SPEC-145) |
| 10.2 | Sync reader URL to the browser address bar | `6dffd845` | N/A on native |
| 10.3 | Sniff page title / tracked visited sites + visit date | `4dc92ca8`, `1db5bc86`, `1e708204` | **Ported** — new `reader-history` (AsyncStorage) tracks up to 50 visited sites per L2 with title and visit date. Rename and delete are scoped to that language (SPEC-145). Shown in a History dialog from the bottom-bar **…** action menu (with Copy URL and Open in Browser), with Clear asking this language only vs all languages with history. Title sniffing already present via `extractTitle` |
| 10.4 | Open reader links in-app + back-to-home button | `47a42ef5`, `ff3e8e62`, `cda9d465` | **Ported** — search results load in-app; header gains a Home button to return to the reader home |
| 10.5 | Hide edit/read mode tabs | `c25280a5` | Web-only filter |
| 10.6 | Cap text-source titles in the save bar | `7908cd37` | **Ported** — `capSourceTitle` (5 words / 15 chars) added in Section 2 applies to text-source titles |
| 10.7 | Clickable chevron links | `5f94d5a2` | N/A on native — links open via result/visited rows instead |

**2026-12-17 parity update.** The mobile Web Reader now matches the web home
(centered title, in-field clear X, recent searches and visited-sites columns,
clear controls beside section titles, lazy title translations, dimmed visited
results, search state preserved across reading and Close), the immersive
reading chrome (Show toolbars / Close, dimmed page title, immediate loading
with cancellable spinner), and the title translations in the History dialog.
The mobile TOC modal is height-bounded so its heading list renders. Native
navigation uses the native screen/back stack rather than browser history
states.

## 11. Quick Gloss & Translation Styling

| # | Feature | Web commits | Status |
|---|---|---|---|
| 11.1 | Restyle quick gloss with parens and smart spacing | `a793418c` | **Ported** — mobile quick gloss now renders `('definition')` (parens + typographic quotes, muted, leading/trailing space) matching web |
| 11.2 | `TokenizedText` respects the text-scaling setting everywhere | `03ea9b55` | **Ported** — mobile `TokenizedText` derives `textStyle` from the zoom setting in every render path (base 16 + zoom×2) |

## 12. Language Picker & Branding (shared/fundamental)

These are shared or infra-oriented; mobile already received most of them
(shared primary-color token `f37fd9e6`, language-picker parity `e220b637`,
auth flows). The row-API work (`50fa43b7` web vs `fe22b900` mobile) is also in
place on both. No porting action required for this bucket — included for completeness.

| # | Feature | Web commits | Mobile status |
|---|---|---|---|
| 12.1 | Brand primary-color switch to brand purple | `f37fd9e6` | **Ported** (shared token) |
| 12.2 | Language picker polish + instant UI retranslate on L1 change | `e220b637` | **Ported** (ADR-0017) |
| 12.3 | Show L1 self-names in the language picker | `742bed0a` | Pending check |

---

## Not included

Excluded from the inventory as **not user-facing parity items**:

- **Chore/refactor/perf/style/debug** commits (e.g. `252657a7` Turbopack,
  `bd5089d6` Next 16, `c5c196f3`/`6f507641` Radix migration, `e8f1057e` token
  refresh — mobile already tracks this via `fe07cf02`, `43dad42b`, `d486f3e5`,
  various `style(web)`/`fix(web)` alone).
- **Auth flows** (password-recovery, confirmation fragments, auto-login from
  links) — mostly web/infra; mobile parity is a separate concern from the
  feature inventory (`f6a8d330`, `969f4028`, `419896cc`, `fbdd4a27`, `0e58417c`,
  `b1308b04`).
- **Row-API progress/SRS/settings** — web `50fa43b7` mirrors mobile `fe22b900`.
- Web-only **i18n of plan cards** on go-pro/profile (`24f7d3e5`, `56f529f9`) —
  string-level, low priority.

## Suggested porting priority

1. **Corpus tab (Section 4)** — biggest dictionary gap; shared types exist, UI only.
2. **Image search grid (Section 3)** — replaces the WebViewSheet stand-in.
3. **Saved-words entry cards (Section 2)** — high-visibility dictionary UX.
4. **AI Explain in entry card (Section 5)**.
5. **EPUB bookshelf + in-book search (Section 9)** — large but self-contained.
6. **Subs-search translations + review phonetics (Sections 6–7)**.
7. **Web reader search/visited sites (Section 10)**.

## Open Questions

- Should the native **WebViewSheet** image search (the commit `f0bad902a9` that
  anchors this range) be replaced by the native grid, or kept? Decisions here
  affect Section 3 scope.
- ~~Mobile currently uses a **single-file** EPUB reader. Do we port the
  whole-book bookshelf model, or is per-device rendering enough for v3?~~
  **Resolved (2026-08-07)** — mobile ported the whole-book model + bookshelf
  (Section 9); search results and progress now span the entire book.
- The list should be revisited at each mobile release to mark rows **Ported**.

**Illustrated EPUB source pages:** native parity with [SPEC-032](032-epub-reader-re-engineering.md) uses the shared fixed-layout detector and existing Page View/Clean Text panel, with embedded-text-first recognition, source-page sync and narrow legacy image/text/font layout support. Device visual QA remains a separate release check.
