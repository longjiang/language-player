# Paginated Reader

## Metadata
- **Spec ID**: SPEC-087
- **Feature**: The paginated reading component shared by the web and mobile readers — paged reading, content parsing, translation, and tokenized-text actions
- **Status**: complete
- **Created**: 2026-08-23
- **ROADMAP Phase**: Phase 5 (Content Features) — "Reader and Notes"
- **Scope**: `apps/web` and `apps/mobile` paginated reader
- **See also**: [SPEC-083 — Mobile Unified Markdown](083-mobile-unified-markdown.md) · [SPEC-078 — Resizable Text|Translation Splitter](078-resizable-text-translation-splitter.md) · [SPEC-077 — CSS-Columns Paginated Reader Panel](077-css-columns-paginated-reader.md) · [SPEC-084 — Mobile Selection Dictionary](084-mobile-selection-dictionary.md) · [SPEC-082 — Mobile/Web Parity Reader](082-mobile-web-parity-reader-subs-sync.md) · [ARCH-030 — Native Ruby Text Rendering](../arch/030-ruby-text-native-rendering.md)

## Overview

The Paginated Reader is how someone reads any text in Language Player — a translated article, an EPUB book, or pasted text — in **pages** rather than a continuous scroll. It shows the target-language (L2) text as interactive, tappable words with optional pronunciation (ruby), together with the native-language (L1) translation. On a wide screen the translation sits beside the text in a column you can resize; on a narrow screen it sits below it. The L2 and the translation stay aligned line-for-line, whether or not readings are shown.

This spec describes what the reader must do — the finished product behavior — for both web and mobile. Where the two platforms differ it is only because of the input/output they have (touch vs mouse/keyboard, a wide window vs a tablet), never in the feature set.

## User Stories

- As a reader, I want the text broken into whole pages that fill the screen exactly, so I read forward one page at a time without a scrolling bar.
- As a reader, I want to turn pages with buttons and by swiping/flicking (and on web by keyboard), so it feels natural on my device.
- As a reader, I want every word tappable to open its dictionary entry, and each paragraph to offer Copy / Speak / AI Explain / Translation, so I can look things up without leaving the page.
- As a learner, I want the translation on the right on wide screens and below on narrow screens, kept aligned to the words, so I can follow the meaning line by line.
- As a reader, I want to widen the text or translation column myself and have that choice stick, so I can read the way I prefer.
- As a reader, I want a book's real structure (headings, lists, tables, images, code) preserved and each chapter to start a new page, so reading feels like the original.

## Requirements

These are grouped by feature area. Each requirement describes the finished behavior, not how it is built.

### 1. Paged reading

- **One page per screenful.** The reader lays the content into pages so that each page fills the available viewport height exactly. There is no continuous vertical scroll bar between pages; a tall block can scroll *within* the page, but page breaks are the primary navigation.
- **Navigation.** The reader always exposes previous/next controls and a page counter. The counter is tappable/clickable and opens a **jump-to-page** dialog.
- **Page count.** Once measured, the total page count is exact. A large book still in progress shows an **estimated** count (marked with a `~`) and refines to the exact count once measurement settles.
- **Turn gestures.** All of these turn a page:
  - previous/next buttons;
  - a swipe/flick on touch (a flick past a small distance or with enough velocity turns the page; a short drag snaps back, and an in-progress turn is cancelled);
  - keyboard on web (`←`/`↑`/`PageUp` previous; `→`/`↓`/`PageDown`/`Space` next), ignored while typing or focused on a control;
  - a pointer drag-flick on web; a mouse drag is reserved for selecting text; a trackpad horizontal wheel swipe also pages on web.
- **Re-pagination without losing your place.** When the content, the window/viewport size, the text size or zoom, the line spacing, the translation setting, the translation size, or the column split changes, the reader re-paginates — but it keeps you on the block you were reading rather than snapping back to page 1.
- **Immersive reading (books).** In a book, the reader chrome can be hidden. Tapping the blank area toggles the chrome; when hidden, a muted chapter title and page count stay overlaid. Top and bottom reserved strips keep the controls reachable.

### 2. Content parsing (markdown and HTML/EPUB)

- **One shared pipeline.** Web and mobile use the same parser so a document renders identically on both.
- **Web-page fetch contract (ADR-0052, ADR-0066).** A URL is fetched through Flask `/proxy`, which validates the target (http/https, public addresses, every redirect hop), sends browser navigation headers, and classifies anti-bot challenge responses. Directly fetched HTML is cleaned server-side with Trafilatura and returned as `text/markdown` (links, images, tables and formatting kept, comments excluded; a conservative trim removes trailing share/editor/logo blocks). Blocked or unextractable pages fall back to DeepSeek Fetch first and Jina Reader last; if every cleaner fails on a directly fetched HTML page, the raw HTML is returned for the shared converter. The shared `fetchReaderPage()` requests the `meta=1` envelope and reports `{text, format, navigation?}`; `readerPageMarkdown()` passes markdown through (HTML is converted with the shared converter). A page with no readable text is an error, not a blank pane: blocked pages show `msg.site_blocks_reading`, empty pages `msg.page_has_no_readable_text`. Even a 200 response carrying a recognizable short HTTP 403 error page is blocked, not article content. For blocked web pages, both apps offer the localized **Open in Browser** action for the original HTTP(S) URL. The reader never displays a raw `HTTP 403`.
- **Site navigation stays separate from article content.** For directly fetched pages cleaned by Trafilatura, the server extracts raw-HTML headings that were removed from the cleaned content into `navigation: {level, text, href, anchorText?}[]` (hidden headings and headings retained in the article are excluded; plain headings without a usable http(s) or resolvable in-page link are omitted so every row is tappable). The web and mobile web-reader TOC dialog shows these under a localized **Site navigation** section. External `href` entries open inside the reader; same-page `#fragment` entries are kept only when the raw target's text resolves to a cleaned block, in which case selecting one jumps to that block (unresolvable in-page anchors are removed). Article headings continue to populate the article TOC. Hosted fallbacks have no raw HTML, so their navigation list is empty.
- **Block model.** Markdown and HTML become a flat list of blocks:
  - headings 1–6;
  - paragraphs;
  - blockquotes;
  - list items, nested, with ordered/bulleted markers and numbering;
  - fenced code (with its language);
  - thematic breaks (`hr`);
  - raw inline HTML — shown as its source, never executed;
  - images;
  - GFM tables (real rows/columns, not preformatted text).
