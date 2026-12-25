# Feature Specification: Translation

## Metadata
- **Spec ID**: SPEC-006
- **Feature**: Text translation (subtitles, reader, action menu)
- **Status**: complete
- **Created**: 2026-07-17
- **ROADMAP Phase**: Phase 4 (Reader + Dictionary)

## Overview

Translation converts L2 (target language) text into the user's L1 (native language). It is used in three contexts: video subtitles (automatic, batch, progressive), the reader (automatic, batch, per page), and the text action menu (manual, single-block). All translation goes through the Python backend's LLM-powered endpoints.

## User Stories

- As a learner watching a video, I want L1 translations to appear below each subtitle line so I can understand unfamiliar words in context.
- As a learner reading an article, I want the entire page auto-translated so I can check my comprehension without clicking each block.
- As a learner, I want to translate a specific sentence or paragraph on demand from the action menu.

## API Endpoints

All translation requests go to the Python Flask backend (`PYTHON_API_URL`). The shared completion provider is configurable on Flask (ARCH-003); the translation request and response contract does not change.

### `POST /translate_array` — Batch Translation

Translates an array of text strings. Used for subtitles and reader. The backend batches the LLM calls internally.

| | |
|---|---|
| **Method** | `POST` |
| **Body** | `{ "texts": string[], "l1": string, "l2": string }` |
| **Response** | `{ "translated_texts": string[] }` — same length and order as input |
| **Used by** | `useSubtitleTranslation`, `useReaderTranslation` |

**Line breaks are structure, not prose — the backend preserves them.** A reader block can hold a hard line break in its text (a book's verse/address/specimen block, an OCR'd caption block); the readers render those as real line breaks, so the translation must come back with the **same line structure**: element *k* of the response contains the same number of `\n`-separated lines as element *k* of the request, in the same order (line endings normalized to `\n`). Blank lines are kept but never sent to the model. The batch path numbers one line per element, so it satisfies this by translating each *physical* line as its own numbered item and rejoining with `\n` — never by flattening an element's breaks into spaces, which would silently turn a multi-line block into one line and break the line-by-line hover highlight (SPEC-087 §3).

When the backend splits a long line for translation, it restores word spacing
between translated pieces for languages such as English. It preserves existing
spaces and keeps pieces together for languages such as Chinese, Japanese and
Thai. This applies to both single batches and pieces spanning multiple batches.

### `POST /translate` — Single Translation

Translates a single text string. Used by the text action menu. The backend calls an LLM internally.

| | |
|---|---|
| **Method** | `POST` |
| **Body** | `{ "text": string, "l1": string, "l2": string }` |
| **Response** | `{ "translated_text": string }` |
| **Used by** | `TextActionMenu.handleTranslate()` |

### `GET /translate` — Single Translation (GET variant)

Same as POST but uses query parameters. Used by the `translateText()` utility for page metadata (titles, descriptions).

| | |
|---|---|
| **Method** | `GET` |
| **Query** | `?text=...&l1=...&l2=...` |
| **Response** | `{ "translated_text": string }` |
| **Used by** | `lib/translate.ts` → TV show detail, video watch page metadata |

### Same-Language Translation (Modernization) — 2026-09-02

When `l1` and `l2` name the **same language** (compared by BCP-47 base subtag, so `zh` ↔ `zh-Hans` ↔ `zh-Hant` are all "identical", as are `en` ↔ `en`), the endpoints **modernize** instead of echoing: the LLM rewrites archaic, literary, dialectal, legal, or heavily technical prose as clear, easy-to-read modern prose **with no information loss** — not a summary. Examples: Chaucer/Shakespeare/legalese → modern English; Classical-Chinese 三国演义 → modern Mandarin.

