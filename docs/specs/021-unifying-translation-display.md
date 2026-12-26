# SPEC-021: Unifying Translation Display

## Metadata
- **Spec ID**: SPEC-021
- **Feature**: Consistent translation loading and display across reader, video, review, and per-block actions
- **Status**: complete
- **Created**: 2026-07-27
- **ROADMAP Phase**: Cross-cutting — spans reader (Phase 3), video (Phase 4), review (Phase 1)
- **Depends on**: Phase 3 (Reader Experience — TextActionMenu ✅), Phase 4 (Video Player ✅)
- **See also**:
  - [SPEC-006: Translation](./006-translation.md) — the base translation spec (endpoints, caching, what is/isn't translated)
  - `apps/mobile/STATUS.md` — web-reader notes "Still missing: page translation" (file deleted)
  - [SPEC-009: Reader Layout](./009-reader-layout.md)

> Proposed demand-driven batching, visibility and cache improvements: [SPEC-154](154-llm-cost-optimization.md). **Owner-approved access amendment (2026-12-25):** [SPEC-006](006-translation.md#authenticated-translation-access-owner-approved-2026-12-25) now requires verified authentication for all dynamic translation requests. Guest preview retains original source lines (including the canonical first ten watch lines) but no dynamic translation; signed-in free/Pro translation maintains existing scope and alignment. Existing behavioral examples below are historical where they show anonymous translation, not permission for that flow.

---

## Overview

Translation display currently has **four distinct patterns** across the web app, each with different loading states, error handling, and rendering styles. The mobile app has only partially ported these (per-block "Translate" action only). This spec documents the current state, identifies inconsistencies, and proposes a unified approach that works for both web and mobile.

---

## Current State: Four Translation Display Patterns

### Pattern 1: Page-Level Bulk Translation — Reader Panel

**Files**: `apps/web/src/components/reader/reader-panel.tsx`, `TextActionMenu` (web)

**Trigger**: Toggle switch labeled "Translation" in the page navigation bar. Controlled by `display.translation` setting. Auto-translates all text blocks on the current page when the toggle is on AND the page changes.

**Data flow**:
```
display.translation = true
  → ReaderPanel detects page change (useEffect)
  → Calls onPageTranslate(texts[]) with all TextBlock texts on the page
  → Each page wires onPageTranslate → POST /translate_array { texts[], l1, l2 }
  → Response: { translated_texts: string[] }
  → Stored in blockTranslations[i] map (per-page, cleared on page change)
  → Passed to TextActionMenu via translation={blockTranslations[i]}
```

**API**: `POST /translate_array` (bulk, server-side). Used by all three reader pages (notes, EPUB, web-reader) with identical `onPageTranslate` implementations.

**Loading state**: Skeleton bars animated with `animate-pulse`. Number of skeleton lines = `Math.ceil(text.length / 50)`. Rendered in `TextActionMenu` when `loading={true} && !translation`.

**Rendering**: Side-by-side column layout on `xl:` screens (content flex-[3], translation flex-[2]); stacked vertically on narrow screens. Translation text is muted (`text-muted-foreground`), with per-block styling via `translationClass(tb)`:

| Block type | Translation styling |
|---|---|
| heading (h1) | `text-lg font-semibold leading-relaxed` |
| heading (h2) | `text-base font-semibold leading-relaxed` |
| heading (h3) | `text-sm font-semibold leading-relaxed` |
| blockquote | `leading-relaxed border-l-4 border-muted/40 pl-4 italic` |
| paragraph / list-item | `leading-relaxed text-sm` |

**Error state**: None. `onPageTranslate` catches errors silently (returns `[]`), so blocks simply show no translation.

**Mobile status**: ❌ Not ported. The mobile `TextActionMenu` does not accept `translation`, `loading`, or `translationClass` props. The mobile web-reader STATUS.md entry explicitly notes "Still missing: page translation."

---

### Pattern 2: Subtitle Translation — Video Player

**Files**: `apps/web/src/components/video/subtitle-display.tsx`, `subtitles-mode-band.tsx`, `apps/web/src/hooks/use-subtitle-translation.ts`

**Trigger**: Same `display.translation` setting. Automatically translates subtitle lines in chunks as the playhead moves.

**Data flow**:
```
display.translation = true
  → useSubtitleTranslation(l2Lines, l1, l2, enabled, activeIndex)
  → Translates chunks of 5 lines at a time
  → Only lines within ±LOOKAHEAD_CHUNKS (3) of the playhead are translated
  → Calls POST /translate_array { texts: chunk[], l1, l2 }
  → Uses AbortController for cancellation on video change / retry
  → resultRef.current stores sparse array (untranslated = undefined)
  → syncLines() merges translated lines with L2 lines
```

**API**: `POST /translate_array` (same endpoint as Pattern 1, but called iteratively in chunks).

**Loading state**: Video control bar shows inline progress text (e.g. "Translating 5/120"). No inline skeleton per line — untranslated lines simply show no L1 text.

**Rendering**: Plain `<p>` below each subtitle line:
```tsx
{showTranslation && line.l1Line && (
  <p className="mt-0.5 text-xs text-muted-foreground/60">{line.l1Line}</p>
)}
```
No per-line styling variation (all subtitle lines are plain text). Active line gets `text-muted-foreground` (full opacity); inactive lines get `text-muted-foreground/60`.

**Error state**: Red banner above the subtitle list with error message + "Retry" button. Translation loop stops on first error to avoid hammering the server.

**Singleline mode**: Translation is never shown (`showTranslation = isSingleline ? false : display.translation`) because singleline mode is used by subs-search where lines come from search results, not the full subtitle track.

**Mobile status**: ✅ Ported (video player + subtitle display are working).

---

### Pattern 3: Context Translation — SRS Review

**Files**: `apps/web/src/app/[l1]/[l2]/review/page.tsx`

**Trigger**: Same `display.translation` setting. Shows translation of the context sentence where the word was saved.

**Data flow**:
```
wordCtx.translation          ← pre-fetched from saved word record
contextTranslation           ← on-the-fly translated when word was saved (fallback)
```

**API**: None at review time. Translation was already fetched when the word was saved or when the review card was loaded.

**Loading state**: None. Translation is either available or not. No skeleton or spinner.

**Rendering**: Italic `<p>` below the context sentence, separated by a border:
```tsx
{showDefinition && display.translation && (wordCtx.translation || contextTranslation) && (
  <p className="text-sm mt-2 italic text-muted-foreground border-t border-border pt-2">
    {wordCtx.translation || contextTranslation}
  </p>
)}
```

**Error state**: None. Missing translation is silently absent.

**Mobile status**: ✅ Ported (review screen shows context translation).

**Same-language pairs (L1 == L2)**: When the learner's L1 equals the L2 (base
subtag, so `zh`/`zh-Hans`/`zh-Hant` are equivalent) in SRS **spell or scrabble
mode** (the modes that blank the target word), the review context-translation
slot shows a **contextual rephrasing of the target word** rather than a sentence
translation — the client sends `rephrase_term: true` to `POST /translate` and
the server rephrases the term's meaning without repeating it, so the blanked
word never appears. See
[SPEC-066 — Spell mode](../specs/066-srs-review-page.md#spell-mode).

---

### Pattern 4: Per-Block "Translate" Action — TextActionMenu

**Files**: `apps/web/src/components/text-action-menu.tsx`, `apps/mobile/components/TextActionMenu.tsx`

**Trigger**: User taps "Translate" in the ⋮ action menu on any text block.

**Data flow**:
```
User taps "Translate"
  → handleTranslate()
  → POST /translate { text, l1, l2 }  (single text, NOT /translate_array)
  → Response: { translated_text, translation, text } (fallback chain)
  → Shown in modal
```

**API**: `POST /translate` (single-text endpoint, different from `/translate_array`).

**Loading state**: `ActivityIndicator` spinner replacing the Languages icon in the action menu. Translate modal shows spinner while loading, error text on failure, translated text on success.

**Rendering**: Modal overlay with:
- Title bar: "Translation" + close button
- Body: translated text in `text-sm leading-relaxed text-foreground`
- Web uses `Popover` for the action menu; mobile uses bottom sheet + modal

**Error state**: Error message in modal (`text-destructive`). Fallback error message uses `t('error.occurred')`.

**Mobile status**: ✅ Ported (identical behavior, adapted to bottom sheet + modal).

---

## Cross-Cutting: Term Emphasis in Translations

When translating text that contains the word the learner is studying, both
endpoints accept an optional highlight term so the server **bolds that word in
its own translation** (located with the backend tokenizer, matching how the
tokenized L2 text highlights the same term):

| Endpoint | Param | Consumer |
|---|---|---|
| `POST /translate` | `form` (single string) | Review context (Pattern 3) — sends `{ text, form, l1, l2 }` |
| `POST /translate_array` | `forms` (array, parallel to `texts`) | Subtitle / subs-search translation (Pattern 2) — per-line first matching search form |

The backend wraps the term in `**…**` markers and preserves them in the
returned translation. Clients render the markers per surface:

- **Subs-search result list & subtitles (Pattern 2)**: the translation is
  rendered with ReactMarkdown and a `strong → <mark>` override, so the matched
  term shows as the same highlight (`bg-highlight text-highlight-foreground`,
  SPEC-046 §1.4) used on the tokenized L2 text.
- **Review context (Pattern 3)**: the `form` is sent so the server keeps the
  translation focused on the word under review.

This behavior is **not covered in SPEC-006** — it was added after that spec.
New translation surfaces built on top of tokenized text (e.g. a corpus Examples
translation) should reuse the `form`/`forms` param + `**…**` → `<mark>`
rendering instead of inventing a separate emphasis path.

---

## Inconsistency Analysis

| Aspect | Reader (Pattern 1) | Video (Pattern 2) | Review (Pattern 3) | Action (Pattern 4) |
|---|---|---|---|---|
| **Translation source** | Bulk `/translate_array` | Chunked `/translate_array` | Pre-fetched | Single `/translate` |
| **Loading UI** | Skeleton bars (pulse) | Progress text in control bar | None | Spinner in modal |
| **Error UI** | Silent (no translation shown) | Red banner + retry button | Silent | Error text in modal |
| **Text styling** | Per-block (heading/blockquote/paragraph) | Uniform `text-xs` | `text-sm italic` | `text-sm leading-relaxed` |
| **Layout** | Side-by-side column | Below original text | Below context, with border separator | Modal overlay |
| **Toggle** | `display.translation` setting | `display.translation` setting | `display.translation` setting | Manual per-block tap |
| **Mobile ready** | ❌ | ✅ | ✅ | ✅ |

The biggest gap is **Pattern 1 (page-level translation)** on mobile. The other three patterns are already implemented on mobile and are functionally consistent with web.

---

## Proposed Unified Approach

### Guiding Principles

1. **Same setting, same behavior**: `display.translation` toggles translation visibility everywhere. When off, no translation is fetched or shown. When on, translation loads automatically where applicable (reader pages, video subtitles, review).

2. **Consistent loading UI**: Always show skeleton placeholders (not spinners, not progress text) while translation is loading. Skeleton bars adapt to the context — proportional to text length for paragraphs, single-line for subtitles, absent for pre-fetched content.

3. **Consistent error UI**: Always show an inline error banner (not a modal, not silent). Banner includes the error message and a retry button. Modeled after the video subtitle error banner (Pattern 2).

4. **Consistent text styling**: Translation text uses `text-muted-foreground` at a size one step smaller than the original. Italic for inline translations (subtitle, review). Normal weight for side-by-side translations (reader). Per-block heading sizing preserved where applicable.

5. **Shared `TextActionMenu` props**: Both web and mobile `TextActionMenu` support `translation`, `translationClass`, and `loading` props. Mobile adds these as deferred optional props (no regression on existing behavior).

6. **Term emphasis**: when the text being translated contains the word being
   studied, pass it via `form`/`forms` so the server bolds it, and render the
   returned `**…**` markers as a `<mark>` highlight — consistent with the
   highlight on the original tokenized text (SPEC-046 §1.4).

### Implementation Plan

#### Phase A: Mobile TextActionMenu — Add Page Translation Props (M)

Add `translation`, `translationClass`, and `loading` props to `apps/mobile/components/TextActionMenu.tsx`:

- `translation?: string` — pre-fetched translation text to display
- `translationClass?: string` — NativeWind classes for translation styling (maps to web's Tailwind classes)
- `loading?: boolean` — show skeleton placeholders while translating

**Translation rendering** (when `translation` is provided):
```tsx
{translation ? (
  <View className={`mt-1 ${translationClass || ''}`}>
    <Text className="text-sm text-muted-foreground">{translation}</Text>
  </View>
) : null}
```

**Skeleton loading** (when `loading && !translation`):
```tsx
{loading && !translation ? (
  <View className="mt-1 gap-y-1">
    {Array.from({ length: Math.max(1, Math.ceil(text.length / 50)) }).map((_, i) => (
      <View key={i} className="h-3 bg-muted rounded animate-pulse"
        style={{ width: `${['90%', '75%', '60%'][i % 3]}` }} />
    ))}
  </View>
) : null}
```

On mobile, translation renders stacked below the original text (not side-by-side — space constrained). On `xl:` screens (iPad), side-by-side could be added later per SPEC-020.

**Note on `animate-pulse`**: NativeWind supports `animate-pulse` if the Tailwind animation config is present. Verify in `tailwind.config.js`. If not available, use React Native `Animated` with opacity interpolation.

#### Phase B: Mobile Web Reader — Enable Page Translation (M)

Wire `onPageTranslate` into `apps/mobile/app/(tabs)/(reading)/web-reader.tsx`:
- Add translate toggle (switch or segmented control) in the page nav bar
- Hook into `display.translation` setting via `useSettingsContext`
- Implement `onPageTranslate` callback (same `POST /translate_array` pattern as web)
- Pass `translation`, `loading` props to `TextActionMenu` wrapping each block

Same for notes reader (`index.tsx`) and EPUB reader (`epub.tsx`) — all three use `ReaderPanel` on web; on mobile each has separate implementation.

#### Phase C: iOS Native Translation Option (S)

For iOS 18+, `TranslationSession` provides on-device translation. Explore as an option for offline/pro users. This would bypass the Python server entirely for supported language pairs. Out of scope for this spec — document in a follow-up if pursued.

#### Phase D: Unify Skeleton Components (S)

Extract the skeleton bar rendering into a shared `TranslationSkeleton` component:
```
packages/shared/ → not applicable (platform-agnostic, no RN/Web)
apps/web/src/components/translation-skeleton.tsx
apps/mobile/components/TranslationSkeleton.tsx
```
Both accept `lineCount: number` and render appropriate animated placeholders.

#### Phase E: Unify Error Banner (S)

Extract the video subtitle error banner into a shared `TranslationErrorBanner` component used by all translation patterns. Props: `message: string`, `onRetry: () => void`.

### Mobile Component Mapping

| Web | Mobile | Status |
|---|---|---|
| `TextActionMenu` (with `translation`/`loading`/`translationClass`) | `TextActionMenu` (add props) | Phase A |
| `ReaderPanel.onPageTranslate` | Inline in each reader screen | Phase B |
| Skeleton bars in `TextActionMenu` | `TranslationSkeleton` or inline | Phase D |
| Video error banner | `TranslationErrorBanner` | Phase E |

### Translation Class Mapping (Web Tailwind → Mobile NativeWind)

The web `translationClass(tb)` function returns Tailwind classes. These map directly to NativeWind since both use the same design tokens:

| Web Tailwind | NativeWind equivalent | Works? |
|---|---|---|
| `text-lg font-semibold leading-relaxed` | Same | ✅ |
| `text-sm leading-relaxed` | Same | ✅ |
| `border-l-4 border-muted/40 pl-4 italic` | Same (`italic` supported in RN `Text`) | ✅ |

---

## Open Questions

1. **Should page translation be on by default?** Currently `display.translation` defaults to off. For new users, showing translations immediately could improve comprehension but might reduce learning effectiveness. Keep current default (off) for now.

2. **Should mobile show translation side-by-side on iPad?** Per SPEC-020, iPad in landscape has enough width for a two-column layout. Defer to Phase 8 follow-up.

3. **Cache translated pages?** The web app clears `blockTranslations` on every page change and re-fetches. For mobile offline use, caching translations locally (similar to dictionary downloads) could save bandwidth. Out of scope for this spec.

4. **`/translate` vs `/translate_array` endpoint consolidation?** Pattern 4 uses the single-text `/translate` endpoint while Patterns 1 & 2 use the bulk `/translate_array`. These could be unified (single-text is just bulk with one element), but that's a backend change. Keep separate for now.

## Proposed watch access change and offline baseline

[ADR-0067](../adr/0067-watch-transcript-access.md) proposes separating watch translation from generic text translation. Pattern 2 currently receives the full source before the free display cap. Keep Pattern 1 and independent translation clients working.

On 2026-12-23, fresh React hook mounts in jsdom used 60 numbered synthetic lines, translation enabled, no Strict Mode, and immediate successful mocked fetches. The comparison supplied only the first ten lines to the same unmodified hooks. Counts show fetch starts / submitted lines / lines beyond ten. Each row starts cold.

| Hook | Source and active line | Starts / submitted / hidden |
|---|---|---|
| Web and mobile, each | Full, line 1 | 5 / 25 / 10 |
| Web and mobile, each | Full, line 30 | 8 / 40 / 40 |
| Web and mobile, each | Ten-line input, line 1 or 10 | 3 / 15 / 0 |
| Extension | Full, line 1 | 4 / 20 / 10 |
| Extension | Full, line 30 | 7 / 35 / 35 |
| Extension | Ten-line input, line 1 or 10 | 2 / 10 / 0 |

Web and mobile started the priority batch twice. The mock counted starts even if subsequently aborted. These are hook experiments, not production billable calls or post-fix measurements. Repeat after implementation with delayed responses, out-of-bounds playheads and actual route handlers. A seek beyond the preview must never construct an out-of-range priority batch.

### Context-aware paragraph-cache client amendment (2026-12-25; local implementation in progress)

[SPEC-154 §3b](154-llm-cost-optimization.md#3b-initial-implementation-contract-and-browser-acceptance-owner-approved-2026-12-25-work-in-progress) introduces the optional authenticated `paragraph_context` batch envelope. A reader with stable semantic source order may pass a deterministic canonical source window and IDs/revision anchored to actual resource paragraphs rather than viewport page indices/current misses; `target_ids` align with the existing texts/forms. Keep older clients and unavailable-stable-context paths on the existing exact-batch contract. The backend translates only compatible cache misses with all required source context, validates and reassembles the original requested order; the UI's line/paragraph alignment, translation toggle, speech and source position do not change. Canonical watch scope is server-authorized, never widened by a caller-supplied context. Browser regression with a local authenticated synthetic reader confirms overlapping [1,2,3] then [3,4,5] reuses 3 and output asks only for 4/5, all-hit replay skips upstream, quality and layout retained, logout prevents work; no production claim from an isolated test.

### Authentication-only translation display amendment (2026-12-25; implementation pending)

Gate all translation scheduling and manual actions in web, mobile and extension on verified session readiness, including watch/subtitle search, notes/EPUB/PDF/image/web readers, corpus/dictionary context, review and dynamic metadata. Preserve original source content and static/authored text. A signed-out explicit Translate action offers sign-in; an ineligible automatic translation quietly does not request or show generated/cached text. Do not echo original source as a successful translation, repeatedly retry a 401 or bypass through a server-side proxy. Suppress/scope local cache by current authenticated session and discard stale in-flight results on logout/switch while preserving the original player/reader. A verified signed-in free track still uses the canonical ten-row prefix and signed-in Pro full track retains existing subscription checks. All generic and canonical watch translation backend request paths require auth before cache/provider/track work per SPEC-006. Release compatible authenticated clients before or with enforcement; old unauthenticated requests receive 401. Retest guest (zero translation starts), signed-in free/Pro, delayed auth, logout/race, failure and extension cues. Existing offline metrics below measured the earlier guest/free design; do not interpret them as a post-amendment anonymous allowance.

### Staged production compatibility amendment (owner-approved)

Final authenticated-only display contract remains for updated clients/local development. [SPEC-154 §8](154-llm-cost-optimization.md#8-owner-authorized-staged-production-rollout-2026-12-25) allows only explicit production `LP_TRANSLATION_LEGACY_GRACE_ENABLED=1` to preserve the prior missing-Authorization-header legacy generic path or bounded canonical Watch preview (ten original rows, count ≤5). Present invalid credentials/full Watch/new owner paragraph path never downgrade; no client-version or UA bypass. Updated clients still require verified auth, show sign-in for explicit actions, cancel/clear stale guest work and keep original lines. Distribute compatible Apple, Android and extension versions and review actual legacy usage before the separately owner-approved manual cutoff (no automatic expiry); this temporary grace is not fully hardened. Preserve reader/player/alignment; provider/cache master and flags remain independent reviewed rollout gates.

### Additive migration contract

Current watch clients use private Flask POST routes under `/watch`. Request `transcript` with the video, language and preview or full scope. Use the returned revision for `translate` (up to five lines) and progressive `clean` (up to forty). Flask checks each full request against the verified session and subscription. A preview is the first ten parsed canonical rows. Cap before cleanup, translation and client look-ahead. Pro promotion starts a separate full load and never restarts the player. Do not fall back to legacy routes on error. Install Flask first, then release clients. Keep older routes and independent text translation unchanged. Platform-supplied browser extension cues are bounded locally before dispatch because Flask has no authoritative track for them.

### Offline migration results

Repeated the synthetic 60-line experiment above. The new watch API receives offsets and counts. Line counts below refer to rows selected for translation. On web and mobile the first batch starts once. With a ten-line input each sends offsets 0 and 5, count 5 each. A subsequent seek to line 30 adds zero calls. The extension uses the same ten-line input bound on locally obtained cues.

| Cold start at line 1 | Before, starts / lines / hidden | After, starts / lines / hidden |
|---|---|---|
| Guest or free, web and mobile each | 5 / 25 / 10 | 2 / 10 / 0 |
| Guest or free, extension | 4 / 20 / 10 | 2 / 10 / 0 |
| Pro, web and mobile each | 5 / 25 / 0 | 4 / 20 / 0 |
| Pro, extension | 4 / 20 / 0 | 4 / 20 / 0 |

Mounted both watch entry components with stubbed platform services, player and display. A pending preview, Pro resolution, late preview completion and sign-out produced one metadata fetch and three transcript calls (preview, full, preview). Both retained one player mount and the simulated 37-second position. The extension transcript component issued two preview batches, seven paid batches around line 30 and two after sign-out at the start. Flask tests use mock storage, entitlement and providers. These measurements exclude real network delays, device rendering, provider cost and traffic from legacy clients.
