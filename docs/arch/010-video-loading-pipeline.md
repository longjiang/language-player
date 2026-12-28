# Video Loading Pipeline — Subtitle, Lemmatization, Translation, Dictionary

## Metadata

- **Arch ID**: ARCH-010
- **Feature**: End-to-end video loading — subtitles → lemmatization → translation → dictionary
- **Type**: as-built
- **Status**: accepted
- **Created**: 2026-07-24
- **Last Updated**: 2026-10-18
- **ROADMAP Phase**: Phase 3 — Explore + Video Player
- **Scope**: Web (Next.js), Mobile (React Native/Expo), Python (Flask)
- **See also:**
> - `apps/web/src/app/[l1]/[l2]/watch/[videoId]/page.tsx` — watch page
> - `apps/web/src/app/api/videos/[videoId]/route.ts` — Next.js API proxy
> - `apps/web/src/components/video/subtitle-display.tsx` — subtitle rendering + translation trigger
> - `apps/web/src/components/tokenized-text.tsx` — per-line lemmatization + dictionary pre-fetch
> - `apps/web/src/hooks/use-video-token-cache.ts` — video-level lemmatization cache
> - `apps/web/src/hooks/use-subtitle-translation.ts` — chunked subtitle translation
> - `apps/web/src/lib/dictionary-cache.ts` — client-side dictionary entry cache
> - `zerotohero-python-server/routes/text_routes.py` — lemmatization endpoints
> - `zerotohero-python-server/routes/translate.py` — translation endpoint
> - `zerotohero-python-server/routes/dictionary.py` — dictionary lookup endpoint

---

## Context

When a user opens a video on the watch page, five distinct data pipelines fire to populate the UI: video metadata + subtitles, lemmatization, dictionary lookups, translation, and user data. Several of these pipelines suffered from thundering-herd problems where hundreds of `TokenizedText` instances (one per subtitle line, ~300 lines in transcript mode) launched redundant API calls simultaneously.

This ADR documents the end-to-end data flow as it currently stands, including all fixes applied.

---

## Pipeline 0: Page Metadata (SEO / Social Sharing)

### Design decision

`generateMetadata` in the watch layout is **deliberately static** — no Directus fetch, no API calls of any kind. Only the `videoId` from the URL params is used to construct the YouTube thumbnail URL.

### Rationale

In Next.js App Router, `generateMetadata` runs before the layout renders and **blocks the entire RSC response**. This means:

- `loading.tsx` cannot show until `generateMetadata` resolves
- Any outbound I/O (Directus fetch, translate API) adds latency before any UI change is visible to the user
- On client-side navigation, the user sees a freeze (old page remains visible) until metadata resolves

This was especially problematic with `cache: 'no-store'` which forced fresh fetches on every request, but even with ISR caching (`next: { revalidate }`), the first request to each video still blocks. In dev mode, `revalidate` is ignored entirely.

### Current behavior

| Meta tag | Value |
|---|---|
| `<title>` | "Watch Video" (static, updated client-side via `document.title` after `/api/videos` resolves) |
| `og:title` | "Watch Video" |
| `og:description` | Generic description |
| `og:image` | `https://img.youtube.com/vi/{videoId}/hqdefault.jpg` (constructed from URL param, no fetch) |

### Trade-off

**Pro:** Zero blocking — navigation is instant, `loading.tsx` spinner shows immediately.

**Con:** Social crawlers see "Watch Video" as the title instead of the actual video title. The YouTube thumbnail is still correct (video ID is in the URL). A future OG image route (`/og/video`) could render a rich share card with the translated title fetched asynchronously — social crawlers fetch images lazily, so this wouldn't block page loads.

### Files

| File | Role |
|---|---|
| `apps/web/src/app/[l1]/[l2]/watch/[videoId]/layout.tsx` | Static `generateMetadata` |
| `apps/web/src/app/[l1]/[l2]/watch/[videoId]/page.tsx` | Client-side `document.title` update after video loads |

---

## Pipeline 1: Video Metadata + Subtitle Lines

### Flow

```
watch page (page.tsx)
  → fetch(`/api/videos/${youtubeId}?l2=ja&l1=en`)
    → Flask: GET /videos?youtube_id=... (Supabase public.youtube_videos)
      → response includes subs_l2 (CSV)
      → subs_l1 (CSV) is DEPRECATED — no longer read or stored
    → parseCSVSubtitles(item.subs_l2) → SubtitleLine[]  (L2: original language)
    → l2Lines.map(...) → SyncedLine[]                   (wrapped with empty l1Line)
    → return { video, lines: syncedLines }              (lines have no L1 translations)
```

