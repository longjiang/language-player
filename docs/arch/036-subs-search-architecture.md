# Subs-Search Architecture

## Metadata

- **Arch ID**: ARCH-036
- **Feature**: Subs-search — how dictionary "Examples" find and display matching video subtitles
- **Type**: as-built
- **Status**: draft — the body still describes the retired MySQL FULLTEXT path and the deleted `app_subs_search.py`; SPEC-044 Part 2 is the current strategy
- **Created**: 2026-07-24
- **Last Updated**: 2026-11-26
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Scope**: Web (Next.js), Mobile (React Native/Expo), Python (Flask), Supabase Postgres
- **Renumbered**: was `004-subs-search-architecture.md` (collided with ARCH-004); renamed to ARCH-036 on 2026-10-18
- **See also**: [ARCH-037 — Video Content Schema & Index Inventory](037-video-content-schema.md) for the `youtube_videos` index set; [SPEC-105](../specs/105-video-content-index-cleanup.md) for the retained trigram and planned index cleanup

How the "Examples" tab on dictionary entry pages finds and displays video subtitles matching a word's inflected forms.

## Overview

```text
┌─────────────────────────────────────────────────────────────────┐
│                        USER INTERFACE                           │
│  Dictionary Entry Page → Examples tab → SubsSearchResults      │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Nav bar (video n of total, forms filter, content pills)    │  │
│  │ YouTube mini-player (embedded, autoplay seeks to match)    │  │
│  │ Playback controls (prev/next video, prev/next line)        │  │
│  │ SubtitleDisplay (singleline mode — current sub line)       │  │
│  │ Result list modal (filter, sort, select)                   │  │
│  └───────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
        │ fetch(PYTHON_API_URL/subs-search?terms=…&l2=ja&context=3)
        ▼

## UI Layout

The `SubsSearchResults` component renders as a self-contained card with a mini video player. Below is the visual structure with the two display states annotated.

```text
┌─────────────────────────────────────────────────────────────────┐
│  Nav Bar                                              border-b  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ "第 1 个视频（共 89 个）"    [30 forms]  [▶ Watch] [☰ List] ││
│  │  ↑ video counter              ↑ exact-    ↑ links to   ↑ opens │
│  │                               match      /watch page   modal  │
│  └─────────────────────────────────────────────────────────────┘│
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│              ┌─────────────────────────────────┐               │
│              │                                 │               │
│              │    YouTube Embedded Player      │  aspect-video │
│              │    (autoplay, seeks to match)    │               │
│              │                                 │               │
│              └─────────────────────────────────┘               │
│                                                                 │
├─────────────────────────────────────────────────────────────────┤
│  Playback Controls                                   border-b  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │     [⏮]   [▲]   [▶/⏸]   [▼]   [⏭]                        ││
│  │   prev vid  prev  play/  next  next vid                     ││
│  │             line  pause  line                               ││
│  └─────────────────────────────────────────────────────────────┘│
├─────────────────────────────────────────────────────────────────┤
│  Subtitle Display (singleline mode)                             │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                                                             ││
│  │    記述した戦記軍談の類たぐいでない                          ││
│  │    所に東洋人の血を大きく搏うつ                   ← L2 text  ││
│  │                                                             ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  OR (when YouTube player hasn't reported time yet):             │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │           Subtitles are not available for this video yet.    ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Component Tree

```text
SubsSearchResults
├── <div> card container (rounded-xl border shadow-sm)
│   ├── Nav bar
│   │   ├── <span> video counter (t('msg.video_n_of_total'))
│   │   ├── forms filter: All forms pill · lemma pill · "…" dialog (SPEC-109)
│   │   ├── content-filter pills (All / TV Shows / Entertainment / Other)
│   │   ├── <Link> "Watch" → /[l1]/[l2]/watch/[youtubeId]
│   │   └── <Button> "List All" → opens modal
│   ├── YouTubePlayer (ref={playerRef}, startTime, autoplay)
│   ├── Playback controls
│   │   ├── <Button> SkipBack (prev video, disabled at index 0)
│   │   ├── <Button> ChevronUp (previous subtitle line)
│   │   ├── <Button> Play/Pause toggle
│   │   ├── <Button> ChevronDown (next subtitle line)
│   │   └── <Button> SkipForward (next video, disabled at last)
│   └── SubtitleDisplay (mode="singleline", initialLines, highlightTerms)
│
└── Result List Modal (conditional, fixed overlay)
    ├── Backdrop (bg-black/50, click to close)
    ├── Sheet (max-h-[80vh], rounded-2xl)
    │   ├── Header ("Videos matching '{term}'" + X close button)
    │   ├── Toolbar (search filter input + sort <select>)
    │   └── Scrollable list
    │       └── per-item <button>
    │           ├── Thumbnail (<img> youtubeThumbnail + time badge)
    │           ├── Title (truncate)
    │           └── Context lines (prev line, match line highlighted, next line)
    └── (closes on backdrop click or X button)
```

> **As-built note (added after this doc's original analysis):** the playback dialog is now
> `SubsSearchPlaybackModal` (`apps/web/src/components/video/subs-search-playback-modal.tsx`),
> portaled to `document.body`, with a **singleline | multiline** toggle (the
> watch-page layout). The sheet is `max-h-[85vh]` and **clips** with
> `overflow-hidden`; the multiline subtitles scroll inside the nested
> `VideoSidebarPanel → TabbedPanel → TabsContent` (`overflow-y-auto`) column,
> which is height-bounded by the sheet's flex chain (`min-h-0`). While the
> dialog is open the page body is scroll-locked so a wheel/touch over the
> subtitles never scrolls the page behind the dialog.
>
> **Out-of-range notice — initial playhead (as-built, 2026-10-19):** the
> "Load Full Subtitles" notice is gated on a real playhead. The YouTube IFrame
> API reports its position only after the embed loads and seeks (web and mobile
> both poll every 500 ms), so `currentTime` is still `0` — or the previous
> video's position after prev/next — right after the modal opens. The modal
> therefore assumes the match-line cue (where the player is cued via
> `startTime`) until the player reports a position, and does not evaluate the
> loaded subtitle range before then. It also only acts on an out-of-range
> position after a reported position has landed inside the range, so a fresh
> embed's not-yet-seeked `0` report can't trip it either. Without that gate
> the notice (and the pause-on-out-of-range effect) fired on every open and
> cleared when the first time update landed — the "partial subs banner flashes
> for a second" bug.

### States

| State | Condition | Rendered |
|---|---|---|
| **Loading** | `loading === true` | Skeleton: pulsing placeholders for nav bar, player area, subtitle line, controls |
| **Error** | Search failed with no results for the current word | Inset text below the filters, without a second card; a failed refresh leaves current-word results visible |
| **Empty** | `videos.length === 0` after fetch | Nav bar preserved (toggle still accessible), player placeholder with Search icon + "No results" |
| **Active** | `videos.length > 0` | Full player UI as diagrammed above |

### Subtitle Display States (Singleline Mode)

| State | Condition | Rendered |
|---|---|---|
| **No lines** | `l2Lines.length === 0` | "Subtitles are not available for this video yet." |
| **No active line** | `activeIndex < 0` (player hasn't reported time yet) | "Subtitles are not available for this video yet." |
| **Active** | `activeIndex >= 0` | `TokenizedText` with highlighted search forms, text scale 1.5 |

┌─────────────────────────────────────────────────────────────────┐
│                     PYTHON BACKEND                              │
│  app_subs_search.py                                             │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Stage 1: MySQL FULLTEXT search (ngram, BOOLEAN MODE)       │  │
│  │   MATCH(subs_l2) AGAINST ('類い 類ん …' IN BOOLEAN MODE)   │  │
│  │   → Returns ~170 candidate videos (many false positives)   │  │
│  │                                                             │  │
│  │ Stage 2: reduce_video_subs_to_context()                    │  │
│  │   csv.reader → regex match on "line" column only           │  │
│  │   → Keeps ±context lines around matches                   │  │
│  │   → Videos with 0 matches → header-only CSV (payload opt)  │  │
│  │                                                             │  │
│  │ Caching: disk-based, keyed by l2+terms+category+…          │  │
│  └───────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
        │ JSON response (170 items → ~89 with actual subtitle lines)
        ▼
┌─────────────────────────────────────────────────────────────────┐
│                     NEXT.JS CLIENT                              │
│  SubsSearchResults (subs-search-results.tsx)                    │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ 1. parseSubsL2() — PapaParse CSV → SubtitleLine[]          │  │
│  │ 2. findMatchLine() — first line containing any search form  │  │
│  │ 3. Client-side filter — remove videos with 0 matching lines │  │
│  │ 4. Sort lines by starttime (required by SubtitleDisplay)    │  │
│  │ 5. Pass sorted lines → SubtitleDisplay (singleline mode)    │  │
│  │ 6. YouTubePlayer with startTime={matchLine.starttime}       │  │
│  └───────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

> **Historical note:** the `## Backend: app_subs_search.py` section below documents
> the **Classic/MySQL** path (`/subs-search-classic`). Since SPEC-039 the live
> `GET /subs-search` endpoint runs on **Postgres/Supabase** via
> `utils_content.subs_search` — see the next section.

## Backend (current): `utils_content.subs_search` on Supabase

Since SPEC-039 5.5 (and optimized by SPEC-044 + SPEC-045), `GET /subs-search`
runs the Postgres path in `zerotohero-python-server/utils_content.py`. The
API response shape is unchanged, so web/mobile/Classic call sites keep working.

### Language routing

`public.subs_tsv_config(l2)` is the single source of truth for how a language
is matched:

| Language group | Phase-1 matching | Fallback on 6 s walk timeout |
|---|---|---|
| Word-based (en, fr, de, ru, es, it, …) | `to_tsvector(subs_tsv_config(l2), subs_l2) @@ websearch_to_tsquery(config, 'a OR b')` | tsvector GIN bitmap (`youtube_videos_subs_tsv_idx`), no trigram, no full scan |
| Vietnamese (`vi`) | FTS (`simple` config) | pg_trgm ILIKE bitmap |
| Continua scripts (zh/ja/th/km/lo/my/bo/dz, Sinitic variants) **with the SPEC-045 n-gram index built** | `subs_ngram_tsv @@ websearch_to_tsquery('simple', …)` on unique 1-char/2-char tokens | n-gram GIN bitmap (`youtube_videos_subs_ngram_tsv_idx`) |
| Continua scripts **before the SPEC-045 migration** (or wildcard/whitespace terms) | ILIKE + pg_trgm (`youtube_videos_subs_l2_trgm_idx`) | — (trigram is the primary path) |
| Wildcards (`*`, `?`) or terms with whitespace — any language | ILIKE | — (explicit user intent) |

The routing auto-detects the SPEC-045 migration: the token path is used only
when the `subs_ngram_tsv` column exists and the partial GIN index is valid;
otherwise continua languages keep the ILIKE/trigram path. No feature flag.

### Two-phase query

Phase 1 returns only matching ids ordered by views (`LIMIT 100`), walking the
`idx_youtube_videos_l2_views` index for common terms. Phase 2 fetches the full
rows (including the multi-KB `subs_l2` blobs) only for the limited id set.
`_reduce_subs_to_context` then rechecks every candidate line against the full
literal term (regex, `re.escape`d — see below) and keeps ±context lines.

### SPEC-045: continua n-gram token index

1-2 char terms — the common case for Chinese/Japanese/Thai dictionary lookups —
are barely indexable by pg_trgm (no usable trigram), so the ILIKE path was
slow (`中国` ~31 s, rare 1-2 char terms >30 s). SPEC-045 adds:

- **`subs_ngram_tsv tsvector`** — a stored column of unique 1-char and 2-char
  tokens per continua-language video, extracted from the `line` column only
  (metadata can never produce candidates). Tokens are split on `\S+` runs so
  spaces never cross token boundaries.
- **Partial GIN index** `youtube_videos_subs_ngram_tsv_idx` over the continua
  language list (same list as `subs_tsv_config()`'s NULL branch).
- **Query:** 1-2 char terms are single lexemes; 3+ char terms are the AND of
  overlapping bigrams (`对不起` → `对不 不起`); terms are OR-joined with
  `websearch_to_tsquery('simple', …)`.
- **Invalidation trigger** `youtube_videos_invalidate_ngram_tsv` nulls the
  column when `subs_l2` changes and the caller did not supply a value; the
  write path (`utils_content.create_video` / `update_video`, shared
  `utils_subs_ngram.py`) computes the tokens inline. `backfill_subs_ngram_tsv.py`
  remains the repair tool. The trigger is the safety net for raw SQL /
  future writers.

`_reduce_subs_to_context` uses `re.escape` on each term before building the
match regex (so terms like `c++` can't raise `multiple repeat`), then converts
the search wildcards back to regex tokens (`*` → any run, `?`/`_` → any single
char) to stay consistent with the ILIKE path. Since SPEC-091 it also matches
the entity-DECODED line text (so a decoded term like `isn't` matches a row
stored as `isn&#39;t`) and decodes the `line` field of the returned context
rows — clients never see raw entities.

Measured plan gates (SPEC-045 verification): common terms → `(l2, views)` walk
stopping at LIMIT; rare/zero-match terms → Bitmap Index Scan on the n-gram GIN
index; no full `l2` index scans for plain continua terms.

### Caching

Results are cached in the shared subs-search cache (namespaced `pg` so they
never collide with the Classic MySQL keys). Entries store
`{saved_at, videos}`; a read is a miss when `saved_at` predates
`content_revision.updated_at` (every video write bumps it; a 5 s in-process
cache avoids a query per request) or is older than the 30-day configurable
backstop (`0` = indefinite). The admin **Clear search cache** action bumps the
revision and removes the local files. Walk timeouts are **not** cached as
"no matches".

## Backend: `app_subs_search.py`

### Entry Point

```
GET /subs-search?terms=類い,類ん,…,類させられる&l2=ja&limit=500&context=3
```

The `terms` parameter is a comma-separated list of inflected forms (generated by the inflections hook on the client). The server splits on commas, deduplicates, and searches.

### Stage 1: SQL FULLTEXT Search

```sql
SELECT … FROM youtube_videos_7
WHERE l2 = 2780
  AND MATCH(subs_l2) AGAINST ('類い 類ん 類た …' IN BOOLEAN MODE)
LIMIT 500
```

MySQL InnoDB uses an ngram fulltext parser (`ngram_token_size=2`) for Japanese. This tokenizes the entire `subs_l2` column (CSV text including timestamps, headers, and line content) into character bigrams. Space-separated terms in `BOOLEAN MODE` are implicitly OR-ed.

**Key caveat:** The FULLTEXT index searches the ENTIRE raw CSV string — not just the subtitle text. A term like `tagui` (romanization of たぐい) gets ngram-tokenized into `ta`, `ag`, `gu`, `ui`. These bigrams can accidentally match against unrelated English text (e.g., "s**ta**rtime", "**gu**est") or CSV structure, producing false positives. This is why ~48% of results (81 of 170 in typical queries) have zero actual matches in their subtitle lines.

The fallback when FULLTEXT is unavailable (languages without ngram indexes, wildcard terms, or terms shorter than minimum length) is `LIKE '%term%'`, which is slower but precise.

### Stage 2: `reduce_video_subs_to_context()`

```python
def reduce_video_subs_to_context(videos, terms, context):
    term_patterns = '|'.join(terms)  # regex: .*(term1|term2|...).*
    term_patterns = re.compile(r'.*(' + term_patterns + r').*', re.IGNORECASE | re.DOTALL)

    for video in videos:
        reader = list(csv.reader(StringIO(video['subs_l2'])))
        line_index = reader[0].index('line')  # dynamic column detection

        matched_indices = []
        for index, row in enumerate(reader):
            if len(row) > line_index and term_patterns.search(row[line_index]):
                matched_indices.append(index)

        # Keep ±context lines around each match
        matched_indices_with_context = …
        matched_rows = [reader[i] for i in matched_indices_with_context]

        # Reassemble reduced CSV
        video['subs_l2'] = csv_writer_output(header + matched_rows)
```

**Key behaviors:**

- **Parsing**: Uses Python's `csv.reader` which correctly handles quoted fields with embedded newlines (unlike `split('\n')`).
- **Column detection**: Dynamically finds the `line` column from the CSV header — handles both `starttime,line` and `starttime,duration,line` formats.
- **Matching**: Regex against ONLY the `line` column (not timestamps or other fields). Uses the exact terms received in the query string.
- **Context**: ±`context` lines around each match are preserved. Non-matching lines are discarded to reduce payload.
- **Empty results**: Videos where FULLTEXT matched but the regex found 0 line-column matches are emitted with a header-only CSV (`"starttime,line\r\n"`). These are ~16–25 byte payloads vs the original 10–260 KB. The client-side filter discards them.
- **Line order**: Preserves the database row order. Lines are NOT sorted by `starttime`. This matters for the frontend (see caveat below).

### Caching

Results are disk-cached in `cache/subs_search/` keyed by `l2_code + sorted_terms + category + tv_show + limit + sort + context`. Cache is checked before SQL and written after context reduction. Cache invalidation is manual — delete the cache files to force a fresh query.

### FULLTEXT vs LIKE Fallback

| Condition | Strategy |
|---|---|
| No wildcards + language has ngram index + all terms ≥ min length | `MATCH … AGAINST … IN BOOLEAN MODE` (fast, fuzzy) |
| Wildcards (`*`, `_`, `?`) present | `LIKE '%term%'` (slow, exact) |
| Language without ngram FULLTEXT index | `LIKE '%term%'` |
| Term shorter than minimum length (2 for CJK, 3 for others) | `LIKE '%term%'` |

### FULLTEXT False Positive Mechanism

The ngram parser (token_size=2) splits both search terms and indexed text into character bigrams. A search term like `tagui` produces bigrams `ta`, `ag`, `gu`, `ui`. These same bigrams appear in unrelated English text within the CSV:

- `ta` → in "s**ta**rtime" (CSV header), "Lo**re**tt**a**" (names), "S**ta**rting" (English translation text)
- `gu` → in "**gu**est", "lan**gu**age"
- `ui` → in "introd**ui**ce", "b**ui**ld"

MySQL BOOLEAN MODE considers these scattered bigram matches sufficient to return the row, even though the actual search term never appears in the subtitle text. This is an inherent limitation of ngram FULLTEXT on mixed-language content — the index doesn't know which bigrams belong to which language.

## Frontend: `SubsSearchResults`

### Component Hierarchy

```
SubsSearchResults
├── Nav bar (forms filter, content-filter pills, advanced search)
├── YouTubePlayer (embedded iframe, autoplay, startTime=matched line)
├── Playback controls (prev/next video, prev/next line, play/pause)
├── SubtitleDisplay (singleline mode, sorted initialLines, highlightTerms)
└── Result list modal (filter by text, sort by views/likes/date/length/context)
```

### Forms filter (SPEC-109)

The nav bar's forms group is **All forms · lemma · "…"**. Selecting the lemma
searches only the head form; **…** opens a multi-select dialog (All forms,
Lemma, Kana for Japanese, Conjugations) that decides which forms are sent as
the comma-separated `terms`. An empty selection means All forms, and the
selection is applied only on **Apply** (closing without Apply discards the
draft). Switching to a subset of the last fetched term set filters the cached
results locally instead of re-querying. See SPEC-109 for the full semantics.

### Data Flow

1. **Fetch**: `GET /subs-search?terms=…&l2=ja&limit=500&context=3`
2. **Parse**: `parseSubsL2()` (PapaParse) converts CSV → `SubtitleLine[]`. Handles embedded newlines in quoted fields.
3. **Entities**: decoded server-side since SPEC-091 (`_reduce_subs_to_context` decodes the `line` field after CSV parsing); `parseSubtitleCSV()` still applies an idempotent client-side decode as a safety net for raw-CSV consumers.
4. **Match**: `findMatchLine(lines, term)` returns index of first line containing any search form.
5. **Filter**: Client-side removes videos where zero lines match (the ~81 header-only results from the server).
6. **Sort**: Lines sorted by `starttime` ascending — **required** by `SubtitleDisplay`'s sequential active-index logic.
7. **Display**: Sorted lines passed as `initialLines` to `SubtitleDisplay` in singleline mode.

### Result row rendering (SPEC-114)

On web and mobile, the Video Examples list uses a shared 12-unit horizontal
gutter around the forms and content filters, the search/sort toolbar, and the
result rows. Loading, empty and error text stay inside that same gutter. The
playback modal keeps its own layout.

The page list's row (`apps/web/src/components/video/subs-search-row.tsx`, mobile
`apps/mobile/components/video/SubsSearchRow.tsx`) renders the matched L2 line through
**`TokenizedText` in display-only mode**, not as a plain string:

| Concern | Web | Mobile |
|---|---|---|
| Display-only | `<span className="pointer-events-none">` wrapper | `<View pointerEvents="none">` wrapper |
| Dictionary popup | `disablePopup` | `disablePopup` |
| Saved-word highlight | `highlightSaved={false}` | `highlightSaved={false}` |
| Interlinear definitions | `showDefinition={false}` | `showDefinition={false}` |
| Search-term highlight | `highlightForms={highlightTerms}` | `highlightTerms={highlightTerms}` |
| Note badges | `notes={video.notes}` | `notes={video.notes}` |
| Text size | block-level zoom (SPEC-051) | block-level zoom (SPEC-051) |

Why: the row previously rendered raw text with a substring `<mark>`, so it bypassed
everything `TokenizedText` owns at the render layer — Chinese script preference
(ADR-0019 converts per token in `TokenSpan`, and in flat mode per ruby segment) and
phonetics (`tokenSpan.phonetics`). Chinese learners with `display.traditional = true`
saw Simplified rows under a Traditional headword. Delegating to `TokenizedText`
fixes script and adds readings; the three overrides keep the row a *preview*: tokens
never take a click (the tap falls through to the row, which opens playback), saved
words are not highlighted (which also suppresses quick glosses), and no interlinear
gloss stack appears.

`pointer-events-none` is also why `[n]` note badges are inert in a row (they still
render); the playback modal's `SubtitleDisplay` keeps them tappable. Text size is
deliberately **not** exempted — the row follows SPEC-051's block-level rule and grows
with the user's zoom. Rows now tokenize lazily via `TokenizedText`'s
`IntersectionObserver` + the shared lemmatize/lookup queues, so off-screen rows never
tokenize. The same row component backs the DeepSeek explanation's "Examples from
Videos" chips, so those pick up the same behaviour.

While tokenization is in flight (or if lemmatization fails) `TokenizedText` shows its
plain-text fallback, which is the **source** script — the converted glyphs appear when
the tokens land, exactly like every other tokenized surface (ADR-0019).

### YouTube Player Integration

Web and mobile key the mini-player by result index and YouTube ID. Each switch mounts a fresh player with the matched timestamp and applies the cue on readiness. The mobile iframe library omits the timestamp when switching IDs in place. Late time reports from another result are ignored.

### Failed-Embed Auto-Skip

When the current video's embed fails with a fatal YouTube error (codes 2, 5,
100, 101, 150 — invalid ID, HTML5 failure, removed/private, or
embed-disabled), `SubsSearchResults` removes that video from the result list
and advances to the next one. Each `youtube_id` is skipped at most once per
search, so a run of broken videos advances through the pool once and then
shows the empty state instead of looping. Free users get their first 5 hits
applied to the *playable* list: a skipped video is replaced by the next pool
entry, so broken embeds never consume a free quota slot. Non-fatal/generic
errors keep the manual error UI so transient failures don't silently remove
a video.

### SubtitleDisplay (Singleline Mode)

In singleline mode, `SubtitleDisplay` shows only the current subtitle line based on `currentTime` from the YouTube player:

```tsx
// activeIndex is computed by iterating syncedLines sequentially:
for (let i = 0; i < syncedLines.length; i++) {
  if (syncedLines[i].starttime <= currentTime) idx = i;
  else break;  // ← breaks on first line > currentTime
}
```

**Critical requirement:** Lines MUST be sorted by `starttime` ascending. The `SubsSearchResults` component sorts `subtitleInitialLines` before passing them in. Without sorting, the loop breaks at the first out-of-order line and never finds the correct active line.

## Key Files

| File | Role |
|---|---|
| `zerotohero-python-server/app_subs_search.py` | Backend: SQL query + context reduction + caching |
| `apps/web/src/components/video/subs-search-results.tsx` | Frontend: fetch, parse, filter, sort, player + subtitle display |
| `apps/web/src/components/video/subs-search-row.tsx` | List row: thumbnail + display-only tokenized L2 line + translation (SPEC-114) |
| `apps/mobile/components/video/SubsSearchRow.tsx` | Mobile row: same layout, display-only tokenized L2 line (SPEC-114) |
| `apps/mobile/components/video/SubsSearchResults.tsx` | Mobile port: same fetch/parse/skip logic with `react-native-youtube-iframe` |
| `apps/web/src/components/video/subtitle-display.tsx` | Singleline subtitle rendering with active-index tracking |
| `apps/web/src/components/video/youtube-player.tsx` | YouTube IFrame API wrapper with `startTime` support |
| `packages/utils/src/subs-csv.ts` | `parseSubtitleCSV()` — PapaParse-based CSV parser |
| `apps/web/src/app/[l1]/[l2]/dictionary/entry/…/page.tsx` | Dictionary entry page embedding `SubsSearchResults` |
| `apps/web/src/components/dictionary-entry-card.tsx` | Compact entry card also embedding `SubsSearchResults` |

## Caveats & Known Issues

### 1. Unsorted Subtitle Lines

The server's `reduce_video_subs_to_context()` preserves database row order, which is NOT chronological. Lines must be sorted by `starttime` on the client before passing to `SubtitleDisplay`. The `SubsSearchResults` component handles this via `lines.sort((a, b) => a.starttime - b.starttime)`.

### 2. FULLTEXT False Positives (48% Waste)

~81 of ~170 results returned by the server have header-only `subs_l2` (zero matching lines in the `line` column). These are MySQL ngram FULLTEXT false positives — bigrams from search terms accidentally match bigrams in unrelated CSV content (English translation text, timestamps, CSV headers).

**Impact**: ~48% of the JSON response payload is wasted on videos that get filtered out client-side.

**Potential fix**: Filter videos with 0 regex matches server-side instead of emitting header-only CSVs. This would require restructuring the query (e.g., use `LIKE` instead of FULLTEXT, or add a post-filter before caching).

### 3. YouTube IFrame API Timing

Explicit match cues include fractional positions and matches in the final 30 seconds. Watch-history resume thresholds do not apply.

### 4. No Translation in Singleline Mode

`SubtitleDisplay` disables translation when `mode="singleline"`. The subtitle lines come from the subs-search response (limited context around matches), not the full subtitle track, so translation would be of limited value and is intentionally skipped.

### 5. Embedded Newlines in Subtitle Text

The `line` field in the subtitle CSV often contains embedded newlines (the subtitle text itself wraps across lines in the original data). PapaParse handles these correctly via its quoted-field parser. The old hand-rolled `split('\n')` parser tore these apart, causing garbled subtitle text and "Subtitles unavailable" errors.

### 6. Cache Invalidation

The server's disk cache for subs-search results has no automatic invalidation. If subtitle data is updated in the database — or server-side response post-processing changes, as in SPEC-091 (entity decoding) — the cache must be manually cleared:

```bash
find cache/subs_search -type f -delete
```
