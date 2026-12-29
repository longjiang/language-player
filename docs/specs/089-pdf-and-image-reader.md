# SPEC-089: PDF & Image Reader

## Metadata
- **Spec ID**: SPEC-089
- **Feature**: PDF bookshelf entries (cover, thumbnails, AI page→markdown, TOC/thumbnails buttons) and the image reader (vision OCR) — **implemented on web and iOS mobile; Android PDF runs without a TOC**
- **Status**: in-progress — mobile PDF is implemented on iOS through the local native module in [ADR-0061](../adr/0061-mobile-pdf-native-rendering-module.md) (`apps/mobile/modules/pdf-render`, PDFKit / `PdfRenderer`), not pdf.js in a WebView. `EpubMeta.format`, the import path, the embedded `PdfReaderPanel`, the thumbnails sidebar, the TOC sheet and a zoomable preview all exist (commits `97342f3c`, `ee25094a`, `6967958`). **Android Page View has run on Pixel 5a**; see [Native prototype verification](#native-prototype-verification). Its outline still needs PdfBox; Android Contents lists pages. Two earlier attempts were removed, both recorded under [Revision](#revision): pdf.js in a hidden WebView (`9914eccd`) and a third-party native renderer (`56803bd0d` → `ea19aae33`).
- **Revision note (2026-12-10)**: an earlier revision of this metadata cited commits `64745e95`, `a563180a`, `79da12e0` and `d53a6561`. Those hashes do not exist in this repository's history (they came from a rewritten branch); the trail below uses the commits that do.
- **ROADMAP Phase**: Phase 5 (Content Features) — Reading
- **See also**: [SPEC-090 — Image Reader](090-image-reader.md), [EPUB Reader Architecture](../arch/013-epub-reader-architecture.md), [SPEC-087 — Paginated Reader](087-paginated-reader.md), [SPEC-085 — EBook Reader Interface](085-ebook-reader-interface.md)

The PDF prompt uses the same right-alignment marker as the image reader
(see SPEC-090 § Cache). A right-aligned credit keeps its own line.

### PDF badge on book covers

On web and mobile, the full bookshelf and dashboard Books widget show a
small, non-interactive **PDF** badge at the top-right of PDF covers, also
when a cover image is missing. Local book format and cloud shelf MIME
identify PDFs; legacy local files and provisional imports can fall back
to the filename extension. Keep the badge when using saved dashboard
previews offline. Do not badge EPUBs or change cover controls or progress.

### PDF page count on the full bookshelf

Web and mobile display a localized, positive PDF source-page count beneath
the title/byline when known. For online-only cards, combine the count and
availability in one muted line (e.g. `40 pages · Online only`). Unavailable
counts are omitted, never estimated from reading progress. EPUBs and the
compact dashboard widget are unchanged. Downloading, retry and progress
behavior are preserved.

Capture the actual count from the existing PDF parser at import and open;
store it with local metadata, and sync it via the optional `pdfPageCount`
shelf field (SPEC-130). Older PDFs learn their count when opened; do not
download or parse books simply to display the shelf.

## Source navigation (2026-12-14)

On mobile and web, each PDF page occupies one vertically scrollable
reader page. The counter, jump and previous/next controls follow the source.
The full toolbars reveal the bottom page-thumbnails carousel; the current page is
highlighted and horizontally centered immediately, with no entrance scroll
animation. Tapping a different page opens it;
tapping the current page in Text View opens Page View.

**Reader chrome (2026-12-14).** The PDF reader on web and mobile now uses the
EPUB reader's immersive chrome (SPEC-085): the global app header and the bottom
bar start hidden, a centered muted file name stays in the top reserved strip,
and a muted page counter stays at the bottom. Chromeless controls at the top
right are **Show toolbars** and **Close**; tapping blank content toggles the
chrome. The static title bar and its border are gone. The **image reader** gets the same chrome, with **Close
returning to its shelf** (SPEC-090); both readers share one implementation per
platform. The PDF page carousel is part of that chrome: it closes while the
chrome is off and returns when Show toolbars reveals the chrome.

**Refresh / Re-recognize (2026-12-14).** The bottom bar originally had a Refresh button
(the Re-recognize action) for the current PDF page (and image, SPEC-090 §
Re-recognize). It sends `refresh: true` to `/vision`, which skips the cache
read and overwrites the cached answer, so a corrected page stays corrected
when it is reopened. The limit is 3 attempts per **device** per book page,
stored locally (localStorage / AsyncStorage); the button disables at the
limit. Refresh replaces both the local Markdown and the server result on success.

## Overview

The ebook reader (bookshelf + paginated reader) gains two content types:

1. **PDFs** sit on the bookshelf like EPUBs:
   - the **first page** is rendered at import as the shelf cover;
   - opening a PDF on web or mobile starts in **Page View** at the saved
     source page, or page 1 for a new book. **Show clean text** opens the interactive
     text for that page; OCR is not started before that action. The bottom
     page-thumbnails carousel remains available;
   - the carousel follows full toolbar visibility in both views, with no separate
     **Show pages** button; thumbnails load
     **lazily**, the **current page is highlighted and horizontally centered**
     when it opens, tapping a different page opens it, and tapping the
     **current** page in Text View opens the full-size Page View;
   - the reader's **bottom bar** has a **TOC button** (the PDF outline).
2. **Images** open into the standalone image reader: OCR via DeepSeek Vision
   (`deepseek-v4-flash-vision-exp`, `POST /vision`, cached) → markdown →
   paginated reader.

## Image reader (standalone)

The image reader is its own **route** reachable from the Reading menu, not an
action inside the epub reader:

- **Web**: `/[l1]/[l2]/image-reader` (`apps/web/src/app/[l1]/[l2]/image-reader/`)
- **Mobile**: `(tabs)/(reading)/image-reader` (`apps/mobile/app/(tabs)/(reading)/image-reader.tsx`)

Its **home is a shelf**: a masonry grid of image tiles (local and online-only
images), with the last item a dashed **drop/upload block** ("Select images" /
"Paste"). Clicking a tile opens the image in the reader; **Close** returns to
the shelf. The Image Reader now has the PDF-style thumbnail band when full toolbars are
shown, without a separate Show pages or Contents button. The reader shows the vision-OCR result as
**tokenized text** in the paginated reader; OCR is lazy per selection and
cached server-side. The first pasted/dropped/picked image is opened by
default and OCR'd immediately.

Clicking the **current** image thumbnail opens a **full-size preview dialog**;
clicking the image toggles zoom (1× ↔ 2×), pinch (mobile) / Ctrl+wheel
(trackpad pinch, web) zooms continuously, and dragging pans while zoomed.
Clicking a *different* thumbnail selects it instead.

The gallery persists across navigation/refresh and is restored on mount —
**web only**:
- **Web**: IndexedDB (`apps/web/src/lib/image-reader-store.ts`).
- **Mobile**: **not persisted** — the gallery lives in component state and is
  lost on restart (see SPEC-090 § Persistence).
Images are re-OCR'd lazily if they have no stored result (the `/vision`
results are cached server-side).

