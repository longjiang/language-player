# SPEC-153 — Navigable saved-word contexts and unified context cards

## Metadata

- **Spec ID**: SPEC-153
- **Status**: implementation complete; owner-approved staged production rollout and real-device verification in progress
- **Created**: 2026-12-25
- **ROADMAP Phase**: Phase 4 (Dictionary), cross-platform reader and extension parity
- **Scope**: Web, iOS/Android, Chrome extension, shared contracts, Flask saved-word row API
- **Related**: [ARCH-014](../arch/014-saved-words-data-flow.md), [ADR-0006](../adr/0006-consolidated-lexical-data-types.md), [SPEC-034](034-saved-words-supabase-migration.md), [SPEC-066](066-srs-review-page.md), [SPEC-032](032-epub-reader-re-engineering.md), [SPEC-065](065-epub-progress-sync.md), [SPEC-087](087-paginated-reader.md), [SPEC-089](089-pdf-and-image-reader.md), [SPEC-090](090-image-reader.md), [SPEC-113](113-user-file-store.md), [SPEC-130](130-ebook-and-image-cloud-sync.md), [SPEC-135](135-chrome-extension-web-parity.md), [SPEC-049](049-mobile-feature-parity.md), [ADR-0003](../adr/0003-no-shared-ui.md).

## 1. Goal and boundaries

Every saved occurrence has its original context sentence and, when available, a durable reference to the actual resource. On Review, Saved Words, a word card or any other saved-context display, identify and open larger navigable resources at the relevant sentence (or media cue). Self-contained text snippets (dictionary, grammar, textbook, corpus, AI-generated and unknown sources) retain their internal provenance but display no source attribution or navigation row. If an authorized cloud resource is not on this device, download it through the existing bookshelf/file store and then navigate. The saved sentence remains independently readable and usable offline if the resource is unavailable. This replaces the title-only attribution experience; it does not replace the dictionary entry, context snapshot, existing YouTube playback, review grading, or bookshelf progress.

Resource identity and location are distinct. A sentence is usually a useful locator *within* a known resource but is not proof of which resource it came from. When identical sentences recur in the same book, opening the first matching occurrence is acceptable if a verified precise location is unavailable. Never open a different book merely because the sentence matches. Do not infer a Netflix/Prime URL from a title, bypass content access restrictions, or promise an exact location when only a resource-level link is available.

## 2. Shared context contract

Extend the existing saved context object in packages/shared/src/types.ts and packages/shared/src/saved-word-context.ts with an optional, versioned source. The following is a proposed TypeScript contract (names may be refined consistently during implementation):

```ts
type CaptureSurface = 'web' | 'mobile' | 'extension';
type SavedSourceV1 = {
  version: 1;
  title: string;                 // human-readable title snapshot
  capturedVia: CaptureSurface;
  resource:
    | { kind: 'note'; noteId: string }
    | { kind: 'epub' | 'pdf' | 'image'; sha256: string; fileName?: string }
    | { kind: 'epub' | 'pdf' | 'image'; localId: string; deviceScope: string; fileName?: string }
    | { kind: 'youtube'; videoId: string }
    | { kind: 'web'; url: string }
    | { kind: 'external-video'; provider: 'netflix' | 'prime-video' | 'disney-plus' | 'hulu' | 'max' | 'other';
        url: string; mediaId?: string; seasonNumber?: number; episodeNumber?: number }
    | { kind: 'other'; category: 'dictionary' | 'grammar' | 'textbook' |
        'corpus' | 'generated' | 'unknown'; url?: string };
  location?:
    | { kind: 'note'; blockId?: string; offset?: number }
    | { kind: 'epub'; portable: PortableEpubLocation }
    | { kind: 'page'; page: number; region?: NormalizedRect }
    | { kind: 'image'; region?: NormalizedRect }
    | { kind: 'web'; fragment?: string }
    | { kind: 'cue'; startMs: number; endMs?: number };
};
type SavedWordContext = ExistingSavedWordContext & { source?: SavedSourceV1 };
```

The original context text remains the quote anchor; no need to duplicate it. For AI-generated explanation/chat context, save only the selected source sentence, existing timestamp and bounded category/capture provenance. Never copy the entire AI response, prompt, conversation history or transcript into the saved context or definition snapshot; no generated-resource locator or conversation URL is needed. Existing form, timestamp, title, reader kind, video ID, start time, definition snapshot and occurrence/SRS data retain their existing semantics. Persist the source alongside the context as JSON; do not put it in the definition snapshot. Resource and locator combinations must be validated server-side and by shared runtime guards. Unknown future versions remain readable as snapshot-only and must survive round-trips without loss.

