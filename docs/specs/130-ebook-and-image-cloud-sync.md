# SPEC-130: Ebook and Image Cloud Sync — shelf, offline copies, dedupe, Pro shelf limit

## Metadata

- **Spec ID**: SPEC-130
- **Feature**: Ebook and image reader content sync. Books and images the user adds are
  uploaded to the user's private store during import, appear on every device as online-only
  entries, and can be made available offline per device (Dropbox-style). The server dedupes
  by SHA-256 per user. Free users keep 3 ebooks and 3 images per language on the shelf; Pro
  users keep 50 of each per language.
- **Status**: **in progress (2026-12-05).** ADR-0058 accepted; decisions D1–D10 and all four
  follow-ups resolved. Backend, shared packages and **web** are implemented (§ Implementation
  Status). **Mobile is not implemented**, including Phase 0 (the persisted mobile image shelf), and
  no host round-trip probe has been run. One question is open: whether removing a book on one
  device removes it everywhere (§ Open Questions 1).
- **Created**: 2026-12-05
- **Updated**: 2026-12-05 (decisions D1–D10 recorded)
- **ROADMAP Phase**: Phase 5 (Content Features — Reading); the store it builds on is cross-cutting
- **Governing decisions**: [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) (rev. 1–4, the user-file store), [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) (pro gating)
- **Builds on**: [SPEC-113](113-user-file-store.md) (private store, chunked upload, `Range`, ownership), [SPEC-065](065-epub-progress-sync.md) (per-book progress rows, `epub_book` sync entity), [SPEC-053](053-mobile-offline-mode.md) (mobile sync engine), [SPEC-090](090-image-reader.md) (downscaled OCR copy, OCR cache)
- **Amends (superseded in part by ADR-0058 — see § Documentation Impact)**: SPEC-065 § Non-Goals ("no EPUB binary upload", "remote-only bookshelf entries in v1"); SPEC-053 Phase 2 (EPUB shelf local-only); SPEC-113 § Future kinds (reader content "local-only … not planned"); SPEC-085 / SPEC-089 / SPEC-090 persistence sections; ADR-0053 decision 11 ("file storage is bounded by retention policy, not by plan"); ADR-0034 D5 ("paywalling core content: rejected")
- **Related**: [SPEC-082](082-mobile-web-parity-reader-subs-sync.md), [SPEC-049](049-mobile-feature-parity.md), [ADR-0049](../adr/0049-unreadable-epub-record-recovery.md) (unreadable-file recovery), [SPEC-041](041-delete-account.md) (account deletion), [AGENTS.md](../../AGENTS.md) § Pricing Tiers

## Documentation Verdict

Recorded per document, per the docs-first change workflow (rule 1).

| Document | Verdict | Passage | Consequence |
|---|---|---|---|
| [SPEC-113](113-user-file-store.md) § Overview, § Non-Goals, § Future kinds | **Silent on ebooks/images as kinds; contradicts "reader content stays local-only" as a plan** | "Moving it server-side is a feature … supersedes parts of SPEC-085/089/090/053"; "Hosting user-supplied books also raises a copyright question" | Ebook and image sync is the feature SPEC-113 deferred. This spec uses the store's mechanism unchanged and adds two kinds. Copyright: D3 (accepted: private, owner-only). |
| [SPEC-065](065-epub-progress-sync.md) § Non-Goals | **Contradicts** | "**No EPUB binary upload.**" and "**Remote-only bookshelf entries in v1.**" | This spec requires both. SPEC-065 is amended to point here. |
| [SPEC-065](065-epub-progress-sync.md) § Dedupe / `bookId` | **Consistent with D1 (SHA-256)** for the server sync key. **Mobile's local id is `md5-…`** (`apps/mobile/hooks/use-epub.ts`) and must migrate. | SPEC-065 § Dedupe: `bookId` = SHA-256 of bytes | Mobile migrates its local id to SHA-256 (§ Migration). |
| [SPEC-053](053-mobile-offline-mode.md) Phase 2 | **Contradicts** (EPUB shelf local-only) | SPEC-065 § Context repeats it | Amended with SPEC-065. |
| [SPEC-085](085-ebook-reader-interface.md) § Shelf / import | **Silent on upload; import pipeline is device-only** | Import = copy → parse → cover → save (mobile `importing` phase) | The import progress bar gains upload and hash stages (§ Import Progress). Unreadable-record recovery (ADR-0049) must cover remote-only books. |
| [SPEC-089](089-pdf-and-image-reader.md) | **Consistent (2026-12-10)** — mobile PDF exists on iOS (ADR-0061) | "Mobile PDF support was reverted" | D5 unblocked: a mobile PDF now uploads with `application/pdf`. A PDF downloaded on mobile is identified by its file name until the shelf row carries `format` |
| [SPEC-090](090-image-reader.md) § Persistence, § Vision pipeline | **Contradicts "sync works the same as ebook" on mobile** | "Mobile: **not persisted**" | Mobile image shelf must be persisted first (Phase 0). The OCR copy is the downscaled one, so the synced image is the downscaled copy (D4). |
| [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) decision 11 | **Contradicts for the shelf limit** | "Pro gating is content access, never a per-attempt or per-byte allowance. File storage is bounded by retention policy, not by plan." | A per-language **count** on the shelf is neither per-attempt nor per-byte. Accepted by product owner (D2); exception recorded in ADR-0058. |
| [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) D5 | **Contradicts if read broadly** | "Paywalling core content: rejected" | Accepted as a shelf-count exception (D2). Reading, opening and deleting stay free on every plan. Recorded in ADR-0058. |
| [SPEC-037](037-two-tier-remote-cache-offload.md), [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md), [ADR-0046](../adr/0046-china-blocked-third-party-hosts.md) | Consistent | Flask-only gateway; no client-addressable storage | Upload, download and delete all go through Flask. |
| [ADR-0043](../adr/0043-textbook-media-hosted-on-shared-host.md) | Consistent | Authored media is public; user files are not | User books are never on the public tree. |
| [AGENTS.md](../../AGENTS.md) § Pricing Tiers | **Gap** | No shelf limit listed | Added with the pricing copy (§ Pro Gate). |

**Undocumented in full:** the unified import progress bar, the first-enable prompt, the shelf
count limit, the per-language downgrade rule, and the image shelf on mobile. ADR-0058 covers the
policy items; the rest go into the spec amendments (§ Documentation Impact).

## Overview

Today a user's ebooks and images live only on the device they were added on. A book imported
on a laptop is not on the phone, and clearing browser storage loses it. This spec makes the
user's shelf follow them:

- **Importing** uses one progress bar per item. Books show a provisional cover and
  title before upload. Completion means the server confirmed the book.
- Other devices show the item as **online only**: listed, not downloaded. Tapping it downloads
  it (streamed through Flask) and opens it. The user can also choose **make available offline**
  from the action menu, which keeps a local copy on that device. A small green check marks items
  that have a local copy on this device.
- The server stores each file once per user, keyed by **SHA-256** of the bytes. Adding the same
  bytes again, under another name or on another device, never creates a second copy.
- Free users keep at most **3 ebooks and 3 images per language** on the shelf. Pro users keep
  **50 ebooks and 50 images per language**. The two pools are separate.

This spec is about **content** on the shelf. Reading progress is SPEC-065, unchanged except that
its `epub_book` rows are keyed by the same SHA-256.

## User Stories

- As a student, I want the books I read on my laptop to be on my phone, so I can keep reading on the train.
- As a student, I want to open a book on my phone without downloading the whole file, so the first open is quick and my storage is not filled.
- As a student on a plane, I want the books I marked "make available offline" to open with no network.
- As a student who imported the same book twice under different names, I want one copy on the shelf and one copy on the server.
- As a free user, I want to know exactly how many books and images I can keep per language, and to be shown the Pro option before I hit the limit.
- As an existing user upgrading to this feature, I want to decide whether my current books are uploaded or deleted, and to know exactly which ones before anything is deleted.

## Scope

**In scope**

- Ebook shelf sync on web and mobile: EPUB (both platforms) and PDF (web only; mobile has no PDF reader — SPEC-089).
- Image reader sync on web and mobile, with a persisted mobile image shelf as a prerequisite (Phase 0). The synced image is the downscaled copy used for OCR (D4).
- SHA-256 dedupe per user.
- One import progress bar covering copy, hash, upload and processing.
- Per-device offline availability and the green check.
- The first-enable prompt for existing books and images, with an over-limit rule.
- Per-language shelf limits, separate for ebooks and images: free 3, Pro 50.
- Advertising the limit wherever free and Pro are compared.

**Non-goals**

