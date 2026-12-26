# Feature Specification: Translation

## Metadata
- **Spec ID**: SPEC-006
- **Feature**: Text translation (subtitles, reader, action menu)
- **Status**: complete
- **Created**: 2026-07-17
- **ROADMAP Phase**: Phase 4 (Reader + Dictionary)

> Proposed cost and cache improvements: [SPEC-154 — LLM usage attribution and cost optimization](154-llm-cost-optimization.md). Existing behavior remains as described until implementation.

## Overview

Translation converts L2 (target language) text into the user's L1 (native language). It is used in three contexts: video subtitles (automatic, batch, progressive), the reader (automatic, batch, per page), and the text action menu (manual, single-block). All translation goes through the Python backend's LLM-powered endpoints.

## Authenticated translation access (owner-approved, 2026-12-25)

Final governing access target (locally verified; staged production rollout authorized in SPEC-154 §8): **all app-requested text translation requires a verified authenticated session**, on web, iOS/Android and Chrome extension. The explicitly temporary production compatibility exception below does not satisfy the final hardening target. This supersedes earlier anonymous/guest dynamic translation behavior. It is authentication, not a new paid-plan requirement: signed-in free and Pro learners retain existing eligible translation features, preview/full scope, alignment and language semantics.

- Flask verifies the account through its existing trusted token/session mechanism **before request-body parsing/lookup, cache lookup or return, canonical watch-track lookup, provider dispatch, retries or paid work** for `GET /translate`, `POST /translate`, `POST /translate_array` and `POST /watch/translate`. Missing or invalid credentials receive the existing unauthorized response (HTTP 401); verification failure must fail closed. A cached result, old client version, IP/User-Agent, Origin/referrer, claimed account, Pro flag or public page does not bypass authentication. CORS preflight must perform no translation work. Existing signed-in Free/Pro range and subscription rules still apply.
- Every authorized client must attach the existing verified session credential using the established transport, including legacy GET metadata translation, watch/subtitle search, all reader/action-menu/context/corpus/review translation, dynamically translated labels/metadata and extension batching. Use translation-specific scheduling and credential acquisition; do not globally change ADR-0063 authenticatedFetch behavior because other authorized public/anonymous routes depend on it. While auth is unresolved or signed out, do not schedule automatic requests, prefetch, retries or hidden speculative work, read/show user-derived translation cache, or proxy the call through a trusted server to bypass account checks. On logout/account switching invalidate/cancel queued work, hide stale session-derived results and discard late responses. Keep existing authored/source translations, static UI locale strings and original text/content navigation where otherwise authorized; do not generate new dynamic translations for guest pages. Explicit translation interactions show the existing localized sign-in action/prompt when signed out instead of a spinner, blank fake success, source-as-translated fallback or misleading error. On sign-in resume normal authorized behavior without losing source reading position.
- Trusted in-process Python translation helpers used by authorized internal jobs/services retain their existing behavior; they are not public endpoints. No identified production machine caller requires an anonymous HTTP exemption. Developer translation scripts (translate-doc.mjs, translate-docs.mjs and batch-translate.mjs) must use an explicitly supplied valid short-lived operator access token through a server-only environment/tool input (never a committed value or printed token), or invoke an authorized local direct Python helper; they are not anonymous production services. Any future internal HTTP translation caller must be explicitly authenticated and authorized by a reviewed service identity; never route public anonymous requests through a privileged internal helper to evade verification.
- Release coordination: the owner approved initial temporary production grace because older installed native/extension releases omit bearer credentials even signed in. Distribute and verify compatible Apple, Android and extension clients before a separate owner-approved manual cutoff; unsupported old clients correctly lose dynamic translation after grace, with communication/update path. Backend/API authorization is authoritative, not UI visibility. Independent provider/optimization gates in SPEC-154.

Acceptance: missing/invalid/expired credentials and spoofed header/cookie/account/UA/payload cannot trigger a provider call **or cached translation response** at any of the four route/method combinations; valid signed-in Free/Pro sessions translate with existing response shape; anonymous canonical watch still exposes its permitted original ten subtitle lines but issues zero translation work. Test auth pending/failure, signed-out manual sign-in prompt, logout with in-flight response, old client no-auth behavior, web GET and POST, mobile and extension, auth-refresh, internal caller boundaries, and server cache seeded by another/previous session. Confirm no static i18n, original transcript, dictionary lookup or authorized features are silently broken. See [SPEC-021](021-unifying-translation-display.md), [ADR-0067](../adr/0067-watch-transcript-access.md) and [SPEC-154](154-llm-cost-optimization.md).

### Temporary production legacy grace (owner-approved, SPEC-154 §8)

Local/default/new-client behavior remains strict. Only explicit production `LP_TRANSLATION_LEGACY_GRACE_ENABLED=1` preserves truly missing-Authorization-header legacy generic GET/POST and batch translation behavior and canonical Watch preview (first ten rows, request ≤5, server validation unchanged). Present malformed/empty/expired/invalid/forged credential returns 401; verifier failure fails closed. Unset/off/invalid grace restores strict. No UA/version/IP/referrer/Origin or claimed-user bypass. Anonymous legacy remains exact path, never new paragraph_context or owner-scoped cache; full Watch always verified Pro/viewer. Updated clients do not request signed-out dynamic translations even while grace remains. This temporary stage is not fully hardened. Review aggregate grace/adoption daily, distribute compatible Apple/Android/extension releases via separate public release steps and obtain owner approval to remove flag manually; no automatic date cutoff before those updates. Original source content remains, no fake translation. Test both approved absent-header legacy behavior and strict/local/present-invalid/verified/new-owner paths.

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

Both `/translate` and `/translate_array` have existing exact-request server-side caches (current translation context/mode/format semantics still apply). Authentication precedes every public cache lookup/return. Existing response shape and exact-batch behavior remain compatible.

**Owner-approved contextual paragraph-cache implementation (2026-12-25; local work in progress):** [SPEC-154 §3a/3b](154-llm-cost-optimization.md#3b-initial-implementation-contract-and-browser-acceptance-owner-approved-2026-12-25-work-in-progress) defines an optional bounded `paragraph_context` on authenticated `POST /translate_array`: stable ordered source `segments[{id,text}]`, `target_ids` aligned with existing texts/forms, and optional actual resource ID/revision. The server's owner-scoped versioned key includes the exact semantic context window/content, target identity and compatible language/mode/format/prompt; client IDs do not authorize access. Send all authorized context, ask for **only missing target translations**, strictly validate ID/format/completeness, and reassemble cached and fresh output in the existing request order. An all-hit request skips provider work. Older clients and no-stable-context/unsupported modes keep the safe existing exact-batch pipeline; do not widen access or reuse across differing context. Initial browser E2E uses synthetic overlapping targets against the same stable source window, proves only misses reach the provider and verifies quality and auth. No production cache deployment is implied.

## Future Work

- **Translation quality indicator** — show confidence or "AI-translated" badge when the LLM is unsure
- **Per-language translation settings** — some users may want translation for Japanese but not Spanish
- **Reader side-by-side mode** — L2 on left, L1 on right, synced scroll (like the current two-column layout but auto-populated)