### Key facts

- **Supabase is the source of truth for L2 subtitles.** `subs_l2` (original language) is stored as a CSV string on `public.youtube_videos`, written during video ingestion. Flask reads it through `utils_content.py`; the Directus shard tables (`youtube_videos_{suffix}`) are historical (ADR-0021).
- **HTML entities are decoded server-side (SPEC-091).** The DB stores YouTube's raw encoding (`isn&#39;t`, double-encoded `&amp;#39;`); Flask decodes the `line` text on every subtitle-returning endpoint (`/videos`, `/videos/subtitles`, `/subs-search`, caption fallbacks), and `parseCSVSubtitles()`/`parseSubtitleCSV()` apply an idempotent client-side decode as a safety net.
- **`subs_l1` is deprecated and no longer read.** The API no longer parses `subs_l1` and does not set `video.subs_l1`. The field remains in the `YouTubeVideo` type only for backward compatibility with cached API responses.
- **No `syncLines` call in the API.** Each L2 line is directly mapped to a `SyncedLine` struct with `l1Line: ''`. Translations are applied later by `SubtitleDisplay` via `/translate_array`.
- **YouTube fallback for L2 only.** If the database has no L2 subtitles, the API calls `/get_best_l2_subs` (YouTube auto-captions). L1 subtitles are never fetched from YouTube — all translations come from `/translate_array` (see Pipeline 4).
- **Watch page receives `data.lines`** (L2 with empty L1 placeholders) and passes them as `initialLines` to `SubtitleDisplay`.

### Files

| File | Role |
|---|---|
| `apps/web/src/app/api/videos/[videoId]/route.ts` | Next.js API route — fetches from Flask (`PYTHON_API_URL/videos`), parses CSV, pairs lines |
| `apps/web/src/lib/subtitle-csv.ts` | `parseCSVSubtitles()` (CSV → `SubtitleLine[]`), `syncLines()` (structurally wraps L2; pairing logic is dead code) |
| `apps/web/src/lib/video-service.ts` | `fetchYouTubeL2Captions()` — YouTube fallback for L2 captions only |
| `apps/web/src/app/[l1]/[l2]/watch/[videoId]/page.tsx` | Watch page — fetches from API, stores in `subtitleLines` state |

---

## Pipeline 2: Lemmatization (Tokenization)

### Two-tier architecture

Lemmatization uses a **video-level cache** to avoid per-line API calls:

```
watch page
  → useVideoTokenCache(video?.id, l2Code)              ← Directus video ID (NOT YouTube ID!)
    → GET /lemmatize-video-normalized?video_id={id}&lang=zh
      → Python: app_directus.get_and_lemmatize_video_by_id_normalized()
        → lemmatizes ALL subtitle lines at once (server-side cache)
        → returns { md5(line): { tokens: [...] }, ... }

  → SubtitleDisplay passes tokenCache to each TokenizedText
    → TokenizedText: check tokenCache.get(line)         ← instant, cache hit
    → if cache MISS (shouldn't happen): fallback to POST /lemmatize-normalized
```

### Key facts

- **Video cache is fetched ONCE per video** via `useVideoTokenCache`. It calls `/lemmatize-video-normalized` which lemmatizes all subtitle lines server-side and returns a hash table keyed by MD5 of each line.
- **Watch page passes `video?.id` (Directus ID) — NOT the YouTube ID.** `videoId` from `params.videoId` is the YouTube ID from the URL, but the backend endpoint expects a Directus video ID. Fixed: pass `video?.id` which is available after the video metadata loads (commit `92990974`).
- **TokenizedText defers until cache is ready.** If `tokenCache` is provided but `tokenCacheLoaded === false`, `TokenizedText` shows plain text without making API calls. When `tokenCacheLoaded` flips to `true`, the effect re-fires and hits the now-populated cache.
- **Per-line fallback (`/lemmatize-normalized`) is a last resort.** It's only reached if the video cache misses for a specific line. In-flight request deduplication prevents thundering herd if multiple lines hit it simultaneously.
- **Batch endpoint (`/lemmatize-normalized/batch`)** is used by the reader (epub, reader, web-reader pages), not the watch page.

### Deduplication