The vision model is prompted to return **clean markdown containing only the
text written in the image**, in **natural reading order**, with each logical
element (paragraph, sentence, receipt/list/menu row, caption, speech bubble)
reflowed into **one continuous line** (wrapped image rows merged) and distinct
elements separated by blank lines — so sentences never fragment and reflow on
both web and mobile. The image reader's prompt (`IMAGE_READER_OCR_PROMPT`)
**requires** a leading `# <title>` heading: the image's visible document title
when it has one, otherwise a short **LLM-generated** descriptive title in the
image's own language. The reader extracts that heading for the title bar, the
thumbnail label and the saved-word context, so a raw filename is no longer the
title of a normal image (it is only the last-resort fallback). The title line is
the single allowed addition to the transcription. The image reader transcribes
**only the L2** — the prompt is built per language (`imageReaderOcrPrompt(l2Name)`)
and blocks wholly in another language are omitted, so a multilingual image does
not fill the reader with languages the user is not learning (SPEC-090 § OCR is
limited to the L2). There is **no** client-side post-processing of the OCR body.
The PDF page→markdown path uses the same body rules minus the title heading
(`IMAGE_OCR_PROMPT`), because an invented heading per page would read as book
content; it is **not** restricted by language, since a book page belongs to the
book it is opened from.

> **Full detail moved to [SPEC-090 — Image Reader](090-image-reader.md).** This
> section is a summary; the standalone image reader (routes, entry surfaces,
> vision pipeline incl. downscaling, sidebar, preview/zoom, persistence) is
> documented there.

## Architecture

| | Web | Mobile (ADR-0061) |
|---|---|---|
| PDF rendering | `pdfjs-dist` 4.10.38 in the browser; each page rasterised on a `<canvas>` and returned as a PNG data URL (`apps/web/src/lib/pdf-book.ts`) | local Expo module `apps/mobile/modules/pdf-render`: **PDFKit** (iOS) / framework **`PdfRenderer`** (Android); `render()` writes a JPEG/PNG **file** to the cache directory and returns its URI. No pdf.js, no WebView, no `mjs` Metro change |
| Shelf meta | `EpubMeta.format: 'epub' \| 'pdf'` (IndexedDB) | **To add**: the same field on mobile's `EpubMeta` (`apps/mobile/lib/epub-store.ts`, AsyncStorage) — absent today |
| AI page→markdown | `pdfPageToMarkdown()` → `POST /vision` with the shared PDF OCR prompt (optional embedded page evidence) | same endpoint and prompt; the page image comes from `render(uri, page, { maxDimension: 1600 })`. **Not implementable on mobile without a native build** (see § Mobile implementation) |
| TOC | pdf.js outline (`dest` → page) | PDFKit `outlineRoot` on iOS; **PdfBox-Android** `PDDocumentOutline` on Android (follow-up item — the OS has no document-outline API, so until it lands the outline is empty and Contents lists pages on both platforms) |
| Reader panel | `components/reader/pdf-reader-panel.tsx` | `components/reader/PdfReaderPanel.tsx`, embedded in `app/(tabs)/(reading)/epub.tsx` — **no standalone screen and no navigation entry** (web parity) |
| Bottom bar | `PaginatedReader.onOpenToc` + `onOpenThumbnails` | the same two props (`components/reader/PaginatedReader.tsx`) |
| Reading position | `EpubMeta.pdfPage` (1-based), saved when a page opens, resumed on open | the same field on mobile's `EpubMeta` (AsyncStorage) |
| Recognizing a PDF | `format: 'pdf'`, else the `%PDF-` header | `format: 'pdf'`, else the `.pdf` name, else the `%PDF-` header |

### Mobile implementation (ADR-0061)

**Status: implemented on iOS; Android unverified.** The decision, the rejected
alternatives and the consequences are in
[ADR-0061](../adr/0061-mobile-pdf-native-rendering-module.md). What exists:

| Piece | Where |
|---|---|
| Native renderer (module `PdfRender`) | `apps/mobile/modules/pdf-render/` (`ios/PdfRenderModule.swift`, `android/.../PdfRenderModule.kt`, `src/index.ts`) |
| Seam: page → data URL → `/vision` → markdown, and the shelf cover | `apps/mobile/lib/pdf-reader.ts` |
| Shelf entry | `EpubMeta.format` in `apps/mobile/lib/epub-store.ts`; import/open in `apps/mobile/hooks/use-epub.ts` |
| Reader | `apps/mobile/components/reader/PdfReaderPanel.tsx`, rendered by `app/(tabs)/(reading)/epub.tsx` when `pdfDoc` is set |
| Preview zoom | `apps/mobile/components/reader/ZoomableImage.tsx` |
| Thumbnails button | `onOpenThumbnails` on `components/reader/PaginatedReader.tsx` |

The module `PdfRender` exposes three async functions (native page indices are
0-based; the app wrapper exposes 1-based pages to match `msg.pdf_page`):

```
open(uri) → { pageCount, outline: OutlineNode[], title: string | null }
render(uri, page, { scale?, maxDimension?, format?: 'jpeg'|'png', quality? }) → { uri, width, height }
close(uri) → void
```

- **Files, not data URLs.** Thumbnails go straight into `<Image source={{ uri }}>`;
  the OCR image is read from a file. This is the main reason the module exists:
  web's per-thumbnail PNG data URL is fine in a browser and wrong on a phone.
- **`maxDimension` replaces the downscale ladder.** A page rendered with
  `maxDimension: 1600` and JPEG quality ~90 stays under the production `/vision`
  body ceiling documented in [SPEC-090](090-image-reader.md) (a body around
  2.5 MiB or more fails behind the front end while localhost accepts it).
- **One handle per book per session**, unlike web, which re-parses the whole file
  for every thumbnail, page and preview (`pdf-book.ts` `openDoc` per call).
- **Optional at runtime**: JS resolves the module with
  `requireOptionalNativeModule('PdfRender')`. Without it (Expo Go) PDF import is
  hidden; EPUB is unaffected.
- **Encrypted PDFs are rejected** with the existing unreadable-record path
  ([ADR-0049](../adr/0049-unreadable-epub-record-recovery.md)); PDFKit and
  `PdfRenderer` cannot open locked documents. pdf.js on web could, with a
  password — a known, recorded difference.
- **Reused as-is**: `msg.pdf_page`, `msg.pdf_tap_page_hint`, `action.thumbnails`,
  `action.show_sidebar`, `title.chapters`, `msg.recognizing_text` all exist in all
  18 locales, so the port adds **no i18n keys** (the reverted standalone screen had
  invented `title.pdf_reader` / `msg.pdf_open_prompt`, which web does not use).