### Resource identity and capture

| Resource | Durable reference | Capture/locator |
| --- | --- | --- |
| User note | Existing server note ID; not title or list index | Block/offset if available; sentence fallback |
| EPUB | Shelf content SHA-256, not filename alone or viewport page | Existing versioned PortableEpubLocation (see SPEC-065 and packages/utils/src/epub-location.ts): spine/chapter href, block offset and text hash where available; fixed-layout page where appropriate |
| PDF | Shelf content SHA-256 | True one-based document page; text quote and optional normalized region |
| Image | Shelf content SHA-256 | Image identity, existing OCR quote and optional normalized region |
| Web reader / extension web page | Canonical, safe HTTP(S) URL | Exact context quote, optional safe fragment |
| YouTube | Existing YouTube video ID | Existing subtitle playback start time; retain cue semantics and provider playback behavior |
| Netflix / Amazon Prime Video / Disney+ / other external video | Provider + canonical allowed media URL, stable provider media ID if available | Cue start/end, title snapshot; optional verified Netflix seasonNumber and episodeNumber reserved (positive integers, independent of identity). Retrieval deferred by owner; do not fabricate numbers. |
| Dictionary / grammar / textbook / corpus / generated | Actual canonical resource identifier or safe URL when supported | Preserve original category, identifier/URL and description internally; context card is snippet-only (no source attribution or link) |

For files with a verified content hash, capture that hash even before the cloud upload (same-device local opening requires the account-scoped owner/device association; cross-device opening requires an authorized matching shelf record). For exceptional local-only files without a verified hash, capture a stable local UUID scoped to the owning device; map it to the same local resource and its verified digest if later available. Automatic persistent UUID-only cross-device enrichment is deferred; never infer identity by absolute file path. Deduplicate cloud/local manifestations of the same hash. The resolver may open local content without cloud access only in the matching device/account scope. Book title, chapter and file name are presentation metadata, distinct from stable identity. Source URLs must strip session/auth/secret/tracking parameters and account-specific tokens, preserve only necessary safe content identifiers, and reject unsupported schemes; never store cookies, signed download URLs, or private local file paths. Use canonical provider URLs already known at capture; do not manufacture unknown URLs. External provider permissions, geographic availability and authentication still apply.

### Source capture rules

Capture the resource and available position where the word is saved, not where the dictionary card later happens to render. Carry source through popup, reader context, dictionary entry, Save button, local queue, API and synced card without projecting it away. A source ID refers only to a resource the signed-in owner may access; it never grants access itself. Every save path runs the same shared validation and canonicalization. For larger resources that cannot produce a reliable ID, preserve the original context/title and mark them display-only; never fabricate a location. For other categories and unknown sources preserve available provenance internally, but do not show source attribution.

## 3. Unified context card

#### Review: source attribution only

![Review source attribution wireframes](assets/saved-word-review-source.svg)

Review already presents the original sentence in large interactive tokenized text, so **do not add another context card or duplicate the sentence**. Keep the existing review sentence (no bookmark or Context heading), translation/hints/quiz controls, and render a single subtle rounded source chip directly beneath that context. Remove the old rounded background and inset padding around the context sentence itself; retain only the overall Review panel and the source chip when the resource supports it. No source row for snippet-only contexts. For a resolved EPUB, display the bibliographic book title from authorized local/cloud shelf metadata, using the bookshelf fallback when unavailable; preserve the recorded title/filename and identity for legacy matching and navigation. Apply this on all saved-context surfaces. **Review thumbnail (owner decision):** for EPUB, PDF, image and in-app YouTube video only, use an available authorized cover/image/video thumbnail spanning the title and chapter/page/cue metadata lines. Keep the existing aspect ratio (portrait covers, natural image or video thumbnail), without distortion; a two-line attribution sits next to the thumbnail: a regular-weight foreground title (truncated to one line), then a muted locator and ISO date separated by a middle dot. The entire rounded source chip remains one source action. Resolve the cover/image thumbnail from existing local/cloud bookshelf or gallery metadata, including an authenticated cover-only request when the cloud cover is not cached locally, and the YouTube preview through the existing verified-video-ID thumbnail mechanism. Do not download the whole asset, OCR, synthesize, or fetch unrelated third-party artwork simply to decorate the card. While resolving a thumbnail-capable resource or loading its authorized artwork, reserve the cover slot with a loading skeleton rather than flashing a generic icon. A missing/failed thumbnail falls back to the existing generic icon inline with the title; in that fallback and for note, web page, external streaming video and other types, the second metadata line starts flush left rather than at a dedicated icon column. Keep the provider icon system for external video and no attribution for snippets. The webpage mockup illustrates the inline Globe, optional favicon next to it, page title, external-link action and flush-left public hostname/date line. For webpage sources use the existing Web Reader host-only favicon convention: derive only https://<validated-canonical-host>/favicon.ico (or already-authorized local metadata), lazy-load and hide on error; no full URL, page path, query, private quote, or third-party favicon service. Web/extension image requests use no-referrer. The Globe remains even when a favicon is present. Non-Review source presentation remains unchanged. Current in-app video replay remains modal, and review layout/grade behavior is unchanged.

