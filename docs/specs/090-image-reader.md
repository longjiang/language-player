# SPEC-090: Image Reader

## Metadata
- **Spec ID**: SPEC-090
- **Feature**: Standalone image reader — OCR images via DeepSeek Vision into tokenized, interactive text (web + mobile)
- **Status**: in-progress — web implemented; mobile implemented too since
  2026-12-10, including the thumbnail sidebar and the full-size zoomable
  preview. The only unwritten entry point is OS file-open, which is
  unimplemented on both apps (§ Entry surfaces).
- **ROADMAP Phase**: Phase 5 (Content Features) — Reading
- **See also**: [SPEC-089 — PDF & Image Reader](089-pdf-and-image-reader.md), [SPEC-083 — Unified Markdown](083-mobile-unified-markdown.md), [ARCH-013 — EPUB Reader Architecture](../arch/013-epub-reader-architecture.md), [ADR-0012](../adr/0012-custom-epub-parser-mobile.md), [ADR-0022](../adr/0022-epub-web-book-model-on-epubjs.md)

## Source navigation (2026-12-14)

On mobile and web, each gallery image (in sidebar order, including online-only entries) occupies one vertically scrollable
reader page. The counter, jump and previous/next controls follow the source.
Reveal the selection when opening thumbnails. Dismiss a slide-in sheet on
selection, including before presenting the current item's zoom preview.

## Overview

The image reader is a standalone route reachable from the Reading menu. Users
load one or more images (file picker, drag & drop, or clipboard paste; the OS
file-open entry point is **unimplemented** — see below); each is OCR'd by
DeepSeek Vision and shown as **tokenized, interactive text** in the shared
paginated reader. Its **home is a shelf** of image tiles; opening a tile shows
the reader and **Close** returns to the shelf. It is **not** an action inside
the epub reader.

## Routes & files

- **Web**: `/[l1]/[l2]/image-reader` — `apps/web/src/app/[l1]/[l2]/image-reader/{page,layout}.tsx`
- **Mobile**: `(tabs)/(reading)/image-reader` — `apps/mobile/app/(tabs)/(reading)/image-reader.tsx`
  (registered in the reading `Stack`; an "Image Reader" item was added to the
  Reading menu in `NavBar.tsx` and `HamburgerDrawer.tsx`).
- Reading-menu key: `title.image_reader`.

## Vision pipeline

1. **Downscale** the image before `POST /vision` to cap token usage and
   latency:
   - **Web**: `apps/web/src/lib/downscale-image.ts` (browser `Image` + canvas).
   - **Mobile**: `apps/mobile/lib/downscale-image.ts` via `expo-image-manipulator`.
   - Longest side capped at `IMAGE_OCR_MAX_DIM` (1600px); PNG sources are kept
     lossless PNG (sharp text, preserved alpha) and photographic JPEG sources
     are re-encoded at `IMAGE_OCR_QUALITY` (0.9); web preserves PNG for
     transparent images. The thumbnail and preview still use the
     full-resolution original — only the copy sent for OCR is downscaled.
   - **Payload budget (mobile).** The production front end drops a request body
     of roughly **2.5 MiB or more**: a `/vision` POST that big answers
     `400 {"message":"Missing image (base64 data URL)"}` because the truncated
     body never parses as JSON — while a local Flask server accepts the same
     request at any size. A full-resolution PNG screenshot exceeds that, which
     is why OCR worked in Debug (localhost) and silently produced a blank
     reader in Release (production) for large images. The mobile encoder
     therefore steps down until the encoded data URL is under
     `IMAGE_OCR_MAX_PAYLOAD_BYTES` (2 MB): preferred encoding at the cap →
     same size as JPEG → progressively smaller JPEGs (×0.75) down to
     `IMAGE_OCR_MIN_DIM` (800px) → JPEG at `IMAGE_OCR_FLOOR_QUALITY` (0.6). If
     nothing fits, the smallest payload produced is sent anyway. Longest side,
     format and byte size of every attempt are logged.
2. **`POST /vision`** (`deepseek-v4-flash-vision-exp`), cached server-side by
   prompt + image bytes. The request is aborted after 90s (`OCR_TIMEOUT_MS`) on
   **both** apps, so the spinner can never hang forever and there is always a
   failure state to retry from.
3. **OCR prompt** (`imageReaderOcrPrompt(l2Name)` /
   `IMAGE_READER_OCR_PROMPT`, `packages/shared/src/markdown/vision.ts`)
   requests clean markdown in the **L2 only** (§ OCR is limited to the L2 below).
   It opens with
   a mandatory single `# <title>` line — **the only text the model may add** —
   and then emits **only** the text literally present in the image, reflowed
   like normal reading while preserving structure. Each logical element (a
   paragraph, a sentence, a receipt/list/menu row, a table row, a caption, or a
   speech bubble) is emitted as **one continuous line** (its wrapped image rows
   merged), and distinct elements are separated by a blank line. Apart from the
   title line the model must not add any other text — no intro, summary,
   description, translation, guesses about blurry/cut-off text, page/panel
   numbers, panel/sound-effect labels, or a code fence wrapper. (Verified
   against `/vision`: with the title instruction the model still emits
   blank-line-separated blocks, keeps the body strictly literal — e.g. a clean
   Chinese paragraph under `# 一段中文短文` — and reuses a visible document title
   verbatim — e.g. `# EXAMPLE CAFE` above a receipt.) The previous prompt
   emitted soft line breaks (`\n`) inside a block and relied on the reader to
   collapse them: the web reader does (HTML `white-space: normal`) but the
   mobile reader (React Native `<Text>`, which renders `block.text` directly)
   **preserves** `\n` as a hard line break, so sentences fragmented on mobile
   instead of reflowing. One continuous line per element reflows identically on
   both, so the reader needs no post-processing.
   **Comic-first transcription (revision 6, 2026-12-24).** For comics,
   manga, manhua, manhwa, webtoons and graphic novels, follow the natural
   panel and balloon reading order (including right-to-left and vertical
   layouts). Preserve dialogue and thoughts verbatim, with each bubble and
   narration caption as a separate blank-line-delimited block. Keep meaningful
   in-story signs and legible sound effects when they convey story or language;
   omit decorative lettering, scanlation/site watermarks, URLs, logos,
   distribution credits and other out-of-story text, including from the title.
   Never invent speakers, panel numbers, descriptions, translations or
   annotations. This exception overrides generic all-text/credit rules only
   for comics; ordinary documents and the PDF page prompt are unchanged.
   QA (two actual printed manhua pages): the revised prompt excluded the
   scanlation watermark from both title and body, whereas an earlier
   iteration used it as the title. Dialogue remained separated into blocks;
   complex panel/balloon order and occasional wrapped lines still vary with
   the vision model. Do not promise perfect sequence or transcription.
   **Emphasis is named explicitly (revision 4, 2026-12-11).** The shared
   "preserve meaningful Markdown structure … only where the source clearly
   shows it" line was ignored by the vision model: a museum card whose first line
   is bold — and whose last word is bold-italic — came back as flat text with
   **zero** `*` markers, so no italics ever reached the reader (the pipeline
   below already renders bold/italic: `parseMarkdownBlocks` keeps them as
   `formats` ranges, `TokenizedText` maps them onto tokens and the native ruby
   paragraph applies the italic trait). Both image-reader prompts now ask for
   `**bold**`, `*italic*` and `***both***` explicitly, and say emphasis is part of
   the transcription, not decoration. Verified against `/vision` on the same
   image: revision 3 returned no markers; revision 4 returns a bold heading line
   and `(*Diodon hystrix*)` italic. The **PDF** prompt stayed untouched in
   revision 4, so PDF pages kept whatever emphasis behaviour they had; a PDF
   book page whose italic artwork titles came back flat showed the generic
   structure line was ignored there too. Since 2026-12-14 `IMAGE_OCR_PROMPT`
   sends the same explicit emphasis rule (bold, italic, bold-italic), on both
   web and mobile, because both send this shared constant.
4. The reader **always** pulls the leading `# <title>` heading out as the image
   title (web + mobile `extractTitle`; used for the title bar, the thumbnail
   label and the saved-word context). The **LLM generates it**: the visible
   document title when the image has one, otherwise a short descriptive title
   in the image's own language (at most 8 words). A raw filename is therefore
   no longer the title of a normal image — it is only the last-resort fallback
   if the model omits the heading altogether. The body is then parsed into
   reader blocks (web `parseMarkdown`; mobile `useEpubPagination`, whose
   `parseMarkdownBlocks` shim keeps OCR image/PDF markdown's blank-line-
   separated blocks intact). An OCR that yields **only** a title (an image that
   is just a heading) renders that heading as its body rather than an empty
   reader.
   The **PDF page → markdown** path (web) keeps the title-less
   `IMAGE_OCR_PROMPT` — same body rules, no `# ` heading — because its output is
   concatenated into the book text, where an invented heading per page would
   read as content. See § Cache for the alignment revision.
5. OCR is **lazy per image**; the first pasted/dropped/picked image is opened
   by default and OCR'd immediately.

## Entry surfaces