- **No sharing.** A file is visible to its owner only (SPEC-113 G2). No public links, no shared shelves. This is private storage, like a personal Dropbox.
- **No cross-user dedupe.** Dedupe is per user. Cross-user dedupe would reveal whether another user holds a file.
- **No text or highlight sync.** Notes, highlights and per-word state stay on the device (SPEC-065 § Non-Goals still applies to them).
- **Canonical ebook bytes.** EPUB and PDF are stored as uploaded (ZIP-wrapped EPUBs are unwrapped per SPEC-032). Web and mobile accept supported DRM-free FB2, MOBI and AZW3, convert them on the importing device to a reproducible EPUB, then store and sync only that EPUB. The same final bytes drive the book SHA-256, dedupe, and progress key. The existing upload size limit applies before and after conversion. Unsupported or failed conversions use the normal import error path; never upload the original in their place. Previously synced books are untouched; there is no bulk migration.
- **Images** are stored as the already-downscaled OCR copy (D4).
- **No server-side reading of content.** No parsing or indexing on the server. The OCR result is produced on the device and synced as text (D7).
- **No quota in bytes.** The per-kind byte cap is the only storage bound. The shelf limit is a count (D2).
- **No auto-download.** A remote-only book is never downloaded in the background.

## Data Model

Three kinds in the SPEC-113 registry, and one shelf table for per-book metadata. No new
upload, download or delete path (SPEC-113 G8).

### Online-only book covers

Web and mobile match local copies to live shelf rows by SHA-256. Mobile uses the
book's content hash (`bookId`), independently of its local file name. The visible
mobile shelf refreshes when focused, on foreground and every 30 seconds while active.

A device with a local cover can fill a missing preview for a live ebook, including
earlier imports. On both platforms the shelf recovers missing local covers from downloaded
bytes, including older downloads. Render the first PDF page or extract the EPUB
cover. Never download a whole book just to recover a preview. The client downscales to JPEG and uploads a single multipart file
through SPEC-113 `POST /files` with kind `ebook_cover`, owner type `book`, owner ID
equal to the book SHA-256 and slot `cover`. The slot replaces its previous file,
has a 128 KiB cap and is removed with the book. It consumes no image shelf slot.
`GET /books` returns `coverFileId` on ebooks (null when missing). An omitted field
means an older server, so clients skip uploads. Clients request a signed URL from
`GET /files/<fileId>/url`. A preview never changes availability or reading progress.
Show the cloud icon if the cover cannot load. A failed preview never fails a book import.

**Native shelf memory budget.** Keep the complete, filterable shelf in metadata,
but render cover tiles through a windowed grid. Request signed previews only
for tiles visible in the viewport. The initial design reused each signed URL
briefly within the shelf instance; the native persistent cover cache below
now reuses owner-authorized immutable thumbnail bytes instead. Decode to tile
size on Android. Do
not mount the entire shelf or increase the native heap to compensate. During a
single bookshelf visit, retain resolved private thumbnail file references by
authenticated owner, language and immutable cover ID (bounded to 256 entries).
A remounted visible tile renders its retained URI immediately without repeating
the lookup or showing a loading spinner; unseen/off-viewport tiles are neutral
placeholders until requested. Keep windowing, visible-only decoding, the existing
persistent-cache authorization, and failed-file retry intact. Discard the visit
references when the account or language changes. Web already eagerly renders
all shelf covers and reuses its signed URL session cache; scrolling must not
restart a successfully resolved cover on either platform. Preserve
the order of imports, local books, online-only books and the Add tile, as well
as the existing placeholders and availability controls. Web behaviour and the
cover API are unchanged.

Device check: on a Pixel 5a, the 75-book shelf previously hit the 256 MiB
Dalvik heap limit during load. The windowed, visible-only design loaded
the same library, scrolled to the Add tile, and returned to the first books
without a process exit or new allocation warnings in that run. The app
still used substantial memory; this check is not a guarantee for larger
libraries or prolonged use.

### 2026-12-25 — persistent native book-cover cache (owner-approved)

A visible native shelf spinner/failed cover must not trigger a whole-book
download. A valid remote cover has an immutable live `coverFileId`; the signed
download URL is short lived, but the JPEG bytes are not. The iPhone investigation
confirmed multiple valid storage JPEGs and fast direct origin responses, with
intermittent public gateway timeouts/520; Flask's rate limiter is disabled.
Do not treat the earlier transient failure as a proven provider, allocator,
or memory-trimming regression.

- Cache the existing owner-authorized cover JPEG in the app-private, evictable
  native cache directory (not the downloaded EPUB/PDF library). Key it by the
  current authenticated owner plus immutable `coverFileId`, not the signed URL
  or mutable title. Prefer an existing local extracted cover. Render the
  cached local file when present, including on app restart or while offline.
  The signed URL is used for network retrieval only, and is never persisted.
- Mobile shelf remains windowed/visible-only; dashboard book tiles and saved
  context cards use the same cache when they have the same verified owner and
  cover ID. Do not alter unrelated dashboard preview feeds or video images.
  Offline dashboard book metadata may retain its cover ID, never a signature.
  A preview does not change the book's local/cloud availability.
- Maximum 128 KiB per JPEG, at most 256 covers and 32 MiB total; least recently
  used entries are evicted. Validate successful JPEG MIME and bounded body,
  reject incomplete/corrupt bytes, publish completed bytes atomically. At most
  four simultaneous fills; exact owner+cover requests coalesce. Bound each
  signed-URL lookup plus byte download attempt to 10 seconds, retry once with
  a fresh URL on transient failure; do not repeatedly retry permanent refusal,
  invalid content or unmounted stale owner. Failure leaves the existing
  fallback, never a permanent spinner. Local OS cache eviction is allowed.
- Verify current signed-in owner before lookup/network/cache publication;
  generation and cancellation fence stale work. Remove cached bytes for
  replaced/deleted cover IDs after a successful complete owner bookshelf
  inventory; remove on explicit deletion, account switch, logout or session
  cleanup. Do not prune based on a partial or failed list. No cache key grants
  authorization to retrieve a remote file. Do not log signatures, image data,
  owner IDs or private titles.
- Web retains the browser-managed account-scoped signed URL session map and
  private HTTP cache documented below. A new durable browser byte cache is
  deliberately outside this native change. No server routing, token lifetime,
  storage schema, privacy policy or production deployment is changed.
- Verify synthetic fixtures for restart/reuse across surfaces, same-owner
  coalescing, distinct owners and logout, deletion/replacement, bounded LRU,
  size/MIME/truncation, one retry and timeout. Verify native TypeScript and
  relevant regression tests; physical-device QA requires a later build.

### Registry entries (Flask, `utils_user_files.py`)

```python
FILE_KINDS['ebook'] = FileKind(
    owner_types=('book',),
    mimes=('application/epub+zip', 'application/pdf'),
    magic=(b'PK\x03\x04', b'%PDF-'),     # EPUB is a ZIP; the mimetype entry is checked on the head
    max_bytes=128 * 1024 * 1024,          # D4: shared book-file cap
    replaces_slot=False,                  # a book is identified by sha256, not a slot
    disposition='attachment',             # EPUB/PDF may embed script: never inline (SPEC-113)
)

FILE_KINDS['image'] = FileKind(
    owner_types=('image',),
    mimes=('image/png', 'image/jpeg', 'image/webp'),   # raster only; no SVG, no HEIC (SPEC-090)
    magic=(b'\x89PNG\r\n\x1a\n', b'\xff\xd8\xff', b'RIFF'),  # RIFF is checked with 'WEBP' at offset 8
    max_bytes=IMAGE_SYNC_MAX_BYTES,       # D4: 2 MiB, the post-downscale size (see § Image Sync)
    replaces_slot=False,
    disposition='inline',                 # raster only, nosniff always
)
```

`ebook` and `image` are both appending kinds: many live files per owner, no `live_key`.

### `public.user_book_files` — the per-user shelf index

The store's `user_files.file_id` is client-generated (SPEC-113). Dedupe needs a server-computed
key, so a metadata row is added alongside it. One row per live (user, kind, sha256).

```sql
create table public.user_book_files (
  user_id      uuid   not null references auth.users(id) on delete cascade,
  kind         text   not null,                 -- 'ebook' | 'image'
  sha256       text   not null check (sha256 ~ '^[0-9a-f]{64}$'),  -- computed by the server on complete
  file_id      text   not null,                 -- the user_files row that holds the bytes
  l2           text   not null,                 -- language the item belongs to
  title        text   not null default '',
  author       text   not null default '',
  ocr_markdown text,                            -- images only: the OCR result (D7); null for ebooks
  byte_size    integer not null,
  mime         text   not null,
  added_at     bigint not null,                 -- client clock, ms
  last_opened_at bigint,                        -- client clock, ms; used by the downgrade rule (D10)
  updated_at   bigint not null,                 -- server clock, ms (LWW)
  deleted_at   bigint,                          -- shelf tombstone (SPEC-065 pattern)
  primary key (user_id, kind, sha256)
);

-- the per-language limit is a count over live shelf rows, per kind
create index user_book_files_shelf
  on public.user_book_files (user_id, kind, l2) where deleted_at is null;
```