```
TokenizedText (×300 instances)
  → lemmatizeCache (module-level Map<key, tokens[]>)     ← synchronous cache check
  → lemmatizeInflight (module-level Map<key, Promise>)   ← in-flight dedup
  → POST /lemmatize-normalized                           ← only if both miss
```

When 300 `TokenizedText` instances mount simultaneously in transcript mode and the video cache hasn't loaded yet, the first one hits the API. The other 299 find the in-flight promise and await it — one API call, not 300 (commit `3b4034a3`).

### Files

| File | Role |
|---|---|
| `apps/web/src/hooks/use-video-token-cache.ts` | Fetches video-level token cache (once per video) |
| `apps/web/src/components/tokenized-text.tsx` | Per-line lemmatization with module-level cache + in-flight dedup |
| `packages/api-client/src/videos.ts` | `getVideoTokenCache()` — calls `/lemmatize-video-normalized` |
| `zerotohero-python-server/routes/text_routes.py` | `/lemmatize-video-normalized`, `/lemmatize-normalized`, `/lemmatize-normalized/batch` |
| `zerotohero-python-server/lemmatize_unified.py` | Language-specific lemmatizer dispatch |

---

## Pipeline 3: Dictionary Lookup

### Flow

```
TokenizedText (after tokens load)
  → useEffect: gather unique lemmas from all tokens in this line
    → bulkLookupWords(words)                                   ← dictionary-cache.ts
      → filter already-cached words (module-level Map)
      → deduplicate in-flight batches (module-level Map<key, Promise>)
      → POST /dictionary/lookup-batch                          ← Python endpoint
        → Python: _lookup_word() for each word
          → CSV dictionary loader (edict, cedict, etc.)
          → LLM fallback (DeepSeek) if no dictionary match
          → translate definitions to user's L1 if not English
        → cache entries in client-side Map
```

### Key facts

- **Triggered per `TokenizedText` instance.** After tokens load, each instance gathers its own unique lemmas and calls `bulkLookupWords`. With 300 lines, that's 300 calls to `bulkLookupWords` — but most return immediately because the cache is already populated.
- **In-flight deduplication prevents thundering herd.** Before the fix (commit `3b4034a3`), all 300 instances checked the empty cache simultaneously and launched 300 duplicate API calls. Now, a `Map<batchKey, Promise>` tracks in-flight requests and concurrent callers reuse the existing promise.
- **Client-side cache is keyed by `l2Code:text`.** Once a dictionary entry is cached, all subsequent `TokenizedText` instances reuse it without API calls.
- **LLM fallback** generates dictionary entries via DeepSeek when no CSV dictionary has the word. Results are cached server-side in `cache/dictionary_llm/{l1}/{l2}-{hash}.json`.

### Files

| File | Role |
|---|---|
| `apps/web/src/lib/dictionary-cache.ts` | Client-side cache + `bulkLookupWords()` with in-flight dedup |
| `apps/web/src/components/tokenized-text.tsx` | Triggers `bulkLookupWords` after tokens load |
| `zerotohero-python-server/routes/dictionary.py` | `/dictionary/lookup-batch`, `/dictionary/lookup`, `/dictionary/entry` |

---

## Pipeline 4: Subtitle Translation (L2 → L1)

### Flow

Since `subs_l1` is deprecated, all L1 translations come from `/translate_array` with a server-side cache. Translation is **playhead-driven** — only chunks within a fixed window (±LOOKAHEAD_CHUNKS) of the current playhead position are translated. Lines far from the playhead are never translated unless the user watches (or seeks) near them.

```
SubtitleDisplay
  → useSubtitleTranslation(l2Lines, l1, l2, enabled, activeIndex)
    → Watcher effect: activeIndex changes → any new chunks in lookahead window?
      → YES → increment retryCounter → restart translation loop
      → NO  → nothing (all chunks in window already translated)

    → Translation loop (runs when retryCounter changes):
      → while (_pickNextChunk(activeIndex, done, totalChunks) !== -1):
        → POST /translate_array { texts: chunk }
          → Python: server-side cache → cache HIT returns instantly
          → cache MISS → ChatGPT → stores in cache
      → all lookahead chunks done → loop exits, loading = false

  → syncLines(validTranslatedLines, l2Lines) → paired output
```

### Playhead-driven window

Only chunks within ±LOOKAHEAD_CHUNKS of the playhead are ever translated. `_pickNextChunk()` expands outward from the priority chunk (ahead first):