#### Saved Words, dictionary cards and extension: compact context card

![Saved-word context card wireframes](assets/saved-word-context-card.svg)

**Owner-approved compact non-Review design (web, mobile and Chrome extension):** one compact saved-context card shared by all three surfaces. First present the bold original interactive sentence on its own full-width line (natural wrapping), flush with the left edge of the card. Below it, a separate horizontal source row contains the available EPUB/PDF cover, image or verified in-app video thumbnail (otherwise appropriate generic resource icon) on the left, one wrapped source text flow on the right, and the trailing chevron. The inline icons/provider mark/favicon precede the resource title, then an available locator/chapter/episode and ISO saved date, each separated by a middle dot. All title and metadata text uses the same regular-weight typeface, size and muted color. The source flow wraps to at most two lines; truncate the title first when space is constrained, retain full accessible title and preserve the important locator/date where feasible. Use small list-style text on all three lines (approximately 12–13px/16px leading, respecting accessibility/reading text scaling), bold the original context sentence only, and use a portrait book cover approximately 22–24×32px (matching the two metadata lines; preserve aspect ratio). Natural wrapping for longer sentences is allowed; no fixed line limit. Preserve other useful verified locators internally; for external videos other than Netflix where automatic seeking cannot be verified, include the cue time alongside the date as a time hint. Netflix displays the optional zero-padded season/episode code (S01 E04) instead of a visible timestamp in Review and compact cards; only display the parts known. A movie or record with no episode fields shows just the saved date; retain the cue internally for future playback/navigation. Episode metadata retrieval is explicitly deferred.

No separate Context caption/header, no context translation, no separately styled locator line, no nested chip or card-in-card border, and no extra source inset/padding. The sentence remains independently tappable; the title/thumbnail/chevron comprises the source action without duplicate competing keyboard focus targets. A small right-facing ChevronRight sits at the far-right edge, vertically centered across the entire compact card height including the sentence and source row, for an actionable source (RTL-aware; no chevron for snippets/unavailable links). Keep optional circular provider marks and webpage favicons when safe/available, next to the relevant title. Missing/failed thumbnails fall back to a generic icon; never download a whole resource for artwork. The extension may load a cover-only JPEG using an authenticated, owner-authorized shelf cover ID and existing file URL endpoint; do not persist the signed URL; fall back safely on expiry/failure. Snippet-only contexts show the original bold sentence alone; no source attribution, source status or link. Preserve all locator/prompt-free source metadata internally even when not shown. This is a presentation choice only; Review keeps its separately specified large context and rounded source chip, and video modal/new-tab rules remain platform-specific.

The compact component supports dark/light mode, RTL, keyboard focus, screen reader action/status announcements, and touch hit areas. Long sentences remain readable and word lookups continue working; source action never covers the sentence itself.

| State | Display/action |
| --- | --- |
| Available locally / public URL | Source row enabled, open indicator |
| Authorized, cloud-only | Same cover and open indicator as local; clicking starts existing import/cache flow automatically |
| Pending | Inline progress, cancel; avoid duplicate downloads and disable repeated opening until completed |
| Offline, deleted, inaccessible, unmatched, or ambiguous | Show known title and reason (localized); no misleading link; allow retry where transient |
| Resource known but sentence not located | Open resource with honest notice that the exact context could not be found |
| Legacy uniquely resolved | Normal source action; internally identify legacy confidence, no fabricated exact position |
| Self-contained snippet (dictionary, grammar, textbook, corpus, AI-generated, unknown/no resource kind) | No attribution row, source title, provenance label, source status, or navigation action. The generic T/Text key identifies the snippet category internally; no caption or provenance row is required in the approved compact UI. |