- **Multi-file** drag & drop (web + mobile) or **multi-file picker** (web + mobile).
  On iOS and Android the empty prompt and dashed gallery tile highlight during an image drag.
  Drop one or more photos to import in order through the picker admission and OCR flow.
  Builds without the local ImageDrop module retain picker and paste support.
  Every "**Select images**" button (web: empty-state drop zone + sidebar
  "add next image" tile; mobile: empty state + reader header) opens the OS file
  browser on web, and on mobile a **source menu** with the same three choices a
  Safari file input offers: **Take Photo** (`expo-image-picker`
  `launchCameraAsync`), **Photo Library** (`launchImageLibraryAsync`), and
  **Choose Files** (`expo-document-picker`). The photo-library picker is the
  system one — no permission prompt (PHPicker on iOS 14+, the Android photo
  picker on 13+); the camera asks for camera access and shows
  `msg.camera_permission_denied` when it is refused. Photos only: the
  `expo-image-picker` plugin is configured with `microphonePermission: false`,
  so no RECORD_AUDIO / NSMicrophoneUsageDescription is added.
- **Paste** button + global **Ctrl/Cmd+V** clipboard-image paste: web `paste`
  event / `navigator.clipboard.read()` / a `data:` image inside a `text/html`
  clipboard payload, with an inline **paste box** panel as the fallback when
  the Clipboard API returns no image — that box is a richly editable element
  (not a modal), the only kind WebKit serves image types to (iOS Safari;
  § Revision, 2026-12-07);
  mobile `expo-clipboard` `getImageAsync`. On web, use the paste event’s image
  file list as the authoritative list, falling back to image items only when
  it contains no images. Combining both views of the same clipboard payload
  can import each image twice, even when the browser returns distinct File
  objects. Preserve the order and count of genuine multi-image pastes.
- **OS file-open** routing — **unimplemented / removed.** Previously the mobile
  `lib/file-open.ts` sent OS-opened images here (consumed on focus), but the
  OS file-open feature was **discarded** because a Release build black-screens
  at launch (`[runtime not ready]: TypeError: Cannot read property 'timeout' of
  undefined`; no crash report; Debug unaffected). Users load images via the
  picker / paste / drop instead.

## Shelf (formerly the sidebar)

**2026-12-15 — the sidebar is now the shelf.** The image reader's home is a
**horizontal, row-first justified shelf** of image tiles (local and online-only images), with the last
item a dashed **drop/upload block** ("Browse" / "Paste"). Clicking a
tile opens the image in the reader; **Close** returns to the shelf. There is
**a horizontal in-reader thumbnail band** when full toolbars are shown
(2026-12-24); there is no separate Show pages or Contents button. The reader
keeps its page counter/prev-next controls over the shelf order and its
Recognize text again action. The bullets below describe the shelf's contents
and the historical sidebar behavior they replaced.

- Right-side, **collapsible** standard `Sidebar` (web `components/ui/sidebar`;
  mobile `components/ui/sidebar` + `useSidebar`): a desktop persistent panel +
  a mobile slide-in sheet.
- **Mobile: the sidebar replaced the top thumbnail strip (2026-12-10).** The
  reader used to draw a horizontally scrolling rail of 88×60 cropped thumbnails
  across the top of the screen, above the OCR text. It cost the text a strip of
  a phone screen on every image, and the rest of the gallery was hidden behind a
  sideways scroll with nothing to say it was there. The image reader now renders
  the **same shared `Sidebar` every other reader screen uses**: one column of
  full-width thumbnails (each at its own aspect ratio — a tall receipt stays
  tall, as on web), the retrieval indicator, the remove/upload markers and the
  dashed add-next tile. On a narrow screen the sheet **starts closed** and the
  bottom bar's thumbnails toggle opens it; from `SIDEBAR_BREAKPOINT`
  (`LG_BREAKPOINT`, 1024 px) up it is a persistent panel that can be collapsed
  with the same toggle, exactly like the web reader at `lg`. When an image is
  open the reader uses the EPUB-style immersive chrome (2026-12-14): a centered
  muted title and page counter around the text, Show toolbars at the top right,
  and the bottom bar (with the thumbnails toggle) starting hidden. The
  thumbnail sidebar itself is chrome too: it stays hidden while Show toolbars
  is off and returns with it. The empty
  reader keeps its regular title. Neither state has a back arrow.
  **Select images / Paste moved into the add-next tile**, their
  only home on web too. The empty reader still offers both in its placeholder,
  so a gallery with no images is never without a way to add one.
- **A retrieval indicator**, the first thing in the sidebar: a spinner with
  `msg.loading` while the shelf list is being read **and the list is still
  empty** (mobile: the same, at the start of the rail). Without it a device
  whose shelf is still loading sits on an empty rail with no sign of activity.
  It deliberately does **not** cover a download (revised 2026-12-10): the
  downloading card carries that spinner itself (§ Empty state & selection), so
  including the download here put a second "loading" tile at the far-left of a
  rail that was not empty, next to the card that already showed one.
- **One chronological list.** Local copies and online-only shelf images are
  interleaved in a **single** order by when the image was added, **latest at the
  bottom** — the sidebar reads downwards in time. Before this revision they were
  two blocks (every local image, then every cloud card), so an image added last
  week sat above one downloaded today. The order comes from
  `sortByAddedAt` (`packages/shared/src/constants.ts`, unit-tested): a stable
  sort on the entry's `addedAt`, which is the gallery entry's own stamp (web now
  records and persists it; mobile already did), the shelf row's `added_at` for an
  entry that has no stamp (a legacy gallery entry, or an image downloaded from
  the shelf), and `0` for anything with no timestamp at all — the oldest thing
  there is. Equal stamps keep their existing order, so a multi-file drop stays in
  the order it was chosen.
- Thumbnail list: a **single centered column of large thumbnails** with 16px
  inner padding, **exactly one thumbnail highlighted**: the image being read, or
  — while a cloud image downloads — the card being loaded (the previous image
  keeps the selection, but must not look selected beside the pending one;
  revised 2026-12-10). Clicking a non-current thumbnail selects it; clicking the
  **current** thumbnail opens the preview.
- Below the last thumbnail, a dashed **"add next image"** tile holding
  **Select images** and **Paste** buttons.
- Reader chrome: title (LLM title → file name) centered and muted, a muted page
  counter, Show toolbars and **Close** (Close returns to the shelf), plus the
  bottom-bar Refresh button. There is no Show pages button and no in-reader
  thumbnail carousel. The old static title bar and its border are gone
  (2026-12-14). The reading viewport itself is borderless on web too — no
  rounded outer frame around the OCR pane, matching mobile; the shelf cards
  keep their own borders. There is **no** back arrow and no select/paste in the chrome
  (those live on the shelf). Removing an image is the shelf tile's × only.

### 2026-12-25 — owner-approved persistent native gallery previews

The native Image Reader's online-only thumbnail previously fetched the full
already-downscaled cloud image (at most the existing 2 MB source limit) on
each fresh signed URL/session; the gallery did not retain those bytes. Preserve
the exact source copy as an app-private, evictable preview, **not** as a
downloaded gallery entry or an available-offline flag.

- Key by verified signed-in owner plus immutable source SHA-256. Before
  publishing, verify raster MIME (JPEG/PNG/WebP), magic, bounded full body
  and exact SHA-256 of the bytes. Reject wrong, incomplete or oversize
  responses. Do not persist signed URLs or authorization headers.
- Use the same bounded private cache mechanics as book covers, but a distinct
  image cache (at most 64 entries, 32 MiB; existing image source cap
  2,000,000 bytes). LRU eviction, atomic publication, same-key coalescing,
  maximum four active fills, bounded queue; 10-second sign+body attempt
  deadline and at most one fresh signed URL retry on transient errors.
  Keep preview thumbnails and dashboard Image Reader tile sharing the same
  owner/SHA cache, with the full native memory/decoder budget unchanged.
- Reuse existing cached bytes across mounts and app restarts, including
  offline; cloud marker remains because this is still an online-only shelf
  item. No background gallery import, change to local availability, or OCR.
  On an explicit open, if exact verified cached source bytes are present,
  copy them through the normal local gallery path and reverify the SHA;
  only after successful copy/validation open and save the gallery entry as
  before. If unavailable or corrupt, discard the preview and use the
  existing authorized download flow. Reuse synced OCR or start recognition
  only under the existing explicit-open behavior.
- Cancel stale owner work and remove entries on confirmed deletion or
  replacement, complete successful owner image shelf inventory, account
  switch/logout/session termination. Do not prune from partial or failed
  lists. Use the same offline/cloud fallback and no raw IDs, signatures or
  content in logs. Web retains its documented browser signed-URL approach;
  a durable web byte cache is outside this native approval. No server change.
- Synthetic tests: restart, same-key cross-surface reuse, owner isolation and
  logout in flight, SHA mismatch or unsupported MIME rejected, bounded
  retry/deadline, LRU and deletion, explicit open copies verified cached
  bytes without a second download and preserves gallery semantics. Native
  build/device validation separately authorized.

## Online-only images (revised 2026-12-08)

The sidebar is also the images' shelf (SPEC-130): an image that is on the account
but not on this device is listed as an **online-only** card. Rules for those cards:

- **Never a duplicate of a copy this device holds.** The reader matches a gallery
  entry to a shelf row by `sha256`. That key must be the one the shelf holds, so:
  - A gallery entry **persists its `sha256`** (web IndexedDB, as mobile already
    did). Before this revision web dropped it on save, so after a reload an
    entry downloaded from the shelf was re-keyed by *re-encoding* its picture
    (`downscaleImage`); a re-encode is not byte-identical (JPEG especially), so
    the hash differed and the entry's own shelf row came back as an online-only
    twin. Confirmed from a real gallery: persisted entries carried no `sha256`.
  - **Keying an entry that has no key** hashes the stored bytes first (an image
    downloaded from the shelf *is* the shelf copy) and only falls back to the
    downscaled copy (what an upload sends) when the stored bytes are not on the
    shelf. It waits until the shelf list has loaded, so the guess is checked
    against what the account holds.
  - **OCR of an entry that already has a shelf row refreshes the row's
    metadata only** (`syncImage({ knownSha256 })`). It never re-hashes or
    re-uploads the payload: the OCR payload is a re-encode, so uploading it
    created a second row — the same twin, on both apps (mobile persisted the
    key, so only this path applied there).
  - Logging (`log`, level 3): per render, how many local entries are keyed, how
    many shelf rows there are and how many are shown online-only; per backfill,
    which hash matched (`as-is` / `downscaled`) and whether the shelf has it.
- **Shows its picture without adding it to the local gallery.** An online-only card displays the
  image as its thumbnail, with no title and no gradient: the only marker is a
  small white cloud icon on a dark round scrim in the top-left corner (the
  remove × is top-right). The title stays as the card's tooltip / accessibility
  label. **Exception — the picture cannot be loaded** (a mobile device offline,
  or an expired URL): the card falls back to the cloud icon plus the title and
  the "online only" label, since there is no picture to say what it is. While
  the picture is merely still loading, only the cloud shows (no title flash). The
  picture is loaded from the short-lived signed URL of `GET /books/<sha256>/url`
  (SPEC-113, 300 s; web caches it for 240 s). Native uses the owner/SHA-scoped
  preview byte cache described above and signs a fresh URL only on a miss.
  Nothing is written to the gallery or the library until explicit open, so
  the item remains online-only. Web requests the URL only when the card
  scrolls into view (`IntersectionObserver`); mobile checks its preview cache
  when the card mounts. Until the picture loads, or if it cannot (offline, an expired URL), the
  card shows the cloud icon as before. The shelf serves the full stored copy
  (≤ 2 MiB, the downscaled OCR copy); a server-generated thumbnail would save
  bandwidth but needs a Flask endpoint and image processing on the host, so it is
  deliberately not part of this change.
- **A downloaded copy is named after the row's MIME (revised 2026-12-10).**
  `extForMime` parsed only a `data:` URL, so the plain `image/png` on a shelf row
  fell through to `jpg`: a PNG came off the shelf as `<id>.jpg` and was later
  rebuilt as a JPEG data URL. It now accepts a bare MIME type too.
- **A row that is gone is uploaded, not "refreshed" (revised 2026-12-10).** OCR of
  an entry that already carries a `sha256` refreshes its row's metadata only
  (`syncImage({ knownSha256 })`). That is right while the row exists — but a row
  can be gone (removed on another device, or an upload that never completed),
  and the refresh can then only answer `404`: the image stayed marked "not
  synced" for good, with nothing the user could do. A `404` now falls through to
  a real upload of the payload, on both apps. The retry path also uploads only
  `hasCurrentText(entry) ? entry.md : ''` — text an older prompt produced must
  never reach a shelf row another device will read (§ Cache).
- **An image the account does not hold is marked, icon only (revised 2026-12-09).** The **shelf
  list is the authority**, not the entry's `sha256`: the reader backfills that hash locally, so a
  key proves the hash and says nothing about whether the upload happened. A local image missing
  from the shelf gets the same corner marker an online-only card uses — same corner, same dark scrim, at
  the same size as its cloud icon — with a `CloudOff` instead of `CloudDownload`, and a
  `RefreshCw` while a retry is in flight. No text: the explanation lives in the tooltip on web
  (`title`) and in the spoken label on touch. Clicking/tapping it retries. This is the only state
  that shows the marker; an over-limit, too-large or unconfirmed image is refused at add time, and
  the marker is hidden while a sync is in flight so a slow upload is never read as a failure.
  Without it a failed upload looked exactly like a synced image, and the only symptom was that
  the other devices disagreed — the complaint that started this. This is the **only** state that
  shows the strip: an over-limit, too-large or unconfirmed image is refused at add time and never
  reaches the gallery (SPEC-130 § States of a shelf item). The signal is **the shelf list, not the
  entry's `sha256`**: mobile backfills that hash by hashing the local copy, so a hash proves the
  key, not the upload (`isImageUnsynced` in `packages/shared/src/constants.ts`). A retry
  deliberately passes no `knownSha256` — that path only refreshes an existing row's metadata — and
  the strip clears once the refresh shows the row. The upload also retries automatically on the
  next open and when the connection returns (SPEC-130 § Import), so the strip is a last resort,
  not the only recovery.
- **The shelf list is read once the session has resolved.** `useShelf` fetched
  `/books` from a mount effect, i.e. while NextAuth was still resolving the
  session, so the request carried no bearer token, Flask answered
  `401 UNAUTHORIZED`, and nothing retried: on the dev server the account's shelf
  was empty for the whole session and **no online-only image appeared** (the
  sidebar showed the local image and the add tile). The read now waits for the
  session, keys off the signed-in user id (signing in or switching account
  re-reads), skips the request when signed out, and retries once 2.5 s after a
  failure. A failed read logs on the error channel — it is what makes the images
  disappear — with the identity and whether a token was present. Mobile has the
  same shape keyed off `useAuth().user.id`.
- **Removable without downloading.** Every online-only card carries the same
  remove (×) button as a gallery thumbnail; it deletes the row from the account
  (every device, SPEC-130 A15 / § Open Questions 1) and the bytes with it. It
  never downloads the image first. On touch screens the button is always
  visible (it used to appear on hover only, which touch has not got).
- **Removing a gallery image that is on the shelf deletes the shelf row too.**
  Removing only the local entry made the same image reappear at once as an
  online-only card, so the × never seemed to work. A failed server delete shows
  `msg.sync_failed` and leaves the cloud card.

## Empty state & selection (revised 2026-12-08)

The reader pane (the area beside the sidebar) shows one of:

- **The selected image** — the OCR'd text, the "Recognizing text…" spinner, or
  the OCR error with Retry.
- **An online-only image that was just selected** — selecting an online-only
  card downloads it **automatically**; the pane shows a spinner (`msg.loading`)
  and the card is highlighted until the image arrives, then the image opens.
  A failed download shows `msg.sync_failed` and the card stays online-only.
- **The usual placeholder when no image is selected** — the same drop zone as an
  empty reader: `msg.drop_images_here`, `msg.image_reader_supported`,
  `msg.image_reader_empty`, and the **Select images** / **Paste** buttons (web
  also accepts a drop). It appears when the gallery is empty but the account has
  online-only images, and after the current image is removed with none left to
  fall back to. It replaces a card that read "Online only — Add images to read
  their text…", which contradicted itself and offered nothing to act on. No image is selected or downloaded for
  the user unprompted.

## Preview & zoom

Clicking the current image thumbnail opens a **full-size preview**:

- **Web**: Radix `Dialog` + a `ZoomableImage` — click toggles zoom (1× ↔ 2×),
  Ctrl+wheel / trackpad pinch zooms continuously; drag or two-finger trackpad
  scrolling pans while zoomed. Clamp movement and consume the wheel gesture
  at the bounds so the surrounding page does not scroll. At fit scale, normal
  wheel behavior is unchanged.
- **Mobile** (built 2026-12-10): an RN `Modal` over a dimmed backdrop holding the
  **same `ZoomableImage` the PDF page preview uses**
  (`apps/mobile/components/reader/ZoomableImage.tsx`) — tap toggles 1× ↔ 2×,
  pinch zooms continuously to 4×, one-finger drag pans while zoomed, and the ×
  button (or the system back gesture) closes it. It shows the picture at full
  resolution; nothing is downscaled for it. Before this, mobile had no preview
  at all — the PDF reader had a zoomable one (SPEC-089) and the image reader had
  nothing, so a phone user could never see the source image larger than a
  sidebar thumbnail.
- Both apps use the same rule for **which tap previews**: the thumbnail of the
  image being read opens the preview, a thumbnail of another image selects that
  image instead (§ Shelf). On a narrow screen the sidebar is itself an RN
  `Modal`, so tapping the current thumbnail closes the sheet first and the
  preview is presented ~350 ms later (`PREVIEW_PRESENT_DELAY_MS`): iOS drops a
  presentation that starts while another one is still in flight, which would
  make the tap appear to do nothing.

## Persistence

The gallery survives navigating away or a restart, on both platforms:

- **Web**: IndexedDB — `apps/web/src/lib/image-reader-store.ts`.
- **Mobile**: `apps/mobile/lib/image-reader-store.ts` (SPEC-130 Phase 0) — a JSON index in
  AsyncStorage (`lp_image_reader_v1`, keyed by L2) plus the bytes as files under
  `documentDirectory/image_reader/<l2>/`. (Before Phase 0 the gallery lived in component
  `useState` and was lost on restart; that is no longer true.)

Both save each image's bytes + OCR result + title and the current selection, and restore them on
mount. Images without a stored result are re-OCR'd lazily.

**The shelf is the home (revised 2026-12-15).** The image reader now always
lands on its shelf; it no longer auto-opens the newest `last_opened_at` image
on entry. Choosing an image still writes `last_opened_at` on its shelf row for
other devices:

- Choosing an image writes `last_opened_at` on **its shelf row** (the field SPEC-130 § API
  already defines for `PUT /books/<sha256>`). Only images that are on the shelf have a row, so a
  local-only image cannot move another device. The write is debounced (~700 ms) because stepping
  through the rail selects as it goes.
- On open, the shelf lists the local and online-only images; clicking a tile
  opens that image in the reader. Close returns to the shelf.

**A lost index never deletes the images (revised 2026-12-09).** Pruning unreferenced files is
what makes a removal free the space, but the same step deletes the whole gallery when the index
is empty or unreadable and the files are not — the state an AsyncStorage reset, a failed read or a
container move leaves behind. An iPad hit exactly that: its index read as zero entries and
`Documents/image_reader/fr/` then went to zero files. The store now refuses to prune a directory
when the gallery being saved has no entries, and logs the condition instead of acting on it. A
few unreferenced files are recoverable; a deleted gallery is not.

### The gallery is per language (revised 2026-12-05)

The gallery belongs to the **L2 the user is reading in**, not to the account as a whole. Before
this revision the web store kept one global gallery, so an image added under Chinese appeared
under Japanese, and — once images sync to the shelf (SPEC-130) — the per-language shelf limit had
no language to count an existing image against.

- **Web**: the IndexedDB record is keyed by L2 (`gallery:<l2>`) instead of one `state` key, so
  each language opens with its own images and its own current selection.
- **Migration**: the single pre-revision `state` record is adopted by the language the user is in
  when it is first read, and removed once adopted, so no image is lost and none is duplicated.
- **Mobile** (when it gains a persisted gallery, SPEC-130 Phase 0): the same per-L2 file layout
  the EPUB library already uses.

An image is therefore tagged with its L2 at the moment it is added, which is also the `l2` the
shelf row carries.

## OCR is limited to the L2 (2026-12-06)

A multilingual image — a French/English photocopy, a Japanese page with English
citations — used to return **every** language in it, so the tokenized reader
filled with text the user was not learning. OCR now transcribes **only the L2**:

- **The prompt is built per language.** `imageReaderOcrPrompt(l2Name)` returns the
  original prompt with an added rule naming the L2, and both apps pass the name
  of the L2 they are reading in (`l2.name` on web, `l2Lang.name` on mobile, both
  resolved to English). The exported constant `IMAGE_READER_OCR_PROMPT` remains
  the language-agnostic prompt (its title line is now language-neutral) and is
  what `imageReaderOcrPrompt` decorates.
- **Scope.** A block is kept when it is written in the L2; a block wholly in
  another language is **dropped** (not translated, not summarised). A block that
  mixes the L2 with a word or phrase of another language — a loanword, a proper
  name, a quoted foreign term — stays **as-is**: stripping inside a sentence
  would corrupt the very text the user is reading.
- **The title line stays in the image's main language** — it is metadata, not
  transcription, so it is not subject to the L2 filter.
- **An image with no L2 text at all** (e.g. an English-only receipt opened in the
  Japanese reader) OCRs to its title line only and renders that heading as the
  body, like any other title-only result. This is deliberate: the reader shows
  the image was read, and the user is not handed text in the wrong language.
- **Script-only filtering was rejected.** Dropping lines by Unicode script can
  separate `zh`/`ja`/`ko` from Latin text, but it cannot separate French from
  English (shared Latin script), which is the common case. The language decision
  is made by the model, which can tell them apart.
- **`/vision` is told explicitly when cache does not apply.** The server keys its
  cache by prompt + image bytes, so passing the L2 name in the prompt is enough
  to keep languages apart; no cache-disable flag is needed.
- **Existing images are re-read once.** A gallery entry stored by the older
  prompt holds text in every language in the image, so the stores mark entries
  read before this revision as **stale** and re-OCR them on next open — see
  § Cache.

## Low-quality images (2026-12-08)

A photo picked before it finished downloading from iCloud is a small, blurry
thumbnail. The reader used to transcribe whatever the model could guess and show
it with no warning, so the user could not tell a bad source from a bad OCR.

The model now reports whether the image was legible at all, and the reader asks
the user before showing text read from an image it judged unreadable.

- **The verdict rides the OCR call.** The image-reader prompt (not the PDF
  one) asks for exactly one extra metadata line right after the title:

  ```
  # <title>
  READABILITY: clear          (or)   READABILITY: unclear
  <transcription…>
  ```

  `README`-style honesty was preferred over a separate pre-check request: one
  call per image instead of two, at the cost that the recognition has already
  run by the time the user is asked. The rule tells the model to judge the image
  it actually received, and to still transcribe what it can read.
  `IMAGE_READER_OCR_PROMPT_REVISION` is now **3**, so results stored under the
  previous prompt are re-read once (§ Cache) — they carry no verdict.
- **Parsing is shared.** `parseImageReaderOcr` (`packages/shared/src/markdown/
  vision.ts`, unit-tested) splits a response into `{ title, readability, body }`.
  It looks for the title and the verdict among the first four non-empty lines in
  either order and removes them from the body; a run of body text that happens to
  contain the word "readability" further down is left alone.
- **A stored body never shows the verdict line.** A gallery entry (or a shelf
  row's `ocr_markdown`) written while the prompt emitted the verdict but the
  parser did not strip it yet rendered `READABILITY: unclear` as if it were part
  of the document — observed on a real gallery entry right after the prompt
  changed. Both apps therefore run `stripReadabilityVerdict` on every stored body
  they load (gallery restore and shelf download). It removes only a verdict line
  among the first three non-empty lines, so transcription text is untouched.
- **A missing verdict means readable, never "blurry".** An older stored result, a
  non-compliant response, or a parse that finds nothing leaves `readability`
  `null`, which proceeds exactly as before. A false warning on every image would
  be worse than the bug.
- **`unclear` shows a confirmation dialog** with a thumbnail of the image that
  was uploaded, `msg.image_reader_low_quality_title`, its body line, `Cancel` and
  `action.use_anyway` ("Use it anyway"). The recognized text is **held back**
  until the user answers: the reader pane shows the pending state, not the
  transcription, and the image is **not** uploaded to the shelf (SPEC-130) until
  it is accepted — so a cancelled image never leaves a shelf row behind.
- **Closing or cancelling removes the image from the gallery (revised 2026-12-09).** The user
  must either force the transcription ("Use it anyway") or close the image; there is no third
  outcome that leaves an unconfirmed image sitting in the gallery. Dismissing the dialog counts as
  closing — every dismissal path removes the entry, so a swipe or an outside click cannot leave a
  pending card behind. If the app is restarted while the question is open, the entry is restored in
  the pending state and asks again (the flag is persisted so the held-back text is never revealed
  silently), but it never becomes a "not synced" card: it has no shelf row until it is accepted.
- **Both apps implement it identically** (web `image-reader/page.tsx`, mobile
  `app/(tabs)/(reading)/image-reader.tsx`), sharing the prompt and the parser.
- **Logging** (`log`, level 3): the parsed verdict with its title, whether the
  dialog opened, and which answer the user chose (so a "recognized nothing"
  report can be told apart from "warned and cancelled").

## Saved-word context

The **LLM-generated** image title (falling back to the file name only if the
model omitted the heading) is used as `SavedWordContext.textTitle` on web and in
the mobile reader's `ctx`, so saved words carry proper context instead of a raw
filename.

## Re-recognize (2026-12-14)

Both the image reader and the PDF reader have a **Re-recognize** button in the
reader's bottom bar (the RefreshCw icon, to the right of Thumbnails; its label
is the accessible name "Re-recognize"). It forces a fresh Vision call for the
current image or PDF page and replaces the current text with the new result.

- **Fresh call, durable result.** The clients send `refresh: true` to
  `/vision`. The server skips the cache **read** but overwrites the cache entry
  with the new answer (keyed by prompt + image). A PDF page has no persisted
  client Markdown, so the overwritten server cache is what makes the correction
  stick when the page is reopened; the image reader also replaces its stored
  result and syncs it to the shelf. `cache=false` would force a fresh call
  **without** replacing the cached answer, so it is not used here.
