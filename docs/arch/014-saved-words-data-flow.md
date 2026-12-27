# Saved Words — End-to-End Data Flow

> **Implemented follow-on (release verification pending):** [SPEC-153](../specs/153-saved-word-context-sources.md) governs navigable saved-word source identifiers, unified attribution cards, legacy resolution and occurrence identity migration.

## Metadata
- **Arch ID**: ARCH-014
- **Feature**: Saved words — save, store, sync, retrieve, display, and enrich with dictionary/LLM entries
- **Type**: as-built
- **Status**: accepted
- **Created**: 2026-07-25
- **Last Updated**: 2026-10-18
- **ROADMAP Phase**: Cross-cutting (all phases)
- **Scope**: Next.js Web (active), Python Backend (active)
- **Supersedes**: None
- **See also**:
  - `docs/adr/0006-consolidated-lexical-data-types.md` — LexicalItem, DictionaryEntry, SavedLexicalItemRecord types
  - `docs/adr/0007-dictionary-hub-ux.md` — Dictionary Hub UX with sidebar word list
  - `docs/arch/004-python-dictionary-db-schema.md` — Backend dictionary database schema
  - `docs/arch/001-classic-app-architecture.md` — Classic Nuxt reference (`saved-words.vue`)
  - `docs/arch/011-settings-architecture.md` — Settings storage patterns (localStorage + cloud sync)
  - `apps/web/src/hooks/use-saved-words.ts` — Core hook
  - `apps/web/src/components/save-button.tsx` — Save UI entry point
  - `apps/web/src/components/dictionary/inline-definition.tsx` — Lazy-loaded definition fetch
  - `packages/shared/src/word-id-resolver.ts` — Word ID decomposition
  - `packages/api-client/src/saved-words.ts` — Row-API saved-words client (SPEC-034)
  - `zerotohero-python-server/routes/dictionary.py` — `/dictionary/lookup`, `/dictionary/entry`, `/dictionary/lookup-batch`
  - `zerotohero-python-server/utils_dictionary.py` — Language-specific dictionary loaders

---

## Overview

The saved-words system lets users bookmark vocabulary words from the video player or reader, persist them across sessions and devices, and browse them with inline definitions and pronunciations. It spans six layers across the full stack:

> **Superseded (2026-08-10):** the Directus blob flow described in the
> diagrams below was replaced by the Supabase row API (SPEC-034). The blob
> mirror/reconciler/sweep scaffolding was removed in SPEC-039 WS-8;
> `routes/user_data.py` and `packages/api-client/src/user-data.ts` no longer
> exist, and `UserDataProvider` is a no-op placeholder on web and mobile.
>
> **As-built (2026-10-18):** saved words live in `public.saved_words`, one row
> per word, read and written through `routes/saved_words.py`
> (`GET /saved-words`, `PUT /saved-words/<l2>/<id>`, `DELETE …`).
> `useSavedWords` keeps localStorage as the instant local store for **both**
> anonymous and authenticated users and flushes changes to the row API. Treat
> every `/user-data`, blob-mirror, and `UserDataProvider`-hydrates-the-store
> passage below as history, not as current behaviour.

| Layer | Where | What |
|---|---|---|
| **Save** | `SaveButton` component | User clicks bookmark → inflection fetch → store + sync |
| **Store** | `useSavedWords` hook | React state + localStorage (+ row-API flush) |
| **Sync** | `useSavedWords` + Flask row API | Supabase `saved_words` rows (`routes/saved_words.py`) |
| **Retrieve** | `useSavedWordsContext` | Get/sort/filter per-L2 word lists |
| **Display** | `SavedWordRow` + `WordListItem` | Head form, context form, source attribution |
| **Enrich** | `InlineDefinition` + Python `/dictionary/entry` | Lazy-loaded definition + pronunciation per row |

### Data Flow Diagrams

The system has two independent data paths. The **write path** (save → store → sync) fires on user bookmark actions. The **read path** (retrieve → display → enrich) fires on page load and scroll.

#### Write Path — Save, Store, Sync

```
User clicks bookmark icon in popup / entry card
│
▼
┌─────────────────────────────────────────────────────────┐
│  SaveButton.handleToggle()                               │
│  apps/web/src/components/save-button.tsx                  │
│                                                          │
│  1. fetchInflectedForms(head, l2)                        │
│     └─▶ POST /inflect-{lang}  (Python inflection endpoint)│
│         Returns [head, conjugation1, conjugation2, ...]   │
│                                                          │
│  2. Build SavedLexicalItemRecord payload:                 │
│     { id, forms, date, context, instances: [...] }       │
│                                                          │
│  3. saveWord(l2Code, record)                              │
│     └─▶ useSavedWords hook                                │
└──────────────────────────┬──────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│  useSavedWords.saveWord()                                │
│  apps/web/src/hooks/use-saved-words.ts                    │
│                                                          │
│  1. setSavedWords(prev → { ...prev, [l2]: [...words] }) │
│     React state — immediate, synchronous                  │
│                                                          │
│  2. persist(next)                                        │
│     ├─▶ localStorage.setItem('zthSavedWords', JSON)     │
│     │   Synchronous, offline-capable                      │
│     │                                                    │
│     └─▶ scheduleSync(next)                               │
│         2s debounce                                       │
│         └─▶ POST /user-data/sync                        │
│             body: { saved_words: JSON.stringify(store) } │
│             └─▶ Flask → Directus user_data.saved_words   │
│                 Last-writer-wins, no delta                │
└─────────────────────────────────────────────────────────┘

Remove flow (same path, reversed):
  SavedWordRow bookmark click
    → removeSavedWord(l2Code, wordId)
    → setSavedWords(prev → filter out) → persist → sync
    Deletions propagate by overwriting with smaller blob.
```

#### Read Path — Retrieve, Display, Enrich