Long titles and wrapped source metadata cannot crowd out context or review controls on narrow devices. Support dark/light mode, RTL, keyboard focus, screen reader action/status announcements, and touch hit areas. The SVG is a design wireframe, not literal component code or a screenshot of a customer's data.

### Source and provider icon system

![Separate source icons, circular external provider icons, and actions](assets/saved-resource-icons.svg)

**Owner design decision:** Source icons identify *what the resource is*. Provider icons are a separate optional visual identity for external streaming services. Do not display a YouTube logo: YouTube content is played inside Language Player, so its source icon is a simple, filled triangular Play glyph (no surrounding circle/rectangle, no brand coloring). Keep the title and cue time visible. The generic external-video icon is Clapperboard only as a fallback for providers without a known mark. For Netflix, Prime Video or Disney+, use only the circular provider logo inline with the title, with no redundant Clapperboard and no thumbnail slot; cue/date below aligns flush left. This mark is not an additional action or a second tap target.

Use shared semantic source and provider icon key resolvers based on validated resource kind and provider, with separate localized visible labels. Platform adapters render identical generic glyphs through Lucide React (web), Lucide React Native (mobile), and matching inline SVG in the extension's existing Icons.tsx. Do not persist icon names or colors in saved records. Generic icons: 16px web/extension and 16pt native, 1.8–2px outline except the filled Play triangle, fixed-size nonshrinking leading slot, theme foreground-muted; 20px/pt for larger card layouts. Text labels are mandatory (including screen reader labels); do not rely on color or shape alone.

#### Source icons

| Resource / category | Icon key | Visible type label |
| --- | --- | --- |
| note | NotebookPen | Note |
| epub | BookOpen | EPUB |
| pdf | FileText | PDF |
| image | Image | Image |
| web | Globe | Web page |
| youtube (in-app playback) | Play (filled triangle only, no brand logo) | Video |
| external-video (all providers) | Clapperboard | External video |
| other / dictionary, grammar, textbook, corpus, generated, unknown; no recognized source kind | Type (simple T) | Text — generic context category only, no source attribution |

**Typography and wrapping (owner decision, all source displays):** Review and non-Review share one compact inline source flow, icons then title · available location · saved date, in the same regular-weight typeface, size and muted foreground color. The flow wraps naturally to at most two lines; truncate title first if space is short, maintain an accessible full title, and preserve important locator/date where feasible. The cover/thumbnail remains adjacent when available; action chevron/navigation stays separate. The context sentence is not part of the two-line cap.

**Snippet-only rule (owner decision):** collapse dictionary, grammar, textbook, corpus, AI-generated and unknown/no-source contexts into one generic Text category represented by Lucide Type (a T). The icon, where used, belongs to the context caption or type classification, not to an attribution/link row. Do not display individual source names, categories, titles, provider-like marks, source availability errors, or source navigation for these snippets, including those with an internal URL or ID. Keep the original source category, title, ID/URL, locator and occurrence identity in storage and sync, not collapsed into a lossy data type; no metadata deletion or fabricated identity. Known unreopenable EPUB/PDF/note/image/web/video sources remain distinct larger-resource types and retain their existing display-only attribution behavior; an actually unknown source is a snippet.

#### Provider icons (external streaming only)

| Validated provider | Circular logo | Provider label |
| --- | --- | --- |
| netflix | Existing Netflix N artwork on black circle | Netflix |
| prime-video | Existing Prime Video artwork on Prime blue circle | Prime Video |
| disney-plus | Existing Disney+ artwork on navy circle | Disney+ |
| hulu / max / other | No provider artwork yet; keep generic external-video source icon | Known provider name or Video |
| youtube | **None** (in-app plain Play triangle only) | No separate provider label/mark |