Why this shape:

- **The key is `(user_id, kind, sha256)`.** That is the dedupe rule, in the schema. A second
  upload of the same bytes for the same user and kind resolves to the existing row (§ Dedupe).
- **A shelf entry is one file.** The key is the hash, so several shelf entries cannot point at
  one file. Deletion is simple: tombstone the row and delete its bytes.
- **`l2` is on the row**, so the per-language limit is a single indexed count, and the server
  does not parse the file to know the language.
- **`last_opened_at`** is needed for the downgrade rule (D10), which keeps the most recently
  accessed books.
- **RLS**: owner-only, the same policy shape as `user_files` (SPEC-113 § RLS and grants).

### Canonical bibliographic metadata (additive, 2026-12-24)

The authoritative bibliographic record is the ebook row in `user_book_files`,
not the reading-progress row. The schema migration
`202612240001_user_book_bibliographic_metadata.sql` adds nullable `file_name`,
`book_title`, and `publication_year` (integer 1–9999); the existing `author`
column is reused. It copies legacy nonempty `title` to `file_name` for ebooks
only, exactly as stored, including extensionless names. There is no inferred
bibliographic title or year backfill in the migration and no change to images,
file identity, quota, cover, permissions, or progress.

Public ebook `ShelfItem` retains legacy `title` exactly as before, and exposes
`fileName`, `bookTitle`, `author`, and `publicationYear`. `fileName` describes
the original imported filename, `bookTitle` is a real embedded title, `author`
is the embedded author/creator if known, and `publicationYear` is an explicit
publication year if available. Unknown bibliographic fields are null (author
retains its legacy empty string when unknown). `POST /books/<hash>/complete`
and `PUT /books/<hash>` accept the new fields optionally and remain compatible
with legacy request bodies. Nonempty canonical metadata can enrich a record;
missing/blank values never clear it. An older client's title remains a legacy
display value and cannot change the canonical filename, title, or year. Its
author can fill a missing author but cannot overwrite an existing one. The
same protection applies to legacy sync replay. New explicit metadata updates
can correct existing nonempty values. No server guesses a publication year
from a PDF creation/modification date or a filename.

Rollout: apply the additive migration before enabling canonical writes in
production, then deploy the tested backend and clients. During a local
schema-first rollout, the backend detects the unmigrated schema and serves
legacy metadata without failing reads or pretending new columns are stored;
canonical values are available after migration. This change is prepared and
tested locally only; actual migration/backfill requires separate authorization.

**Later backfill, dry-run first:** process one authorized source file at a time,
verify its SHA-256 matches the shelf record, inspect only package metadata
(EPUB root container/OPF; PDF document metadata/XMP), and propose only nonempty
fields with sufficient evidence. EPUB publication year comes only from an
explicit publication date; PDF creation/modification dates are never a proxy.
Do not inspect unrelated content, download the whole library, or log actual
personal titles/authors to shared logs. Produce a scoped user-private report,
review it, and only apply approved proposals to matching existing rows with
no byte upload, new record, duplicate, or reading-progress mutation.

Reading progress stays in SPEC-065's `epub_book` rows, keyed by the same `sha256` as the shelf
entry.

## Dedupe (SHA-256, server side)

One key everywhere: **SHA-256 of the file bytes**. It is the server dedupe key, the integrity
check, and the sync key for `epub_book`. There is no separate MD5.

Web must compute the actual SHA-256 even on local HTTP origins without Web Crypto. Opening an existing local book uses its stored identity and must not re-import the bytes, create a second local copy, reset its metadata, or retry an invalid fallback ID. An explicit shelf URL is consumed once a book is successfully opened; refreshing then resumes that book, while closing it keeps the shelf visible.

1. **Client computes SHA-256 before upload.** Web: `crypto.subtle` on a secure context, with the
   existing `sha256Hex` fallback in `apps/web/src/lib/epub-store.ts`. Mobile: a SHA-256 over the
   file (`js-sha256` supports chunked update, SPEC-065). The hash is computed in the import
   progress bar (§ Import Progress).
2. **Upload init** sends `{ kind, sha256, byteSize, mime, l2, title, author, addedAt, fileId }`.
   The server checks `user_book_files` for `(user_id, kind, sha256)`:
   - **Hit, live**: the upload is **rejected** with `200 { "duplicate": true, "fileId": … }`.
     No bytes are sent. The client reconciles: the local item is merged into the existing shelf
     entry, and no second entry is created (D10).
   - **Hit, tombstoned**: the row is un-tombstoned, and the existing bytes are reused, with no
     upload and no new count. The user is re-adding a book they removed. The limit check (§ Pro
     Gate) still applies, because the row becomes live again.
   - **Miss**: `202 { "upload": true }`; the chunked upload runs (SPEC-113 § Long takes).
3. **Server re-hashes on complete.** The client's hash is a claim. `complete` computes SHA-256 of
   the assembled bytes while streaming. SPEC-113 already does this for its integrity check, so
   the same pass produces the stored value. A mismatch is `422 file_hash_mismatch` and the parts
   are kept (SPEC-113). Only the server-computed value is written to `user_book_files`.
4. **The unique key makes a race safe.** Two devices uploading the same book at once: the loser's
   insert hits `23505` and reconciles to the winner's row, and its duplicate bytes are swept.

Dedupe is **per user and per kind.** An ebook and an image with the same bytes are not merged.

## Lifecycle

### Import progress (one bar)

**Books (web and mobile, revised 2026-12-16).** Publish one dimmed card
per selection before reading bytes. Show Preparing with the filename until the
local copy, hash, title and available cover are ready. Reject books over 128 MiB before saving or sending an upload request. The same per-file cap applies to PDF, EPUB, FB2, MOBI, AZW3, and ZIP-wrapped book imports, including the final converted or extracted bytes. Show “Up to 128 MB per file” on the web upload surfaces. Check known sizes before reading; allow exactly 128 MiB. Prepare subsequent books
while earlier ones upload. Show Upload pending with an empty bar until a
book's turn. While uploading, show the percentage of bytes acknowledged in
2 MiB multipart chunks, reserving 100% for completion. Use the reading-progress
slot without changing the saved reading position. Suppress duplicate local and
remote tiles during import. Once a local row exists, render its dimmed cover in the normal shelf sort order. Upload progress and completion change the card in place. On web, the sort key is the later of the original selection date and last reading date, descending. Within one selection preserve the order of files in the drop. Persist the original drop timestamp on the local record instead of deriving it from preparation or upload completion; only opening/reading can change recency. On success or reconciliation, restore the normal
card with its offline check and reading progress. Skip duplicate placeholders
and remove unreadable inputs without blocking the rest of the batch. Keep
existing plan-limit handling. Images retain their existing import stages.

**Open while importing (web, 2026-12-24).** Every valid file selected or
dropped onto the bookshelf gets its provisional filename card immediately.
The card remains openable throughout preparation, upload pending, and uploading.
Tapping a not-yet-prepared card promotes that book to the next local preparation
slot; the in-progress preparation can finish, but no cloud transfer is awaited.
Once its canonical local bytes are saved, open the normal local reader and keep
preparation and one-at-a-time cloud transfer running behind it, preserving original selection order even when local preparation is promoted. Repeated taps
must not start duplicate reads, imports or uploads. A duplicate opens the
existing local record. At the end of local preparation, list all skipped
duplicates, named by their selected filenames, in one localized import dialog:
these books already exist on the bookshelf and will not be imported again.
Nonduplicates continue preparing/uploading even when the dialog is open.
Failures use the existing import dialog and rollback rules. Background indexing of another imported title must never replace the
open book’s active search/progress index.

**New book imports (web and mobile, revised 2026-12-17).** After reconciliation, a failed
upload immediately removes the new library copy and provisional card. Show an import error
dialog naming the file and continue the batch. Never delete the selected source, a pre-existing
book, or remote progress. New failures do not enter automatic retry. Existing library copies
(including first sync and legacy retries) and images retain the retry behavior below.