- **Limit — 3 per device per image.** The counter is local, never synced:
  the image reader stores `reRecognizeCount` on the gallery entry; PDF pages
  store a `book key + page` counter in local storage (`localStorage` web,
  `AsyncStorage` mobile). Each started attempt counts, including a failed one.
  At the limit the button is disabled and its accessible label carries
  `msg.re_recognize_limit` ("Re-recognize is limited to {limit} times per image
  on this device"). Automatic re-OCR forced by a prompt-revision change does not
  consume the budget.
- **During a refresh** the old text is cleared (the reader shows its normal
  recognizing state). On success the image reader re-parses title/readability
  and syncs; on failure the normal error/Retry state remains. Retry is a
  normal (cached-eligible) OCR and does not consume the budget. Web PDF keeps
  its known silent blank-page failure gap; mobile PDF and both image readers
  have Retry.
- **Same behavior on both platforms** (shared `PaginatedReader` button; the
  image and PDF panels call the same local budget rules).

## Cache

Revision 6 (2026-12-24) improves comic transcription for the image reader
only. Existing local image results are refreshed lazily on next open, using the
existing revision mechanism; no bulk OCR is initiated and PDF cache keys stay
unchanged.

Revision 5 (2026-12-14) supersedes the PDF prompt freeze. Both prompts
prefix a clearly right-aligned paragraph or attribution with `[[right]] `.
The shared parser consumes this extension before computing format offsets.
The reader aligns both columns and excludes the prefix from word lookups.
Existing PDF pages miss the server cache once when next requested.

`/vision` also accepts `refresh: true`, used by Re-recognize: skip the cache
read, call the model, and write the new answer over the cached one. The normal
`cache` default still reads first; `cache=false` bypasses both the cache read
and the cache write.

**The PDF prompt gained the explicit emphasis rule on 2026-12-14.** The image
reader's prompt already named `**bold**`, `*italic*` and `***both***`; the PDF
prompt did not, and a PDF page whose italic artwork titles rendered flat showed
it was missing. `IMAGE_OCR_PROMPT` now sends the same rule on both web and
mobile (one shared constant). PDF page results are keyed by prompt + image, so
every existing PDF page misses the server cache once and is re-OCR'd; there is
no stored client-side PDF page Markdown to migrate. The image-reader prompt is
unchanged, so `IMAGE_READER_OCR_PROMPT_REVISION` stays 5.

Vision results are cached server-side by `/vision` (keyed by prompt + image
bytes), so re-opening an image is instant and free. The image reader's prompt
changed when the mandatory title line was added, so image-reader entries created
with the older prompt miss once and are re-OCR'd; PDF page entries are
unaffected by that earlier change.

Because the prompt now names the L2, each language's images cache separately and
re-read once more after this revision. The clients also treat a **stored result
from before this revision as stale**: the persisted gallery records the prompt
revision each result was produced under, and an entry whose revision is older is
re-OCR'd when it is next opened, replacing the multilingual text it still holds.
PDF page entries are still unaffected (`IMAGE_OCR_PROMPT` is unchanged).

**Revision 4 adds the emphasis rule**, so every stored image result from
revisions 1–3 is treated as stale and re-OCR'd the next time it is opened (same
mechanism, same `hasCurrentText` check) — pre-4 text holds no emphasis ranges and
can only gain them by being read again.

**A shelf row's text is current-revision text (revised 2026-12-10).** The row
carries `ocr_markdown` but no revision, and every upload writes
`hasCurrentText(entry) ? entry.md : ''` — so a non-empty row value was produced
under the current prompt by construction. A download therefore stamps it with
`IMAGE_READER_OCR_PROMPT_REVISION` instead of leaving it unstamped. Left
unstamped, `hasCurrentText` read the row's text as stale, so:

- on **mobile** nothing started the OCR at all (the download set the text and
  moved on), and the pane sat on "Recognizing text…" **forever** — the spinner
  with no request behind it, reported from release 3.14;
- on **web** the post-restore effect noticed the stale text and re-ran
  `/vision`, so a download paid for the OCR again and overwrote the text it
  already had (ADR-0058 decision 8 exists to avoid exactly that).

Both apps now stamp it. The residual case — a row written by a build older than
revision 3, whose text holds every language in the image — is displayed rather
than re-read, because the row carries nothing that could date it. Carrying an
`ocr_revision` column on `user_book_files` (and in `ShelfItem`) is the follow-up
that would let a client date a row properly; it is not needed for this fix.

**The pending pane always has a request behind it (mobile, revised 2026-12-10).**
Web already had an effect that started the OCR for the selected image whenever it
held no current result; mobile only did so at creation and on selection, which is
how the download could leave it pending. Mobile now has the same effect, so any
entry left pending — a restored entry whose text predates the revision, or one
nothing else picked up — is read instead of spinning.

## i18n

Keys: `title.image_reader`, `msg.drop_images_here`, `msg.image_reader_supported`,
`msg.image_reader_empty`, `msg.image_reader_ocr_error`,
`msg.no_image_in_clipboard`, `msg.paste_image_here`,
`action.select_images`,
`action.paste`, `action.re_recognize`, `msg.re_recognize_limit`. (All locales.)

The thumbnail sidebar (§ Shelf) and its toggle reuse the standard reader keys
rather than adding new ones: `label.images` (panel title), `action.show_sidebar`
(narrow-screen toggle), `action.collapse_sidebar` / `action.expand_sidebar`
(wide-screen toggle), and `msg.loading` for the retrieval indicator.

Low-quality images (§ Low-quality images): `msg.image_reader_low_quality_title`,
`msg.image_reader_low_quality_body`, `action.use_anyway` ("Use it anyway", next
to the existing `action.cancel`).

Mobile-only keys (the source menu): `action.take_photo`,
`action.photo_library`, `action.choose_files`, and
`msg.camera_permission_denied`. `action.select_files` ("Select files") is the
previous label for the same buttons — it stays in the CSV but the image readers
no longer use it.

The in-progress spinner uses `msg.recognizing_text` ("Recognizing text…") on all
three vision-OCR call sites — mobile image reader, web image reader, and the web
PDF page→markdown panel — because that is what is actually happening while the
model reads the image. (`msg.making_words_interactive`, "Making words
interactive…", is the older wording; it is no longer used by the OCR spinners
but is kept in the CSV.)

The OCR failure state uses a localized, user-safe message on both apps.
A known offline failure shows the offline icon and localized connection or
mobile Offline Mode guidance. Timeouts use localized timeout copy; other
failures use `msg.image_reader_ocr_error`. Technical diagnostics remain in
logs, not in the reader UI. Retry runs against the same selected image;
already-recognized text and Original View remain available.