**Provider marks.** Reuse the already shipped web assets in apps/web/public/img/platforms: netflix.svg, prime-video-white.svg, disney-plus-white.svg. Use the colors from streaming-extension-banner.tsx (black, Prime blue, Disney navy), with fully circular 24px/pt badges (20 where compact; 28 if needed for legibility). Preserve original aspect ratio, use sufficient inset/contain fit for the wider Prime/Disney wordmarks, and never crop or distort. Pack approved provider assets locally into mobile and extension builds; no remote provider-logo requests or broad brand dependency. Public webpage favicons follow the separate host-only rule above. If a more legible compact mark is needed, review provider brand usage guidance first. Use marks only for identified origins, not affiliation. Use the recognized provider/host adapter with strict canonical host/path validation (Disney+, Hulu, Max as supported), not title guesses or spoofable substrings. A known display-only legacy provider may retain its verified label/mark without making it navigable; unknown old video title remains generic. No routing, playback or seek permission comes from an icon.

**Separate action/state:** ChevronRight for internal open (RTL-aware), ArrowUpRight/ExternalLink for external navigation, same open indicator for cloud-only (download automatically, then open), LoaderCircle while opening, Link2Off plus localized reason for unavailable (noninteractive unless a legitimate retry applies). For in-app video the leading triangular Play identifies its resource and the row opens the existing in-app player at the cue; avoid a redundant second Play icon. One accessible source-row target; source icons and provider marks are decorative/aria-hidden when adjacent labels convey meaning. Retain resource identity in pending/disabled states. Verify contrast and shape recognition in both themes, at mobile/extension size, with RTL and long titles. Add shared fixtures for every kind/provider, unknown and future fallback, no guessed provider from title, rejected spoofed URL, no YouTube logo, and icon-independent navigation.

## 4. Resolve and navigate

Implement a shared pure resolver returning a typed outcome (exact, quote match, resource-only, unavailable, ambiguous, downloading) and platform-specific adapters that own authenticated resource loading, routing and visual highlighting. Resolve by strong source ID first. If the file is absent, use existing authorized cloud shelf/file API (SPEC-113/130) and verify identity after download; do not silently upload, create a duplicate shelf item, or switch users. Download is initiated only by an explicit source click; display progress, cancellation/retry and offline/authorization errors. Recheck ownership, existence and tombstones after async work.

1. Open the resource at a verified stored locator if possible: validate anchor against the saved quote, allow normal layout differences, and prioritize exact matching anchors. Use portable EPUB locations, not unstable visual pagination. PDF true page is a hint/anchor and OCR/embedded text must confirm quote where feasible. Note positions may change after edits.
2. If locator missing/stale, search available text *within* the verified resource. Use NFC and normalized whitespace for matching, without changing the stored sentence. Prefer exact normalized sentence; first match in reading order if repeated and no better verified anchor. For editable text or OCR, search available/cached text; do not automatically send an entire book to OCR/LLM or make unbounded requests. Existing on-demand OCR limits still apply; page hint may narrow the search. If no match, open the resource or known page with an explicit resource-only state rather than claiming the sentence was found.
3. Scroll/focus to the matched block and visibly highlight the original context (and saved form when safe), preserving existing dictionary interaction. For video open verified player/URL, seek to cue only when the adapter can confirm the correct media and has access; otherwise show time hint. Netflix/Prime extension support is best effort; mobile external-link opening cannot guarantee seek. Do not circumvent DRM, sign-in or playback restrictions.
4. Return to the previous surface/card with review queue and grading unchanged; on web the original tab stays intact, on mobile the internal Back action returns to it, and on extension the original context remains available. Ordinary reader resume must not override an explicit context-opening intent. Consume the intent once after successful resolution; opening the source must not implicitly resume unrelated content.
5. Keep private quotes, signed URLs and personal resource details out of browser URLs, analytics, referrers and logs. Pass an opaque saved-instance or resource ID / bounded locator in validated navigation state, retrieve quote from the owner's saved context (or ephemeral in-memory/session intent). Mobile uses equivalent navigation parameters. External pages receive only a safe destination URL, not private quote or app token. Stop safely when account changes or intent expires.

### Opening behavior (owner-approved)

| Origin surface | Internal Language Player resource | External resource |
| --- | --- | --- |
| Web (Review, Saved Words, dictionary, etc.) | Open a **new browser tab** to the corresponding authenticated Language Player reader route at the source location, **except in-app video**, which opens the existing playback modal/dialog at the saved cue in the current tab (no new tab or YouTube site link). | Open the verified canonical public/provider URL in a **new browser tab**. |
| Mobile (iOS/Android) | Push the appropriate in-app reader route using the verified source/location/quote and existing cloud-download adapter. Back restores the originating card. **In-app video exception:** retain the existing playback modal/dialog at the saved cue; closing returns to the same card. | Open the verified URL in the device's **default external browser**, not an embedded webview or a forced provider-app deep link; system link handling may offer a provider app. |
| Chrome extension | Always open a **new browser tab** to the authorized Language Player reader/player route. The extension itself has no full reader. | Always open a **new browser tab** to the verified original site/provider URL. Apply verified media-cue positioning only if the extension adapter supports it on that tab. |