| Radius | Chunks checked |
|---|---|
| 0 | `prio` (chunk containing activeIndex) |
| 1 | `prio+1`, `prio-1` |
| 2 | `prio+2`, `prio-2` |
| 3 | `prio+3`, `prio-3` |

Returns `-1` when all chunks in the window are translated. A **watcher effect** monitors `activeIndex` changes and restarts the translation loop (via `retryCounter`) whenever the playhead moves into a new chunk region that has untranslated chunks.

A 300-line video (60 chunks) with the playhead at 0 translates chunks 0–3 (~20 lines) on initial load. As the video plays, the watcher triggers a restart roughly every 15 lines (3 chunks × 5 lines/chunk) as the playhead crosses a chunk boundary at the edge of the window. A full watch-through costs ~20 API calls — proportional to video length, not transcript length.

### Error handling

If a chunk fails (network error, server down), the loop **stops immediately** rather than retrying every remaining chunk. The hook returns:

- `error: string | null` — set to a translation key on failure
- `retry()` — increments a counter that restarts the loop, preserving already-translated chunks

A destructive-themed error banner with a Retry button is shown above the subtitle lines when `error` is set and `showTranslation` is true. Error is auto-cleared when `l2Lines` changes (new video).

### Key facts

- **Server-side translation cache** per `(text, l1, l2)`. Warm cache returns instantly — no ChatGPT cost. Cold cache calls ChatGPT and stores the result.
- **Chunk size of 5** is intentional — shows progressive results. With a warm cache, each chunk returns near-instantly regardless of priority.
- **`display.translation` setting** enables/disables the entire pipeline. When disabled, no API calls are made and `loading` is set to `false`.
- **Transcript mode**: all lines in DOM, translation is playhead-driven. **Subtitles mode**: only the active line renders, so only one chunk is ever needed.
- **Lines far from the playhead remain untranslated.** If the user never watches near the end of a video, those lines are never sent to the translation server. Seeking or scrubbing to a new position triggers translation of the new region.

### Files

| File | Role |
|---|---|
| `apps/web/src/components/video/subtitle-display.tsx` | Receives `initialLines`, triggers translation, shows error banner with retry |
| `apps/web/src/hooks/use-subtitle-translation.ts` | Playhead-driven `/translate_array` calls with watcher effect, stop-on-error, retry, and ref-based activeIndex tracking |
| `zerotohero-python-server/routes/translate.py` | `/translate_array` — ChatGPT-powered translation |

---

## Pipeline 5: User Data (Progress Level)

### Flow

```
TokenizedText (×300 instances)
  → useProgressLevel(l2Code)                    ← lightweight hook (NO cloud fetch)
    → reads localStorage('zthProgress')          ← synchronous, instant
    → listens for cross-tab storage events

Explore page / Profile page
  → useProgress(l2Code)                         ← full hook (WITH cloud sync)
    → reads localStorage
    → GET /progress (cloud load, once)
    → debounced PUT /progress (on change)
```

### Key facts

- **`TokenizedText` uses `useProgressLevel` — NOT `useProgress`.** This was a critical bug (commit `96f37f46`): `useProgress` does a `GET /user-data` cloud fetch on mount. With 300 `TokenizedText` instances, that was 300 redundant API calls. `useProgressLevel` reads only from localStorage (instant, no API).
- **Cloud sync is page-level only.** `useProgress` (with cloud fetch + sync) is only used at the page/layout level (explore, music, profile). It updates localStorage, which `useProgressLevel` then reads.
- **Cross-tab sync:** `useProgressLevel` listens for `storage` events so if the user changes their level in another tab, `TokenizedText` picks it up without re-fetching.

### Files

| File | Role |
|---|---|
| `apps/web/src/hooks/use-progress.ts` | `useProgress()` (page-level, cloud sync) + `useProgressLevel()` (component-level, localStorage only) |
| `apps/web/src/components/tokenized-text.tsx` | Uses `useProgressLevel()` |
| `apps/web/src/app/[l1]/[l2]/explore/page.tsx` | Uses `useProgress()` |

---

## Complete Sequence Diagram