**Capacity preflight (web, 2026-12-24).** Before publishing cards, reading
selected bytes, or starting cloud transfers, compare the selection count to
the current authenticated shelf's language-specific quota. Count live ebook
rows for the selected language and reserve one slot for each pending import
not already on the cloud shelf, collapsing known equal hashes. If too many
files are selected, show a capacity dialog with the authoritative count and
limit, pending reservations, remaining slots, and the selected filenames.
Preselect the first files that fit; the user can change the subset or cancel.
Cancel performs no local preparation or upload for that drop. Confirmation
starts only the chosen files in their original order. Existing duplicates do
not use a slot, but their content cannot be checked until preparation, so the
preflight is deliberately conservative. If quota data has not yet loaded, do
not speculate; the definitive server quota check still applies. Re-evaluate
available slots at confirmation and retain post-transfer quota refusals for
cross-device races. Show a discreet localized current-language cloud count
(live count / plan limit, not filtered by search). **Owner-approved layout amendment
(2026-12-27):** on a populated bookshelf, omit the redundant EBook Reader
heading on web and mobile; retain the web cloud count in the filter/sort controls,
wrapping only as needed at narrow widths. On a genuinely empty current-language
shelf, retain the localized EBook Reader heading and the existing web count next
to it. A local book, an online-only book, or an in-flight import is shelf
content; a filter with zero matches is not an empty shelf.
Hide it until the authenticated shelf count has loaded; do not display a
placeholder zero or count provisional reservations as synced books. No change to upload limits or rollback policy.

**Batch import outcomes (web, 2026-12-24).** Wait for every selected book's
local preparation and queued cloud transfer to settle, then show one import
issues dialog listing quota refusals, other failures, and skipped duplicates.
Cloud transfer failures use the actual server reason, not an assumed zero
limit. Preserve the structured `count`, `limit`, and `isPro` fields from a
`book_limit_reached` response at either init or complete. Explain the exhausted
per-language quota alongside only the affected files; Pro users are told to
free space, never to upgrade to their current plan. Free users can also upgrade.
Do not show a separate quota banner for the batch. The confirmed-limit rollback
and existing library protection rules remain unchanged.

**One upload per book, and a failure is confirmed before it is shown (added 2026-12-14).** The
import path and the automatic retry pass can both want to upload the same book; a second upload
must **join** the one already running rather than start another. Two concurrent uploads of one book
race for the stored parts — measured on web as `init`+`init`, then `201`+`422` for the same sha —
and the loser's failure would otherwise be reported for a book that had in fact landed. So a failed
upload is reconciled against the shelf before rollback or retry: if the row is there, it is a success.
Conversely, a book **this device already synced** is never re-uploaded when it is missing from the
shelf: that means another device removed it, which is authoritative for every device (§ Open
questions 1). Only a book this device never managed to upload is a retry candidate.

**Web ebook shelf refresh.** A signed-in reader checks the live ebook list on focus,
visibility return, reconnect and every 30 seconds while visible. Only a successful list
for the current account establishes membership. Match local records by SHA-256 and use the
account title and language. A stale offline flag cannot hide an online-only row. Omit
previously synced copies missing from the live list without erasing cached files. Keep
pre-existing local copies available. A refresh must not trigger another upload pass.

**A 5xx is transient, never a refusal (revised 2026-12-09).** `502 file_store_unavailable`
(SPEC-113 § Errors — "the shared host did not answer") means the write did not happen, not that the
item was rejected. New books follow the rollback rule above. For images and existing books, the client keeps the bytes, marks the item *Upload failed*, tells the user (the
`msg.sync_failed` line plus the retry affordance), and retries on open and on reconnect. It must
never be treated like the add-time refusals above: those store nothing, while a 5xx on an existing item keeps the only
copy the user may have.

**Automatic retries are bounded.** Three automatic attempts per item per session, at most one pass
a minute; after that the item keeps its retry affordance and the user can retry by hand, which
resets the budget. A store that is down for an hour must not become a hot loop, and must not keep
nagging the user with a message on every pass.

### States of a shelf item (per device)

Web and mobile show up to two lines of the book title on downloaded and online-only cards. Longer titles end in an ellipsis.

| State | Meaning | Shown as |
|---|---|---|
| **Importing** | In the import progress bar | The single progress bar on the card |
| **Online only** | On the server; no local copy on this device | Cloud icon; tap downloads then opens |
| **Available offline** | Server copy and a local copy on this device | **Small green check** |
| **Upload failed** | Existing book or image upload stopped; retried on next open or when online | Warning icon with retry; the local copy still works |
| **Unreadable** | Local copy missing or corrupt, server copy present | Re-downloads on open; ADR-0049 path if the server copy also fails |

**"Available offline" is decided by the device's own library, not only by the availability flag
(web, 2026-12-14).** Two states can disagree: a book imported on this device *before* the flag
existed (or after a failed upload that later succeeded) is in the library **and** on the shelf while
the device never recorded availability. Keying the shelf off the flag alone then rendered that book
**twice** — a local card plus an "Online only" cloud card for the same book, which reads to a user as
"why do I have this here and also there?". The reader therefore treats a book in the device library
as held by this device (the same derivation the image reader makes from its gallery), so it is one
card with the green check, and a cloud card only exists for shelf items this device does not hold.

**There is no generic "local only" state (revised 2026-12-09).** An item that should not sync is
**not admitted**: it is refused before it enters the shelf, with the reason and, for the plan limit,
the upgrade explanation. The states that used to be described as local-only are now refusals:

- **Over the plan limit** — refused at add time; the item is not added, so it never appears in the
  gallery with a "not synced" badge (§ Pro Gate).
- **Too large** — refused at add time after measuring the post-downscale size; not added (§ Image
  cap).
- **Pending an answer** (an image the model judged unreadable) — the image is only kept once the
  user accepts the transcription; closing or cancelling removes it (SPEC-090 § Low-quality images).

For an existing book or image with a **failed upload**: the item is kept locally, marked *Upload
failed*, and retried automatically on next open and when the connection returns. It is never
removed because an upload failed (§ Import).

Availability is **device state**, not synced. The offline set is not written to the server.

**The kind/language/"do we have it" rule is shared, not re-derived.** `remoteShelfItems(items,
localKeys, kind, l2)` and `shelfSurfaceHasContent(localCount, remoteCount)` in
`packages/shared` are the only definitions: each surface asks for its own kind, and "empty" means
nothing locally *and* nothing on the shelf. Both apps had to learn this the hard way — an image
rendered as a book card, and a fresh device hiding its shelf — so the rules live in one place and
are tested there.

**An empty local device still shows its shelf.** The reader's "nothing here" state is decided by
local images **plus** shelf items this device could download — testing only the local count hides
the cloud cards on exactly the device that needs them. `shelfSurfaceHasContent` is the one
definition of that rule, so the book shelf and the image reader cannot drift apart.

**Each surface lists only its own kind.** The book shelf shows `ebook` items and the image reader
shows `image` items, even though both read the same account shelf — an image on the book shelf (or
a book in the image sidebar) is a rendering bug, not a feature. Language and kind are both filters,
and the kind filter belongs in the surface, not in the caller that happens to pass the full list.

**Shelf contents are local copies *and* online-only items.** An online-only item is on the shelf
exactly as a local one is: making a book online-only replaces its card with a cloud card, it does
not remove the book. The empty state ("no books yet") only applies when both lists are empty for
that language, and an untagged item shows in every language like an untagged local book.

### Opening a remote-only book

1. Tapping an **Online only** card downloads the bytes from `GET /files/<file_id>?…`
   (Range-capable, SPEC-113), with progress on the card.
2. The download is written to the local store, the item becomes **Available offline** on this
   device, and the reader opens.
3. A failed download leaves the card **Online only** with an error and a retry. No partial file
   is kept as readable.

**The local store's directory is created on demand (2026-12-12).** Mobile's
`FileSystem.downloadAsync` refuses a destination whose directory does not exist
(`DirectoryNotExistsException`), and a device that holds nothing for a language has no
`image_reader/<l2>/` directory yet — so the first online-only image opened on a fresh device failed
before the request was sent. `downloadShelfFile` now creates the destination directory
(`apps/mobile/lib/shelf-sync.ts`), so a download works on a device that has never written to that
store.

"Make available offline" from the action menu runs the same download with no reader open.

### Action menu

The menu holds **exactly one availability entry**, and only for an item that is on the account's
shelf. It is a toggle, so the same row never appears twice:

- **Make available offline** — for an *Online only* item; downloads it to this device.
- **Make online only** — for an *Available offline* item; deletes the **local** copy on this
  device only. The server copy, synced reading progress and other devices are untouched. The green check goes away.

An *Upload failed* item shows **no** availability entry: it has no server copy, so "make online
only" would delete the only copy there is. Both icons are clouds
(`CloudDownload` / `Cloud`) — the action is about where the copy lives, not about connectivity.