A failed **shelf sync** uses the same shape (mobile, revised 2026-12-10):
`msg.sync_failed` with an untranslated line under it naming the HTTP status, the
server's code and the step that failed
(`HTTP 413 — file_too_large · uploading the bytes`), or the caught error.
A recognized offline failure instead uses localized Offline Mode or reconnect
guidance without that raw detail. For other shelf failures, a Release build
prints no console output, so the message alone ("Couldn't sync this
item") left a report with nothing to act on. On both apps the notice is cleared
when another image is selected, and on mobile the detail is too — a notice
describes the last thing that happened, and a leftover one read as if opening
the newly picked image had failed. That line exists so a
Release-build failure can be reported from a screenshot without a device-console
capture. Both apps show it, and both draw an `action.retry` button under it:
retrying re-runs the OCR for the image that is already loaded, so a failure
never means picking the photo again.

## A gallery or image that can no longer be read

- **Gallery**: the gallery is a single IndexedDB record holding every image's
  base64 data, so it is a large value — and Chromium keeps large values in a
  separate file that disk-cleanup tools delete, after which the record can never
  be read again (`NotReadableError: Data lost due to missing file…irrecoverable`).
  A failed restore reports `msg.failed_to_load_images` ("Couldn't load images."),
  logs on the error channel, and leaves the reader usable; the next gallery save
  overwrites the dead record, so the reader recovers by itself. A failed **save**
  is reported too (the in-memory gallery keeps working, but it will not survive a
  refresh).
- **Images**: a file that cannot be read when picked or dropped is counted and
  reported (`msg.failed_to_load_images`) instead of being dropped in silence, and
  the readable files in the same selection are still added (`allSettled` on
  mobile, `allSettled` on web).
- **OCR**: preparing an image (`downscaleImage`) has its own deadline on mobile
  (30 s) because the 90 s request timeout does not cover it — a hung native
  manipulator used to leave the image "converting" forever. A failed OCR is
  **retryable in place** on both apps: the image stays selected and
  `action.retry` re-runs the request against the loaded copy, so a failure never
  asks the user to re-pick the file. An image whose OCR returns only a title
  heading renders that heading as its body instead of a blank reader.

## Logging

Gated: web `epubLog` (flip `EPUB_LOGS_ENABLED`), mobile `log` / `logwarn` /
`logerr` (app-wide `LOG_LEVEL`). Logs the **exact prompt sent** to `/vision` and
the **full markdown response** (in addition to its length, the extracted title,
and the downscaled payload byte size), so OCR reflow/accuracy issues can be
confirmed directly from the logs.

For request failures the mobile path logs on the **error channel** — which
prints in a Release build, where `LOG_LEVEL` defaults to 1 — the resolved
`PYTHON_API_URL`, the encoded payload size, the HTTP status, the server's
`message`, and the first 300 bytes of the body. Each payload-ladder attempt
(size, format, quality, byte count, budget) is logged on the info channel.

Web logs the same request failure on the app-wide error channel (`logerr`, not
the default-off `epubLog` gate): the HTTP status, the server's `message`, and
the first 300 bytes of the body — an empty 200 is reported too, since that is
what "recognized nothing" actually looks like in the response.

A failed **shelf upload** is logged on the error channel as well (mobile
`use-shelf.syncImage`, revised 2026-12-10), with the stage it died at
(`refreshing the row` / `asking whether to upload` / `uploading the bytes` /
`refreshing the shelf`), the HTTP status, the server's `code` and the reason
string — and the part upload now reads the failed response's body for its
`code` (`413`, `415 file_type_mismatch`, `418`/`502` from the gate, `429` from
the limiter). It used to log on the info channel, which a Release build never
prints, so an upload that failed on a device — the only report there was — left
no record anywhere; the on-screen `detail` line above is that record now.
Nothing about the failure removes the image: it stays in the gallery, marked
*Upload failed*, and the automatic retry (SPEC-130 § Import) still applies.

Paste is logged on the same app-wide channel, so a device-only paste failure can
be diagnosed from the logs: whether `navigator.clipboard.read` exists, the
`types` of every clipboard item returned, which branch produced the image
(`api` / `html-data-url` / `paste-event`), and — for a paste event — the
`items` kinds/types and `files.length`. A `clipboard.read` that throws is logged
on the error channel with its error name and message. See § Revision, 2026-12-06.

## Verification

- Load images via picker / drop / paste (OS file-open is unimplemented) →
  thumbnails appear, the first new image opens **and starts OCR immediately**
  (no thumbnail tap needed), and blocks render in the paginated reader.
- Paste with an image on the clipboard: the Paste button adds and OCRs it
  through `navigator.clipboard.read()` (the log says `image via api`). Where
  that API returns no image — iOS Safari does not expose image types — the
  inline **paste box** opens with its caret placed; tapping the box and
  choosing **Paste** adds the image (the log says `image via inserted <img>`),
  and a clipboard with no image reports `msg.no_image_in_clipboard` in the box.
  The box must be tapped, not long-pressed: a long-press starts a page text
  selection, whose menu has no Paste item.
- A camera-roll photo (HEIC) or a macOS screenshot (TIFF) that reaches the page
  through the picker or a drop is converted to PNG/JPEG by the downscale step;
  `msg.image_reader_supported` still lists only the four web-safe types, which
  are the ones every browser can decode.
- The in-progress indicator reads "Recognizing text…".
- A failed `/vision` call (HTTP error, empty response, or timeout) shows
  localized OCR guidance, with technical details kept in logs — never a blank
  reader.
- The Retry button in that failure state re-runs OCR for the same image and
  turns back into the "Recognizing text…" spinner — no file picker, no
  re-selecting the thumbnail.
- Title bar shows the LLM-generated title — not the filename — even for an
  image with no visible document title (`# <title>` first line of the OCR); the
  sidebar label and the saved-word context use the same title.
- Sidebar collapses on desktop / sheets on mobile; the add-next tile adds
  images. On a phone the sheet starts **closed** — the reader opens on the OCR
  text — and the header's toggle opens it; on a tablet (≥ 1024 px) the panel is
  open beside the text and the same toggle collapses it. The title bar holds no
  select/paste button on either app (they are in the add-next tile).
- Preview opens on clicking the current thumbnail; click/pinch zoom + drag pan.
  The preview sits above the reader and closes back to it; on a phone the sidebar
  sheet is closed first (a second RN `Modal` cannot present over a dismissing
  one).
- Gallery persists across navigation/refresh on both apps (web IndexedDB,
  mobile AsyncStorage + files, § Persistence).
- With an image open, the chrome uses the EPUB pattern: centered muted title,
  muted page counter, Show toolbars and Close; the bottom bar starts hidden.
  Close returns to the image shelf.
- The image reader's home is a horizontal justified shelf of image tiles with the last item
  a dashed drop/upload block; the in-reader thumbnail band follows full
  toolbar visibility and has no separate Show pages or Contents button.
- Re-recognize appears in the bottom bar, replaces the current text with the
  fresh OCR result, and allows 3 attempts per image on that device before
  disabling (accessible label `msg.re_recognize_limit`).
- Typecheck both apps (`apps/web`, `apps/mobile`).

## Revision

- **Shelf home, no carousel (2026-12-15).** The image reader's home is now a
  horizontal justified shelf of image tiles with a dashed drop/upload block last; opening a
  tile shows the reader and Close returns to the shelf. The in-reader thumbnail
  sidebar/carousel and Show pages button are gone. The reader keeps its page
  counter/prev-next controls over the shelf order and its Refresh button.
- **The thumbnail sidebar follows the chrome (2026-12-15).** While an image is
  open, the sidebar is hidden whenever Show toolbars is off (web and mobile,
  wide and narrow), and returns when the chrome is shown; the bottom bar's
  Thumbnails button toggles it while visible. The empty/placeholder reader
  (no image selected) keeps its title-bar sidebar because it has no immersive
  chrome.
- **Re-recognize (2026-12-14).** Both readers gained a bottom-bar Re-recognize
  button that forces a fresh `/vision` call (`refresh: true`, which replaces the
  cached answer) and replaces the current image/page text. A local, per-device,
  per-image budget allows 3 attempts before the button disables; the image
  counter lives on the gallery entry, PDF counters live in local storage keyed
  by book + page. Governs § Re-recognize and § Cache.
- **Immersive chrome, no Close (2026-12-14).** The image reader adopts the EPUB
  reader's chrome (SPEC-085) on web and mobile: the global app header and bottom
  bar start hidden, the title is centered and muted, a muted page counter sits
  at the bottom, and Show toolbars toggles the chrome. The bottom bar's
  thumbnails button replaces the old title-bar toggle. The image reader keeps
  its documented **no Close button** — the PDF reader alone adds Close; leaving
  the image reader uses the normal back stack. This applies to both apps.
- **Mobile gets a full-size, zoomable preview (2026-12-10)**: tapping the image
  being read opened nothing on mobile — the picture was only ever visible as a
  sidebar thumbnail, while the PDF reader had had a zoomable preview since
  SPEC-089. The image reader now opens the **shared `ZoomableImage`** in an RN
  `Modal` (tap 1× ↔ 2×, pinch to 4×, drag to pan), at full resolution. The tap
  rule is web parity: the current thumbnail previews, a different thumbnail
  selects. On a phone the sidebar is an RN `Modal` too, so the sheet is closed
  and the preview presented once it has gone (`PREVIEW_PRESENT_DELAY_MS`).
  Governs § Preview & zoom and § Verification.
- **Mobile gets the web layout: the gallery moves into the sidebar
  (2026-12-10)**: the mobile image reader drew the gallery as a horizontal
  thumbnail rail across the top of the screen. It now renders the **shared
  `Sidebar`** the web reader uses: one column of full-width, aspect-correct
  thumbnails on the right, closed by default behind the header's sidebar toggle
  on a phone and a persistent collapsible panel from 1024 px up, with the
  retrieval indicator, the remove ×, the "not synced" retry marker and the
  dashed add-next tile. Select images / Paste moved out of the title bar into
  that tile — where the web reader has kept them since the sidebar revision —
  and the empty reader keeps its own placeholder buttons. Governs § Shelf and
  § Verification.
- **One spinner and one highlight while a cloud image downloads
  (2026-12-10)**: tapping an online-only image showed **two** spinners in the
  sidebar — the retrieval tile at the far left (it was conditioned on
  `shelf.loading || downloadingSha`) and the tapped card's own overlay — and the
  highlight stayed on the previously selected image until the download
  finished, so the spinner appeared to belong to the thumbnail after it. The
  retrieval tile is now the empty-and-still-loading state only, and the tapped
  card takes the highlight the moment the download starts (both apps; the
  previous image is not drawn as current while a download is pending).
  Governs § Shelf and § Empty state & selection.
- **A shelf image no longer spins forever, and a failed upload says why
  (2026-12-10)**: the upload's root cause was found the same day on a device —
  Expo's `fetch` rejected the multipart part the mobile client built, so nothing
  was ever sent; see [SPEC-113 § The native part shape](../specs/113-user-file-store.md#the-native-part-shape--expos-fetch-not-react-natives-2026-12-10).
  The `detail` line under `msg.sync_failed` is what named it. three defects from release 3.14.0, reported from a device. (1)
  Tapping an online-only image downloaded it and stopped: the row's OCR text was
  stored without its prompt revision, `hasCurrentText` therefore read it as
  stale, and the pane waited on an OCR nothing had started — the
  "Recognizing text…" spinner never ended (mobile; web re-ran `/vision` instead,
  paying for text it already had). The text is now stamped, and mobile gained
  web's effect that starts the OCR for any selected image with no current
  result. (2) A failed upload reported only `msg.sync_failed`, with the reason
  on the info channel — invisible in a Release build. It now shows and logs the
  status, the server's code and the failing step (`HTTP 413 — file_too_large ·
  uploading the bytes`), the part upload reads the failed response's `code`, and
  the notice is cleared when the image is switched. (3) OCR of an image whose
  row is gone refreshed metadata for a row that no longer existed (`404`), which
  could never succeed and left the image unsynced with no way back; a `404` now
  falls through to a real upload. Also fixed: a shelf download was stored with
  a `.jpg` name whatever its MIME (`extForMime` parsed only `data:` URLs), and
  the retry path uploaded text an older prompt had produced.
- **OCR limited to the L2 (2026-12-06)**: the prompt used to say "transcribe ALL
  text written in this image", so a multilingual image returned text in every
  language it contained and the tokenized reader filled with languages the user
  is not learning. The image reader now builds its prompt with the L2's English
  name (`imageReaderOcrPrompt(l2Name)`) and keeps only L2 text: a block wholly in
  another language is dropped, a block that mixes the L2 with a foreign word or
  quoted term stays as-is, and the generated title line remains in the image's
  main language. An image with no L2 text OCRs to its title line only and
  renders that heading as its body. Script-based post-filtering was rejected —
  it cannot separate French from English. Gallery entries read before this
  revision are marked stale and re-OCR'd on next open (§ Cache). The
  language-agnostic `IMAGE_READER_OCR_PROMPT` constant stays (its title line is
  now language-neutral) and `imageReaderOcrPrompt` decorates it.
- **Pasting a photo on iOS works — in a *richly editable* box (2026-12-07)**:
  supersedes the entries below, and corrects a wrong turn taken earlier the same
  day. What is true, from WebKit's own
  `supportedPasteboardTypesForCurrentSelection`
  (`Source/WebKit/UIProcess/ios/WKContentViewInteraction.mm`):

  ```objc
  if (editorState.selectionIsNone) return nil;              // no caret → no menu
  if (editorState.isContentRichlyEditable)
      return supportedRichTextPasteboardTypes();            // richTypes += UIPasteboardTypeListImage
  return supportedPlainTextPasteboardTypes();               // no image types
  ```

  So **image types are offered for rich editing only** — a `<textarea>` or
  `<input>` gets no Paste item for a copied photo, while a `contentEditable`
  does. Two consequences decided the implementation:

  1. **The box must hold a caret.** `selectionIsNone` returns `nil`, i.e. no
     edit menu at all. The dialog therefore focuses the box itself
     (`onOpenAutoFocus` on the dialog content, overriding Radix's default focus
     on the close button). Without that, a long-press on the box falls through
     to the *page* selection menu — Copy / Look Up / Translate / Search / Search
     Web, **no Paste** — which is exactly the dead end reported from an iPad.
     The instruction says **tap** the box, not long-press: a long-press starts a
     text selection, whose menu also has no Paste.
  2. **The image arrives as an inserted element, not as a clipboard file.** iOS
     delivers a pasted photo by inserting `<img src="blob:…">` into the editable
     (WebKit bug 176986 replaced the old unreadable `webkit-fake-url` with a
     Blob URL), and `clipboardData` may carry no file at all. So when the paste
     event has no image file, the handler leaves the default alone (calling
     `preventDefault()` would discard the insertion) and reads the `<img>` on
     the next task, fetching its `blob:` URL back into a `File`
     (`imageFileFromSrc`). The box is then emptied so the next paste starts
     clean. When a browser *does* put the file on the event, that takes
     precedence and the insertion is suppressed.
  3. **The box is inline, not a modal.** It first shipped inside a Radix
     `Dialog`, which dismissed itself on the box's own first touch:
     `dismissableLayer.pointerDownOutside` fired with a target outside the box,
     so the dialog tore down and took the edit menu the user was reaching for
     with it (confirmed from the device log). Guarding the dialog's
     `onFocusOutside` did not help — the dismissing path was the pointer path.
     An editable that has to receive an OS paste gesture now sits in the page
     flow, with no overlay, no focus trap and no outside-tap dismissal: the
     Paste button opens it in the main column, it closes with its own × button,
     and `Select images` remains beside it. Its caret is placed inside the
     button's click handler (a later programmatic focus is not a user gesture,
     and no caret means no Paste item).

  An earlier revision the same day concluded from the same iPad report that
  pasting an image is impossible on iOS and removed the box, hiding the Paste
  button. That was wrong: the pasteboard *can* reach a rich editable, and the
  failure was the missing caret plus reading the payload from the wrong place.
  The removal is reverted; the Paste button is offered on every platform.

  Two related points that stand. (1) The window `paste` listener and the
  `text/html` `data:` fallback stay: they are what makes Ctrl/Cmd+V work on
  desktop. (2) **Format was a separate, real limitation** — `isSupportedImage`
  accepted only PNG/JPEG/GIF/WebP, so the HEIC a camera roll hands over and the
  TIFF a macOS screenshot can carry were refused with the same "no image"
  message, which reads like the paste failing. Ingest now accepts
  HEIC/HEIF/TIFF/BMP and relies on the canvas downscale step to re-encode them
  for `/vision`; a type the browser cannot decode (TIFF in Chrome) ends in the
  normal "couldn't load images" notice. `msg.image_reader_supported` still lists
  the four web-safe types.
- **Paste works on iOS Safari (2026-12-06)**: the Paste button read the clipboard
  only through `navigator.clipboard.read()`. That is reliable on desktop
  Chromium and Android Chrome but **not on iOS Safari**, which commonly exposes
  no `image/*` type or rejects the read — so a photo copied in the Photos app
  produced "No image found in the clipboard" and paste never worked on iOS. The
  button keeps the Clipboard API as its first attempt and additionally reads an
  embedded `data:` image out of a `text/html` clipboard payload; when neither
  yields an image it opens a **paste box** instead of reporting failure (its
  corrected behaviour is described in the 2026-12-07 entry above — the box as
  first shipped had no caret and read the payload from the wrong place, which is
  why it appeared to be a dead end on an iPad). Logging: whether
  `navigator.clipboard.read` exists, every clipboard item's `types`, and which
  branch produced the image (`api` / `html-data-url` / `paste-event` /
  `inserted <img>`); a thrown
  `clipboard.read` is logged on the error channel with its error name and
  message.
- **LLM-generated image title (2026-11-01)**: the image reader no longer falls
  back to the file name for a normal image. `IMAGE_READER_OCR_PROMPT` (new,
  `packages/shared/src/markdown/vision.ts`) now opens with a **mandatory**
  `# <title>` line — the visible document title when the image has one,
  otherwise a short descriptive title in the image's own language, at most 8
  words — and the reader extracts it for the title bar, the thumbnail label and
  the saved-word context. The title line is the **single deliberate exception**
  to "output only the text in the image" (the previous spec text forbade any
  added text and made the title optional); everything after it stays strictly
  literal. Verified against `/vision` on two generated images: a Chinese
  paragraph with no title → `# 一段中文短文` + the exact paragraph, and a receipt
  → `# EXAMPLE CAFE` + its rows. The PDF page→markdown path keeps the title-less
  `IMAGE_OCR_PROMPT`, which was refactored onto the shared body fragments and
  verified **byte-identical**, so its `/vision` cache entries are unaffected;
  image-reader cache entries made with the old prompt miss once.
- **Retry without re-selecting; web failures no longer blank (2026-11-01)**:
  (1) The OCR failure state on both apps now carries an `action.retry` button
  that re-runs the OCR for the already-loaded image, so a failure never means
  picking the photo again. (2) **Web swallowed a non-OK or empty `/vision`
  response into empty markdown** (`res.ok ? await res.json() : null` → empty
  body, `error` never set) — the same bug mobile had fixed on 2026-10-01 — so a
  web OCR failure presented as a **blank reader with nothing to retry from**.
  Web now reports the failure with the same HTTP status + server-message
  `detail` mobile shows, and aborts the request after 90 s (`OCR_TIMEOUT_MS`).
  (3) Both apps hold an **in-flight set** so one image cannot start two OCR
  requests (a fast retry tap or a thumbnail tap racing the first request), and a
  **title-only** OCR result renders the extracted heading as the body instead of
  an empty reader.
- **OCR starts on paste/pick; failures are reported (2026-10-01)**: three bugs
  fixed together. (1) `append` called `runOcr` with only an id, and the lookup
  went through `imagesRef`, which only catches up with `setImages` on the next
  render — so the immediate OCR no-op'd and the image sat unread until the user
  tapped its thumbnail; `runOcr` now takes the entry from the caller and an
  in-flight set prevents a duplicate request from a fast tap. (2) A non-OK
  `/vision` response was swallowed (`res.ok ? … : null` → empty markdown) and
  left a **blank reader with no error**, which is how the mobile Release-only
  failure presented; non-OK/empty responses now set the error state with an
  HTTP status + server-message detail, the request is aborted after 90s, and
  the failure is logged on the error channel (visible in Release, where the log
  level defaults to 1). (3) **Release-only OCR failure root cause**: the
  production front end drops a request body of ~2.5 MiB or more — a `/vision`
  POST that big returns `400 Missing image (base64 data URL)` because the
  truncated body never parses as JSON — while the Debug build's localhost Flask
  accepts any size. Mobile's lossless-PNG-for-text encoding at 1600px can
  exceed that, so the mobile encoder now enforces
  `IMAGE_OCR_MAX_PAYLOAD_BYTES` (see § Vision pipeline). Verified by direct
  request against production (2.54 MB body → 500 from the model; 2.62 MB body →
  `400 Missing image`; the same 2.62 MB body against local Flask → parsed
  normally).
- **Spinner wording**: the vision-OCR spinner now says `msg.recognizing_text`
  ("Recognizing text…") instead of `msg.making_words_interactive` ("Making words
  interactive…") on all three call sites (mobile image reader, web image
  reader, web PDF panel).
- **"Select images" + a mobile source menu (2026-10-01)**: the buttons that load
  images are labelled `action.select_images` ("Select images") on web (empty
  state + sidebar add-next tile) and mobile (empty state + reader header) — they
  only ever accepted images. On mobile the button now opens a source menu
  (`ContextMenu`, given a labelled custom trigger via the new `trigger` prop)
  with Take Photo / Photo Library / Choose Files, the three choices a Safari
  file input offers. This adds the native module `expo-image-picker` (with
  `microphonePermission: false`) plus `NSCameraUsageDescription` /
  `NSPhotoLibraryUsageDescription`, so the mobile app needs a **native rebuild**
  — `pod install` then `scripts/dev-build.mjs ios-device` for a dev build, and a
  normal archive for a store build. `mimeFor()` no longer reports a HEIC file as
  `image/webp`, and picker assets use the `mimeType` the system reports.
- **Retroactive spec**: written to describe the as-built standalone image
  reader (routes, entry surfaces, vision pipeline incl. downscaling, LLM title,
  block-breaking, sidebar, preview/zoom, persistence, i18n, logging). Supersedes
  the image-reader notes previously folded into SPEC-089.
- **Reflow, no line fragmentation**: the OCR text now reflows instead of
  rendering one block per visual line. The model already emits
  blank-line-separated paragraphs with soft-wrap lines, so the reader keeps a
  block's soft breaks inside one paragraph (mobile `parse-markdown.ts` only
  folds single `\n` for genuinely flat plain text) and the unused
  `normalizeVisionMarkdown` force-split (which split every OCR line into its
  own block) was removed.
- **Log prompt + full response**: the image-reader OCR path logs the exact
  prompt sent to `/vision` and the complete markdown returned (plus length,
  title, and payload size).
- **Prompt wording (no extra text + cross-platform reflow)**: the shared
  `IMAGE_OCR_PROMPT` (packages/shared/src/markdown/vision.ts) was tightened.
  It now (a) forbids any text beyond the image's own words — no intro,
  summary, description, translation, guesses about blurry/cut-off text,
  page/panel numbers, panel/sound-effect labels, or a code fence wrapper
  (previously the model could add e.g. a parenthetical "(or something
  similar, cut off at bottom)" on a receipt or per-panel/labels annotations
  on a manga); and (b) reflows each element (paragraph, sentence,
  receipt/list/menu row, caption, speech bubble) into **one continuous line**
  with blank lines between elements, so a sentence that wraps across several
  image rows renders as one line and reflows on both web and mobile. This
  replaces the earlier "soft line breaks inside a block + the reader collapses
  them" strategy, which reflowed on web but fragmented on mobile because the
  React Native reader preserves `\n`. Downscale quality constant was
  `IMAGE_OCR_QUALITY = 0.9` (was documented as 0.82).

## Revision (2026-12-11) — Emphasis: the model, not the renderer

**Reported:** italics never appear in the image reader, even when the photographed
card clearly has them (e.g. a museum card whose first line is bold and whose last
word is bold-italic). The question was whether the model drops the emphasis or
the client fails to render it.

**Answer, measured:** the client renders it — `parseMarkdownBlocks` turns
`**bold**` / `*italic*` / `***both***` into `formats` ranges, `TokenizedText` maps
them onto tokens, and the native ruby paragraph applies the italic trait — while
the **model emitted no emphasis at all**. Reproduction with the real
`imageReaderOcrPrompt('Spanish')` against the local `/vision`, same image, same
`/vision` cache settings:

| Prompt | Markers in the OCR markdown |
|---|---|
| revision 3 (shared "preserve meaningful Markdown" line) | `**` ×0, `*` ×0 |
| revision 4 (explicit emphasis rule) | `**bold heading line**`, `(*Diodon hystrix*)` |

So the fix is a prompt change (§ *Vision pipeline* step 3) plus the revision bump
that makes stored text re-read (§ *Cache*). Two limits are recorded rather than
hidden: a bold-italic word **inside** an already-bold line can still come back as
plain bold (the model does not attend to the slant in that case — an extra nested
emphasis instruction was tested and did not change the output). The PDF prompt
now gets the same explicit emphasis rule too (2026-12-14); see § Vision
pipeline step 3 and § Cache.

### Toolbar revision (2026-12-16)

On both platforms, PDF and image text views move Refresh into More as
**Recognize text again**, retaining the existing limits. PDF **Contents**
opens the outline, falling back to a numbered page list including on Android.
This supersedes the earlier separate Refresh button and omitted empty TOC.

### Original view (2026-12-16)

With toolbars hidden, Show page (PDF) or Show image (photo) opens the
original in place. Show clean text returns to the same source in the interactive
reader. The current PDF thumbnail also enters this view, replacing its modal.
Keep the existing image shelf preview independent.

### Original navigation (2026-12-16)

Fit the source inside the available viewport. Pinch to zoom and pan while
zoomed. On web, the shared original-view component also consumes two-finger
trackpad scrolling while zoomed, panning within the image bounds instead of
scrolling the surrounding page, as in the preview dialog above. Native touch
behavior is unchanged. At fit scale, swipe horizontally to move one source at a time.
A tap toggles toolbars. Show the source number, previous/next and jump
controls. PDFs show the thumbnail strip with the toolbars and retain Contents.
Omit translation and the OCR
menu. Browsing originals saves the selected source and defers new recognition
until Show clean text. Use the existing renderers (ADR-0061).

The persistent reader action row follows the header animation and changes Show toolbars to Hide toolbars when expanded, per the latest SPEC-085 revision. This supersedes older chrome-only positioning described above.

### Full-height original view (2026-12-21)

PDF Page View and Image View fill the available viewport on web and mobile.
Fit the original aspect ratio inside the frame without cropping; overlays do
not reduce the frame or cause the document to jump when chrome opens. Float
the shared animated reader controls and the bottom toolbar above the preview.
Place the page/image counter in a non-interactive badge at the lower-right
of the fitted image, respecting safe areas. Show it with the floating
actions; when chrome is open, lift it clear of the bottom toolbar as
specified in SPEC-085. Preserve
text-view margins, zoom, swipe, and blank taps. Direct PDF word taps remain a
web-only prototype.

### 2026-12-24 — ordered image gallery and upload controls

Web and native arrange photos left-to-right, then down to the next row, preserving
chronological import order and intrinsic aspect ratios. The last item is a
dashed upload card, with a separate row when it would otherwise be too small.
Empty and populated shelves use the same book-reader-style upload prompt,
format chips appropriate to the decoder, Browse, and Paste. Originals may be
larger than the automatic compressed-copy size ceiling. Paste on web first reads
the clipboard directly, checking usable image types and embedded data images;
only unavailable, denied, or image-less clipboard reads open the editable
fallback. Ordinary Cmd/Ctrl+V remains direct. Native uses the OS clipboard.

### 2026-12-24 — browser compression fallback

The web image reader uses the same encoded 2 MB OCR payload ceiling as native.
First use the preferred lossless PNG / high-quality JPEG at up to 1600 px;
only when that output is too large, try high-quality JPEG at the same
dimensions and progressively lower quality and dimensions. Transparent
images first try smaller PNGs; a necessary JPEG fallback composites on white.
The source remains untouched for local preview, and the server's own 2 MB
decoded-file admission guard remains unchanged. Legacy shelf SHA backfill
recognizes the previous uncapped encoding to avoid duplicate cloud entries.
The shared browser encoder also protects PDF-page OCR requests from truncation.

The upload tile omits the compressed file size limit, which remains enforced. Web shows an operating-system-specific ⌘V or Ctrl+V hint beneath Browse/Paste; native retains its system Paste action.

### In-reader thumbnail band and stable clean text (2026-12-24)

Match the PDF toolbar on web and mobile: horizontally scrollable 72 × 96
image tiles in a 112px/pt strip just above the bottom navigation, visible only
with full toolbars. Preserve aspect ratio; highlight and center the selected
image. Use chronological shelf order (local and online-only); selecting another
tile navigates to that image, and selecting the current tile opens Image View.
The band does not include the upload tile, remove buttons, or a Contents
control. Search, translation and recognition remain available. Image View and
Clean Text share the same band; selecting originals does not trigger OCR.
Reserve the full band height in Clean Text even with toolbars hidden, as with
the rest of the immersive chrome, so showing/hiding the band cannot change
the text viewport, wrapping, scroll position or vertical centering.

The immersive Image Reader fills the same outer frame as the PDF reader.
Only the shared reader measure applies text insets; the shelf retains its
own margins, but the reading view must not add a second max-width wrapper,
side padding, or bottom padding around the thumbnail and navigation bars.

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