- **No reading-progress row** for PDFs, matching web (`totalChars` stays 0).

#### Reading position (web + mobile)

A PDF has no block location, so its resume point is the **page**: `EpubMeta.pdfPage`
(1-based). It is written when a page is *chosen* — not when its conversion
finishes — so a slow or failed `/vision` call still remembers where the reader
is, and it is read when the entry opens: the reader opens that page instead of
page 1. EPUBs are unchanged (`lastLocation`/`readChars`).

- Web: `useEpub.savePdfPage()` → `updateEpubMeta({ pdfPage })`; the panel calls
  `onPageChange` from `openPage` and takes `initialPage`.
- Mobile: the same two calls through `savePdfPage()` / the panel's
  `initialPage`, and the row is queued for the other devices (SPEC-065 outbox).
- The shelf still shows **no progress percentage** for a PDF (web behaviour):
  the page is a resume point, not a measured fraction of the book.

#### Recognizing a PDF when its name lies

`format` is the primary signal, but it is not always present: a mobile shelf
download used to store every ebook as `<sha>.epub` and drop the row's `mime`, so
a PDF uploaded from web arrived named `.epub` and took the EPUB path (JSZip:
"Can't find end of central directory"). Three fixes, all in place:

1. `ShelfItem.mime` now names a download `.pdf` (and its display name) instead
   of hardcoding `.epub`;
2. the download records `format` from the bytes, not the mime;
3. `openBook` (web and mobile) falls back to the `%PDF-` header, and repairs the
   stored record's `format` the first time it does.

#### Task items

| # | Item | Notes |
|---|---|---|
| 1 | ✅ **Spike** (2026-12-10): `modules/pdf-render` + the harness that opens a fixture PDF, renders pages, returns the outline, and logs timings | Passed on an iPad Air M4; results in § Spike results. Fixed a real `maxDimension` unit bug (`f24d00b3`) |
| 2 | ⬜ Android outline via PdfBox-Android (Gradle AAR), cached on the shelf entry | Still open: needs an Android build + device, and it is the OS's only outline source. Until it lands, Contents lists pages on Android |
| 3 | ✅ `EpubMeta.format`, PDF import (extension branch, content-hash id, first-page cover, `application/pdf` shelf upload) | `ee25094a`; handle ids keep `.pdf` (`sanitizeEpubId` appends `.epub`) |
| 4 | ✅ `PdfReaderPanel` embedded in the EPUB reader: auto-open page 1, per-page OCR with the image reader's 90 s timeout + retry, TOC sheet, thumbnails sidebar, `onOpenThumbnails` on `PaginatedReader` | `6967958`; web's silent blank page is **not** ported |
| 5 | ✅ Zoomable full-size preview | `6967958`; the image reader's missing preview (SPEC-090) can reuse it |
| 6 | 🔄 Docs + verification: this spec, `SPEC-049` row, `ARCH-013`, and the Release-validation record | SPEC-130 D5 (PDF sync web-only) is a separate follow-up |

Item 1's code landed on 2026-12-10: `apps/mobile/modules/pdf-render` (Swift +
Kotlin, the JS wrapper) and the temporary harness `app/pdf-spike.tsx` /
`lib/pdf-spike.ts`, reachable by deep link on a simulator
(`languageplayer://pdf-spike`) or headlessly at boot when Metro is started with
`EXPO_PUBLIC_PDF_SPIKE=1`. The harness and its fixture are deleted when the
reader ships.

#### Spike results (2026-12-10, iPad Air 11-inch M4, iPadOS 27.2.1, dev 50)

40-page fixture (26 KB of text) with a 4-chapter / 8-section outline, rendered
through `PdfRender` in a device Debug build:

| Step | Result |
|---|---|
| `open` (page count + outline) | **43 ms** — 40 pages, 12 outline nodes, no metadata title |
| thumbnail, `maxDimension: 320`, JPEG q70 | **4 ms** — 226×320, 15 KB |
| OCR page, `maxDimension: 1600`, JPEG q90 | **5 ms** — 1131×1600, 276 KB |
| OCR page, `maxDimension: 1600`, PNG | **82 ms** — 1131×1600, **74 KB** |
| 5 further thumbnails (amortised) | **99 ms** total (~20 ms each) |
| cached re-render of the same page/options | **1 ms** |
| outline mapping | `Chapter 1 → page 1`, 2 children, page numbers correct |

Findings that change the plan:

1. **`maxDimension` was measured in points, not pixels** — the first run
   (dev 49) produced 2262×3200 for a 1600 request because
   `UIGraphicsImageRenderer` multiplied the computed size by the device scale
   (2× here, 3× on an iPhone). Fixed in `f24d00b3` by rendering with a 1× opaque
   format, so iOS and Android now both size the bitmap in pixels. **The numbers
   above are post-fix.**
2. **PNG beats JPEG for a text page**: 74 KB vs 276 KB at the same dimensions,
   and it is lossless. The PDF page path should ask the module for
   `format: 'png'`; both encodings are far under the `/vision` body ceiling, but
   PNG leaves far more headroom and matches the image reader's text preference
   (SPEC-090 § Vision pipeline). The module keeps JPEG as its default.
3. **Rendering is not the bottleneck.** A page costs single-digit milliseconds
   and a thumbnail ~20 ms, so a 300-page sidebar ranges to a few seconds of lazy
   work while `/vision` costs seconds per page. The native module is worth having
   for memory and open time, not for page-read latency (ADR-0061).
4. **The outline is complete and correctly mapped** — the recursive walk handles
   nested `PDFOutline` nodes and resolves each destination page index.
5. **Android is still unverified.** No Android device or emulator is attached to
   this environment, so the Kotlin path has not been run; it is also the half
   that lacks an outline until task item 2. Android is the next gate.

### Image reader flow
`Open image` (Reading menu → Image Reader) → paste/drop/pick one or more
images → `POST /vision` (OCR prompt requesting block-level markdown) →
`parseMarkdown` / `parseMarkdownBlocks` → shared paginated reader
(immersive session), with a thumbnail sidebar for multi-image navigation.
The first pasted/dropped/picked image is opened by default and OCR'd
immediately.

## Caching

Actual PDF page recognition on web and mobile sends the primary rendered page image
with optional, bounded (16,000 Unicode code points), current-page embedded PDF text
from the existing text extraction path (PDF.js or native PDF renderer). The text is
untrusted reference data, not instructions or an authoritative transcript: use it only
when coherent and helpful for missing or unclear words, and ignore garbled or
conflicting portions. If extraction fails or is empty, use the original image-only
prompt. No visual blankness heuristic or second PDF engine is required. This does
not change fixed-layout EPUB embedded-text reading or standalone image recognition.

