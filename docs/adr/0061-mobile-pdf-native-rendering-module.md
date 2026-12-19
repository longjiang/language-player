# ADR-0061 — Mobile PDF pages are rendered by a local native module, not by pdf.js in a WebView

**Date**: 2026-12-10
**Status**: accepted
**See also**: [SPEC-089 (PDF & Image Reader)](../specs/089-pdf-and-image-reader.md), [ADR-0038 (native ruby text on mobile)](0038-native-ruby-text-rendering.md), [ADR-0012 (custom EPUB parser on mobile)](0012-custom-epub-parser-mobile.md), [ADR-0058 / SPEC-130 (reader content sync)](0058-reader-content-sync-and-shelf-limits.md), [ADR-0049 (unreadable record recovery)](0049-unreadable-epub-record-recovery.md)

## Context

SPEC-089 makes a PDF a bookshelf entry whose first page is the shelf cover, whose
pages are converted to markdown by DeepSeek Vision (`POST /vision`) before they
are read in the shared paginated reader, and whose outline drives a TOC button.
Web implements it with `pdfjs-dist` in the browser (`apps/web/src/lib/pdf-book.ts`,
`pdfjs-dist` 4.10.38): every thumbnail, every OCR page image and the preview modal
is a `renderPdfPage()` call that rasterises through a `<canvas>` and returns a PNG
data URL.

Mobile has **no** PDF code today. It has had two, both removed:

1. **pdf.js in a hidden WebView** (`9914eccd`, 2026-08-25) — the ESM build and its
   worker vendored as assets (`assets/pdf/*.min.mjs`, 352 KB + 1.38 MB), loaded
   through `data:` URLs, with `mjs` added to Metro's `assetExts`.
2. **A third-party native renderer** (`56803bd0d` → `ea19aae33`, 2026-08-29) —
   `@dariyd/react-native-pdf-page-image`, a New-Architecture TurboModule using
   PDFKit on iOS and `PdfRenderer` on Android. Removed "for now, pending a
   CocoaPods environment fix", then the whole mobile tree was rolled back to
   3.4.0 to clear a Release-only black screen (`e89a7ca79`).

The retraction is recorded in [build-ledger](../versioning/build-ledger.md) and
[ARCH-013](../arch/013-epub-reader-architecture.md): TestFlight 3.4.1 (b15)
black-screened on launch with `[runtime not ready]: TypeError: Cannot read
property 'timeout' of undefined` thrown during bundle evaluation, Debug was
unaffected, the prime suspect (OS file-open) was discarded and did not fix it, and
the cause was never found. **PDF was a passenger in that rollback and was never
exonerated** — its two re-lands were reverted during the bisect without a recorded
reason.

What has changed since then, and what bounds the choice now:

- The app is on **React Native 0.86 / Expo 57 with the New Architecture**, and
  native projects are **generated** (`expo prebuild`; `ios/` and `android/` are
  gitignored, only `modules/*` is committed).
- A **local Expo module already ships in production** (`apps/mobile/modules/ruby-text`,
  ADR-0038), so the "own the native code" path is proven in this repo — including
  its cost: native edits need a rebuild, and Expo Go cannot run them.
- iOS deployment target is **16.4** (`apps/mobile/ios/Podfile`). pdf.js 4.x calls
  `Promise.withResolvers` (30 occurrences in `pdf.min.mjs`), which WKWebView only
  has from **17.4** — a JS PDF engine needs a polyfill or an older build to run on
  the app's own floor.
- The mobile target set includes **low-end Android**. A JS PDF engine holds the
  document bytes in the WebView heap, and every thumbnail crosses the bridge as a
  base64 data URL; a 300-page or 100 MB scan is where that approach costs memory
  and scrolling smoothness.
- **Android has no public document-outline API.** `android.graphics.pdf.PdfRenderer`
  renders pages and counts them; `PdfRenderer.Page.getGotoLinks()` (API 35) exposes
  per-page goto links, not the document bookmark tree.
- SPEC-130 D5 keeps PDF sync **web-only until a mobile PDF reader exists**, so the
  reader decision unblocks (but does not itself implement) PDF sync on mobile.

## Decision

Mobile renders PDF pages with a **local Expo module**, `apps/mobile/modules/pdf-render`
(module name `PdfRender`), and ships **no pdf.js and no third-party PDF library in
JavaScript**.

- **iOS** (`ios/PdfRenderModule.swift`): **PDFKit**. `PDFDocument` for page count,
  metadata title and `outlineRoot` (recursive `PDFOutline` → `PDFDestination.page`
  → `document.index(for:)`); `PDFPage.thumbnail(of:for:)` for every raster.
- **Android** (`android/src/main/java/expo/modules/pdfrender/`): framework
  **`PdfRenderer`** for page count and rasters. **Document outline is a follow-up
  task item** using `com.tom-roush:pdfbox-android` (2.0.27.0, Maven Central; its
  `PDDocumentOutline` is the only practical way to read bookmarks on Android).
  Until that lands, `open()` returns an empty outline on Android. Per the
  2026-12-16 SPEC-089 revision, Contents lists pages for any empty outline.