The originating review/word card stays intact; opening and returning never advances the review queue, modifies a grade, or implicitly updates reading progress before landing. Source navigation is initiated by the user's explicit click. The in-app video modal exception applies on web and mobile only, using the existing SubsSearchPlaybackModal cued/paused playback behavior. External streaming provider links are not embedded in this modal. The extension always opens a new tab, including for in-app video. For web new-tab opening that needs asynchronous download/resolution, use a user-gesture-safe destination tab or explicit accessible retry if popup blocking occurs; never unexpectedly replace the original review tab. Use safe opener/referrer isolation for third-party URLs and a one-time authenticated navigation intent for internal tabs; do not transmit private context in URLs or to external hosts. Canonical third-party web URLs remain external even if originally captured through our Web Reader or extension; preserve a safe existing public fragment/anchor if available and do not claim exact quote navigation without a supported adapter. Snippet-only contexts have no source action on any platform. Display-only legacy/ambiguous resources never fabricate a link.

### Legacy resolution (owner-approved)

For records without a reliable new source reference, use existing YouTube ID and timestamp first, preserving current link behavior. For note, EPUB, PDF, image use exact normalized title or filename matching *in the signed-in owner's actual resources*, including cloud records. Match original label first, then recognize an explicit trailing page decoration such as “A Book.epub — Page 10”; only strip a recognized localized suffix, never arbitrary title text. Page is a hint, not a stable EPUB locator. Normalize Unicode NFC, whitespace and case for titles, deduplicate local/cloud representations by stable identity; exactly one distinct resource must match. Do not use fuzzy title matching or title/sentence guesses across resources. Within the unique resource, apply the sentence matching rule above. If zero or multiple matches for a known larger resource type, show the snapshot and title without a link. If the kind is unknown but an old title-only reader record matches exactly one actual owner resource across the eligible kinds, promote the source in-memory only; otherwise treat it as a text snippet without attribution. Explicit snippet provenance is never heuristically promoted. Known legacy web/streaming records without actual URLs stay display-only; specifically do not recover old Netflix or Prime records from title. New records capture the URLs. Never overwrite an explicit source with a heuristic; no bulk rewrite required merely to display legacy links.

## 5. Persistence, occurrence identity and migrations

SPEC-034 stores occurrence contexts in JSONB. Optional source v1 can be additive without a schema migration if the row API preserves it and existing dedupe_key is text with uniqueness (saved_word_id, dedupe_key). Verify actual deployed schema and the full GET/PUT/PATCH/tombstone/sync contract before implementation. There is nevertheless a **semantic migration**: current Flask utils_saved_words.py dedupe_key uses form + context.text, merge_record uses that key, and replacement deletes rows by form and context text before insert. Web local dedupe differs (timestamp/form/text). Two occurrences of an identical word/sentence in distinct resources must not collapse under the old key/deletion path. Add a canonical shared identity contract and equivalent backend tests:

- For a reliably identified source, compute a versioned key (e.g. v2: SHA-256 of canonical typed resource identity, form, normalized sentence and verified media cue where appropriate). Stable IDs, not display titles or viewport page numbers, identify resources. Same sentence in a known book may dedupe; different known books or distinct verified video cues remain distinct.
- Legacy/source-unknown rows retain compatible old key behavior. A legacy row may associate with a richer row only if the source association is unambiguous; preserve unknown separately otherwise. An old client writing an equivalent legacy context must not delete/overwrite a rich source-bearing row or its source. Do not let the old form/text DELETE sweep touch source-bearing siblings. Merge by exact canonical occurrence identity, not broad text deletion, and preserve snapshot, dates, IDs, SRS state and explicit deletion semantics.
- Inventory all row API and local sync paths including retries and offline tombstones. Implement server acceptance of both versions before shipping new clients; test mixed versions and concurrent writes/idempotency. Prefer read-time legacy linking. Optional later persistent enrichment/key migration must be separately reviewed, account-scoped, transactional/locked, dry-run first with counts/conflicts and reversible backup/rollback. Existing duplicates already lost historically cannot be recreated. Do not modify production data or schema as part of this spec.
- No new database column/index is required for initial delivery unless inspection establishes a need; any future indexed source query or generated column warrants a separately reviewed migration. No SQL changes are prescribed as already applied. Preserve row-level ownership/RLS, explicit user unsave/delete behavior, and existing offline convergence.