Web and mobile reuse PDF Markdown by the original file SHA-256, one-based
page and OCR prompt revision. Assisted requests use `v2-embedded`; image-only
requests retain `v1` unchanged. Lookup and recognition use the same complete prompt.
Offline existing local cached results remain readable (prefer assisted, then legacy);
online assisted requests do not reuse legacy image-only results. Saved-source quote
lookup may search both revisions without initiating OCR. A local hit skips rendering
and uploading.
The browser Cache API and mobile cache directory retain results for reuse
for one hour before the next open checks the server for corrections.
Refresh bypasses both reads. Blank results never replace a good page.
For inline artwork titles, preserve every visibly italic occurrence in
single asterisks, leaving upright dates and surrounding prose outside.

Flask scopes signed-in PDF cache entries to the verified account and hashes
the full prompt with the PDF identity. Guests, missing hashes and ordinary
images retain the prompt + rendered image server key. Cache failures on
device must never block reading. Image shelf persistence follows SPEC-090.

### Automatic nearby pages

After 1.5 seconds on a successfully opened PDF page, signed-in web and mobile
readers prepare up to three pages in each direction, nearest first, one at a
time. Stop on navigation, inactivity, or an error. Only the selected page
updates progress. A cold window can cost six additional model calls.

After a local miss, POST the hash, page and prompt without an image to
`/vision/pdf`. A hit skips rasterization and upload. Only an explicit miss
from this authenticated endpoint permits a background image upload to it.
Legacy servers, invalid hashes and uncertain cache reads disable speculative
work. Normal foreground reading retains the original `/vision` fallback.

Flask serializes fills by cache key across workers sharing the cache directory.
An exclusive attempt file prevents automatic retries even after a failed
background call. Retain the locks and attempts with the cache. An already
submitted call can finish after navigation. Manual Re-recognize remains explicit.

## Verification

**Web** (as-built):

- Import a PDF → shelf tile shows page 1; open → page 1 is read with a
  bottom page-thumbnails carousel; switching pages, the current-page outline,
  the full-page preview, and the TOC button work. The thumbnail strip is
  hidden when the full toolbars are off and opens automatically when a blank
  tap or **Show toolbars** reveals them. **Hide toolbars** hides it again.
- Open an image → OCR text appears in the paginated reader.

**Mobile** (planned — nothing below has shipped):

- **iOS**: the spike passed (dev 50, iPad Air M4) — module, page count, outline,
  thumbnail/OCR renders, cache. The reader path (import → open → page
  conversion → rail → TOC → preview) added in `ee25094a` / `6967958` needs a
  device pass; no native change was involved, so the same dev build carries it.
  Expo Go cannot load the module at all, so PDF import is hidden there.
- **Android** needs its own run: this environment has no Android emulator or
  attached device, so the Kotlin renderer has never executed, and the PdfBox
  outline path (item 2) cannot be exercised on iOS at all. Android PDFs read
  without a TOC until then.
- **Release validation**: a Release archive (3.13.0, build 34, development-signed,
  prod API baked) launched on the iPad on 2026-12-10 with the module linked and
  no `[runtime not ready]` / crash report — the 3.4.1 black-screen signature did
  not reproduce. That covers the module's presence in a Release JS bundle; the
  reader UI itself still needs its TestFlight pass before shipping.
- **Release validation is mandatory before shipping.** TestFlight 3.4.1 (b15)
  black-screened at launch for a cause that was never found, and PDF was inside
  that rollback without ever being exonerated — see
  [build-ledger](../versioning/build-ledger.md) and
  [ARCH-013](../arch/013-epub-reader-architecture.md). Ship behind a TestFlight
  run plus a Play internal track, from a single revertable commit group.
- `npx turbo typecheck` for the JS side; the web build check only if web code
  changes.

**Show clean text errors (web and mobile).** A recognized cached page remains
readable offline. If text is not cached and the device/browser is offline,
show the offline icon and localized reconnect guidance (or turn-off guidance
when mobile Offline Mode is on). Unknown failures and recognition timeouts
use localized messages with Retry for the same page. Log diagnostic details;
never expose raw network, device, or server messages in the error UI.
Page View remains available. A failed Re-recognize must not replace existing
readable text with a blank page. This also closes the previous web blank-page
gap. No manual Offline Mode control is added on web.

Verification: on iPad 10, a recognized page opened in Offline Mode. A cache
miss showed the localized Offline Mode guidance with Retry and Show Page,
without the raw English diagnostic. The original page was restored.
Brave loaded the web reader shelf; simulated browser offline and Retry cases
are covered by automated tests.

**OS file-open is unimplemented** (mobile `lib/file-open.ts` was removed for the
Release black screen above). Files are imported through the in-app pickers.

## Revision

- **PDF page carousel and image shelf (2026-12-15).** The PDF reader's
  right-side thumbnails sidebar was replaced by a bottom carousel. The
  current page is highlighted and centered when the carousel opens. The image reader's home is
  now a masonry **shelf** of image tiles with a dashed drop/upload block last;
  opening a tile shows the reader and **Close** returns to the shelf. The image
  reader has no page carousel and no Show pages button.
- **Thumbnails sidebar follows the chrome (2026-12-15).** A PDF page or open
  image no longer shows its thumbnail sidebar beside a chromeless reader. The
  sidebar is hidden while Show toolbars is off (on both web and mobile, wide
  and narrow layouts) and comes back when the chrome is shown; the bottom
  bar's Thumbnails button still toggles it. The image reader's empty state
  keeps its title-bar sidebar because it is not in immersive chrome.
- **Re-recognize (2026-12-14).** A forced fresh Vision OCR for the current PDF
  page (and image), with the new result replacing the cached one and a local
  3-attempts-per-device-per-page budget. The bottom bar button is shared with
  the image reader; the cache write also fixes the page on its next open.
- **Reader chrome matches the EPUB reader (2026-12-14).** The PDF reader no
  longer renders its own static title bar. It uses the EPUB immersive chrome on
  web and mobile: centered muted file name, muted page counter, no horizontal
  border, Show toolbars + Close at the top right, and the bottom bar hidden
  until the chrome is shown. The image reader follows the same pattern, keeping
  its documented no-Close rule. A plain page or image is no longer surrounded
  by permanently visible chrome. Governs § Source navigation; web and mobile
  share the behavior through their `PaginatedReader`s.
- **PDF reading position + honest format detection (2026-12-10).** A PDF now
  remembers its page (`EpubMeta.pdfPage`, saved on page open, resumed on open —
  web and mobile) instead of always opening page 1, and the shelf still shows no
  progress percentage (the page is a resume point, not a fraction of the book).
  A PDF is now identified by `format`, then its `.pdf` name, then its `%PDF-`
  header, because a mobile shelf download had been storing a PDF as
  `<sha>.epub` while dropping the row's `mime`; downloads are named from the
  mime and record `format` from the bytes. On web, a failed **import** now says
  "Could not open this PDF file." instead of naming EPUB (the import-issues
  dialog passes `{format}` to `msg.file_open_failed`).