```
User opens video
│
├─ 1. Watch page mounts
│   ├─ fetch /api/videos/{youtubeId}?l2=ja&l1=en
│   │   └─ Flask → subs_l2 (CSV) → parsed → syncLines → data.lines (no L1)
│   ├─ setVideo(data.video) → video?.id available (Directus ID)
│   └─ setSubtitleLines(data.lines)
│
├─ 2. Video token cache (triggered by video?.id becoming available)
│   └─ GET /lemmatize-video-normalized?video_id={directusId}&lang=ja
│       └─ Returns { md5(line): { tokens } } for ALL subtitle lines
│
├─ 3. Subtitles render (300 TokenizedText instances mount in transcript mode)
│   │
│   ├─ 3a. Lemmatization (per TokenizedText)
│   │   ├─ Check video token cache → HIT (instant, no API call)
│   │   └─ Fallback (if cache miss): POST /lemmatize-normalized (deduped)
│   │
│   ├─ 3b. Dictionary lookup (per TokenizedText, after tokens load)
│   │   └─ bulkLookupWords(lemmas) → POST /dictionary/lookup-batch (deduped)
│   │
│   └─ 3c. User level (per TokenizedText)
│       └─ useProgressLevel() → localStorage read (instant, no API)
│
├─ 4. Translation (SubtitleDisplay — playhead-driven window)
│   ├─ Watcher effect fires on initial activeIndex → starts translation loop
│   ├─ _pickNextChunk(activeIndex) → chunks within ±LOOKAHEAD_CHUNKS of playhead
│   ├─ POST /translate_array (only chunks in the lookahead window)
│   ├─ All lookahead chunks done → loop exits, loading = false
│   └─ As video plays: watcher re-triggers when new chunks enter the window
│
└─ 5. UI ready — video plays, subtitles show with word-level dictionary popups
```

---

## Thundering-Herd Fixes Applied

| Problem | Cause | Fix | Commit |
|---|---|---|---|
| 300× `GET /user-data` on watch page | `TokenizedText` called `useProgress()` (cloud fetch) per instance | Added `useProgressLevel()` — localStorage-only hook | `96f37f46` |
| 300× `POST /dictionary/lookup-batch` | All instances check empty cache before first response | In-flight promise dedup in `bulkLookupWords()` | `3b4034a3` |
| 300× `POST /lemmatize-normalized` fallback | All instances check empty cache before first response | In-flight promise dedup in `TokenizedText` | `3b4034a3` |
| `/lemmatize-video-normalized` called with wrong ID | YouTube ID (`params.videoId`) passed instead of Directus ID | Pass `video?.id` (Directus ID) instead | `92990974` |
| — | — | — | — |
| `/translate_array` eager for all 300 lines | `subs_l1` is deprecated; translations must be computed on-the-fly | Playhead-driven window: only chunks within ±LOOKAHEAD_CHUNKS of activeIndex. Watcher effect restarts loop when playhead moves into new regions. ~20 calls per full watch-through (proportional to video length). Stop-on-error with retry + error banner. | `bbd6522c` |

---

## Server-Side Caching

| Endpoint | Cache Strategy |
|---|---|
| `/lemmatize-video-normalized` | Server-side disk cache via `utils_video_lemma.py`. Lemmatized once, served from cache on subsequent requests. |
| `/dictionary/lookup-batch` | LLM results cached in `cache/dictionary_llm/{l1}/{l2}-{hash}.json`. CSV dictionaries are in-memory SQLite. |
| `/translate_array` | Server-side cache per (text, l1, l2). Frontend translates only chunks within ±LOOKAHEAD_CHUNKS of playhead. Watcher effect triggers translation of new regions as the video plays. Stop-on-error with retry + error banner. |

---

## Risks & Open Issues

| Risk | Status |
|---|---|
| YouTube L2 fallback (`/get_best_l2_subs`) may not exist in current Python server | ⚠️ Unverified — videos without stored L2 subs might show no subtitles |
| YouTube L1 fallback (`/get_best_l1_subs`) no longer used | ✅ All L1 translations are live-translated via `/translate_array` with server cache |

## Revision (2026-12-28) — Long-track web responsiveness

Reported iPhone Safari freeze on feature-length German transcript with Chinese UI persisted after exact RTL rollback. A local synthetic diagnostic confirmed 2,000 mounted token selection scopes registered 8,000 document listeners and 2,000 timers per touch release. This is a verified scalability bottleneck, not proof of a memory leak or the sole cause of the device freeze. Web transcript rows now keep inexpensive indexed shells and limit interactive mounts to viewport overscan plus active row; shared selection dispatch is constant-listener and constant-timer. Cached translation/token data and public access limits are unchanged. Native already bounds cell rendering via FlatList.