- **Inline formatting.** Within a text block, bold, italic, code, links, strikethrough, and highlights are preserved.
- **Images.** A block that contains **only** an image is a standalone image block, sized to the reader's visible page (never wider than the content column, never taller than the page's scroll area, never upscaled beyond its natural size). A block that contains **text and an inline image** keeps the image **inline** (as an `image` format range on the text block) and renders it inline inside the tokenized text, so it flows with the surrounding words rather than being split out. Book/embedded images are resolved to a displayable source. *(Mobile note: the native paragraph ruby renderer does not yet draw inline images — see the mobile feature-parity gap below — so the mobile reader currently splits a text+inline-image block back into adjacent text / standalone image blocks until native inline-image drawing lands.)*
- **Web image requests.** Reader-rendered images in web markdown blocks and inline image ranges use `referrerPolicy="no-referrer"`; hosts with hotlink protection (which return 403 for a localhost/cross-origin Referer) must still render.
- **Image sources (mobile).** Sample content is authored once for both apps and points at web-root paths (`![travel](/travel.png)`), which a browser serves from `public/` but React Native cannot load. The mobile reader resolves those app-relative paths to their **bundled** asset (`apps/mobile/lib/reader-assets.ts` → `Image.resolveAssetSource`, which also yields the intrinsic size, so the block never waits on a size lookup). Any URI the reader cannot resolve — or that fails to load — must **settle**, never spin forever: the block falls back to the markdown alt text (and collapses when there is no alt text), with the failure logged. An image block must never leave an endless loading spinner on the page.
- **Books (EPUB).** Each chapter's XHTML is parsed into these blocks, preserving heading hierarchy, lists, tables, images, and code. Internal links resolve to in-book targets. **Each chapter starts a new page.**
- **Plain pasted text.** Newlines become paragraphs.
- **Paragraph indent.** Book paragraphs are indented by one full-width ideographic space. When shown, the translation mirrors the same indent on its **first line, in both layouts** (side-by-side *and* stacked) — and this mirroring is the **same behavior in every reader** (books and the notes/web reader alike), not just for books.

### 3. Translation display

- **Toggle.** A shared Display setting turns the L1 translation on or off for the tokenized text, everywhere (the reader and the settings screen agree). Turning it on/off re-paginates the page. In the mobile Image Reader, the switch and layout respond immediately while the shared setting updates. Show available translations right away and use placeholders for pending text. Keep the current reading position during re-pagination.
- **Translation recovery.** Each new source page starts fresh, even when its paragraph indices match the previous page. Retry missing translations after transient failures. A late result must never populate a different page.
- **Stacked (narrow screens).** When there isn't room for two columns, the translation renders directly under the L2 text using the Settings line-height multiplier at the translation’s own font size. When pronunciation guides add height to the original lines, scale that extra space by the translation size ratio too. For example, at 90%, a 33 pt original pitch yields about 30 pt between translation lines. The translation wraps independently without baseline alignment. It mirrors the L2 paragraph's first-line indent by default — the **same behavior in every reader** (books and the notes/web reader alike).
- **Side-by-side (wide screens and portrait tablets).** The translation renders in a column to the right of the L2 text on wide screens **and on portrait tablets** (e.g., an iPad), not only on desktop-wide displays. The L2 column takes the larger share of the width and the translation the remainder. **The translation's first line carries the same first-line indent as the L2 paragraph** (the mirrored indent described in §2): an indented paragraph is visibly indented in both columns, so the paragraph's opening is marked the same way on each side. The indent is one ideographic space **at the translation's own font size** — the translation is set smaller than the L2, so its indent is narrower in absolute terms, exactly as in the stacked layout. The indent is part of the line's measured wrap (the first line wraps around it), never an overlay that pushes the line past the column edge.
- **Baseline alignment (requirement).** In the side-by-side layout every translation line must baseline-align with the corresponding tokenized L2 line **whether or not ruby phonetics are on**. The reading (furigana/pinyin) bands on the L2 must not push the translation off its line.
- **Line-for-line pairing.** Each translation line sits on its L2 line's baseline. If translation is available for some of the L2 lines and not for others, then the L2 lines without a translation leave an empty space so nothing drifts out of alignment. If none of the L2 lines have translation, then translation display simply does not apply. When the translation wraps to more lines than the L2 has, the first lines stay baseline-aligned and the remaining translation lines flow directly below, so the whole translation is always shown.
- **One line pitch for the whole translation column.** Every translation line in the side-by-side column — the baseline-aligned lines *and* the extra lines past the L2 paragraph's line count — is one row on the L2 line grid: the same line pitch (the L2 line's pitch) and the same baseline offset within its row. Extra lines pair with the L2 paragraph's **last** line to inherit that row geometry. A translation line must never be tightened up against the line above it (e.g. by taking the translation font's own natural leading), because a single column with two different line pitches reads as broken spacing at exactly the block where the translation outruns the L2. A block whose translation wraps past the L2 line count is consequently taller than its L2 column.
- **Sentence highlight.** Both stacked and aligned translations on web and mobile use the shared highlight foreground only (SPEC-046 §1.4); the background is unchanged. This applies to paired sentences in all Text View readers, not saved-word or search marks. Tapping a L2 sentence highlights the matching translation sentence; the dictionary popup can present a linked source sentence.
- **Blocks with hard line breaks.** A block's text may contain hard line breaks (a book's verse, address, or museum-label block; an OCR'd caption block). Those breaks are **structure, not prose**: the L2 renders them as real line breaks, the translation is returned with the same line structure (SPEC-006 § `POST /translate_array`), and it **renders on the same number of lines**. The L2↔translation mapping is therefore two-level — lines first, then sentences inside each line — so hovering or tapping a token in the L2's line *k* highlights the translation's **line *k*** (and, within that line, its nearest sentence). Line-for-line correctness must never depend on how many sentences a line happens to contain.