## 6. Cross-platform implementation matrix

| Area | Web | Mobile | Extension / shared |
| --- | --- | --- | --- |
| EPUB | epub/page.tsx; components/reader/epub-reader-panel.tsx, portable location and shelf open handler | (tabs)/(reading)/epub.tsx, native EPUB parser and portable location; fixed-layout reader | Shared location and shelf identity contracts; cloud-only open flow |
| PDF/image | pdf-reader-panel.tsx, image-reader/page.tsx, native true page or image identity | PdfReaderPanel.tsx including fixed-layout EPUB distinction; (reading)/image-reader.tsx | Shared locator and normalized region validation; no external reader invention |
| Note/web | reader/page.tsx currentNoteId and note navigation; web-reader/page.tsx current URL | (reading)/index.tsx and web-reader.tsx | Capture safe canonical page URL in extension |
| Video | SubtitleDisplay / video dictionary popup retains video ID/title/cue | Native subtitle context producers retain same source semantics | DictionaryCard.tsx EntryRow.handleSave; page-content.js, content-entry.js, transcript-app.tsx, page-dictionary-frame.tsx, sidepanel.tsx and DictionaryModal.tsx propagate pageUrl/pageTitle/cueStartTime; capture verified Netflix/Prime URLs |
| Save/sync | use-saved-words.ts, save-button.tsx, review saveContext path, popup-context-preview.tsx | contexts/SavedWordsContext.tsx and all save bridges | SavedWordsProvider, saved-words.ts client, packages/api-client and shared types/validation/identity; Flask row API |
| Render | saved-word-source.tsx, dictionary-entry-card.tsx, dictionary/saved-word-entry-card.tsx, dictionary/saved-word-row.tsx, Review and other context displays | dictionary/SavedWordSource.tsx, DictionaryEntryCard.tsx, SavedWordEntryCard.tsx, (vocab)/review.tsx | DictionaryCard existing attribution/YouTube behavior; shared resolveSavedWordSource/buildPlaybackVideoFromContext; extension can open Language Player authorized resource route for internal content |
| Routes | Add explicit open-by-source intent to shelf/reader routes (existing noteId and image query where appropriate) | Equivalent Expo route intent + cross-device download; preserve Review return | External provider tab/cue adapter with verified content and permission; fallback open/time hint |

Audit remaining saved-word context consumers with shared tests and search for title/readerKind/video ID access, including grammar, textbook, corpus, generated and external contexts. For snippet-only types preserve metadata but suppress source display in all UI consumers. Preserve existing source playback and translation behavior; all surfaces use the same semantics, even when native UI differs.

## 7. Rollout and acceptance

1. Shared contract and fixtures, server preservation/identity migration tests, mixed old/new clients, authenticated read/write checks. Deploy server backward-compatible first; no historical DB mutation without approval.
2. Capture robust IDs across web/mobile/extension; preserve sources through offline saves/sync and review re-save. Existing client/source-free behavior remains usable.
3. Source card and per-reader navigation adapters, including explicit cloud download and back-to-card behavior. Enable in local dev and verify each surface; gate missing adapters to display-only.
4. Targeted automated tests and real-device/browser validation; update governing docs to as-built only after each implementation is verified. Release web/mobile/extension separately as needed.

Acceptance matrix:

- Save one sentence from each resource kind; reload, sync and view it from Review, Saved Words, dictionary card, popup and extension. Source labels and interaction are consistent for larger resources; snippet-only types omit provenance UI and word remains independently tappable. Preserve existing YouTube cue playback.
- Open each local and cloud-only resource from another signed-in device; confirm exact ID, locator/quote, highlight, successful download, return and unchanged review grade. Offline/401/404/expired/deleted/cancel/retry/account-switch cases remain snapshot-readable; no duplicate imports or cross-owner access. Test both reflow/fixed-layout EPUB, PDF text and scanned pages, image OCR, note edits, web edits and video cue adapters.
- Legacy exact unique filename/title resolves; cloud/local same hash counts once; duplicate titles, absent records and old Netflix/Prime titles never produce guessed links. Recognized page suffix, Unicode normalization, repeated sentences (first match when no verified locator), stale locator, resource-only fallback and no unbounded OCR.
- Same word/sentence in two distinct source IDs remains two occurrences; repeated identical sentence within same resource dedupes; video cue identity, old clients with missing source, offline retry, concurrent writes, unknown-version fields, tombstones and snapshot/SRS preserved. Ensure existing exact saved-entry snapshot and unsave behavior are unchanged.
- Snippet-only contexts from each of the six original categories render only the original interactive sentence in compact cards (no translation or source row); Review retains its existing context and review controls. Verify no provenance title/label, navigation, unavailable warning, or empty source-row gap across web/mobile/extension, while existing stored category/identity/URL survives round-trip.
- Validate safe URL canonicalization (including disallowed protocols/session query parameters), no private quote/secret in navigation URLs or analytics, authorization on cloud resolve, no unapproved external seek or DRM workaround.
- Compare iOS/Android phone, tablet, desktop, extension, light/dark, RTL, long labels and accessibility; verify the owner-approved compact full-width sentence above horizontal cover/title/date source row on all three non-Review surfaces (known EPUB chapter title shares date line; no caption, translation or separate locator line), existing large sentence and source attribution only on Review (no duplicate sentence or new context card), unboxed attribution, and natural wrapping without fixed line caps; open-source action and token lookup never interfere. Verify web non-video internal/external links open new tabs without changing the originating review card, mobile internal navigation stays in-app and external links use the default browser, in-app video opens the existing cued playback modal on web/mobile, and extension links always open a new browser tab; preserve cue playback and test popup blocking, unavailable links and returning to the original review card. Use synthetic fictional test fixtures, not private customer data.

## 8. Local implementation and release gate (2026-12-25)

The owner authorized local implementation after the design discussion. The shared v1 schema/validator, bounded future-source passthrough and canonical occurrence identity, source-aware Flask row/sync merge and transaction lock, web/mobile/extension capture, authorization/legacy lookup and compact/Review source displays are implemented locally. Optional Netflix season/episode metadata is supported by storage/display only; **retrieval is deliberately deferred**. Generated contexts store only the saved sentence and generic provenance, never the full AI answer or conversation.

- New extension lookup uses an owner-authenticated metadata-only shelf list (GET /books?metadataOnly=true), capability header X-LP-Metadata-Only: 1 and body flag; the old default list response is unchanged. Server-side SQL projection excludes OCR, file bytes, private storage paths and URLs; optional live authorized ebook/PDF coverFileId permits an existing cover-only short-lived URL through the authorized file endpoint. No signed URL is saved in the word context. Backend must roll out before the new extension/client behavior.
- Tests completed locally across shared, Flask, web, native mobile and extension; extension bundles compiled. Web local routes were smoke-checked without changing an authenticated account. Python and TypeScript canonical source identity fixtures matched. No database schema migration, API deployment, app release, extension publication or production data mutation performed.
- Release prerequisites: verify actual PostgreSQL transaction/locking and mixed-old-client behavior on a test DB and deployed schema, then deploy backend before clients; perform authenticated localhost browser source-open/return and cross-device download tests, real iPhone/iPad/Android reader navigation/UI validation, and real installed extension/provider navigation. Correctness of a provider-controlled seek is best-effort and needs real provider QA. For PDF/image-only OCR, search existing embedded/cached data; never start whole-resource OCR from a source card. UUID-only local resources remain conservatively same-device until a verified digest can be captured/enriched. Existing unscoped historical extension pending items are not silently attributed to a new account.
- The local implementation is not authorization to perform a production release or migrate historical rows. No production changes are part of the local specification work.

- 2026-12-25: owner authorized production backend/web rollout and mobile/extension releases. Deploy backend first; separate native/store builds and verify their status. The SPEC-154 draft is excluded from this release.

- 2026-12-25 release: backend `c7f7e3e` live after fast-forward; 171 focused tests passed, existing deployed schema/RLS/unique constraints and advisory lock permissions verified read-only. Live health and dictionary lookup HTTP 200; anonymous saved-word/shelf metadata HTTP 401. A disposable PostgreSQL server was unavailable, so real concurrent test-DB writes remain unverified. Production provider remains official DeepSeek. Owner approved pushing the full repository for web deployment while holding iOS build 71 and extension submission.