```
Page mount / auth state change
│
├─▶ Anonymous:  localStorage.getItem('zthSavedWords') → parse → setSavedWords
│
└─▶ Logged in:  UserDataProvider → GET /user-data
                  → cloud.saved_words → parse → sanitizeStore → setSavedWords
                  Cloud is source of truth. localStorage is skipped on mount
                  but written as a side effect for offline resilience.
│
▼
┌─────────────────────────────────────────────────────────┐
│  SavedWordsPage                                         │
│  apps/web/src/app/[l1]/[l2]/saved-words/page.tsx        │
│                                                         │
│  const allWords = getSavedWords(l2.code)                 │
│       ↑                                                │
│       │ reads from useSavedWordsContext (React state)   │
│       │                                                │
│  Derived arrays (useMemo):                              │
│    1. Filter: text match on forms[], instances[], etc.  │
│    2. Sort:  newest-first (date desc) or alpha          │
│    3. Group: Today (date ≥ today 00:00) vs Earlier      │
│                                                         │
│  Render: SavedWordGroup → WordList → SavedWordRow       │
└──────────────────────────┬──────────────────────────────┘
                           │
                           ▼ per-row
┌─────────────────────────────────────────────────────────┐
│  SavedWordRow                                           │
│  apps/web/src/components/dictionary/saved-word-row.tsx  │
│                                                         │
│  Extracts:                                              │
│    head     = word.forms[0] ?? word.context.form        │
│    latest   = normalizeInstances(word)[last]             │
│    ctxForm  = latest.context.form (≠ head → shown)      │
│                                                         │
│  Renders WordListItem with:                             │
│    ├─ [prefix]       Bookmark button (remove) + SRS dot │
│    ├─ head + ctxForm                                   │
│    ├─ InlineDefinition  ← triggers enrich (see below)   │
│    ├─ context line    "…{safeCtx.text}…"                │
│    └─ SavedWordSource 🎬/📖 Title · date                │
└──────────────────────────┬──────────────────────────────┘
                           │ IntersectionObserver (300px margin)
                           ▼
┌─────────────────────────────────────────────────────────┐
│  InlineDefinition                                       │
│  apps/web/src/components/dictionary/inline-definition.tsx│
│                                                         │
│  1. Check definitionCache (module-level Map):           │
│     hit  → render immediately, skip fetch                │
│     miss → fetchDefinition(wordId, l1, l2)              │
│                                                         │
│  2. fetchDefinition():                                   │
│     a. decomposeWordId(wordId, l2) → { dict, id }       │
│     b. GET /dictionary/entry?l2=&dict=&id=&l1=          │
│        └─▶ Python backend:                              │
│            ├─ LLM entry → filesystem cache JSON         │
│            └─ Dict entry → SQLite by PK (get_loader)    │
│            └─ l1≠en → LLM translate definitions         │
│     c. Parse → { definition, pronunciation, partOfSpeech }│
│     d. Cache result (null on failure, to avoid re-fetch)│
│                                                         │
│  3. Render: [pron] [POS] definition                     │
│     (pronunciation in muted color, POS in italics)      │
└─────────────────────────────────────────────────────────┘
```

#### Bulk Pre-Warming (Parallel Path)

Not part of the saved-words read path, but feeds the same module-level cache so that `DictionaryPopup` opens instantly when clicking a word in the transcript:

```
TokenizedText mounts (video transcript / reader)
  → bulkLookupWords(words, l2, l1)
  → POST /dictionary/lookup-batch  (many words, single request)
  → Populates the same definitionCache Map
  → DictionaryPopup checks cache first — instant open
```

This pre-warming does **not** affect the saved-words page — rows there fetch independently via `/dictionary/entry`.

---

## Architecture

### 1. Save Flow — How Words Enter the System

#### Entry Point

Words are saved from exactly one component: **`SaveButton`** (`apps/web/src/components/save-button.tsx`).

```
User clicks a tokenized word in transcript/reader
  → DictionaryPopup opens (apps/web/src/components/dictionary-popup.tsx)
    → POST /dictionary/lookup (or reads from bulk-lookup cache)
    → Renders DictionaryEntryCard per result
      → SaveButton rendered inside each card
        → User clicks bookmark → save fires
```

#### Save Payload

```typescript
// SaveButton.handleToggle() — builds a SavedLexicalItemRecord
saveWord(l2Code, {
  id: wordId,          // e.g., "中國,zhōng_guó,0", "llm-ja-a1b2c3d4e5f6"
  forms: allForms,     // [head, ...inflected/conjugated forms] — auto-fetched
  date: Date.now(),    // Unix-ms timestamp
  context,             // SavedWordContext — subtitle line, video title, etc.
  instances: [{        // At least one instance — see § Instance System
    timestamp: Date.now(),
    form: head,
    context,
  }],
});
```

#### Save latency and reader updates

Mobile writes each mutation to the SQLite outbox and entity cache immediately.
SQLite compares saved-word timestamps atomically on pull. A delete wins a tie but cannot erase a newer save.
A pull notification reads only its changed row and preserves the state reference for echoes.
The SecureStore snapshot is a coalesced backup. Flush it on backgrounding and discard
pending backups before logout wipes account data. The reader and dictionary subscribe
only to effective offline changes, independently of sync progress. Both readers share
a phrase index per vocabulary snapshot and only pass phrases present in a paragraph
to the tokenizer. Keep dictionary-ID matching independent of phrase filtering.

#### Reader matching after sync

Mobile keeps the dictionary head first in forms and retains the tapped spelling for context.
For Spanish, web skips verb conjugation for known non-verbs. Both readers match saved
dictionary IDs across the surface and all lemma candidates from the visible text batch.
This covers older surface-only saves. A conflicting generated form such as plaza for
plazo cannot override a resolved Spanish entry. Keep text fallback for unavailable
lookups and legacy records. Repeated lines sharing a pending lookup all refresh on completion.

#### Inflected Form Fetching

Before saving, `SaveButton` calls `fetchInflectedForms(head, l2Code)` to request all inflected/conjugated forms from language-specific Python endpoints:

| Language(s) | Endpoint | Engine |
|---|---|---|
| `ja` | `POST /inflect-japanese` | MeCab-based conjugation table |
| `ko` | `POST /inflect-korean` | KoNLPy-based |
| `ru`, `uk` | `POST /inflect-pymorphy` | pymorphy2 morphological analyzer |
| `en`, `fr`, `de`, `es`, `it`, `nl` | `POST /inflect-pattern` | Pattern library (CLIPS) |
| All other languages | _(none)_ | `forms = [head]` only |

This ensures word-highlighting in `TokenizedText` can recognize saved words regardless of surface form (past tense, plural, polite form, cases, etc.).

#### Where SaveContext Comes From

The `context: SavedWordContext` is assembled at the point where the user clicks a word:

| Context | context fields populated |
|---|---|
| **Any tokenized text** | `form`, `text` — always derived by `TokenizedText` from the clicked token and the **sentence** containing it (`Intl.Segmenter`, UAX #29); callers cannot override them |
| **Video player** | caller adds `starttime`, `youtube_id`, `videoTitle` |
| **EPUB reader** | caller adds `textTitle` (book title) |
| **Notes reader** | caller adds `textTitle` (note title) |

### 2. Store — Client-Side Persistence

#### Type: SavedLexicalItemStore

```typescript
// packages/shared/src/types.ts
type SavedLexicalItemStore = Record<string, SavedLexicalItemRecord[]>;
//   key: ISO 639-1 L2 code (e.g., "zh", "ja", "ko")
//   value: array of saved word records
```

#### Three-Layer Storage

```
┌──────────────────────────────────────────────────────┐
│  useSavedWords hook                                  │
│  (apps/web/src/hooks/use-saved-words.ts)             │
│                                                      │
│  ┌───────────────┐     ┌────────────────────┐        │
│  │  React state   │────▶│  localStorage      │        │
│  │  (savedWords)  │     │  key: zthSavedWords│        │
│  └───────────────┘     └────────────────────┘        │
│         │                      │                     │
│         │                      │ (if authenticated)  │
│         ▼                      ▼                     │
│  ┌──────────────────────────────────────────────┐    │
│  │  scheduleSync() — 2s debounce                │    │
│  │  POST /user-data/sync                         │    │
│  │  body: { saved_words: JSON.stringify(store) } │    │
│  └──────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────┘
```

| Layer | Behavior |
|---|---|
| **React state** | Live in-memory state via `useState<SavedLexicalItemStore>`. Updated immediately on save/remove. |
| **localStorage** | Written synchronously on every mutation. Key: `zthSavedWords` (matches Classic for migration compatibility). Provides offline persistence and anonymous-user support. |
| **Cloud (Directus)** | Debounced 2s sync. Full blob upload — no incremental/delta protocol. **Last-writer-wins**: local state represents the user's intent; deletions propagate by overwriting with the smaller blob. |

#### Auth-Aware Initialization

| Auth State | Initialization Strategy |
|---|---|
| **Not authenticated** | Load from `localStorage` (`zthSavedWords`). No cloud interaction. |
| **Authenticated** | Load from `localStorage` as well; `useSavedWords` then hydrates/merges from the row API (`GET /saved-words`) and flushes every change back. *(Historical: this row used to say "skip localStorage, wait for `UserDataProvider` → `GET /user-data`".)* |

`UserDataProvider` (`apps/web/src/providers/user-data-provider.tsx`) is a **no-op placeholder** — it does not fetch anything. Hydration happens inside `useSavedWords` against the row API (SPEC-034).

#### Merge & Sync Strategy

- **On login**: Cloud replaces local. `sanitizeStore()` is run to handle legacy/corrupt data.
- **On save/delete**: Local state updates immediately → localStorage written → 2s debounce → `POST /user-data/sync`.
- **Cross-device**: Last writer wins. If Device A saves word X at T=10 and Device B deletes it at T=12, Device B wins. The `isSyncing` ref prevents concurrent sync calls.
- **`mergeSavedWords()`**: Utility exists for offline-first scenarios (merging cloud into local when both have writes), but the web app skips local reads on authenticated mount, so it's rarely triggered.

#### Sanitization

`sanitizeStore()` runs on every loaded data source (localStorage, cloud):
- Records missing `id` → dropped (unrecoverable)
- Records missing `forms` → fallback from `context.form` or `"?"`
- Records missing `context` → minimal `{ form, text, textTitle: '' }`
- Records with non-numeric `date` → `Date.now()`

This guards against legacy Classic data with incomplete records.

### 3. Sync — Cloud Upload/Download

#### Upload Path

```
SaveButton.saveWord() / SavedWordRow.removeSavedWord()
  → useSavedWords.saveWord() / removeSavedWord()
    → setSavedWords(prev → ...)       // React state update
    → persist(next)                    // localStorage + schedule sync
      → localStorage.setItem()
      → scheduleSync(next)            // 2s debounce
        → POST /user-data/sync        // JSON blob upload
          body: { saved_words: JSON.stringify(store) }
```

#### Download Path

```
useSavedWords mounts (anonymous or authenticated)
  → GET /saved-words                  // row API (SPEC-034)
    Response: {
      id: string | number,
      saved_words: string,            // JSON.stringify(SavedLexicalItemStore)
      progress?: string,              // JSON.stringify(ProgressStore)
      srs_progress?: string,          // JSON.stringify(SrsProgressStore)
      settings_v2?: string,           // JSON.stringify(SettingsV2)
    }

SavedWordsProvider mounts
  → useSavedWords() reads cloudData via context
    → JSON.parse(cloudData.saved_words)
    → sanitizeStore(parsed)
    → setSavedWords(parsed)
```

#### Directus `user_data` Table — Relevant Columns

| Column | Type | Content | Written By |
|---|---|---|---|
| `saved_words` | TEXT | `JSON.stringify(SavedLexicalItemStore)` | `POST /user-data/sync` |
| `progress` | TEXT | `JSON.stringify(ProgressStore)` | `POST /user-data/sync` |
| `srs_progress` | TEXT | `JSON.stringify(SrsProgressStore)` | `POST /user-data/sync` |
| `settings_v2` | TEXT | `JSON.stringify(SettingsV2)` | Settings provider |

All are opaque JSON text blobs — the Python backend never parses or validates them. The Flask endpoint (`routes/user_data.py`) acts as a pass-through to Directus.

### 4. Retrieve — Sorting, Filtering, Word ID Resolution

#### Hook API

```typescript
// apps/web/src/providers/saved-words-provider.tsx → useSavedWordsContext()
const { getSavedWords, hasSavedWord } = useSavedWordsContext();

// All saved words for current L2, newest-first
const words = getSavedWords(l2Code);       // → SavedLexicalItemRecord[]

// Direct ID lookup (no resolution needed)
const isBookmarked = hasSavedWord(l2Code, wordId);  // → boolean
```

#### Word ID Schemes

Saved-word IDs and dictionary entry IDs use the **same raw ID string**. Bookmark detection is a direct string comparison — no resolution step needed.

| Dictionary | Language | ID Format | Example |
|---|---|---|---|
| **CEDICT** | `zh` | `{traditional},{pinyin_with_underscores},{index}` | `中國,zhōng_guó,0` |
| **EDICT** | `ja` | Numeric string from source CSV | `93628` |
| **Kengdic** | `ko` | Numeric string from source CSV | `500885` |
| **CC-Canto** | `yue` | From source CSV | (per-file) |
| **Klingonska** | `tlh` | From source CSV | (per-file) |
| **Wiktionary** | all others | `w{djb2-hash}` | `w1190326473` |
| **LLM** | any | `llm-{l2}-{12-char-md5-hex}` | `llm-ja-56818f257212` |

#### ID Decomposition

`decomposeWordId()` in `packages/shared/src/word-id-resolver.ts` parses an ID string into `{ dict, id }` for navigation and API calls. Detection rules are mutually exclusive (order matters):

```typescript
// 1. Contains ','            → CEDICT         dict: "cedict"
// 2. Starts with 'llm-'      → LLM            dict: "llm", id: strip "llm-" prefix
// 3. /^w\d+$/                → Wiktionary     dict: "wiktionary"
// 4. /^\d+$/ + l2='ja'       → EDICT          dict: "edict"
// 5. /^\d+$/ + l2='ko'       → Kengdic        dict: "kengdic"
// 6. /^\d+$/ + other         → Wiktionary     (legacy numeric-only IDs)
```

#### Sorting & Filtering (Saved Words Page)

The page (`apps/web/src/app/[l1]/[l2]/saved-words/page.tsx`) computes three derived arrays:

| Operation | Implementation |
|---|---|
| **Sort: newest first** | `words.sort((a, b) => b.date - a.date)` (default) |
| **Sort: alphabetical** | `words.sort((a, b) => a.forms[0].localeCompare(b.forms[0]))` |
| **Text filter** | Case-insensitive match against `forms[]`, `instances[].form`, `instances[].context.text`, `instances[].context.videoTitle` |
| **Metadata filters** | A trailing sliders dialog filters by dictionary part of speech, normalized proficiency level and first-save date (today, earlier, last 7/30 days); filters combine with text search and retain newest-first order. Use exact saved-entry snapshots or existing lazy enrichment; when a level or part of speech is selected, scan saved records in bounded batches on demand, using exact cached/offline dictionary entries plus the existing SQL-only lookup-batch endpoint (no rich lookup, translation or AI fallback). Positive level and part-of-speech filters show only verified matches. **Unknown** in either selector means an exact resolved entry has no assigned displayable proficiency level or part of speech, respectively, not merely that its card has not mounted or an entry is missing. Unresolved records are excluded from metadata-filter results and reported separately. A date-only filter retains rows with unavailable dates and a localized notice. Reset clears metadata criteria and resets the matching-page window. |
| **Date grouping** | `w.date >= startOfToday` → "Today" group, otherwise "Earlier" group |

Web and mobile use the same metadata criteria. Export and Clear All live in a trailing overflow menu; Clear All requires confirmation and still affects the current language, not the filtered selection. The compact Review CTA sits beside the title (wraps beneath it if narrow), uses the existing shared `useReviewCounts` hook and app-wide SRS store (ADR-0064), and links to Review. The total is the sum of due-new (blue), learning/relearning (red), and review (green); loading never renders a fabricated zero. No additional SRS hydration or card creation occurs.

Level and part-of-speech filtering (owner-approved 2026-12-27) pages the full saved-word roster after text/date criteria; all selected metadata criteria must match the same exact entry, in newest-first order. Scan up to 16 records (at most 32 exact head-form queries) at a time, stopping once 48 matching rows are known, or the roster is exhausted; continue to the next 48 matches on web scroll sentinel/mobile list end or explicit Load More. Sparse matches beyond the first batch must be discoverable without scrolling an empty list. While scanning, show loading rather than a false empty state. Cancel stale scans on query/filter/language change, preserve successful metadata in page-session scope and stop a failing batch with an explicit retry (never fan out to per-word requests). Counts on filtered groups describe loaded matches; they are not claims about the unscanned tail. SQL misses or legacy IDs that cannot be verified remain unavailable, never fabricated Unknown results. Native uses bounded exact-ID SQLite batches first where a downloaded dictionary is available and honors Offline Mode. A new API, background full-dictionary scan, or persisted inferred level is not required.

Filtering uses `normalizeInstances()` to treat legacy single-context and modern multi-instance records uniformly.

### 4.1 Performance audit: metadata before card hydration (2026-12-27)

Build 76 fixes correctness, not cold-filter latency. The current shared
`projectSavedWordFilterPage` starts at the beginning of the roster after every
16-candidate batch, stopping at 48 verified matches or exhaustion. The web and
native `useSavedWordFilterScan` hooks serially resolve a pending batch and
retain results in page-session state. This avoids mounting nonmatching cards and
paid requests, but a selective or empty filter still reads nearly the entire
roster. Warm in-session scans are fast; leaving the page loses the scan state.
Date and text filtering can already use the roster without dictionary calls.

**Definition and level path:** ordinary saved records carry ID, forms, first-save
date and contexts, not POS/levels. The durable `entrySnapshot` is specifically
for exact original AI entries (SPEC-034); do not turn it into a full ordinary
dictionary snapshot. Web uses resolved exact entries, an AI snapshot, and
the shared dictionary cache before invoking
`packages/utils/src/saved-word-filter-metadata.ts`. Its fallback uses
`/dictionary/lookup-batch`, up to two head aliases per exact saved ID. The backend
returns full English entries, including definitions, pronunciation, homographs
and levels; the helper discards everything except POS/levels. Visible matching
cards then independently use `SavedWordEntryCard` and the capped rich entry
queue to fetch display definitions (including L1-specific enrichment). This
can load an ordinary entry twice; the batch deliberately does not warm the rich
card cache or call LLMs.

For Spanish, WiktionaryLoader.batch_lookup selects full rows;
`_build_entry` generates the entry, then `_enrich_entry` derives levels from
the SPEC-124 serving band/ladder (or appropriate curriculum/legacy frequency
source). The vocabulary eligibility gate uses POS, head and definition
classification; removing definition *transport* is safe, but skipping that
gate would change level semantics. Canonical curriculum levels take priority,
and a banded language's deliberately unclassified tail stays unclassified.
The web badge consumes the returned levels; there is no separate per-card
web level HTTP request in this path. On native, `getOfflineEntriesById`
selects and parses full `entry_json`, then `applyOfflineBands` reads
`band_entry` by exact ID and `band_word` by head where appropriate
(SPEC-137); visible-card `refreshEntry` separately retrieves/decorates the
entry. This confirms the apparent definition-then-level sequence on native.
An older or missing sidecar is not evidence that a word has no level.
HSK and other curriculum values must be normalized consistently with the
badge's scale/value mapping; local Chinese samples had numeric curriculum
levels, but the format also permits scale/value without numeric.

**Measured evidence (Mac mini, no owner data/AI/production):** a synthetic
4,000-record Spanish roster exercised the actual shared page projection and
batch helper using a mocked fetch (one exact synthetic dictionary entry per
candidate, short illustrative definitions, no artificial wait). All other
entries are nouns; the sparse case places a determiner every 50th record.
The two sections below are cumulative through the requested page, not
additional calls.

| Scenario | Confirmed matches | Unique inspected | Metadata reads | Sequential batches | Request + response bytes (raw) | Full entry objects returned |
|---|---:|---:|---:|---:|---:|---:|
| 2% determiner, first 48 | 48 | 2,400 | 183,600 | 150 | 79,740 + 1,168,818 | 2,400 |
| 2% determiner, next page / exhaustion | 80 | 4,000 | 508,400 | 250 | 133,640 + 1,949,510 | 4,000 |
| Zero matches, exhaustion | 0 | 4,000 | 506,000 | 250 | 133,640 + 1,949,030 | 4,000 |

Measured fixture CPU/mocked fetch time was about 60 ms for first sparse page,
54 ms additional to exhaust and 89 ms for zero matches; **not end-to-end
network/UI latency**. With an illustrative 80 ms sequential round-trip alone,
150 batches cost 12 s and 250 cost 20 s, excluding real SQL, scheduling
and rendering. Warm same-session first page took 0.62 ms and empty scan
0.42 ms, zero requests. A simple prebuilt compact JSON roster projection
(ID, date, POS, level objects) was about 544 KB raw for 4,000 entries, filtered
in 0.18–0.19 ms with no network or definition materialization. This is an
illustrative in-memory index baseline, not a shipped implementation; an
indexed local store or compact encoding should be measured separately.

A real **local** SQL-only Spanish batch of 16 public determiner-like headwords
returned 23 entries (27 definitions, 16 entries with levels), 495 request bytes,
21,925 response bytes, 47.8 ms first request and 16.8–19.1 ms subsequent four
requests (median 17.5 ms). Projecting the same response to entry IDs/POS/levels
was 2,915 raw bytes (86.7% smaller), before any compression. This measures
actual payload overhead; it is not a benchmark of a new endpoint or production
network. The synthetic full entry counts describe metadata lookup payloads,
not mounted or richly hydrated UI cards. The existing 22 focused tests passed
again (including filter switches/cancellation, sparse matches, scroll and
reset). Physical device/network timings and full-card hydration timing were not
measured in this audit.

See [SPEC-034 — Proposed Saved Words metadata index](../specs/034-saved-words-supabase-migration.md#proposed-saved-words-metadata-index-2026-12-27)
for the proposed next phase, explicitly not implemented in build 76.


### 5. Display — Component Hierarchy

```
SavedWordsPage                  (apps/web/src/app/[l1]/[l2]/saved-words/page.tsx)
├── Review CTA                  (due total, three colored counts, link to Review)
├── SearchBar / FilterToolbar   (text filter, metadata dialog, overflow actions)
├── SavedWordGroup              (inline sub-component, "Today"/"Earlier" header)
│   └── WordList                (apps/web/src/components/dictionary/word-list.tsx)
│       └── SavedWordEntryCard  (apps/web/src/components/dictionary/saved-word-entry-card.tsx)
│           └── DictionaryEntryCard variant="compact"  (components/dictionary-entry-card.tsx)
│               ├── head        ← word.forms[0] ?? word.context.form ?? "?"
│               ├── level badges + SRS status dot (compact & full, both apps)
│               ├── contextForm ← surface form ≠ head, shown as "(form)"
│               ├── definition  ← lazy-loaded entry fetch (saved-word-entry-card.tsx)
│               ├── context line    ← subtitle text excerpt
│               └── SaveButton / SavedWordSource ← 🎬 Title · date or 📖 Title · date
```

#### SavedWordRow Field Resolution

| UI Element | Data Source |
|---|---|
| **Head form** | `word.forms[0]` → `word.context?.form` → `"?"` |
| **Context form** | Shown only when `safeCtx.form !== headForm` |
| **Definition** | `InlineDefinition` component (see below) |
| **Pronunciation** | `InlineDefinition` component (see below) |
| **Context line** | `safeCtx.text` (truncated, with `…` prefix/suffix), only when `≠ head` |
| **Source** | `SavedWordSource` — reads `context.youtube_id`/`videoTitle` vs `textTitle`, resolved once by the shared `resolveSavedWordSource()` (`packages/shared/src/saved-word-context.ts`): a stored video title always renders (even without a `youtube_id`), the book title is the fallback, and only replayability depends on `youtube_id` (SPEC-066). The fields are only present if the saving surface stored them: web `SubtitleDisplay` passes `context={{ starttime, youtube_id, videoTitle }}` and mobile `SubtitleDisplay` passes the same through `TokenizedText` `ctx` (2026-12-11 — mobile video surfaces previously passed nothing, so their saves showed the date alone) |
| **SRS dot** | Rendered by the shared `DictionaryEntryCard` (compact + full, both apps) from `@langplayer/utils` `getSrsReviewStatus(...)` — blue/red/green matching the review page. A list container that already owns an SRS store passes the resolved status down (`srsStatus`), so the card does not mount `useSrs()` per card (see § Mobile saved-words grid) |

> **Saved-context playback (2026-09-xx).** When a saved word's context is from a
> YouTube video (has `youtube_id`), the source line becomes a tappable control
> that reopens the shared subs-search playback modal cued/paused at the saved
> `starttime`, via `buildPlaybackVideoFromContext()` in `packages/shared` (turns
> a `SavedWordContext` into a single-video `SubsSearchVideo`). Applies to the
> `SavedWordSource` component (review card front, saved-words cards) and the
> `DictionaryEntryCard` saved-metadata line on both apps. The tokenized context
> sentence is unchanged — only the source line handles play. See [SPEC-066 —
> Context playback](../specs/066-srs-review-page.md#context-playback-2026-09-xx).
| **Bookmark** | Filled amber icon → calls `removeSavedWord(l2, word.id)` |

Both compact and full dictionary cards show the saved context above the
source and save controls. They use the latest saved occurrence when available,
fall back to the legacy context field, and do not manufacture a sentence for
words saved without one. The source playback behavior is the same in both
card sizes.

**Legacy untyped attribution (2026-12-25 owner decision, SPEC-153):** an untyped legacy occurrence with a nonempty stored `textTitle` and no unique authorized resource match retains only its stored title and a muted generic document icon, without link, cover, date, location, chevron or warning (Review uses its display-only rounded equivalent). True snippets/explicit `other` remain without attribution; uniquely resolved resources retain normal source navigation and known unresolved books retain their cover fallback. This is a rendering-only distinction, not a guessed resource identity or saved-data repair.

**Known note source cover refinement (2026-12-25 owner decision, SPEC-153):** in compact saved-context cards and Review, web/native/extension render notes with a static neutral-gray cover rectangle matching the existing ebook fallback dimensions/aspect ratio, centered NotebookPen and the normal two-line title/date metadata alongside. This is a presentation-only placeholder, never animated or fetched. Retain exact note identity and existing resolved/display-only action; unknown legacy title-only attribution remains the separate inline document glyph without a cover.

#### InlineDefinition — Lazy-Loaded Entry Fetch

Each row's definition is fetched **only when the row approaches the viewport**:

```
1. Render invisible <span ref={sentinelRef}> placeholder (16px height)
2. IntersectionObserver (300px rootMargin) detects row is near viewport
3. On intersection → fetchDefinition(wordId, l1Code, l2Code)
   a. Check module-level Map cache first (hit → immediate render)
   b. Miss → decomposeWordId(wordId, l2) → { dict, id }
   c. GET /dictionary/entry?l2={l2}&dict={dict}&id={id}&l1={l1}
   d. Parse response → { definition, pronunciation, partOfSpeech }
   e. Store in Map cache (null for failures, to avoid re-fetch)
4. Re-render with definition + pronunciation + POS
```

The module-level `definitionCache: Map<string, { definition, pronunciation, partOfSpeech } | null>` survives across renders within a page session. Scrolling away and back does not re-fetch. Null entries are cached to prevent repeated failed requests.

#### Sidebar and SavedWordEntryCard — Gated, Bounded Entry Fetching

Every card that resolves a saved word to its full entry (`fetchSavedWordEntry`,
used by the saved-words page, the dictionary entry sidebar, and the Related
grid) follows two rules:

1. **Visibility gate** — nothing is fetched until the card is within 300px of
   the viewport (`IntersectionObserver`). The dictionary sidebar stays mounted
   while collapsed, and its source list can be the user's entire saved
   vocabulary, so fetching on mount fired one request per saved word.
2. **Bounded concurrency + in-flight dedupe** — requests go through
   `apps/web/src/lib/entry-fetch-queue.ts` (6 in flight max), and concurrent
   requests for the same word id share one promise (so StrictMode's double
   mount doesn't double the traffic).

Without both, opening any entry page from a large saved-words list fired
hundreds of `/dictionary/entry` requests in one burst — Chrome fails them with
`net::ERR_INSUFFICIENT_RESOURCES` — and then rendered every resolved card,
freezing the page. Measured with a 300-word saved list: 603 requests before,
17 after (the visible cards only).

**Mobile parity.** React Native has no `IntersectionObserver`, so the mobile
sidebar (`apps/mobile/components/dictionary/WordListSidebar.tsx`) renders its
cards in a `FlatList` (`initialNumToRender={8}`, `windowSize={5}`) with the
panel's own `ScrollView` disabled via `scrollable={false}` — only the mounted
rows resolve entries. The saved-words screen was already gated: it enriches on
viewability (`ENRICH_BUFFER` rows).


#### Saved Words grid presentation (2026-12-25)

[SPEC-148 — Saved Words grid cards](../specs/148-tabbed-popup-dictionary.md#saved-words-grid-cards-2026-12-25-polish) governs the Saved Words-only `savedGrid` opt-in in web/native SavedWordEntryCard and DictionaryEntryCard. It does not change standalone detail, Review, Word List, sidebar or generic compact cards. Both clients align the headword/status/icon-only bookmark, constrain the pronunciation/level line and share the measured three-rendered-line inline definition disclosure. The grid stretches cards within each row and reflows the row on expansion; web uses CSS grid/flex wrappers and mobile retains the existing WordGridRow/FILL_CELL mechanism below. Footer links and redundant recovered-AI heading are presentation-only omissions on this surface; entry snapshots, recovery flags, saved identity and SPEC-153 source attribution are unchanged. See SPEC-148 for local verification and remaining responsive/device visual QA.

#### Mobile saved-words grid — equal-height cards, stable rows, one SRS store

The mobile saved-words screen (`apps/mobile/app/(tabs)/(vocab)/saved-words.tsx`)
renders the same cards as the Word List through one grid row
(`apps/mobile/components/word-list/WordGrid.tsx`, SPEC-126 § Grid), so every
card in a row shares the row's height. Three rules keep unsaving fast, because
a card mount is not free — it used to hydrate the SRS deck, enumerate TTS
voices and start entry enrichment:

1. **Stable row keys.** `FlatList` rows are keyed by their first card
   (`wordGridRowKey`), never by position. With an index key, removing one word
   re-identifies every later row, so every card below it unmounts and remounts.
2. **One SRS store per page.** The page mounts `useSrs()` once and builds a
   `wordId → status` map, passing `srsStatus` into each card. `useSrs()` is the
   whole-deck row-API store: every instance issues its own `GET /srs`
   (ADR-0040 § one-time hydration), so a per-card hook turned an N-word page
   into N deck fetches. Cards without a passed status (popup, sidebar, related
   words) still fall back to their own hook.
3. **Session-wide TTS voices.** `SpeakButton` → `useSpeech()` reads
   `lib/device-voices.ts`, which caches `getAvailableVoicesAsync()` for the
   session (ARCH-031 § Integration), instead of enumerating per mounted card.

Diagnostics at `LOG_LEVEL=3`: `[LP Mobile] [SavedWords] remove start` is paired
with `card unmount` / `card mount` per word id — unsaving one word should
produce one unmount and no mounts.

#### Sidebar Source Resolution

The entry page resolves the sidebar list in this order (ADR-0007: the sidebar
is always present and its default content is saved words):

1. `?listCurrent=` + the list stored by `setWordListNav()` — the list the user
   navigated from (search results, saved words, related words).
2. **Saved words** rebuilt from the provider, when `listCurrent` is one of the
   user's saved words (recovers from a lost/blocked `sessionStorage` write).
3. **Saved words** as the default, even when the entry wasn't opened from that
   list — `currentId` stays empty so nothing is falsely highlighted and
   prev/next stay disabled. This is what keeps a direct link or a refreshed
   tab from losing the sidebar (and its show/hide toggle) entirely.
4. Nothing — only when there is no stored list and the user has no saved
   words for the current L2.

The sidebar renders only when the resolved list has more than one item.

### 6. Enrich — Dictionary/LLM Entry Fetching Pipelines

#### Entry-Level Fetch (`GET /dictionary/entry`)

Used by `InlineDefinition` to get pronunciation and first definition for display rows.

```
GET /dictionary/entry?l2=zh&dict=cedict&id=中國,zhōng_guó,0&l1=en

Backend (routes/dictionary.py → dictionary_entry()):
  1. If dict == "llm":
     → Read from cache/dictionary_llm/{l1}/{entryId}.json
  2. Otherwise:
     → get_loader(l2).get_entry(rowId)
     → Query specific SQLite table by primary key
  3. If l1 ≠ "en":
     → _translate_definitions() — LLM translates English → user's L1
```

#### Bulk Lookup Cache (`POST /dictionary/lookup-batch`)

Preemptively warms the client-side dictionary cache when `TokenizedText` renders. This makes `DictionaryPopup` open instantly without a loading spinner.

```
TokenizedText mounts (video transcript / reader)
  → bulkLookupWords(words, l2, l1)     (apps/web/src/lib/dictionary-cache.ts)
    1. Filter: skip words already in Map cache
    2. Dedup: check _inflightRequests Map for identical concurrent batches
    3. POST /dictionary/lookup-batch
       Body: { words: [{ text, l2, l1 }, ...] }
    4. Cache each result under "${l2Code}:${text}" key
    5. Increment _cacheVersion (for cache-aware components)
```

#### Popup Lookup (`POST /dictionary/lookup`)

Fallback when a user clicks a word not covered by the bulk cache:

```
POST /dictionary/lookup
Body: { text: "吃饭", l2: "zh", l1: "es" }

Backend (_lookup_word):
  1. get_loader(l2) → CedictLoader, EdictLoader, WiktionaryLoader, etc.
  2. loader.lookup(text) — priority chain:
     a. Exact match by head word
     b. Exact match by alternate form (traditional, kana, hanja)
     c. Exact match by pronunciation (pinyin, romaji)
     d. Fuzzy match (substring, ≥2 chars)
  3. Chinese: retry with simplified if traditional lookup failed
  4. If no match → LLM fallback (_llm_lookup)
     → DeepSeek generates entry → stored in cache/dictionary_llm/{l1}/{l2}-{hash}.json
  5. If l1 ≠ "en" → LLM translate definitions
  6. Return up to 5 entries
```

For full details on the backend dictionary database schema (tables, indexes, lookup strategies per loader), see `docs/arch/004-python-dictionary-db-schema.md`.

#### LLM Entry ID Format

LLM-generated entries use `llm-{l2}-{12-char-md5-hex}`. The 12-character hex hash is computed from the lookup text. Cache files are stored at `cache/dictionary_llm/{l1}/{l2}-{hash}.json`. The `llm-` prefix in the ID allows:

- `decomposeWordId()` to route to `dict: "llm"` for navigation
- `/dictionary/entry` to serve from the filesystem cache instead of SQLite

### 7. Instance System — Multi-Context Word Records

Each `SavedLexicalItemRecord` can accumulate multiple `instances` — one per context where the user saved the word.

```typescript
// packages/shared/src/types.ts
interface SavedLexicalItemRecord {
  id: string;                    // Dictionary entry ID (same scheme as lookup)
  forms: string[];               // All forms (head + inflected) — global, for word-highlighting
  date: number;                  // Unix-ms of FIRST save
  context?: SavedWordContext;    // @deprecated — legacy field, = instances[last].context
  instances?: SavedLexicalItemInstance[];  // Source of truth
}

interface SavedLexicalItemInstance {
  timestamp: number;             // When this specific occurrence was saved
  form: string;                  // Surface form in this context
  context: SavedWordContext;     // Where/how encountered
}

interface SavedWordContext {
  form: string;                  // The word form tapped by the user
  text: string;                  // Full subtitle line or surrounding sentence
  starttime?: number;            // Video timestamp (seconds)
  youtube_id?: string;           // YouTube video ID
  videoTitle?: string;           // Video title for attribution
  textTitle?: string;            // Book/chapter title
  translation?: string;          // L1 translation (future use)
}
```

#### Backward Compatibility

`normalizeInstances()` (in `use-saved-words.ts`) handles legacy records with only the flat `context` field:

```typescript
export function normalizeInstances(record: SavedLexicalItemRecord) {
  if (record.instances?.length > 0) return record.instances;
  if (record.context) return [{ timestamp: record.date, form: record.context.form, context: record.context }];
  return [];
}
```

On re-save, new instances are appended (deduped by `timestamp|form|text`), forms are unioned, and `date` is maxed. The legacy `context` field is kept in sync with the latest instance for backward compatibility.

---

## Key Components & Files

| Layer | File | Role |
|---|---|---|
| **Type definitions** | `packages/shared/src/types.ts` | `SavedLexicalItemRecord`, `SavedLexicalItemStore`, `SavedWordContext`, `SavedLexicalItemInstance` |
| **Word ID resolver** | `packages/shared/src/word-id-resolver.ts` | `decomposeWordId()`, `isWordSaved()` |
| **Save UI** | `apps/web/src/components/save-button.tsx` | Bookmark toggle + inflection fetch |
| **Popup UI** | `apps/web/src/components/dictionary-popup.tsx` | Word-click popup hosting save buttons |
| **Entry card** | `apps/web/src/components/dictionary-entry-card.tsx` | Renders lookup result with SaveButton |
| **Core hook** | `apps/web/src/hooks/use-saved-words.ts` | `useSavedWords()` — state, localStorage, cloud sync, `normalizeInstances()` |
| **Provider** | `apps/web/src/providers/saved-words-provider.tsx` | `SavedWordsProvider` — React Context wrapper |
| **Cloud provider** | `apps/web/src/providers/user-data-provider.tsx` | No-op placeholder since WS-8 (legacy `GET /user-data` removed) |
| **API client** | `packages/api-client/src/saved-words.ts` | Typed wrappers for the row API (`/saved-words`) |
| **Saved page** | `apps/web/src/app/[l1]/[l2]/saved-words/page.tsx` | Full page: sort, filter, date grouping |
| **Row component** | `apps/web/src/components/dictionary/saved-word-row.tsx` | Single row: head + definitions + source |
| **List components** | `apps/web/src/components/dictionary/word-list.tsx` | `WordListItem`, `WordList` — reusable primitives |
| **Definition fetch** | `apps/web/src/components/dictionary/inline-definition.tsx` | Lazy-loaded entry fetch via IntersectionObserver |
| **Source attribution** | `apps/web/src/components/saved-word-source.tsx` | Video/book icon + title + date |
| **Sidebar** | `apps/web/src/components/dictionary/word-list-sidebar.tsx` | Cross-page navigation sidebar for dictionary entry pages — cards lazy-fetch via the bounded entry queue |
| **Nav utility** | `apps/web/src/lib/word-list-navigation.ts` | sessionStorage-based navigation context |
| **Route builder** | `apps/web/src/lib/entry-route.ts` | `buildEntryRoute()` — URL construction (handles CEDICT comma encoding) |
| **Dict cache** | `apps/web/src/lib/dictionary-cache.ts` | `bulkLookupWords()`, `getCachedEntries()`, in-flight dedup |
| **Backend lookup** | `zerotohero-python-server/routes/dictionary.py` | `/dictionary/lookup`, `/dictionary/lookup-batch`, `/dictionary/entry` |
| **Backend loaders** | `zerotohero-python-server/utils_dictionary.py` | `CedictLoader`, `EdictLoader`, `WiktionaryLoader`, etc. |
| **Backend DB** | `zerotohero-python-server/data/dictionaries.db` | SQLite dictionary database (see ARCH-004) |
| **Backend saved words** | `zerotohero-python-server/routes/saved_words.py` | Row API (`GET/PUT /saved-words`, `DELETE /saved-words/<l2>/<id>`) |
| **Inflection endpoints** | `zerotohero-python-server/inflect_*.py` | Language-specific inflection generation |

---

## Edge Cases & Defensive Patterns

### Corrupt/Legacy Data

| Problem | Resolution |
|---|---|
| Missing `forms` array | `sanitizeForms()` populates from `context.form` or `"?"` |
| Missing `context` object | `sanitizeContext()` creates minimal `{ form, text, textTitle: '' }` from `forms[0]` |
| Non-numeric `date` | Reset to `Date.now()` during sanitization |
| Missing `id` | Record dropped entirely (unrecoverable) |

### Duplicate Instances

On re-save, new instances are deduped by `timestamp|form|text` composite key. `mergeInstances()` provides sorted, deduplicated merge of two instance arrays.

### ID Disambiguation

- Pure numeric IDs require `l2` context to disambiguate EDICT (`ja`) vs Kengdic (`ko`)
- CEDICT IDs contain commas → `buildEntryRoute()` replaces `,` with `~` for Next.js routing; entry page reverses this before API call
- Unknown ID formats fall back to text search by `forms[0]`

### Race Conditions

| Scenario | Mitigation |
|---|---|
| Save during sync upload | `isSyncing` ref prevents concurrent sync calls |
| Cloud data arrives after local writes | Auth path skips localStorage; cloud always wins on login |
| Concurrent bulk lookups | `_inflightRequests` Map deduplicates identical `/dictionary/lookup-batch` calls |
| Definition fetch for removed word | Module-level `definitionCache` handles null results; `InlineDefinition` gracefully renders nothing |