**Opening is a card tap, never a menu action.** A menu choice downloads or removes without
opening the reader; on an *Online only* card, tapping the card itself downloads and then opens.
Menu rows stop their own click, pointer and key events, and the card's handlers additionally
ignore any event that originated inside the menu, so choosing "remove" or "cancel" can never
open the book behind it.

Other entries keep their current behaviour, with the deletion rules in § Deletion.

### First enable: existing books and images (migration)

When a user first gets this feature (once per account, per app), existing local books and
images with no server row are not uploaded silently. **Books and images get separate dialogs
and separate processes** (revised 2026-12-05): a book is large and rare, an image is small and
frequent, and pairing them in one dialog made a two-button decision cover two different
verdicts.

The prompt opens with the version it starts from (`PRODUCT_VERSION`, § Version in the copy), so
the user knows the change is tied to a release rather than to something they did. It cannot be
dismissed: there is no close button, and Escape or a click outside does nothing. The only ways
out are the two actions, so nothing is left silently unsynced and nothing is deleted without
the user reading the consequence.

**Books dialog** (copy from § Dialog copy):

1. The heading sentence: books are stored on the cloud and synced from version `{version}`.
2. The plan sentence, one of two: Pro keeps `{n_pro}` books per language, up to `{size}` MB
   each; free keeps `{n_free}`, up to the same size, with the upgrade line naming `{n_pro}`.
3. The consequence sentence: books that do not qualify will be removed from the shelf.
4. A **scrollable list of books that will be uploaded**, each row the book's name and file size.
   Grouped by language, because the limit is per language (§ Pro Gate), with each group's
   verdict shown once in the group header.
5. A **scrollable list of books that will be removed**, each row the name, the file size, and
   **the reason** — over the language's plan limit, or larger than the size cap.
6. Two actions only: **Remove all** and **Upload all**. There is no skip and no separate
   "review" step; the lists are the review.