- **No standalone screen.** PDFs are `format: 'pdf'` bookshelf entries that open
  **inside the EPUB reader**, exactly like web (`cf9d8e272` reverted the standalone
  screen for this reason). No new route, no navigation entry, no new i18n keys.

### Module API

All three functions are `AsyncFunction`s; the native side is **0-based** and the
app-facing wrapper exposes 1-based page numbers to match `msg.pdf_page`.

```
open(uri) → { pageCount, outline: OutlineNode[], title: string | null }
render(uri, page, { scale?, maxDimension?, format?: 'jpeg'|'png', quality? })
     → { uri, width, height }
close(uri) → void
```

- **Files, not data URLs.** `render` writes to the cache directory and returns a
  `file://` URI. Thumbnails go straight into `<Image source={{ uri }}>`; the OCR
  page image is read back by the existing upload/OCR path. Nothing large crosses
  the bridge as base64.
- **`maxDimension` is the OCR payload control.** A page rendered with
  `maxDimension: 1600` and JPEG quality ~90 lands under the production `/vision`
  body ceiling that SPEC-090 documents (a ≳2.5 MiB body fails behind the front
  end while localhost accepts it), so the PDF path inherits the image reader's
  budget instead of re-deriving a downscale ladder.
- **One handle per entry per session.** Documents are cached by URI inside the
  module; `close(uri)` frees them. This is the deliberate difference from web,
  which re-parses the whole file for every thumbnail and every page (`pdf-book.ts`
  `openDoc` per call).
- **Coded failures.** `open`/`render` throw a coded exception (unsupported or
  encrypted file, unreadable page); JS maps it to the existing
  `msg.epub_file_unreadable` / ADR-0049 unreadable-record path rather than a blank
  reader.
- **Optional at runtime.** JS resolves it with `requireOptionalNativeModule('PdfRender')`.
  When it is missing (Expo Go), PDF import is hidden and EPUB is unaffected.

### What stays the same as web

Import by extension (`.pdf` alongside `.epub`), content-hash dedupe, first page as
the cover, the opening view and resume behavior defined in SPEC-089, per-page
`POST /vision` with `IMAGE_OCR_PROMPT` when Text View needs recognition,
thumbnails sidebar (lazy, single column, current page outlined, current-page tap →
zoomable preview), bottom-bar TOC + Thumbnails buttons, and the same markdown block
renderer and tokenised reading surface as the EPUB reader.

## Consequences

- **Native dependency boundary.** Adding or changing `pdf-render` requires
  `pod install` (iOS) and a Gradle build (Android), i.e. a development build — Expo
  Go cannot run PDFs. `ios/`/`android/` stay generated; `modules/pdf-render/` is
  committed (same arrangement as `modules/ruby-text`).
- **Release validation is mandatory.** The 3.4.1 black screen is unexplained and
  mobile PDF has never shipped in a Release. The feature lands as **one revertable
  commit group** and is validated on TestFlight (iOS) and a Play internal track
  (Android) before it reaches users.
- **Android gains an AAR** (PdfBox, for the outline only) and a small module; the
  APK grows by roughly the size of the PDFBox classes after R8. The iOS side adds
  no third-party code at all (PDFKit is a system framework).
- **Android TOC is the weakest link.** It depends on a stale-but-stable library
  (2.0.27.0, last published 2023) parsing the outline; if that proves too slow on a
  large scan, the fallback is "no TOC on Android until a better outline source
  exists", never a WebView shoved back in. Outline parsing is lazy (after open) and
  cached on the shelf entry.
- **Encrypted PDFs are out of scope.** PDFKit and `PdfRenderer` both refuse locked
  documents; pdf.js could decrypt with a password. Import surfaces the unreadable
  path instead.
- **SPEC-130 D5.** Mobile PDFs stay local-only until PDF sync is closed as its own
  item; the shelf upload path already takes a per-book `mime`, so that follow-up is
  small.
- Measured spike numbers (open, first thumbnail, page render, peak memory) are
  recorded in [SPEC-089](../specs/089-pdf-and-image-reader.md) rather than here, so
  they can be updated as devices change.

## Alternatives considered

| Option | Why it was rejected |
|---|---|
| **pdf.js in a hidden WebView** (2026-08-25 attempt) | 1.7 MB of vendored assets and a `mjs` Metro change; the whole document lives in the WebView heap and every thumbnail crosses the bridge as base64; needs `Promise.withResolvers` on an iOS 16.4 floor; and the runtime path was **never verified on a device** before being dropped. Kept only as a reference implementation. |
| **`@dariyd/react-native-pdf-page-image`** (2026-08-29 attempt) | A one-maintainer package (3 versions, ~700 weekly downloads) with **no outline API**, so it cannot satisfy the TOC requirement on either platform. Acceptable as a throwaway spike shortcut, not as the dependency the reader ships on. |
| **Hybrid: native rendering + pdf.js only for the outline** | Two PDF engines, the 1.7 MB assets and the polyfill problem return, for metadata that is read once per book. Worse than either single-engine option. |
| **Server-side rasterisation / outline** | Breaks the offline reading story, adds a round trip per page, and PDF content is only server-side on web today (SPEC-130 D5). |
| **A standalone PDF reader screen** | Web embeds PDFs in the EPUB reader and reuses its keys; the standalone screen was already reverted once (`cf9d8e272`). |