- Implemented server-side in `app_translator_chatgpt.py` (`chatgpt_translate_text` + the array pipeline), so **every** surface benefits: readers, subtitles, review context sentences, and the action menu. Chinese output honors an explicit script subtag on `l1` (`zh-Hant` → Traditional, `zh-Hans` → Simplified; no subtag → keep the source's script).
- The web client's own `l1 === l2` short-circuit (`lib/translate.ts`) only fires for *string-identical* codes, so `zh-Hans → zh` still reaches the server and gets modernized there.
- Same-language modernization can expand the text, so the output-token budget is raised for that case (see Long-Paragraph Translation below).

### Literary Chinese → Modern Chinese (`l1=zh`, `l2=lzh`) — 2026-10-18

`zh` and `lzh` are different base subtags, so this pair does **not** take the
same-language modernization path. It still must produce modern Standard
Chinese (现代汉语/白话文), not Classical/Literary Chinese: translating 文言文
into another classical-style paraphrase defeats the purpose.

- Prompt branch in `app_translator_chatgpt.py` requires modern vocabulary and
  grammar, forbids imitating the source's classical style, converts classical
  particles into modern equivalents, and preserves all information. Output
  honors `zh-Hant`/`zh-Hans`; without a subtag it keeps the source's script.
- Dictionary definition localization (`_translate_definitions`) and the LLM
  dictionary fallback carry the same rule, so word definitions are modern
  Chinese too.
- The output-token budget gets the same 1.5× expansion used for
  modernization, because classical compression expands as modern prose.
- The translation cache key for this pair includes the salt
  `lzh-to-modern-zh-v1`, so pre-change classical-style translations are not
  reused. Other pairs keep their existing caches.
- See [SPEC-103](./103-lzh-cedict-and-modern-zh.md) for the full dictionary +
  translation behavior.

### Long-Paragraph Translation — 2026-09-02

`/translate` (single text) previously sent the whole text in one LLM call with **no output-token budget**: a long paragraph (e.g. a full EPUB page) could be silently truncated by the model's output limit. Both endpoints now bound the output budget to the input size:

- `_output_budget()` sets `max_tokens` ≈ total input chars (+ per-line overhead), floored at 400; the same-language case gets a 1.5× multiplier and a higher cap (8000) because modernization expands text; cross-language stays capped at 4000.
- (Array path, pre-existing since the EPUB-paragraph starvation fix) texts longer than 300 chars are split at sentence boundaries, translated as separate numbered lines, and rejoined; chunks are bounded by both line count (40) and total chars (2200); empty tail lines from a truncated chunk are retried up to 3×.
- Verified with the user's 三国演义 example: a 716-char classical-Chinese paragraph now returns its complete ~4200-char English translation with the final sentence intact.

## Implementation (Next.js Web)

### 1. Subtitle Translation — Automatic, Progressive, Chunked

**Hook**: `hooks/use-subtitle-translation.ts`

```
useSubtitleTranslation(l2Lines, l1, l2, enabled)
  → { translatedLines, loading, progress }
```

**Behavior**:
- Triggered when `enabled` is true (user toggle in subtitle settings)
- Splits all L2 subtitle lines into chunks of 5
- Calls `POST /translate_array` for each chunk sequentially
- Updates `translatedLines` progressively — translations appear chunk by chunk
- Aborts previous translation via `AbortController` when props change (new video, language switch)
- Returns `progress` (0 to total line count) for a progress indicator

**Display** (`SubtitleDisplay` component):
- When `showTranslation` setting is enabled, each subtitle line renders with its L1 translation below
- Translation lines share the same `starttime` as their L2 source line
- Toggle via Settings page → Display tab → "Show Translation"

### 2. Reader Translation — Automatic, Batch, Per Page

**Hook**: `hooks/use-reader-translation.ts` (to be created)

```
useReaderTranslation(blocks, l1, l2, enabled)
  → { translatedBlocks: Map<number, string>, loading, progress }
```

**Behavior**:
- Triggered when `showTranslation` is toggled on in the reader toolbar
- Collects all `TextBlock` text strings from parsed markdown blocks
- Calls `POST /translate_array` with all block texts in chunks of 5
- Maps translations back to block indices
- `MarkdownBlock` elements (tables, code blocks, standalone images) are NOT translated — they're structural, not prose
- Aborts previous translation when text changes (edit → re-tokenize → re-translate)

**Display** (Reader page):
- When translation toggle is active, each text block renders its L1 translation below the L2 tokenized text
- Translation appears in a muted, smaller font. For narrower screens they are shown below the original block, and on wider screens they are shown on the right side (or left side if language is RTL).
- The `TextActionMenu` on each block is independent — the auto-translation covers all blocks; the action menu is for per-block deep-dive (AI explain, re-translate, copy)

**State machine**:

```
[user toggles Translation on]
  → loading: true, progress: 0
  → fetch chunk 1 → progress: 5 / totalLines
  → fetch chunk 2 → progress: 10 / totalLines
  → ...
  → fetch final chunk → progress: totalLines, loading: false
  → translatedBlocks populated

[user edits text]
  → abort current translation
  → blocks re-parsed
  → if translation toggle is on → auto-retrigger translation

[user toggles Translation off]
  → abort current translation
  → clear translatedBlocks
```

### 3. Text Action Menu — Manual, Single Block

**Component**: `components/text-action-menu.tsx`

```
TextActionMenu { text, l2Code, l1Code, context, children }
```

**"Translate" action**:
- User clicks `⋮` on a block → dropdown → "Translate"
- Calls `POST /translate` with the block's text
- Shows translated text inline below the action menu, with ReactMarkdown rendering
- Handles loading spinner and error state
- Result is ephemeral — dismissed when menu closes

**"Let AI Explain" action** (not translation but related):
- Opens a modal with the tokenized original text
- Streams an AI explanation via SSE (`POST /chatgpt/stream`)
- Explanation covers grammar, usage, and cultural context — not a direct translation
- Includes "Open in Reader" button to send the text to the reader

### 4. Translate Utility — Page Metadata

**File**: `lib/translate.ts`

```ts
translateText(text: string, l1: string, l2: string): Promise<string>
```

- Thin wrapper around `GET /translate`
- 5-second timeout via `AbortSignal.timeout(5000)`
- Falls back to original text on any error
- Used for: TV show descriptions, video titles (non-critical metadata)

## Data Flow

```
┌──────────────────────────────────────────────────┐
│                  Python Backend                   │
│  /translate        (single string)               │
│  /translate_array  (array of strings)            │
│       │                                           │
│       │  LLM-powered (DeepSeek V4)                │
│       │  Cached per (text, l1, l2) tuple          │
└───────┼───────────────────────────────────────────┘
        │
        │  HTTP (fetch)
        │
┌───────┼───────────────────────────────────────────┐
│       ▼              Next.js Web                   │
│                                                     │
│  ┌─────────────────────────────────────────────┐  │
│  │ useSubtitleTranslation(l2Lines, l1, l2)      │  │
│  │  → Progressive chunked (5 lines each)        │  │
│  │  → SubtitleDisplay component                 │  │
│  └─────────────────────────────────────────────┘  │
│                                                     │
│  ┌─────────────────────────────────────────────┐  │
│  │ useReaderTranslation(blocks, l1, l2)          │  │
│  │  → Batch by page (all TextBlocks at once)    │  │
│  │  → Reader page                               │  │
│  └─────────────────────────────────────────────┘  │
│                                                     │
│  ┌─────────────────────────────────────────────┐  │
│  │ TextActionMenu.handleTranslate()             │  │
│  │  → Single block, on-demand                   │  │
│  │  → Reader blocks + subtitle lines            │  │
│  └─────────────────────────────────────────────┘  │
│                                                     │
│  ┌─────────────────────────────────────────────┐  │
│  │ translateText() utility                      │  │
│  │  → Page metadata (titles, descriptions)      │  │
│  │  → TV show detail, video watch page          │  │
│  └─────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────┘
```

## States

### Subtitle Translation

| State | UI |
|---|---|
| **Disabled** | No L1 lines shown |
| **Loading** | Chunk-by-chunk: lines appear as they arrive. Progress indicator (e.g., "Translating 15/120") |
| **Loaded** | All L1 lines visible below their L2 lines |
| **Error** | Chunk failure: previously translated lines remain; failed chunk shows untranslated L2 lines |
| **Re-translate** | Language switch or new video: abort previous, restart from chunk 1 |

### Reader Translation

| State | UI |
|---|---|
| **Disabled** | No L1 text shown. Translation button in toolbar is outlined. |
| **Loading** | Translation button shows spinner. Blocks show skeleton placeholders for L1 text. |
| **Loaded** | Each block has L1 text below L2 text in muted style. Translation button is filled. |
| **Error** | Chunk failure: previously translated blocks keep their L1; failed blocks show "Translation unavailable" |
| **Edit → retrigger** | Abort + restart on text change if toggle is on |

### Action Menu Translation

| State | UI |
|---|---|
| **Idle** | "Translate" option in dropdown |
| **Loading** | Spinner replaces icon; option disabled |
| **Loaded** | Translated text appears below the dropdown trigger |
| **Error** | Error message in muted red below the trigger |

## What Is NOT Translated

| Item | Reason |
|---|---|
| **Code blocks** (```) | Structural, not prose |
| **Tables** | Structural; each cell would lose column alignment |
| **Standalone images** | No text to translate |
| **URLs / raw links** | Should remain as-is |
| **Thematic breaks** (`---`) | No text |

## Caching

Both `/translate` and `/translate_array` are cached server-side by the Python backend. The cache key is `(texts, l1, l2)` — identical requests return cached results with no LLM cost. The frontend does not implement its own translation cache; the backend handles deduplication.

## Future Work

- **Translation quality indicator** — show confidence or "AI-translated" badge when the LLM is unsure
- **Per-language translation settings** — some users may want translation for Japanese but not Spanish
- **Reader side-by-side mode** — L2 on left, L1 on right, synced scroll (like the current two-column layout but auto-populated)