**The dialog never overflows its panel.** The panel is capped at `sm:max-w-lg` (the shared
`DialogContent` carries `sm:max-w-sm`, which a plain `max-w-lg` cannot override), its content
column sets `min-w-0` so a long filename cannot widen the grid track past the panel, and it
scrolls vertically inside `85vh` on a short screen. These two rules are load-bearing because a
book name is arbitrary user data: an unbreaking CJK filename is what made the list box paint
outside the dialog. A truncated name keeps its full text in a `title` tooltip. The mobile port
needs the same containment (a `min-width: 0` on the scroll container's parent), not just a
narrower max width.

**Images dialog** — the same shape for images, as its own process: upload the qualifying
images up to the language's limit and remove the rest, or remove all of them. Its size verdicts
are exact, because an image's stored copy is the downscaled OCR payload (ADR-0058 decision 8):
the dialog downscales each pending image to measure what would actually be uploaded, and marks
it removed only when that measured size exceeds the cap. The measuring pass is why the image
dialog reports progress while it opens.

**Upload all** — uploads exactly the rows listed as uploading, then removes exactly the rows
listed as removed. Nothing outside those two lists is touched. Per language and per kind the
work is capped by that pool's limit and the byte cap, and the lists are computed from those same
rules, so what the dialog promised is what happens.

**No dialog when there is nothing to decide.** If no item qualifies for upload and none would be
removed, the dialog does not open at all — an empty dialog with a disabled "Upload all" and a
"no results" line asks the user nothing and reads as a fault. The answer is recorded anyway, so
the caller stops recomputing the lists (for images, that stops re-downscaling the gallery on every
launch).

**The copy matches the kind.** Books and images read differently ("your books" / "your images",
"books" / "images" in the plan sentence and the removal consequence), so each dialog uses its own
strings rather than one shared sentence with the wrong noun.

**Remove all** — removes every pending local book (or image) from this device, after a second
confirmation. Nothing is uploaded.

Both outcomes are recorded per account, so the dialog does not return once answered. An item that
fails to upload is listed as failed and **kept locally**; it is never removed because an upload
failed.

## Pro Gate

### Rule

Two separate pools, each per language:

| Pool | Free | Pro (and trial) |
|---|---|---|
| Ebooks per language | 3 | 50 |
| Images per language | 3 | 50 |

- The count is **all items of that kind on the shelf for that language**, whether synced,
  local-only or online-only. Ebooks and images do not share a pool.
- Languages count separately. Free: 3 Spanish ebooks, 3 Spanish images, 3 Japanese ebooks and
  3 Japanese images are all allowed.
- Duplicates do not count (D10).

### Enforcement

- **On the device, at add time.** Adding a fourth free ebook in a language is blocked with the
  upgrade explanation. This is the only check for a local-only item.
- **On the server, at upload init.** A new `(user, kind, sha256)` row counts live
  `user_book_files` rows for `(user, kind, l2)` against the plan's limit. At the limit it answers
  `403 { "code": "book_limit_reached", "kind": "ebook", "limit": 3, "count": 3 }`.
- **Duplicates never count.** A duplicate hit does not create a row, so it is allowed at the
  limit (D10).
- **Plan lookup**: the plan comes from the same subscription check the rest of Flask uses. Trial
  counts as Pro (ADR-0034, SPEC-039 M1). The client's Pro state is not trusted.

### Downgrade (D10)

A user who drops from Pro to free keeps only their **3 most recently accessed** items per
language, per kind. The rest are **deleted from the shelf** (their bytes removed from the server
when no other row refers to them). This runs with an explicit warning that lists what will be
removed.

- "Most recently accessed" is `last_opened_at`, falling back to `added_at`.
- Downgrade cleanup runs on the server when the subscription changes, and each device shows the
  result on next sync.

### Over the limit (not a downgrade)

- Items already on the shelf are not removed by the limit itself. The limit blocks **adding**.
- An add that would exceed the limit is refused **on the device, before the item enters the
  gallery**, with the upgrade message; nothing is stored. The server's `403 book_limit_reached` at
  upload init stays as the backstop, but it is no longer the way the user learns about the limit.
- A duplicate of an item already on the shelf is allowed at the limit (D10), so the refusal only
  applies when the new bytes are not already on the account.

### Advertising (required wherever free and Pro are compared)

Known locations, from a search of `apps/web/src` and `translations.csv`:

- `apps/web/src/app/[l1]/[l2]/go-pro/page.tsx` — the Pro comparison table.
- `apps/web/src/components/landing/pricing-section.tsx` — the landing pricing table.
- `translations.csv`: new keys, all 18 locales:
  - `pricing.feature_books` — "Books on your shelf (per language)"
  - `pricing.feature_images` — "Images on your shelf (per language)"
  - `pricing.free_books` — "3 per language"
  - `pricing.pro_books` — "50 per language"
  - `pricing.free_images` / `pricing.pro_images` — the same values for images
  - `msg.book_limit_reached` — the blocked-add message, naming the kind, language and limit
  - `msg.shelf_downgrade_warning` — the downgrade warning, with the count to be removed
  - `msg.first_sync_prompt` — the first-enable prompt
  The existing `pricing.free_word_examples` is the precedent: the copy must match the constant.
- `apps/web/src/components/ai-chat/chat-pro-gate.tsx` and `sale-notice.tsx` only if they list
  features; check before editing.
- AGENTS.md § Pricing Tiers: add the shelf line to both the Free and Pro lists.

Constants: `FREE_SHELF_PER_LANGUAGE = 3` and `PRO_SHELF_PER_LANGUAGE = 50` in
`packages/shared/src/constants.ts`, read by the Flask check. If the number changes, the CSV
keys change with it.

## Image Sync

The image reader's shelf is the gallery (SPEC-090). Sync differs from ebooks in three ways.

- **Kind `image`**, its own pool (3 free / 50 Pro per language), and its own cap (D4).
- **The synced file is the downscaled copy.** SPEC-090 sends a downscaled copy to OCR (longest
  side ≤ `IMAGE_OCR_MAX_DIM`, PNG kept lossless for text, JPEG otherwise, stepped down to ≤
  `IMAGE_OCR_MAX_PAYLOAD_BYTES`). That copy is what is uploaded and what the reader displays.
  The full-resolution original is not uploaded. The consequence is that the stored image is
  smaller than the original. This is accepted by the product owner (Resolved Questions).
- **The OCR result is synced** (D7). The OCR markdown is stored as `ocr_markdown` on the image row,
  so another device does not re-run `/vision`. The server's `/vision` cache is keyed by image
  bytes and by prompt. The uploaded bytes are the same for every device, so the server cache
  would now also help; the synced row is the authoritative copy.

**Image cap (D4).** The cap is the post-downscale size budget, `IMAGE_OCR_MAX_PAYLOAD_BYTES`
(2 MB as a data URL). The binary limit is **2 MiB**. A file that cannot be downscaled under it is
refused at add time — nothing is stored, so it is never shown as an over-limit item later (§ Pro
Gate).

**Prerequisite (Phase 0):** mobile's image gallery is not persisted (SPEC-090 § Persistence). It
must gain a persistent store (file-backed, like `epub_library/`) before it can sync. Web already
persists in IndexedDB (`image-reader-store.ts`).

## Migration: mobile local ids

Mobile's local `bookId` is currently `md5-<md5(base64 of the file)>` (`apps/mobile/hooks/use-epub.ts`).
Under D1 the key is SHA-256. Migration:

- On first launch of the new version, each local book's SHA-256 is computed from its stored file
  and written as `bookId`. The old `md5-` id is kept only for the duration of the migration, to
  match existing references.
- Reading progress rows are keyed by the new id. A local progress row whose id cannot be migrated
  (file missing) keeps its position but is not synced until the file is restored.
- Web's local IndexedDB id is already SHA-256 (`apps/web/src/lib/epub-store.ts`), so no migration
  is needed there.

## API

All endpoints are Flask, authenticated with the user's bearer JWT
(`utils_auth.authenticated_user_id()`), and extend the SPEC-113 surface rather than add a second
upload path.

| Method | Path | Purpose | Notes |
|---|---|---|---|
| POST | `/books/init` | Upload init: `{ kind, sha256, byteSize, mime, l2, title, author, addedAt, fileId }` → `200 duplicate` / `202 upload` / `403 book_limit_reached` | Dedupe and limit checks happen here |
| POST | `/books/<file_id>/complete` | Verify, re-hash, write row | Wraps SPEC-113 `complete` (sha256 check and stored value) |
| GET | `/books?kind=ebook\|image` | The user's live shelf | Metadata for all devices |
| GET | `/books/<sha256>/url` | Short-lived download URL | SPEC-113 `url`; 300 s TTL |
| PUT | `/books/<sha256>` | Update title, author, `last_opened_at`, `ocr_markdown` (LWW) | Shelf metadata only |
| DELETE | `/books/<sha256>` | Remove from shelf (tombstone); delete bytes if no other row refers to them | Owner only |
| POST | `/books/downgrade` | Apply the downgrade rule (keep 3 most recent per language and kind) | Runs on subscription change; returns the list removed |

Chunk upload (`/files/<file_id>/chunk`, `/chunks`) is reused unchanged from SPEC-113.
The client-side wire format and the production gate (multipart `file` parts, ≤2 MiB,
WAF `418` for raw bodies) are documented in
[SPEC-113 § Client uploads and the production gate](113-user-file-store.md#client-uploads-and-the-production-gate-waf-418-401);
read that before adding another upload surface.

Sync: shelf rows are appended to `user_sync_log` (entity `user_book`), so other devices learn about
adds, renames and removes through `/sync/pull`. Tombstones are required so a stale offline PUT cannot
resurrect a removed item (SPEC-065). Reading progress uses SPEC-065's `epub_book` entity, keyed by
`sha256`.

Error codes: `403 book_limit_reached`, `413 file_too_large` (SPEC-113), `415 file_type_mismatch`,
`422 file_hash_mismatch`, `502 file_store_unavailable`.

## Documentation Impact

These changes belong to this feature, in the same commit as the behaviour they describe
(AGENTS.md § When You Make Changes).

1. **New ADR-0058 — "Reader content syncs through the user-file store; per-language shelf limits"**.
   It records: the exception to ADR-0053 decision 11 (a per-language count on the shelf, not bytes
   or attempts); the restatement of ADR-0034 D5 with the shelf exception; the rule that reading,
   opening and deleting are free on every plan. It supersedes, in part, SPEC-065 § Non-Goals,
   SPEC-053 Phase 2 and SPEC-113 § Future kinds (reader content). Add the Metadata block and a row in
   `docs/adr/README.md`.
2. **Amend SPEC-065**: replace the Non-Goals with a pointer to SPEC-130; state the server key is
   SHA-256 (already its design); note the mobile `md5-` migration.
3. **Amend SPEC-113**: move reader content from "Future kinds" to a Kind Rules entry that points at
   SPEC-130; add the `ebook` and `image` registry entries.
4. **Amend SPEC-085 / SPEC-089 / SPEC-090**: import progress bar (one bar, four stages); persistence
   sections describe the synced shelf; mobile image persistence (Phase 0) is recorded; SPEC-090's
   upload copy is the downscaled one.
5. **Amend AGENTS.md § Pricing Tiers** and the pricing copy.
6. **ROADMAP.md**: add the feature under Phase 5 when Phase 2 starts.
7. **User docs** (`apps/web/content/docs/`): a short "Sync your shelf" page, written for a learner,
   with the limits and the downgrade rule stated. Translations regenerated per AGENTS.md.
8. **Privacy copy (SPEC-113 § Privacy)**: state that books and images are private and owner-only,
   deleted immediately from live storage, and may remain in host backups for up to about two weeks.

## Logging

All logs use the app's logger with the bracketed prefix (`[LP Web]`, `[LP Mobile]`). Info level
(`log()`) by default. Log at least:

- the import stage transitions with timings (copy, hash, upload, process), and the final stage reached;
- the upload init decision: `duplicate` / `upload` / `book_limit_reached`, with `sha256`, `kind`,
  `l2`, the current count and the limit;
- the server SHA-256 vs the client SHA-256 at complete, and any `422`;
- each state transition of a shelf item;
- the first-enable prompt outcome (`review` / `sync all` / `delete all` / `not now`) with counts;
- the downgrade result: how many kept, how many removed, per language and kind;
- every download start, end and failure, with byte count and duration.

Do not log book titles, file names or content. Hashes and file ids are fine.

## Testing

- **Dedupe**: the same bytes twice → one row and one file; the second is `duplicate: true`, is not
  uploaded, and reconciles to the existing entry; a client hash that does not match the bytes →
  `422`, nothing written; two concurrent inits for the same hash → one row (`23505` reconciled); a
  tombstoned hash is un-tombstoned on a hit and counted again.
- **Pools**: free: the 4th ebook in a language → `403`, and the 4th image in a language → `403`; an
  ebook and an image do not share a count; another language is counted separately; Pro: the 51st
  of either kind → `403`; trial counts as Pro.
- **Downgrade**: a Pro user with 10 Spanish ebooks drops to free → 3 most recently accessed are kept,
  7 are removed, bytes deleted when no other row refers to them; the warning lists the 7 before
  confirmation.
- **Ownership**: another user's `sha256` → `404`, never bytes; dedupe is not visible across users.
- **Kinds**: an EPUB whose bytes are not a ZIP → `415`; a PDF with an EPUB MIME → `415`; an SVG as
  image → `415`; `ebook` is always `attachment`; `image` is `inline` with `nosniff`; an image over
  2 MiB → `413` (the device should not send it).
- **Image sync**: the uploaded bytes are the downscaled copy; the OCR markdown is stored and returned
  to a second device without a `/vision` call.
- **Offline state**: "make online only" deletes only the local copy; the server row and other devices
  are unchanged; the green check follows the local copy.
- **Import progress**: one bar; stages in order; a failed new book disappears with a dialog, existing books and images retain retry; a duplicate skips the upload stage.
- **First enable**: books and images open separate dialogs, once per account; the dialog cannot be
  dismissed by Escape, a close button or an outside click; the upload and removal lists name every
  item with its size, and every removal states its reason; the lists match the server limit and the
  byte cap per language and kind; "Upload all" uploads exactly the upload list and removes exactly
  the removal list; "Remove all" needs a second confirmation and removes only local copies; an item
  that fails to upload stays local and appears as failed, never as removed.
- **Mobile migration**: an `md5-` id is replaced by its SHA-256; progress is preserved; a missing file
  keeps position and skips sync.
- **Deletion**: removing a shelf entry tombstones it and deletes the bytes when no other live row
  refers to them; account deletion (SPEC-041) removes the user's `user_book_files` rows and objects
  (`delete_all_for_user`, SPEC-113).
- **Host probe** (SPEC-113 § Verification): init → upload → complete → download (`206`) → delete,
  for one EPUB and one PNG, against the real host.
- **Typecheck and build**: `npx turbo typecheck`, `npm run build:check -w apps/web`. No native build
  without explicit consent (AGENTS.md § Commands).

## Acceptance Criteria

| # | Criterion |
|---|---|
| A1 | Importing a book runs one progress bar through copy, hash, upload and process; the book is on the server when it completes |
| A2 | A book on one signed-in device shows on another as online-only; tapping it downloads and opens it |
| A3 | The action menu offers "Make available offline" / "Make online only" and changes only the current device |
| A4 | The same bytes uploaded twice by one user produce one stored file and one shelf entry; the second upload is rejected and reconciled |
| A5 | The server recomputes SHA-256 on complete; a wrong client hash is refused |
| A6 | First enable shows the prompt before anything runs, with separate book and image dialogs; every listed removal carries its reason, and the dialog cannot be dismissed without choosing |
| A7 | A free user cannot add a fourth ebook or a fourth image in one language; the two pools are separate |
| A8 | A Pro user can keep up to 50 ebooks and 50 images per language; a trial user is treated as Pro |
| A9 | A user over the limit keeps existing items; only adding is blocked |
| A10 | A downgrade keeps the 3 most recently accessed items per language and kind, after a warning that lists what will be removed |
| A11 | The per-language limits are stated in the Free and Pro comparison on the Pro page, the landing pricing table, and AGENTS.md |
| A12 | Images sync as the downscaled OCR copy with the OCR markdown; a second device shows the same text without re-running OCR |
| A13 | Mobile images persist across restarts |
| A14 | No client ever receives a shared-host URL or a store key |
| A15 | Deleting a book on one device removes it from every device and frees its bytes when no other row refers to it |

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Hashing a large EPUB on a phone is slow | Hash is a stage in the single import bar; it runs once per import and is cached per file |
| The synced image is lower-resolution than the original | Accepted by the product owner (D4); the OCR-quality copy is what the reader shows on every device |
| "Sync all" or downgrade removes books the user wanted | Warning lists the exact items before any removal; delete-all needs a second confirmation |
| Offline device adds books past the limit | Device enforces at add time; server enforces at upload init; the over-limit item stays local with a clear state |
| EPUB embedding script | `attachment` disposition only; the reader renders its own content (SPEC-113 Future kinds) |
| Copyright of user-supplied books stored on our host | Accepted (D3): private, owner-only storage, stated in the privacy copy; the product owner confirms the legal position |
| Mobile `md5-` ids in existing data | One-time migration to SHA-256 (§ Migration) |

## Decisions

Resolved on 2026-12-05 by the product owner. The decision records below are the
authoritative answers; the reasons are kept so future readers can see why.

1. **D1 — Dedupe key: SHA-256 everywhere.** One key for dedupe, integrity, and the `epub_book`
   sync key. SHA-256 is the cryptographic hash, MD5 has known collisions, and the server already
   streams a SHA-256 at complete, so there is no extra pass. Web keeps `crypto.subtle`; no pure-JS
   MD5 is needed. *Deviates from the original "MD5 requested" wording; the owner's direction was to
   use one key, and this is the one that keeps integrity.*
2. **D2 — Per-language shelf count is a plan gate, accepted.** Recorded as an exception to ADR-0053
   decision 11 and ADR-0034 D5 in ADR-0058. The gate counts items on the shelf; it does not limit
   bytes or attempts. Reading, opening and deleting stay free on every plan.
3. **D3 — Private, owner-only storage, accepted.** Like a personal Dropbox. The privacy copy states
   it (SPEC-113 § Privacy). The legal position is the product owner's to confirm.
4. **D4 — Byte caps.** Ebook: 128 MiB per file, for all supported formats. Image: 2 MiB, the post-downscale OCR size; the original is
   not uploaded, so the stored image is the downscaled copy.
5. **D5 — PDFs on web only in v1 — superseded 2026-12-10.** It waited for a mobile PDF
   reader; [SPEC-089 § Mobile implementation](089-pdf-and-image-reader.md) now provides one
   (iOS; Android reads without a TOC), so a mobile PDF is uploaded with
   `application/pdf` like web's. Follow-up: carry `format` on the shelf row so a download
   does not have to infer it from the file name.
6. **D6 — Separate pools for ebooks and images.** Free 3 and Pro 50 each, per language, not shared.
7. **D7 — Sync the OCR result.** Stored as `ocr_markdown` on the image row, so other devices do not
   re-run `/vision`.
8. **D8 — One import progress bar.** The bar covers copy, hash, upload and process. It is the
   import/loading bar, not the reading-progress bar. Wi-Fi-only upload is deferred.
9. **D9 — First-enable "Sync all".** Per language and kind, uploads the items that fit the size cap
   up to the pool limit. The rest are removed from the shelf. The review list shows the exact
   counts before anything runs.
10. **D10 — Duplicates and downgrades.** A duplicate upload is rejected and reconciled into the
    existing shelf entry; it does not count. On downgrade, the 3 most recently accessed items per
    language and kind are kept, and the rest are removed after a warning.

## Open Questions

1. **Removing a book on one device — open.** Current spec: "remove from shelf" removes the server
   copy for every device. No grace window is defined, so it is immediate and irreversible. Confirm
   that this Dropbox-style reading is intended, or specify a grace period.

## Resolved Questions (2026-12-05)

- **Upload trigger.** "Open" means **import**. Upload happens during import in the single progress
  bar (D8). The open-triggered path applies only to items that failed or were never uploaded.
- **Image copy.** The downscaled OCR-size image is the only copy. The product owner accepts that
  another device cannot show the full-resolution original. No 2048 px display copy.
- **Downgrade removal.** Removal is immediate. No grace period.
- **Trial.** A trial is a Pro subscription and counts as Pro everywhere in this spec.
- **Separate dialogs (2026-12-05).** Books and images are two dialogs and two processes. The prompt
  quotes the product version it starts from, lists exactly what will upload and what will be
  removed (name, size, reason), and offers only **Remove all** / **Upload all**. It cannot be
  dismissed. See § First enable.

## Implementation Status (2026-12-05)

| Area | State | Where |
|---|---|---|
| ADR-0058 + amendments (SPEC-065, SPEC-113, ADR-0053, AGENTS.md) | **done** | `628581d6b` |
| `user_book_files` migration | **applied to the live database (2026-12-05)**, verified empty with RLS on | `supabase/migrations/202612050002_user_book_files.sql` |
| Server: two kinds, container detection, dedupe, limits, downgrade, `/books/*`, `user_book` sync handler | **done, unit-tested** | `utils_user_book_files.py`, `routes/user_books.py`; 43 tests pass |
| Shared: constants, `ShelfItem`, `/books` client | **done** | `packages/shared/src/constants.ts`, `packages/api-client/src/user-books.ts` |
| Web: upload on import, remote shelf cards, availability + green check, limit message | **done, typechecked, unit-tested** | `apps/web/src/lib/shelf-sync.ts` (+ test), `hooks/use-shelf.ts`, `epub-bookshelf.tsx`, `epub-first-sync-prompt.tsx` |
| Web: **Upload failed** state — a stopped upload of an existing library book is badged on its card with the reason and a retry, retried automatically on open and on reconnect, and never removed | **done 2026-12-14** (device-local state in `shelf-sync.ts`: `markUploadFailed`/`clearUploadFailed`/`listFailedUploads`; retry in `use-shelf.ts`; badge + retry in `epub-bookshelf.tsx`) | `apps/web/src/lib/shelf-sync.ts` (+ test), `hooks/use-shelf.ts`, `components/reader/epub-bookshelf.tsx` (+ test) |
| Web: image upload after OCR (downscaled copy + `ocr_markdown`) | **done** | `image-reader/page.tsx`, `use-shelf.ts` |
| Web: image reader lists shelf images from other devices as cloud cards (download on tap; OCR text reused) | **done, unit-tested** | `image-reader/page.tsx`, `remoteImagesForLanguage` in `shelf-sync.ts` |
| Web: advertised limits, 18 locales | **done** | `pricing-section.tsx`, go-pro benefit lists, `translations.csv` |
| Web: separate book and image first-enable dialogs (version-quoted copy, itemised upload/removal lists with reasons, non-dismissible, only Remove all / Upload all) | **done, typechecked, lint-clean** | `shelf-first-enable-prompt.tsx`; wired in `epub/page.tsx` and `image-reader/page.tsx` |
| Web: per-language image gallery (SPEC-090) | **done** | `image-reader-store.ts` (keyed `gallery:<l2>`, legacy record adopted once) |
| Mobile: persisted per-language image gallery + last-image restore (Phase 0) | **done, typechecked, unit-tested** | `apps/mobile/lib/image-reader-store.ts` (+ test), `image-reader.tsx` |
| Mobile: SHA-256 `bookId` and the `md5-` migration (progress sync prerequisite) | **done** | `apps/mobile/lib/book-hash.ts`, `sha256.ts`, `epub-store.ts` |
| Mobile: shelf upload at import and after OCR, online-only book cards, availability + green check, both first-enable dialogs, limit message | **done, typechecked, unit-tested; first device run 2026-12-10 found the upload part unusable** — Expo's `fetch` rejects RN's `{ uri, name, type }` descriptor, so every mobile upload (images and recordings) failed before sending; fixed in `apps/mobile/lib/form-data-part.ts`, wire shape pinned by `apps/mobile/tests/shelf-sync.test.ts` (SPEC-113 § The native part shape) | `apps/mobile/lib/shelf-{plan,availability,sync}.ts`, `hooks/use-shelf.ts`, `components/reader/ShelfFirstEnablePrompt.tsx`, `EpubBookshelf.tsx` |
| Host probe (one EPUB + one PNG) | **passed 18/18 (2026-12-05)** against the real host and the live table | `scripts/probe-user-books.sh` |

The **migration is applied** and the live table was verified (column set, RLS, the owner
policies, the `(user_id, kind, sha256)` primary key rejecting a duplicate, and the digest check
rejecting a malformed hash) in a transaction that was rolled back afterwards, so the table is
empty. The **host probe passes 18/18** against the real shared host and the live database: an EPUB
uploads in chunks, completes, lists, dedupes on a second init (no second row), downloads
byte-for-byte, and deletes to `404`; an image completes with its OCR text; and the free limit
answers `403 book_limit_reached` with `count 4, limit 3`. It found one real defect, now fixed:
`/books/<sha256>/url` omitted the owner (`u`) from the signed URL, so `/files/<id>` fell back to
JWT auth and every download answered `401` (`18fa2a8`).

## Phasing

Each phase is one or more task items (docs-first workflow: one commit per item).

- **Phase 1 (documentation): done.**
- **Phase 2 (server registry + `user_book_files`): done**, unit-tested.
- **Phase 3 (server endpoints + `user_book`): done.**
- **Phase 5 (web ebook sync): done.**
- **Phase 7, web half (image sync): done.**
- **Phase 8, copy half (advertised limits): done.**

Done since this list was written (2026-12-06):

- **Phase 0 (mobile image persistence)** — the gallery is file-backed, per language, and restores
  the last opened image (PR: mobile gallery + resume).
- **Phase 4 (mobile `md5-` → SHA-256)** — `bookId` is the SHA-256 of the bytes; the md5 digest is
  kept as a local-only `contentDigest`, migrated in the background.
- **Migration and host probe** — `user_book_files` and `user_epub_books` are applied, and
  `scripts/probe-user-books.sh` passes 18/18 against the real host.

Still to do:

- **Runtime/device verification for both apps.** No simulator or device run has been done for any
  of this feature; everything is typecheck, unit tests, and the server-side host probe.

Known gaps recorded rather than hidden:

- ~~**No upload-retry on open on mobile.**~~ **Closed 2026-12-09** for images: a failed upload is
  marked *Upload failed*, retried on open and when the connection returns, and the reader shows the
  failure and a manual retry. **Books: closed on web 2026-12-14** — a stopped upload of a pre-existing ebook is
  badged on its shelf card (`msg.sync_failed`, warning icon), offers an inline *Retry* (and the
  same entry in the card's action menu, showing `msg.syncing` while it runs), and is retried
  automatically once per open and on `online`. The failure is device state
  (`lp-book-upload-failed`), cleared when an upload succeeds; a plan-limit refusal is *not* a
  failure and keeps its upgrade message instead. A book left local-only **before** this state
  existed is still recoverable: on open, any local book that is absent from the account's shelf is
  re-attempted (throttled, at most 5 per pass), so nothing stays silently unsynced — and the
  client's answer decides what it becomes (shelf copy, refusal, or a flagged failure).
  New imports on both platforms follow the rollback rule in § Import.
- **No per-image availability toggle.** The image reader now lists shelf images this device does
  not hold as cloud cards (tap downloads, and the OCR text comes from the row, so no `/vision`
  call), but "make online only" for a single image has no control yet — the book shelf's action
  menu is the only place that toggle exists.
- **The account-level "answered" latch is per device.** Answering while signed out records the
  answer locally, so the dialog does not return after signing in.

Phases 5–8 each need a host round-trip probe (SPEC-113 § Verification) before the next starts.

## Dependencies

- **SPEC-113** — the store, chunked upload, `Range`, ownership and the sweep. This spec adds two
  registry entries and one table.
- **SPEC-065** — `epub_book` progress rows and the sync entity. Its non-goals are superseded here.
- **SPEC-053** — the mobile sync engine (`sync.db`, outbox, pull). The shelf rides it.
- **SPEC-090 / SPEC-089 / SPEC-085** — the reader surfaces and their persistence and import pipeline.
- **ADR-0049** — unreadable-file recovery, reused for the "unreadable" state.
- **ADR-0034 / ADR-0053** — the pro-gate and storage decisions amended in ADR-0058.
- **SPEC-041** — account deletion must remove shelf rows and bytes.
- **SPEC-039 / ADR-0023** — Flask is the only gateway, and the subscription check is the plan source.

### 2026-12-24 — browser-managed session cover cache (web)

The online-only bookshelf eagerly requests all covers for the current language
when the shelf opens, including off-screen cards; the browser is not asked to
lazy-load these small (128 KiB maximum) JPEG thumbnails. A
bounded account-scoped session map retains only signed URL metadata (120
entries, at most four simultaneous lookups); the browser HTTP cache manages
the JPEG bytes. Opening and closing books reuses the exact URL until its
existing token expires, then refreshes it. Sign-out or account switching
discards the URL map. Signed ebook-cover responses are privately cacheable
only until that token expires; all other user-file responses retain their prior
revalidation policy. No extension of token lifetime and no JavaScript-held
cover bytes, offline book downloads, or changes to online-only status.

### 2026-12-24 — multi-package EPUB directory drops

A macOS EPUB may be an extracted directory package. Capture each top-level
directory or ordinary file independently and publish its provisional card
immediately in original drop order. Read and ZIP only that directory's relative
paths for its own card. Never flatten multiple package roots into one archive:
shared internal paths such as the OPF, container XML, cover and chapter names
can otherwise overwrite another book's bytes while retaining the first folder's
filename. Reject duplicate internal paths and ambiguous ZIPs containing multiple
EPUB roots rather than silently combining them.

### 2026-12-24 — intentional covers for text-only books

When an EPUB has no cover image (no local cover or cloud cover file), use a
typographic card based on the existing display name, with a stable hash choosing
a curated contrasting palette. Web and mobile share the same color algorithm.
Books with actual cover URLs remain images; pending cover retrieval uses a
spinner and failed retrieval uses a warning, not a generated title. No image
is fabricated or uploaded, and title/filename metadata remains unchanged.

### Bibliographic shelf presentation and existing-book backfill

Display the declared title separately from the original filename, and place the
author and explicit publication year together as `Author · Year` (omit absent
pieces and release-role suffixes such as 著 in display only). The shelf and
dashboard use the same metadata and fallbacks, with tighter title/byline spacing
than cover/title spacing. Search matches title, author, year and original
filename. Unknown publication years are omitted; edition publication dates
need not be the first-ever publication date.

The backend's `scripts/preview_book_metadata_backfill.py` supports a read-only
preview by explicit owner or all owners, from verified original files or the
authorized store. Reports remain private (0600), resumable, and content hashes
must agree with the shelf. Application is a separate, reviewed missing-fields
only step; reading progress and original file identity never change.

The bookshelf sort selector defaults to Recent (latest drop/read/open activity,
not upload completion); Title uses the displayed title or filename, Author
uses the declared author, and Year sorts newest known publication years
first. Unknown authors and years are last. Both local and online-only
books share one ordering, with pending imports included and stable selection
times. Web and native expose these same four options.

The compact dashboard Books widget shows only a smaller two-line title caption
below each cover, without author or year. The full bookshelf retains its complete
byline. Reading progress and PDF badges stay on the cover.

### Synced PDF source-page count (2026-12-28)

An optional positive integer `pdfPageCount` (database
`user_book_files.pdf_page_count`) is PDF-only shelf metadata, distinct from
reading progress. Store the parser-derived count on import/open and propagate
it through existing owner-scoped upload/metadata and shelf responses. A
missing or null count from an older client must not erase a known count.
A separate nullable additive migration leaves legacy bibliographic fields,
shelf identity, progress, file bytes, and permissions unchanged. Clients
without the new backend still display locally known counts. Remote cards
use the stored count without downloading any PDF; unknown counts are omitted.
See SPEC-089 for full-shelf presentation and lazy enrichment.

### Native online-only image preview retention

[SPEC-090 — persistent native gallery previews](090-image-reader.md#2026-12-25--owner-approved-persistent-native-gallery-previews) governs a separate private owner/SHA-scoped, bounded byte cache for the stored downscaled image. It does not change online-only availability; an explicit open may reuse the SHA-verified bytes in the existing local gallery workflow. Web and server storage/token semantics are unchanged.