### 4. Resizable text/translation column

- **Draggable divider.** In the side-by-side layout a slim vertical handle sits between the L2 and translation columns.
- **Invisible until dragged.** The handle's divider line is **invisible by default** (no permanent line between the columns); it appears only once the user starts adjusting it — while dragging (touch) / on hover-drag (web). The boundary area stays a full draggable touch/pointer target so the drag remains discoverable.
- **Live resize.** Dragging it resizes both columns as you move, clamped to a range (an approximate 3:7 to 7:3 split) so neither column collapses away.
- **Persisted and shared.** The chosen split is saved and reused across page turns and sessions, and shared by all the readers.
- **Re-pagination.** Changing the split re-paginates so page breaks match the new column widths.
- **Hidden when stacked.** On narrow screens (no side-by-side) the handle is not shown.

### 5. Tokenized Text

- **Words are interactive tokens.** The L2 text is broken into tokens — words and punctuation. Only word tokens respond to a tap (opening the dictionary); punctuation marks are not tappable.
- **Word tokens reconstruct the source.** Tokens concatenate back to the original text exactly (no missing or doubled spaces, newlines preserved), so selecting/copying gives the true source.
- **Phonetics (ruby).** A shared per-language display setting controls phonetics: **ruby** (reading shown above the characters), **word** (the word replaced by its reading), or **off**. It applies consistently to language blocks in the reader.
- **Readings attach to the right characters.** The reading sits above the base characters it belongs to: per-character pinyin/jyutping for Chinese and Cantonese, per-kanji furigana for Japanese, romanization for Korean and other languages with a reading.
- **Uniform lines with readings.** Words without a reading still reserve the same vertical slot, so a line keeps one pitch whether or not every word carries a reading.
- **Consistent spacing across languages.** Two measurements must be identical in every language and script: the **ruby↔base gap** (the vertical distance between the bottom of the reading glyphs and the top of the base characters) and the **line pitch** (each line's full height including its reading band). A reading must never overlap the characters below it or the line above it, in any language. *(Updated 2026-12-15 — SPEC-142 Task 11: the ruby line pitch is now uniform across languages, browsers, and devices — base leading + reading band in ruby mode (39px at 16px × 1.625; 57px at 24px) and base leading when ruby is off (26px). Web writes that pitch explicitly instead of relying on browser-native ruby growth. The ruby↔base gap itself remains font-metric dependent and is outside that task.)*
- **Rendered on the native text engine.** Readings use the platform text engine so ruby typography (centering, overhang) matches the platform; the result is layout-neutral whether or not a native renderer is available.
- **Plain (pre-tokenized) text matches the tokenized render.** While turning a page the reader shows plain text until the new blocks' tokens arrive. That plain state must render through the **same native paragraph engine** the tokenized state uses (a single non-tappable run) whenever the tokenized path uses it (ruby mode or selection, definitions off, non-inline). A plain React Native `<Text>` and the native paragraph engine disagree on CJK glyph weight/size at identical `fontSize`/`linePitch`/`fontWeight`/`fontFamily`, so the two states must share the engine or the page visibly changes size/weight when tokens land.
- **Correct CJK glyphs with the system font.** The base text uses the **system font** (so the line pitch is uniform across every script) and is **language-tagged**, so the platform's CJK font fallback renders the right glyph variant per language (simplified vs traditional Chinese, Japanese kanji, Korean) — see [SPEC-088 — CJK Glyph Rendering](088-cjk-glyph-rendering.md).
- **Highlighting.** Saved words and searched/highlighted terms are visually marked, and a reviewed/target word is highlighted even when its inflected surface differs from the saved headword.
- **Quiz mode.** Words can be blanked and progressively revealed so a reader can self-test.
- **Script variants.** Where a language has script variants (traditional/simplified Chinese, Korean hanja, Vietnamese hán tự), the text follows the user's display setting.
- **Hard-words-only.** When the per-language proficiency filter is set, only words the user hasn't yet mastered get a reading.
- **Karaoke (video).** In video subtitles, the spoken words are highlighted and the not-yet-spoken words are dimmed in time with playback.
- **RTL scripts.** Right-to-left languages (Arabic, Hebrew, Persian, …) render right-to-left with readings in the correct direction.

### 6. Tokenized-text action menu

- **Per-block menu.** Each L2 text block exposes a "more" (⋮) affordance with:
  - **Copy** — copy the block's text;
  - **Speak** — start continuous read-aloud at the first sentence of this block (see Read-aloud playback below);
  - **Let AI Explain** — a streaming AI explanation of the block in a modal;
  - **Translation** — show/hide or view the block's translation.
- **Interactive words.** Every word in the tokenized text is tappable: tapping opens the dictionary popup (definition, add to vocabulary, linked examples). Selecting text opens the dictionary for the selected span.
- **Formatting honored.** Bold/italic/code/links/underline in the source render in the tokenized text; linked phrases open the link.

#### 6.1 Trigger geometry — the ⋮ scales with the text

The action-menu trigger follows the tokenized text's rendered size instead of
a fixed icon box. Both platforms compute the same footprint from
`@langplayer/utils/action-trigger`:

- **Icon size** = the adjacent L2 text's rendered font size:
  16px × user zoom (`ZOOM_TO_REM[zoom]`) × per-surface `textScale`
  (1.33 only for single-line subtitles / the video band — SPEC-051).
- **Tap box** = one line pitch of that text: icon size × the user's leading
  setting (default 1.625). There is **no** `mt-1`: the box's top edge is the
  first line's top edge, and centering the icon in the box puts it on the
  first line's center. Box width stays the fixed 24px tap target
  (`ACTION_TRIGGER_SIZE_PX`).
- **Measuring mirrors must replicate it.** The readers' measuring passes
  reserve a spacer column for the trigger (web: `epub-reader-panel`,
  `pdf-reader-panel`, `tokenizer-language-card`; mobile: `PaginatedReader`'s
  `withActionSpacer`). Those spacers derive the same height from the same
  helpers — never hardcode `h-6 w-6` / `h-7 w-7` again, or pagination
  mis-measures short blocks at non-default zoom/leading.

### 7. Reader chrome

- **Controls.** The reader shows: previous/next, the page counter, the translation toggle (labelled with the Lucide **Languages** icon rather than a text label), and table-of-contents and search buttons (a chapter tree for books, a heading list for the notes/web reader; a leading H1 document title is omitted from the heading list because it only returns to the current top, and the TOC button stays visible but disabled when there are no heading or site-navigation entries), plus the current chapter name (books). The web reader adds a **…** action menu at the end of the bottom bar containing **History** (opens the visited-sites dialog; no persistent visited-sites sidebar), **Copy URL**, and **Open in Browser**. The History dialog's header Clear action asks whether to clear this language only or all languages with history. An **Ask AI** button sits next to Search and opens the reader summary chat (see §7.1). The notes reader additionally shows a **Corrective feedback** button after Ask AI, which opens the feedback report (see §7.2).
- **Web reader immersive view.** An opened webpage uses the ebook/image full-reading chrome: app header and bottom bar hidden by default, dimmed centered page title in the top strip, **Show toolbars** and **Close** at the top right, and no address bar/back-to-home/Load controls. Closing returns to the web reader home, preserving the active search field and results; browser Back/Forward traverse home and opened pages as SPA history states without a full reload.
- **Image actions (web reader).** Tapping either an inline image or a standalone Markdown image opens a dialog previewing the image with **Open in Image Reader**; when the image came from a link, **Follow link** is offered first and opens that link inside the reader. Open in Image Reader navigates to `/[l1]/[l2]/image-reader?url=<encoded image url>`; the image reader imports the bytes after restoring its gallery (Flask `/proxy` first, direct fetch fallback), adds the image to the gallery, and clears the handoff query parameter.
- **Empty / pending states.** The readable source stays steady at full opacity with its paragraph indent while words load. A load state (pulsing skeleton) shows while a page's words and translation are prepared, so the layout doesn't jump.
- **The load state always resolves.** A reader may show its loading state only while work is actually in progress — no reader may sit on a spinner indefinitely. When the content changes underneath a reader that is still measuring (a note body arriving in stages, an edited chapter, a translation or size change), the previous stream's measurements are dropped **and** the measuring pass that produced them is invalidated, so every block reports its size again; a measurement that makes no progress at all is recovered automatically and logged. Leaving the screen must never be the only way out. (Readers that paginate from an estimate, like the book reader, are never blocked on measurement.)
- **Notes.** The notes reader has a sidebar to create, rename, delete, and switch between notes.

### 7.1 Reader "Ask AI" summary chat

The **Ask AI** button (next to Search in the reader chrome) opens a Pro-gated
multi-turn chat that preloads one-tap summary follow-up buttons scoped to the
surface. It reuses the shared `AiExplanation` chat (SPEC-035) with content-based
presets. **There is no auto-response** — the chat opens empty and the user must
tap a preset button **or** send a free-form message to get an answer (the
`demandMode` prop; readers only):

- **Notes / web / image readers** — presets: *Summarize this text* (the whole
  loaded text) and *Summarize this page* (the current visible page). The
  whole loaded text is also **preloaded as context** whenever a free-form
  follow-up question is asked, so answers are grounded in the entire text,
  not just the prior turns.
- **EPUB reader** — presets: *Summarize this page*, *Summarize this chapter*
  (the current chapter), and *Summarize book up to this chapter* (chapters
  1…current, concatenated). The **entire book** is **preloaded as context**
  for free-form follow-up questions (`ReaderAiContent.text`), while the
  page / chapter / *book up to this chapter* presets stay scoped to their own
  ranges.
- Every preset injects a named block of the reader's `ReaderAiContent`
  (`text` / `page` / `chapter` / `bookUpToChapter`) into the shared
  `prompt.summarize` template. Content-carrying presets also append the
  summary-shape instruction (`READER_AI_SUMMARY_INSTRUCTION`: a concise
  overview of the arc, the key events, and the main characters — never a
  retelling) and, when the surface renders quote chips, the quote instruction
  (`READER_AI_QUOTE_INSTRUCTION`). The **12 000-char cap
  (`READER_ASK_AI_CONTENT_MAX`) was removed** — the full text / book is
  preloaded as context rather than truncated. When the preloaded context
  exceeds `READER_AI_CONTEXT_WARN_MAX` (1 000 000 chars), the chat shows a
  warning banner that long texts may yield slower / less precise answers.
- **Quote chips.** The model is asked to quote only a FEW short exact passages
  (`[[exact L2 passage||L1 translation]]` — never the whole text, and never a
  trailing dump of every passage), each on its OWN line as a standalone
  paragraph at the point it supports (never inside a sentence). Each marker
  renders as a full-width **block** chip at the position the model cited it:
  a row with a quote icon on the left and a right-chevron on the right, the
  passage (and its translation, beneath it) truncated in between. Both
  platforms keep chips out of the prose flow: `MarkdownExplanation` (web, via
  a remark plugin over `normalizeQuoteBlocks` output) and the mobile inline
  renderer walk `splitAiQuotes(normalizeQuoteBlocks(text))` so a marker the
  model slipped into the middle of a sentence is hoisted onto its own line —
  the chip is a block, never an inline span
  (`READER_AI_QUOTE_INSTRUCTION` + `normalizeQuoteBlocks` +
  `splitAiQuotes`). Use ONLY the `[[…||…]]` format — never markdown
  blockquotes. Wrapping quote marks are stripped (`cleanAiQuote`). **Every**
  marker renders as a chip (empty/malformed markers only are dropped), so a
  quote the model didn't copy verbatim still appears — tapping it opens the
  reader search, which may simply find nothing rather than leaving a gap in
  the response. Tapping a chip opens the reader **search** pre-filled with
  that passage and highlights the first match (the search dialogs accept
  `initialQuery` / `queryNonce` for this external trigger).

`PaginatedReader` exposes `onOpenAskAi` (render the button) and
`onPageTextChange` (report the current page's joined text) so a surface can
wire the chat. Quote chips are enabled by passing `quoteChips` + `onQuotePress`
to `AiExplanation`. Preset config lives in `@langplayer/utils`
(`READER_ASK_AI_TEXT_PRESETS` / `READER_ASK_AI_EPUB_PRESETS` /
`truncateReaderAiContent` / `READER_AI_CONTEXT_WARN_MAX` / `splitAiQuotes` /
`normalizeQuoteBlocks` / `cleanAiQuote` /
`READER_AI_SUMMARY_INSTRUCTION` / `READER_AI_QUOTE_INSTRUCTION`).

**Session persistence.** The reader Ask-AI chat transcript is persisted per
entity so it survives navigation/reload:
- *notes reader* — keyed by note id (`lp-ask-ai:note:<id>`);
- *web reader* — keyed by the loaded URL (`lp-ask-ai:web:<url>`);
- *image reader* — keyed by the current image id (`lp-ask-ai:image:<id>`);
- *EPUB reader* — keyed by the open book id (`lp-ask-ai:epub:<id>`).

`AiExplanation` accepts an optional `storageKey`; when set it restores the
transcript on mount and saves on every message change (web: `localStorage`;
mobile: `AsyncStorage`). A **Clear conversation** button (shown when a session
exists) resets and removes the stored copy.

**Dialog sizing (mobile).** The mobile chat is a modal anchored near the top:
its **top edge is fixed at 10% of the screen height** and never moves, while its
**height follows the transcript** up to 80% of the screen, after which the
transcript scrolls (`ReaderAskAiSheet.tsx` — the top inset reproduces the top
edge the old fixed-height, centred box had, and the ceiling is derived from the
height its backdrop box actually has, so the keyboard, which shrinks that box,
shrinks the dialog with it).
An empty chat is therefore a short dialog rather than a full-height one with
dead space below the input, and a streamed answer grows the dialog downward
instead of growing it symmetrically. **The web dialog is content-sized too**
(`max-h-[80vh]` + the scroll area's `min-h-0 flex-1 overflow-y-auto`,
`reader-panel.tsx`): it is the same size-rule, with one deliberate difference —
web keeps the dialog **centred** like every other web dialog, while mobile pins
the top edge at the 10 % inset it used to occupy.

### 7.2 Notes reader "Corrective feedback"

A button after Ask AI, on the notes reader only, opens a report on the whole
loaded text: overall feedback, each ungrammatical span with its rule and a
matched HSK 2025 grammar point (the chip opens the SPEC-119 detail view in a
dialog, as in SPEC-121), and a grid of misused words with suggestions. The
report is generated on demand and not persisted. Design, pipeline and the
grammar-matching measurements: [SPEC-122](122-reader-corrective-feedback.md).

### 8. Search, table of contents, and place

- **Search.** A search panel over the reader's content. For books it searches the whole book; for the notes/web reader it searches the block stream. Results show a snippet with the matched span highlighted (and a chapter label for books); clicking a result jumps to and highlights the matching block. Recent searches are remembered (and can be cleared). Matching is **invisible-char and whitespace insensitive**: zero-width/invisible characters (most commonly a zero-width space `U+200B`, which web pages and EPUB sources insert between CJK characters) and any whitespace run are stripped/collapsed on both the query and the text before substring search, so searching a visually-contiguous phrase matches even when an invisible character sits in the middle (implemented in `@langplayer/utils/findTextMatches`, shared by the web and mobile search panels).
- **Table of contents.** Books show a nested chapter tree highlighting the current chapter and its ancestors; the notes/web reader shows a heading-derived nested list (h1–h6, indentation = heading depth) highlighting the entry nearest the reader's position. Clicking an entry jumps to the page containing its block and scrolls that block into view when the page overflows its viewport. Previous/next chapter controls are available for books.
- **Position restore.** The reader remembers where you were (the block you were reading) and restores it when you reopen the same note, book, or URL — and survives a reload or a window resize.

## Glossary of Terms

Terms used throughout this spec, in plain language.

- **L1 / L2** — L1 is your native/interface language; L2 is the language you are learning. The reader shows L2 text (the thing you're reading) and its L1 translation.
- **Tokenized text** — the L2 text split into individual words and punctuation marks so each word can be tapped.
- **Token** — one word (or punctuation mark) unit after tokenization.
- **Lemma** — the dictionary/base form a word reduces to (e.g. *went* → *go*).
- **Ruby / reading** — the small pronunciation guide shown above characters: furigana for Japanese, pinyin for Chinese, jyutping for Cantonese, romanization for Korean and other languages. *Ruby mode* shows the reading above; *word mode* replaces the word with its reading; *off* hides it.
- **Reading band** — the vertical space reserved above the characters to hold the reading.
- **Ruby↔base gap** — the vertical distance between the bottom of the reading glyphs and the top of the base characters (the whitespace between the reading and the text it annotates). Must be consistent across all languages and scripts.
- **Line pitch** — the distance from one line's top to the next line's top; i.e. each line's full height including its reading band. A larger line pitch means the lines are farther apart.
- **Baseline** — the invisible horizontal line a line of text sits on (roughly the bottom of most letters). Two lines are *baseline-aligned* when their baselines sit at the same height.
- **Baseline alignment (translation ↔ L2)** — a translation line's baseline is placed at the same height as the L2 line it pairs with, so the two columns line up when you read across.
- **Block** — one unit of content in the reader: a heading, paragraph, list item, blockquote, code block, image, table, or horizontal rule. The reader pages and lays out these blocks.
- **Block model** — the set of block types plus inline formatting the parser turns markdown/HTML into.
- **GFM table** — a table written in GitHub-flavored Markdown syntax.
- **Thematic break (`hr`)** — a horizontal rule separating sections.
- **Hard page start** — a point where a new page must begin regardless of leftover space, e.g. the start of each chapter.
- **Spine item** — one chapter/section in an EPUB book.
- **Side-by-side** — the L2 text and translation shown as two columns next to each other (on wide screens and portrait tablets).
- **Stacked** — the translation shown directly below the L2 text (on narrow screens).
- **Split** — the share of the row's width given to the L2 column vs the translation column in side-by-side layout.
- **Clamp** — the allowed range (roughly 3:7 to 7:3) past which the drag handle won't resize a column.
- **First-line indent** — a paragraph's first line pushed in by one full-width ideographic space (a typographic indent used in books).
- **Immersive mode** — hiding the reader chrome so only the text shows, with floating page/chapter labels.
- **Karaoke** — highlighting the word being spoken and dimming the not-yet-spoken words, in time with playback.
- **Hard-words-only** — showing readings only on words above your chosen proficiency level.
- **Script variant** — an alternate script for the same language (traditional vs simplified Chinese, hanja, hán tự).
- **RTL** — right-to-left writing direction (Arabic, Hebrew, Persian, and others).
- **TTS / Speak** — reading text aloud with text-to-speech.
- **AI Explain** — an AI-generated explanation of a block of text.
- **Skeleton** — a pulsing placeholder shown while a page's words and translation are being prepared.

## Cross-Platform Parity

- The **feature set is identical** on web and mobile.
- **Input differs by device**: web uses mouse/keyboard/trackpad; mobile uses touch. Both support the same set of gestures logically (page turn by swipe/flick on touch, keyboard and pointer-flick on web).
- **Layout differs by width**: side-by-side translation + the drag handle appear on wide screens and on portrait tablets; stacked translation (no handle) appears only on narrow screens.
- **Chrome**: books support immersive (chrome-hiding) mode on both; the overlay/muted labels differ only in how they're sized.

## Acceptance Criteria

- Text fills one page exactly; previous/next, the page counter, and jump-to-page work.
- Page turns work by buttons, swipe/flick (mobile), keyboard and pointer-flick (web).
- Toggling translation, changing text size/zoom/leading, changing translation size, or dragging the split re-paginates **without losing the current place**.
- Every word is tappable (dictionary popup) and every text block shows Copy / Speak / AI Explain / Translation.
- On wide screens, each translation line baseline-aligns to its L2 line **whether or not ruby phonetics are on**. When the translation wraps to more lines than the L2, the extra translation lines flow below the aligned lines **on the same line pitch** (the whole translation is always shown, with no tighter spacing at the wrap-over); when some L2 lines have no translation, those lines leave an empty space.
- The drag handle resizes live (within the clamp) and the split persists across turns and sessions.
- Books render headings, lists, blockquotes, tables, images, and code; each chapter starts a new page; search jumps to a match with highlight; the TOC highlights the current chapter.
- A book paragraph's first-line indent shows on the translation's first line too — side-by-side and stacked alike — and the indented first line still fits the column (the wrap accounts for the indent, nothing is clipped).
- Reopening the same note/book/URL restores the position.

## Out of Scope

- Authoring/editing the document inside the reader (beyond pasting text to tokenize).
- Dictionary contents, translation quality, or text-to-speech quality — only that these are reachable from the reader.
- Offline dictionary downloads (covered by SPEC-058/SPEC-084).

## Dependencies

- SPEC-083 — unified markdown/HTML parsing shared by both apps.
- SPEC-078 — the resizable text/translation splitter (the handle + persisted split).
- SPEC-084 — native selection dictionary over ruby/plain text.
- ARCH-030 — native ruby rendering and the line grid that underpins baseline alignment.

> **Behavior gap note:** three requirements above are not yet fully met by the current implementation and are tracked here so they aren't lost:
> - *Side-by-side on portrait tablets* — both apps currently key side-by-side (and the drag handle) to a fixed `md`-width breakpoint (`768`). Most portrait iPads are ≥ `768` and already get side-by-side, but the smallest portrait iPad (`iPad mini`, 744pt) falls below it. The requirement above says portrait tablets get side-by-side; the breakpoint should be lowered/adjusted so even the smallest portrait iPad qualifies.
> - *Translation mirrors the first-line indent in every reader and every layout* — mobile now mirrors it in **both** the stacked and the side-by-side translation (`AlignedTranslation`'s `firstLineIndent`). Web matches it only in its *stacked* fallback; web's side-by-side aligned column does not indent its first line yet. Unify web to the rule in §2/§3 so all readers behave identically.
> - *Inline images inside the native ruby paragraph* — the shared parser keeps a text+inline-image block together (web renders the image inline), but triggering the mobile native `RubyTextParagraph` renderer requires the image to be threaded into the native run chain and drawn as an `NSTextAttachment` (iOS) / `ImageSpan` (Android), which is not yet implemented. Until it lands, the mobile reader splits a text+inline-image block back into adjacent text / standalone image blocks (native inline images are feasible on both platforms — confirmed via the platform docs — and must preserve the existing ruby rendering).

## Revision (2026-08-25) — Space scrolls instead of paging

The §1 keyboard rule "…`Space` next" is superseded: **Space scrolls the
current page down by one viewport** (Shift+Space scrolls up) and never turns
the page (product decision). Page turns stay on `←/↑/PageUp` and
`→/↓/PageDown` plus buttons/swipes. On a non-scrollable page Space is a
no-op. Long pages additionally show a floating down-arrow above the page
counter that scrolls to the bottom.

## Revision (2026-09-04) — Quote chips are blocks, not inline spans

The §7.1 quote-chip rule "each marker renders as a small tappable chip
**inline**" is superseded: quote chips render as **full-width block
elements**, one per line. The chip is a row — quote icon on the left, the
quoted passage (translation beneath it, both truncated) in the middle, a
right-chevron on the right — and tapping it still opens the reader search.
The prompt (`READER_AI_QUOTE_INSTRUCTION`) now asks the model to emit each
quote as its own standalone paragraph, and `normalizeQuoteBlocks` hoists any
marker the model still placed mid-sentence onto its own line before
rendering, so a chip never interrupts the sentence around it (web:
`MarkdownExplanation`; mobile: `AiExplanation`'s inline-quote renderer).
Motivated by real responses where two inline chips broke one sentence into
fragments (screenshot, 2026-09-04).

## Revision (2026-09-11) — the load state must always resolve

§7 gains a rule the implementation was violating: a reader may show its
loading state only while work is actually in progress. The mobile notes
reader (the pagination path that measures the whole stream, without
estimates) could sit on that spinner forever when a note's body changed
underneath it — the heights were dropped, but the hidden measuring views
are keyed by the measuring state (`measureStart`/`measureNonce`), so when a
content change leaves that key unchanged React *reuses* them, only re-fires
`onLayout` where the layout actually changed, and a block whose height
matched the previous stream's never re-reported: the page-break wait never
completed. The fix drops a stream's measurements **and** invalidates the
measuring pass that produced them; a measurement that makes no progress at
all is recovered automatically and logged
(`apps/mobile/hooks/use-epub-pagination.ts`).

**Contract for a `PaginatedReader` caller.** The pagination hook's measuring
state is not optional plumbing: pass `measuredWindow` / `measureStart` /
`measureEnd` / `measureNonce` / `flipping` / `measuring` through to the
reader. With the component's defaults the measuring window mounts once and
can never be remounted, so a caller that needs an exact measurement (one
that paginates without an estimate) hangs on its spinner the first time the
content changes, and a caller that paginates from an estimate never refines
its page breaks. The mobile notes reader and web reader had both omitted
them; `PaginatedReader` now logs when it is asked to measure with every
measuring-window prop still defaulted.

## Read-aloud playback (web and mobile)

- Speak in a reader's text-block action menu starts at the first sentence in that block, using the existing selected L2 speech voice and rate. The selection toolbar additionally offers **Read from here** after Read aloud; this starts the continuous session at the sentence containing the selection start, while Read aloud remains one-shot. Subsequent nonempty sentences play in reading order within the block and across blocks; non-text blocks are skipped.
- Use the theme-aware `highlightForeground` text color for the spoken L2 sentence and its mapped L1 translation sentence, including punctuation and spaces, without adding a background. Keep the search and saved-word background styles unchanged. Playback takes precedence over hover/tap translation highlighting in its active block (SPEC-046). A compact floating control strip has five equally spaced circular controls, including circular, not rounded-square, web hover, focus and pressed backgrounds: Speech settings (circular voice icon), Previous (left chevron), Pause/Play (centered), Next (right chevron) and Close. Speech settings opens only the existing voice/rate/preview picker for the current L2; pause playback while the dialog is open, stop any voice preview on dismissal, and retain the current sentence for explicit resume with the new preferences. Keep it horizontally centered; when the page-thumbnail rail is visible, raise the strip above the measured bottom chrome without changing the down-arrow location. Pause clears the visible playback highlight but retains the sentence; resuming restores the highlight. Pause/resume preserves the utterance on platforms supporting native pause (web and iOS). If native pause is unavailable, interrupted by another speech action, or settings change, resume from the last reported word boundary where available; voices without boundary events fall back to restarting that sentence. Previous/Next and Close discard the paused utterance and cannot leave it queued. Previous/Next can cross pages and preserve paused/playing state. Close cancels playback and removes the highlight.
- On a long page, leave scrolling alone while the active sentence is inside the central 70% of the viewport. Near either edge, smoothly center the sentence within the reader's own scroll viewport; oversized blocks are aligned near their start rather than repeatedly scrolling. Do not scroll on every utterance.
- After the final spoken sentence of a page, retain the current page and Pause control for one second before automatically turning. Pause during this interval cancels the turn; Play resumes the page-end countdown without replaying the completed sentence. Manual Previous/Next bypass the delay, and Close/navigation/unmount cancel it. Between consecutive sentences on the same page (including standalone text-action playback), retain the completed sentence for 500 ms before speaking the next. This delay is cancellable and resumable by Pause/Play, and bypassed by manual Previous/Next; it is not added on top of the one-second automatic page-end pause. At a page boundary, prepare the adjacent PDF page through the existing recognition cache while keeping the current page visible, then advance only when text is ready. For ordinary pagination and image readers, wait for the destination’s actual text; never speak stale content while recognition or pagination is pending. Manual navigation, leaving the reader, changing the document/language or switching to original Page View stops playback. Normal word pronunciation remains one-shot and may interrupt continuous playback; explicit non-reader text-block Speak uses standalone playback as described below.
- Advance on successful speech completion only; on Safari allow native cancellation to settle before a manual skip starts the replacement utterance, and retry an immediate unspoken completion once; cancelled or failed utterances must not advance the reader. System voices require no cloud TTS or new network request. The local-development multilingual cloud pilot below is the exception.


### Experimental multilingual continuous-reading cloud voice (local pilot)

- For web and native mobile, the local development Giggy Fast pilot supports Spanish (es), English (en), Mandarin Chinese (zh), and Japanese (ja). Mandarin uses the exact provider label **Mandarin Chinese** and only matching returned language labels; regional Mandarin accents (e.g. Northeastern, Beijing, Southwestern) are welcome, non-Mandarin varieties including Cantonese are excluded. Non-pilot languages and individual pronunciation buttons/one-shot dictionary or selection Read aloud retain the existing system-voice contract.
- The reader speech-bar voice dialog offers its own enhanced voice selector, rate and preview; general Speech settings remain pronunciation-only. Enhanced reading defaults to Carlos M. (Spanish, Latin American accent, informative/educational, medium energy, owner-selected), Alan Jameson McAllister (English, Canadian accent, medium energy, owner-selected), 周翰玲 (Standard Mandarin, informative/educational, medium energy, owner-selected), and Hiroyasu Ono (Japanese, standard accent, medium energy, owner-selected). These defaults are provisional choices from verified provider metadata and owner preference; Japanese native synthesis was verified, not a comprehensive pronunciation rating. Fetch the single recommended signed voice via the default catalog request without fetching the whole list or consuming generation credits; resolve before the first Speak and expose cancellable loading. Delayed defaults never override an explicit choice. The reader voice choice (including explicit System) is independent for each language and preserved across reloads within a web tab and in native account-scoped private storage; it does not synchronize as pronunciation settings or silently change another account.
- Offline (manual or detected) substitutes the ordinary system voice picker and device pronunciation without erasing the enhanced preference. A cloud error before playback starts falls back once to system speech with a bounded failure cooldown, cleared on reconnect or explicit selection/retry; never replay partially spoken cloud sentences or fall back after cancellation. Show the system speaking-head icon whenever effective speech is system/unavailable. A failed catalog closes its menu, shows the greyed-out System voice selector and a separate retry; retry/reconnect/cooldown permit recovery without losing preference. Healthy zero-result filters are not outages. Face initials/metadata reflect the effective, not merely stored, voice.
- Single searchable dropdown: provider-reported vocal energy appears before accent/variety in each row and the selected voice (three Lucide-style radiating waves with one, two or three active in the high-contrast highlight-foreground purple and the remaining waves in the metadata muted-foreground color at 50% opacity for low, medium and high; localized accessible name, no icon if unknown; not volume, connection strength or a quality rating). The catalog snapshot schema refreshes old snapshots to include energy, preserving a safe stale fallback. Debounced query, scroll-driven next-page loading (no page buttons), accent/gender/speaking-style/energy filters (low, medium, high) across the entire public catalog; retain filter values per language across voice selection, closing and reopening, and device-local reloads; only explicit Clear filters resets them, and searches remain transient; keep selected voice independent of results. Catalog cache is shared across signed-in callers and language-separated: 24h fresh, bounded seven-day stale-on-provider-error with five-minute backoff; atomic private gitignored snapshots of public metadata only, up to 16 MiB per language. Owner-reported defective voices are excluded by verified ID and exact normalized name before rendering, cached catalog results or synthesis (even when a ticket was issued earlier). Maintain the Flask and shared client exclusion list together so stored selections and local audio cache cannot play excluded voices. No API keys, user IDs, tickets, or provider preview URLs in snapshots; issue tickets per account and language on response. Fixed labels, notices, fallback and accessibility strings use shared locale keys in all 18 UI locales, while actual provider labels are lazily translated into the UI locale and cached; preserve original filter values and names and show original metadata on failure. Do not send fixed UI copy to runtime translation.
- Initial avatars have deterministic color and first/last initials, one initial for a mononym or a name starting in Han, Hangul, Hiragana or Katakana, or a generic person icon if no usable letter; the system icon is the speaking head. The chooser fits small widths and scrolls within its parent dialog; long names truncate, and the toolbar buttons are circular. The test button is below the speech-rate control and shows a cancellable loading spinner only while preparing audio; replace with the stop state when playback starts. Show only the short localized disclosure beneath it (Giggy generates cloud voices, spoken sentences go to its servers and repeated audio may be cached). No duplicate heading, divider or credit/accounting notes.
- Use Giggy Fast MP3 through the authenticated Flask reader-speech endpoint. The key stays in the ignored server environment; browser/native clients never receive the key or signed provider media URLs. This is a local-development experiment, gated by development builds, private local endpoints and exact explicitly allowed private client addresses or loopback (no wildcard); never enabled for production or release clients. Normal auth, language-bound voice tickets, validated speakable text (up to 500 Unicode code points; even one word or phrase allowed), request rate and 2,500-credit per-process pilot reservation remain enforced. Request 12-hour content retention. No silent synthesis simply because the voice picker opens; an explicit Speak/preview starts the requested audio. System pronunciation and unsupported text remain local.
- One owned audio utterance at a time. Browser and native pause/resume retain downloaded audio; native uses the existing Expo audio module and a disposable app-private cache file. Stale loads, manual moves or close cannot play another utterance. Stop/Next remain responsive during the rotating loading ring; the ring clears when playback starts, pauses, fails or is cancelled. Prefetch one immediately following eligible sentence after actual cloud audio begins; join the pending exact response when advancing, never prefetch across an unloaded page or schedule new work after pause/close. Already submitted work may finish into cache. No automatic retry of paid synthesis; backend waits at most six seconds on its generation slot. The existing sentence highlighting, half-second sentence pause and one-second page boundary pause apply to both system and cloud paths.
- Audio caching (owner-approved): private gitignored SQLite cache keyed by HMAC of exact text, language, voice ID, provider/mode/format and cache version; no raw source text/user ID in index, no public cache listing/hit signal. Auth and language-bound ticket checks precede cache access; identical exact requests may reuse successful MP3s across accounts. Regular audio: 14-day sliding expiry, 64 MiB/512 entries. Fixed test sentences (Spanish: La biblioteca del barrio abre temprano todos los días.; English: The neighborhood library opens early every day.; Mandarin: 社区图书馆每天都很早开门。; Japanese: 近所の図書館は毎日早く開きます。): 60-day sliding expiry, separate 16 MiB/128 entries. Both client memory caches are bounded to 24 clips/8 MiB, cleared on account/access-token changes, native temporary file removed on completion/cancellation. Hits avoid repeat generation charges. Disk audio remains potentially sensitive despite lack of plaintext index; local pilot only.
- Explicit block-level **Speak** across web and mobile text-action menus (Review context, subtitles, AI chat unless suppressed, dictionary context, corpus examples/collocations) uses the shared sentence playback controller and floating speech controls. Standalone playback is scoped to the submitted text and does not carry over to a different review card, result or subtitle. Reader blocks reuse their existing reader session; only one standalone session at a time. Individual pronunciation buttons and selection Read aloud remain separate. Full-width compact collocation rows expose the same action menu with translations and highlighting preserved (SPEC-148).
- Verification: local web/backend focused tests cover selection/default races, offline fallback, language-bound auth, persisted catalog, cached playback and short phrases. Physical iPad Debug QA confirmed the previous Japanese default Akiko Tanaka completed real Giggy MP3 playback and 60-day preview cache; temporary manual offline mode used native system speech and was restored online. This is not a release or an exhaustive listening-quality benchmark. Measure generation latency, pronunciation, long narration and cost before deciding any production rollout.