- **Mobile approach: a local native module, not pdf.js in a WebView
  (2026-12-10).** [ADR-0061](../adr/0061-mobile-pdf-native-rendering-module.md)
  replaces the "pdf.js ESM + worker in a hidden `react-native-webview`" plan with
  `apps/mobile/modules/pdf-render` (PDFKit on iOS, `PdfRenderer` on Android,
  PdfBox for the Android outline). The WebView plan was implemented once
  (`9914eccd`, 2026-08-25: vendored `pdf.min.mjs` + `pdf.worker.min.mjs` as assets
  and `mjs` in Metro's `assetExts`), was **never verified on a device**, and was
  discarded with the 3.4.0 rollback. The native package that replaced it
  (`56803bd0d`, `@dariyd/react-native-pdf-page-image`) was then dropped "pending a
  CocoaPods environment fix" (`ea19aae33`) and its embedded variant reverted
  (`92af92419` → `fe344d926`). A standalone PDF screen was also reverted to match
  web's embedded model (`cf9d8e272`). The metadata's earlier commit hashes
  (`64745e95`, `a563180a`, `79da12e0`, `d53a6561`) do not exist in this history.
- **Image reader → standalone route**: the image reader moved out of the epub
  reader's bookshelf "Open image" action into its own route
  (`/[l1]/[l2]/image-reader` web, `(tabs)/(reading)/image-reader` mobile) with
  an "Image Reader" item in the Reading menu. It now supports multi-file
  drag & drop / picker, clipboard-image paste (Ctrl/Cmd+V), and a thumbnail
  rail; the epub reader no longer hosts an inline image session. The first
  pasted/dropped image is opened by default and OCR'd immediately.
- **Block breaking via the prompt (reversed earlier post-processing)**: block
  breaking is now driven by the vision OCR prompt, which requests properly
  formatted, block-level markdown (blocks separated by blank lines, each
  paragraph as flowing prose). This replaces an earlier client-side
  `normalizeVisionMarkdown` step that force-split every OCR line into its own
  block, which caused text to render pre-wrapped instead of reflowing.
- **PDF reader: thumbnails sidebar replaces the grid**: the PDF reader no
  longer opens onto a page-thumbnails grid. It auto-opens page 1 with a
  collapsible right-side thumbnails sidebar (current page outlined; tapping
  the current page opens a full-size zoomable preview modal; the bottom-bar
  Thumbnails button toggles the sidebar). The top-right reader close control
  is now a `✕` close button, and the top-left thumbnails icon was removed in
  favour of a standard sidebar toggle (see also ARCH-013).
- **Simplified vision prompt**: the vision OCR prompt was simplified — the
  model is asked to read in natural reading order and join wrapped lines into
  flowing prose (no fixed-width line breaks), rather than an explicit
  block-splitting instruction list.

### Toolbar revision (2026-12-16)

On both platforms, PDF and image text views move Refresh into More as
**Recognize text again**, retaining the existing limits. PDF **Contents**
opens the outline, falling back to a numbered page list including on Android.
This supersedes the earlier separate Refresh button and omitted empty TOC.

### Original view (2026-12-16)

The PDF opens in Page View on both platforms at the saved page (page 1 for
new PDFs). With toolbars hidden, **Show page** switches a PDF from Text View
back to Page View; the current PDF thumbnail in Text View also does this.
**Show clean text** opens the interactive reader at the same source page. Opening
or paging through the PDF in Page View does not start OCR. The standalone
image reader keeps its existing starting view and independent shelf preview.

#### Mobile Clean Text page-state recovery (2026-12-22)

Reproduced on iPad Air TestFlight build 65: Clean Text worked on Benito Juárez PDF page 34; switching to Show page, swiping to page 35 and back to 34, then selecting Show clean text produced a blank screen.

Clean Text must be tied to the PDF identity and source page, not just a
mutable recognition-page marker. Keep the last **successful, renderable**
OCR result while browsing originals; only reuse it when its page and document
match. Browsing away and back to that page must restore its parsed blocks even
when the markdown string and cached result are unchanged. Changing pages
invalidates an in-flight recognition response, and stale blocks cannot appear
under the new page number. Identical markdown on distinct pages still resets
the single-page pagination state.

Empty or unrenderable recognition is a recoverable recognition failure, not a
successful empty page. Show Retry and Show page; Retry on unrenderable cached
markdown requests fresh recognition rather than repeating the bad cache.
Keep an earlier good result when a same-page re-recognition fails. The active
PDF reader owns horizontal gestures during recognition, failure, and content:
swiping turns adjacent PDF pages (without wrapping), never navigates back to
the dashboard. The explicit Close button still closes the book normally.
Disable the native back-swipe on the reader route and its reading-group
parent only while the PDF reader is active, restoring ordinary navigation on
close or blur. Preserve EPUB and image-reader navigation behavior.

**Device verification (2026-12-22):** on iPad 10, developer-signed build
with integrated Metro JS, opened the same Benito Juárez PDF and its source
page 34 in Clean Text, switched to Show page, swiped to source page 35 and
back to 34, then selected Show clean text. The same Spanish text and
translation rendered and the source footer remained 34/52; logs reported
the same nine parsed blocks for both visits without a second recognition
request for that round trip. Swipes in restored Clean Text then advanced
to source page 35 (four blocks) and returned to 34 (nine blocks), without
returning to Dashboard. The iPad Air TestFlight build 65 was left intact.

### Original navigation (2026-12-16)

Fit the source inside the available viewport. Pinch to zoom and pan while
zoomed. On web, two-finger trackpad scrolling (ordinary wheel events) while
zoomed pans the source along both axes, clamped to its fitted image bounds;
consume the gesture even at a pan limit so the surrounding browser page cannot
scroll or navigate. Ctrl+wheel/trackpad pinch retains its existing zoom behavior.
At fit scale, ordinary wheel scrolling remains unchanged; swipe horizontally to
move one source at a time. Mobile retains its native pinch and one-finger pan.
A tap toggles toolbars except on a recognized word in the web-only Page View lookup prototype below. Show the source number, previous/next and jump
controls. PDFs show the thumbnail strip with the toolbars and retain Contents.
Omit translation and the OCR
menu. Browsing originals saves the selected source and defers new recognition
until Show clean text. Use the existing renderers (ADR-0061).

In PDF Page View on web and mobile, a horizontal drag at fit scale moves
the current page with the pointer or finger and reveals the previous or
next page. A short drag snaps back; a deliberate drag or flick settles
on one adjacent page without wrapping. A cancelled drag leaves the source
page unchanged. While zoomed, a drag pans instead of turning a page.
An accepted adjacent-page turn must finish and commit once; another touch or
flick during its settling animation cannot cancel or replay it. Ignore that
additional gesture until settling completes (on web and native); short or
cancelled drags may still snap back. Applies equally to fixed-layout EPUB
Page View.
Keep the existing platform gesture and animation tools: browser pointer and
transform APIs on web; native gesture recognition and React Native Animated
on mobile. Preload only the nearby previews ahead of the gesture and use the
existing PDF rendering path for the full-quality page. Fit both temporary
previews and full-quality images to the same viewport, preserving the page
aspect ratio. Page turns (including web arrow keys) must not flash a
thumbnail-sized page while the full-quality image loads. Do not start OCR
in Page View, and only save the new page once a turn
commits. Image Reader and Text
View keep their existing gestures.

In the web PDF Page View, Left Arrow selects the previous source page and
Right Arrow selects the next, even with toolbars hidden. At fit scale, the
arrow keys and Previous/Next buttons reuse the swipe transition: the next
page slides in from the right and the previous page from the left. Skip
the animation if reduced motion is requested, the page is zoomed, or the
adjacent preview is not ready. Turns do not wrap at either end. They do not intercept
modified keys, typing in the page field, or keyboard navigation in open
menus or dialogs. Mobile keeps its existing swipe and button controls;
PDF Text View and the standalone image reader are unchanged.


### Web Page View word lookup prototype

On web only, let readers tap a word in a PDF with embedded, horizontally laid
out text, without leaving Page View. Use PDF.js to position words over the
existing bitmap and use the existing dictionary popup with the surrounding
sentence in PDF reading order. Highlight the tapped word with a translucent
fill and no outline; the highlight
tracks zoom and pan. With a mouse, show a hand cursor over the same word hit areas used for clicks, at any zoom; preserve the existing cursor elsewhere and while dragging. Blank space still toggles toolbars and Show toolbars
stays available. Preserve pinch, drag/swipe, keyboard paging and double-click
zoom. Discard pending hits on page changes and when switching viewer modes.

In the popup's Context tab, the persisted Translation switch also controls
Page View translation. Prefer an already translated Text View sentence when
the source matches exactly and unambiguously on this page. Otherwise send the
active page's embedded reading-order text as one translation unit via the
existing reader endpoint. Start only when Context wants translation; no
prefetch, images, or OCR. Coalesce concurrent requests and keep successful
page translations in a bounded browser-session cache by source text and
language pair; the existing server cache covers identical later requests
(SPEC-006). Use the tapped word's source offset and the reader sentence map
(SPEC-082) to show the translated sentence. If sentence counts disagree or
matching is unavailable, show the translated page rather than guessing. Do not
send requests offline or for identical languages. On failure keep the lookup
usable and allow a retry by reopening the popup or toggling Translation.

Extract positions only for the active page. If a page is scanned or text
positioning is unavailable, keep the existing Page View gestures and Show
text fallback. Do not perform OCR or send a page image for a lookup. Native
iPad and Android are intentionally out of scope for the first prototype.

The persistent reader action row follows the header animation and changes Show toolbars to Hide toolbars when expanded, per the latest SPEC-085 revision. This supersedes older chrome-only positioning described above.

### Saved-word marks in PDF Page View

On the visible PDF page, mark matches for the active language's saved word
forms with a thin, rounded, semi-transparent primary-color underline at the
bottom of each matching word. Use 15% of the embedded word bounds' height for
the mark's thickness. By default, its top sits at the bottom of the word
bounds with no gap. The mark and its adjustable offset scale with page zoom.
Keep roughly 45% opacity, separate from the solid text and existing
translucent tap or selection fills. Match verified
whole embedded words (including saved inflected forms), and saved phrases
where the engine provides a verified span. Update after saving or unsaving,
and track fit, pan and zoom without affecting PDF gestures or modifying the
file. Tapping any text in a verified saved phrase opens the whole phrase,
in preference to looking up a component word. Use the exact
page occurrence for the dictionary context. A tap outside a saved phrase
keeps the regular word lookup; long-press and drag still select arbitrary text. Compute marks locally from the current page and saved forms; do not
run OCR, upload page images, or add lookup/translation requests. Scanned
pages and native builds without word geometry keep the current behavior.
Web uses its existing PDF.js word map. The iPad uses verified PDFKit span
geometry. On Android 15+ or Android 12–14 with S Extensions 13+, the reader
uses the platform PDF renderer's text selection or indexed search geometry.
Only paint verified saved-word and phrase occurrences. If the renderer
cannot locate a span reliably, omit that mark rather than guessing.
Android devices without these APIs continue to show the page without marks.
For Chinese and Japanese on mobile, match exact saved terms inside unspaced embedded text, preferring the longest saved match at each position. Keep original offsets, never match across punctuation, and use the existing verified native boxes for underlines and glosses.

Verified the marks in Brave and on the physical iPad 10 (development build 64
with the current Metro bundle), without changing the saved-word list. On
iPad, marks appeared on the original page and the next page. A PDFKit fixture
also verified wrapped phrases and rotated pages separately from the app.
On a physical Pixel 5a (Android 14, S Extensions 23, development build 65),
the marks were verified on consecutive PDF pages and stayed beneath the
same saved words while zooming and panning. The saved-word list was unchanged.

### Web Page View at higher zoom

Keep the fitted page image and its embedded-text coordinates during gestures.
After a short pause above fit zoom, replace only the visible raster with a
sharper layer at a capped resolution. Do not rerender for panning alone,
reopen the PDF for every zoom, change the word geometry, or use OCR. Cancel
stale renders when navigating or changing zoom. If a sharper render is
unavailable, keep the original visible.

### Mobile Page View at higher zoom

On iOS and Android, keep the standard page raster through the gesture. After
pinch or double-tap zoom settles, request a sharper version of the current page
from the local PDF renderer only if the zoomed display needs more pixels. Use
one extra resolution tier capped at a 3000-pixel long edge; do not rerender for
panning, thumbnails, Clean Text, or OCR. Keep the base image visible until the
sharper image loads. The sharper layer uses the base image's fitted rectangle,
so it does not move the page or change where word taps, saved underlines, and
glosses land. Ignore results for pages that are no longer open. A scanned
page remains limited by the scan's original detail.

### PDF Page View overlay spacing

Under Settings → Display → Word-level Display, show Quick Gloss on PDFs
only while Show Quick Gloss is on. The section lets each learning language
choose Phonetic guide or Definition and set the gloss offset. The PDF
underline slider sits just below that section and stays visible when Quick
Gloss is off. Values are percentages of the printed word box height;
negative values move the overlay lower and positive values move it higher. The
underline offset starts at the bottom of the box and the Quick Gloss Offset
starts at the top. Both default to 0%, with no extra displacement. Both apply only to the
original PDF page on platforms that support these overlays.

### PDF Page View quick-gloss prototype (web, iPad, and supported Android)

When Show Quick Gloss is on, draw a short saved-entry gloss above an
underlined word or the first line of an underlined phrase on the active page.
The font size is 56% of the word-box height. By default, place the gloss
baseline at the top of that box.
By default, use the exact saved entry’s reading for Chinese and Japanese: Mandarin and
Literary Chinese show pinyin, Cantonese shows Jyutping, and Japanese shows
hiragana only when the printed form contains kanji. Unavailable readings
and kana-only Japanese keep the underline without a label. Definition mode (the default for other languages)
uses definitions in the interface language, preferring the exact saved entry; leave the mark alone if no matching gloss is available. On web, limit
the prototype to ten visible-page occurrences. On mobile, limit to ten new
saved-entry definition lookups per page, not ten labels: cached results and
repeated occurrences can still display their glosses. Do not fetch anything
when the setting is off. Glosses
use bold text in the underline’s primary color at 45% opacity with no outline and follow
page zoom and pan without intercepting taps or selection. The iPad uses
existing PDFKit geometry; supported Android devices use their native PDF
text geometry. No new development build is needed where that geometry is
already available. iPhone Page View is unchanged by this prototype. Verified on iPad 10 dev 64 on two
PDF pages, including one gloss for the saved “por lo tanto” phrase. Tapping
“tanto” opened that full phrase and highlighted its occurrence in Context. Verified
on Pixel 5a development build 65: “thus” and “bottom” stayed above their
saved phrase and word while the page was zoomed.

### Page View multiword selection

Select whole words from the embedded PDF text on the current page, in PDF
reading order, without entering Text View. On web, start a primary mouse or
pen drag on a word and extend to a different word; include intervening words
and punctuation. Only a drag started on a word selects text. Preserve single
word taps, blank-area toolbar toggles, touch paging, and zoom. Show a
translucent, outline-free highlight across the selected words and reuse the
selection menu: Copy, Read aloud, and Look up. Look up opens the existing
dictionary popup for the exact phrase, using the sentence at the start of the
range and the existing Page View translation policy. Dismiss the selection on
a new page gesture, Escape, paging, or switching views. Do not run OCR or
upload images; scans use Show clean text.

The web pointer implementation is the first stage. On iPad and supported
Android, use the existing native PDF engine to resolve an embedded-text
range. Long-press a word to select it, drag to extend, then drag either
endpoint to adjust. Show Copy, Read aloud and Look up next to the selected
text, flipping above it if there is no room below. Keep the menu within the
reader’s safe area and visible toolbars, without leaving the original page. Keep ordinary one-finger swipes, two-finger zoom, and word taps.
Older builds or engines without embedded text keep their existing gestures.
Web Page View applies locale-aware word boundaries to adjacent embedded text runs before mapping the resulting words back to the page. For unspaced text such as Chinese, adjacent words must not be rejoined just because their glyph boxes touch. On web and mobile, fold embedded Kangxi radical code points to their Unicode compatibility ideographs before word lookup (for example, 骑⼠ becomes 骑士 and 意⼤利 becomes 意大利). On native single taps, use the corrected word boundary only when the original PDF range and tap geometry verify it. Keep original glyph measurements and UTF-16 offsets for tap and range coordinates; Copy still uses the original selection.
On iPad, if PDFKit returns a word whose box misses the tap, verify a nearby exact character range and segment the word around that character. Reject unverified hits so punctuation and blank space keep their existing behavior.
Neither prototype selects across pages.

Verification: Brave selected a phrase across two printed lines in either
direction and opened the exact wording in the popup. On iPad 10 dev build 62,
a multi-line selection opened its exact phrase in the dictionary; the user
confirmed the relocated menu and Look up. Pixel 5a dev build 63 installed and
single-word lookup still works; physical multiword handle adjustment is not
yet verified.

### Full-height original view (2026-12-21)

PDF Page View and Image View fill the available viewport on web and mobile.
Center the loading indicator in the preview viewport on web and mobile.
Fit the original aspect ratio inside the frame without cropping; overlays do
not reduce the frame or cause the document to jump when chrome opens. Float
the shared animated reader controls and the bottom toolbar above the preview.
Place the page/image counter in a non-interactive badge at the lower-right
of the fitted image, respecting safe areas. Show it with the floating
actions; when chrome is open, lift it clear of the bottom toolbar as
specified in SPEC-085. Preserve
text-view margins, zoom, swipe, and blank taps. See the iPad follow-up below for
the first native extension of web Page View word lookup.


### iPad Page View word lookup prototype

Extend the web prototype to the existing native iPad viewer using PDFKit
through the local PdfRender module (ADR-0061). No new PDF library, view, or
lookup service. Use the displayed bitmap's media box and rotation for tap
coordinates; account for fit, letterboxing, zoom and pan. A tap on embedded
text opens the existing mobile dictionary with the tapped word and the
surrounding PDF sentence, attributed to the source page. Resolve the sentence
from the selected word’s verified text range, not a nearby character. If the
word cannot be matched unambiguously, omit Context rather than translating
an unrelated sentence. In mobile Context, highlight only the selected occurrence
(e.g. tapping “La” after “Inglaterra.” must use the following sentence; tapping
“A” must not highlight “Carlos,” “España,” or a different “a”). Highlight the word
with the same translucent fill and no outline while the popup is open. Blank taps still toggle toolbars;
preserve pinch, swipe and double-tap zoom. Discard results for an old tap,
page, reader mode, or closed reader.

Scanned pages and stale development builds retain the existing Page View and
Show clean text fallback. Direct word taps never start OCR or
upload the page. The popup may use its existing on-demand sentence
translation; native page-wide translation/caching is a follow-up. Verify on iPad 10 at fit and zoom and on a rotated or cropped
fixture; exercise margins, swipes and scans and check for stale results.

### iPhone Page View single-word lookup (2026-12-26)

Enable the same verified PDFKit single-word hit test on iPhone as on iPad.
The previous iPad-only native guard returned no word on iPhone even though
embedded-text and saved-word span geometry already worked there. This appeared
as a non-interactive underlined page when reaching the physical page through a
Review saved-source chip. Use the exact same native tap path after both a
saved-source open and an ordinary shelf open; no special OCR, download or
lookup call is needed. Blank taps, scans, page turns and zoom retain their
existing behavior, including the 1.2-second bounded hit test. This change is
limited to single-word lookup; iPhone multiword drag selection and Quick Gloss
remain outside this follow-up. A fresh native binary is required; real iPhone
verification at fit and zoom after a Review-source open remains a release QA
step.

### Android Page View word lookup prototype

Use the same mobile tap, highlight, and dictionary flow when the local
PdfRender module can select a native word at a point. Use PdfRenderer on
Android 15+ and PdfRendererPreV on Android 12–14 with S Extensions 13 or
later. Keep selection on the existing PDF worker; do not add a library or
start OCR. Reuse the renderer on Android 15+ and open the extension renderer
lazily where needed. Only treat a tap within the selected word's bounds
as a hit. Use a verified text offset for sentence context or omit the context
when it cannot be located unambiguously. On older versions and image-only
pages, preserve blank taps, zoom, swipes and Show clean text.
### Native prototype verification

- **Chinese word hit fallback, iPad 10 development build 66:** either character
  in 空白 on PDF page 16 opened the full word and its sentence. The neighboring
  有些 still opened normally, and a blank margin tap toggled the toolbars.
  Local PDFKit checks also covered punctuation, source offsets and rotated pages.

- **Context regression, iPad 10 dev build 61:** On the Villalpando PDF’s
  printed page 20, “La” after “Inglaterra.” used the next sentence and only its
  opening “La” was highlighted. Tapping “A” in the first paragraph highlighted
  only that occurrence, not other words containing A. The latter Context still
  includes the heading from the embedded text; dictionary ranking was unchanged.
- **Pixel 5a dev build 60 + refreshed Metro:** “La” on the same page showed the
  right sentence with only the tapped occurrence highlighted. Tapping “A”
  opened the dictionary without a Context tab, including on retry. Device
  diagnostics showed that Android supplied no verified source text for this tap;
  the accessibility tree contained no Context tab. Investigation is deferred.

- **iPad 10, development build 58:** verified Page View word lookup and
  surrounding sentence at fit scale and after zooming and panning. A blank
  tap toggled the toolbars, and a swipe turned the page. Separately, synthetic
  PDFKit fixtures passed at 0°, 90°, 180° and 270° on the Mac; this does not
  replace an iPad rotation or image-only-page test.
- **Pixel 5a, Android 14, S Extensions 23, development build 59:** the user
  confirmed a live PDF word tap opened the dictionary. A local synthetic
  fixture also passed lookup at 2× zoom, a fresh tap in landscape, and a tap
  on a page with 90° PDF rotation. Tapping an image-only page opened the
  toolbar, not the dictionary, and left Show clean text available without
  starting OCR. One rotation sequence failed: open the dictionary in
  portrait, rotate to landscape, then close the popup. The Debug app hit a
  React Native render error while validating a null transform in the popup
  host. This is separate from the rotated PDF hit test and remains open.
  Android 15+ and devices below the extension cutoff have not been tested
  on-device.

Both results are from development builds, not releases. Native page-wide
translation and caching remain out of scope; image-only and unsupported
pages retain Show clean text.

### Screenshot feedback (2026-12-22) — regression requirements

- Saved-word marks in original Page View must match the same canonical saved word in Clean Text View, including Spanish single-word targets (e.g. *alcanzar* on Villalpando printed page 27). Preserve original glyph positions and existing phrase/CJK boundary rules.
- Tapping a saved word in Clean Text View while toolbars are hidden must open the same dictionary without changing toolbar/thumbnail visibility. Only an actual blank-area toolbar gesture should toggle it.
- Investigate the Diego PDF page 20 screenshot where tappable text and saved marks exist but rendered text is almost invisible. Distinguish a source-PDF rendering defect from an app regression; do not modify the original document.

**Diego page 20 diagnosis (2026-12-22):** PDFKit independently reproduced errors decoding the page’s JBIG2 text region while preserving selectable word geometry; Poppler renders the same file legibly. A locally normalized, separate test copy replacing only page 20 rendered correctly in PDFKit, preserved all 44 pages and their extracted text, and retained exact word selection for *gises*. The existing mobile renderers do not provide a second offline PDF decoder; adding one is a separate architecture decision. Keep the original file and reading progress unchanged.

**Decision (2026-12-22):** Treat Diego page 20 as an isolated PDFKit decoder edge case. Do not add an alternate decoder or replace the user’s PDF/reading progress. The separate normalized test copy demonstrated the cause; no production workaround is planned for this case.

**Device verification (2026-12-22, iPad 10 on retained debug build 67 with updated Metro JS):** Villalpando printed page 27 (PDF page 31) showed *alcanzar* underlined on opening before tapping it. Cold canonical heads are hydrated by an offline-first bounded exact dictionary batch for visible Spanish page words only when saved IDs remain unresolved. In Clean Text View, hiding the toolbars and tapping the saved *alcanzar* opened its popup while keeping the chrome and thumbnail rail hidden. Native paragraph touches claim the reader tap before the enclosing blank-area handler.

### Scanned PDF and image-attachment tap recovery (2026-12-24)

Treat PDFKit image attachments, replacement characters, empty/non-lexical
selections, malformed bounding boxes and page/figure-sized word boxes as
non-word taps. Reject them in native hit testing and defensively in the
React Native reader, including older native binaries. If a hit test fails or
exceeds 1.2 seconds, clear the stale highlight/dictionary selection and
execute the normal blank-page chrome toggle; ignore late results and
preserve page/document identity guards. Scans still use explicit Show clean
text/OCR, and ordinary embedded word and saved phrase selection are unchanged.

Physical iPad 10 dev test: Ebrey Cambridge Illustrated History of China,
page 25, tapping the photo reproduced a purple figure-sized highlight and
failing dictionary popup. With the JS guard hot-reloaded, the identical tap
showed toolbars and Close without a highlight/popup; Close returned to the
bookshelf. Wengrow's embedded Chinese PDF still opened the dictionary for
地址. Native Swift guard is defense in depth and will ship in the next native
build; the device verification exercised the JS guard with the existing
native binary.

### Stable thumbnail toolbar in Clean Text (2026-12-24)

PDF and Image Reader Clean Text reserve the full thumbnail-band height
(112px/pt) regardless of toolbar visibility. The bottom chrome slides over its
reserved area; showing or hiding it must not resize the measured text
viewport or reposition text. Page/Image View may still refit the original
image to its available frame. PDF keeps Contents; Image Reader has no TOC.

### Persistent source-reader chrome during recognition (2026-12-24)

Clean Text uses the same bottom thumbnail strip and pagination/action bar
while recognizing or waiting for text as it does after recognition. Respect
Show/Hide toolbars; prev/next, page jump, thumbnail selection and translation
preference remain usable. PDF Contents remains available; Image Reader has
none. Play, Search, Ask AI and repeat-recognition actions are disabled until
text is ready; never expose the previous source's text during a transition.
The progress/error panel occupies the same measured viewport as text.
Reserve exactly the thumbnail strip plus the navigation bar, not the
additional hidden page-counter margin, and position the scroll-down affordance
above (not behind) the strip. Normal EPUB and web-reader spacing is unchanged.

**Illustrated EPUB source adapter:** [SPEC-032](032-epub-reader-re-engineering.md) reuses the page-based view and OCR cache for validated fixed-layout EPUB spreads on web and native, without treating an EPUB as a PDF file. Embedded text bypasses OCR; PDF-only native selection/mark geometry is disabled for illustrated EPUBs.
