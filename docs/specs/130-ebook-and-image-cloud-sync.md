# SPEC-130: Ebook and Image Cloud Sync — shelf, offline copies, dedupe, Pro shelf limit

## Metadata

- **Spec ID**: SPEC-130
- **Feature**: Ebook and image reader content sync. Books and images the user adds are
  uploaded to the user's private store on first open, appear on every device as
  online-only entries, and can be made available offline per device (Dropbox-style).
  The server dedupes by MD5. Free users are limited to 3 ebooks per language on the
  shelf; Pro users get 50 per language.
- **Status**: **draft — proposed, not approved.** No code. Three decisions below
  (§ Decisions Needed) block implementation; one required ADR (§ Documentation
  Impact) must be accepted first.
- **Created**: 2026-12-05
- **ROADMAP Phase**: Phase 5 (Content Features — Reading); the store it builds on is cross-cutting
- **Governing decisions**: [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) (rev. 1–4, the user-file store), [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) (pro gating)
- **Builds on**: [SPEC-113](113-user-file-store.md) (private store, chunked upload, `Range`, ownership), [SPEC-065](065-epub-progress-sync.md) (per-book progress rows, `epub_book` sync entity), [SPEC-053](053-mobile-offline-mode.md) (mobile sync engine)
- **Amends (must be marked superseded in the same change — see § Documentation Impact)**: SPEC-065 §Non-Goals ("no EPUB binary upload", "remote-only bookshelf entries in v1"); SPEC-053 Phase 2 (EPUB shelf local-only); SPEC-113 § Future kinds (reader content "local-only … not planned"); SPEC-085 / SPEC-089 / SPEC-090 persistence sections; ADR-0053 decision 11 ("file storage is bounded by retention policy, not by plan"); ADR-0034 D5 ("paywalling core content: rejected") if the shelf limit is adopted
- **Related**: [SPEC-082](082-mobile-web-parity-reader-subs-sync.md) (mobile/web reader parity), [SPEC-049](049-mobile-feature-parity.md), [ADR-0049](../adr/0049-unreadable-epub-record-recovery.md) (unreadable-file recovery), [SPEC-041](041-delete-account.md) (account deletion), [AGENTS.md](../../AGENTS.md) § Pricing Tiers

## Documentation Verdict

Read before drafting, per the docs-first change workflow (rule 1: read governing docs, record a verdict per document).

| Document | Verdict | Passage | Consequence |
|---|---|---|---|
| [SPEC-113](113-user-file-store.md) § Overview, § Non-Goals, § Future kinds | **Silent on ebooks/images as kinds; contradicts "reader content stays local-only" as a plan** | "EPUB … and **PDF** … must be `attachment`-only"; "Moving it server-side is a feature … supersedes parts of SPEC-085/089/090/053"; "Hosting user-supplied books also raises a copyright question" | Ebook and image sync *is* the feature SPEC-113 deferred. This spec uses the store's mechanism unchanged and adds two kinds; the copyright question is a decision (D3). |
| [SPEC-065](065-epub-progress-sync.md) § Non-Goals | **Contradicts** | "**No EPUB binary upload.**" and "**Remote-only bookshelf entries in v1.** A device only materializes books it already has locally." | This spec requires both. SPEC-065 must be amended to point here. |
| [SPEC-065](065-epub-progress-sync.md) § Dedupe | **Contradicts the requested hash** | Server sync key is **SHA-256** (`bookId` = SHA-256 of bytes). Mobile already uses **MD5** locally; web uses SHA-256 in IndexedDB. | Requested server dedupe is MD5. See D1. |
| [SPEC-053](053-mobile-offline-mode.md) Phase 2 | **Contradicts** (EPUB shelf local-only) | SPEC-065 § Context repeats it | Amended with SPEC-065. |
| [SPEC-085](085-ebook-reader-interface.md) § Shelf | **Silent on sync; persistence is device-only** | Metadata mirror and recovery paths are per-device | Shelf states and the "unreadable" path (ADR-0049) must cover remote-only books. |
| [SPEC-089](089-pdf-and-image-reader.md) | **In-progress; mobile PDF does not exist** | Metadata status: "Mobile PDF support was reverted" | PDFs sync on web only in v1 (D5). |
| [SPEC-090](090-image-reader.md) § Persistence | **Contradicts "sync works the same as ebook" on mobile** | "Mobile: **not persisted** … lost on restart" | A mobile image shelf must first be persisted. This is a prerequisite task item (§ Phasing, Phase 0). |
| [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) decision 11 | **Contradicts for the shelf limit** | "Pro gating is content access, never a per-attempt or per-byte allowance. File storage is bounded by retention policy, not by plan." | A **per-language book count** is neither per-attempt nor per-byte, but "bounded by plan" is exactly what the limit does. Requires an amendment (D2). |
| [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) D5 | **Contradicts if read broadly** | "Paywalling core content: rejected" | The reader is core; a 3-book free cap is a limit on core content. Justified in § Pro Gate only if D2 is accepted with an explicit exception. |
| [SPEC-037](037-two-tier-remote-cache-offload.md), [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md), [ADR-0046](../adr/0046-china-blocked-third-party-hosts.md) | Consistent | Flask-only gateway; no client-addressable storage | Upload, download and delete all go through Flask. |
| [ADR-0043](../adr/0043-textbook-media-hosted-on-shared-host.md) | Consistent | Authored media is public; user files are not | User books are never on the public tree. |
| [AGENTS.md](../../AGENTS.md) § Pricing Tiers | **Gap** | Lists free/pro features; does not mention any shelf limit | The advertised comparison must be extended (§ Pro Gate). |

**Undocumented in full:** the offline-copy state, the first-open auto-sync migration, the
per-language shelf limit, and the image shelf on mobile. An ADR is needed (§ Documentation Impact).

## Overview

Today a user's ebooks and images live only on the device they were added on. A book
imported on a laptop is not on the phone; clearing browser storage loses it. This spec
makes the user's shelf follow them:

- Adding a book or image is local-first, as now. When the user **opens** it in the reader,
  the bytes are uploaded to the user's private store (SPEC-113). Once uploaded, the item
  is on the shelf of every signed-in device.
- Other devices show the item as **online only**: listed, not downloaded. Tapping it
  downloads it (streamed through Flask) and opens it. The user can also choose
  **make available offline** from the action menu, which keeps a local copy on that
  device. A small green check marks items that have a local copy on this device.
- The server stores each file once per user, keyed by MD5. Adding the same bytes twice,
  under two names, or on two devices never creates two stored copies.
- Free users keep at most **3 ebooks per language** on the shelf, counting books that are
  synced and books that are not. Pro users get **50 per language**.

This spec is about **content** on the shelf. Reading progress already syncs by SPEC-065;
it is unchanged except that its `epub_book` rows now refer to an uploaded file.

## User Stories

- As a student, I want the books I read on my laptop to be on my phone, so I can keep reading on the train.
- As a student, I want to open a book on my phone without downloading the whole file, so the first open is quick and my storage is not filled.
- As a student on a plane, I want the books I marked "make available offline" to open with no network.
- As a student who imported the same book twice under different names, I want one copy on the shelf and one copy on the server.
- As a free user, I want to know exactly how many books I can keep per language, and to be shown the Pro option before I hit the limit.
- As an existing user upgrading to this feature, I want to decide whether my current books are uploaded or deleted, with nothing done without my choice.

## Scope

**In scope**

- Ebook shelf sync on web and mobile: EPUB (both platforms) and PDF (web only; mobile has no PDF reader — SPEC-089).
- Image reader sync on web and mobile, with a persisted mobile image shelf as a prerequisite (Phase 0).
- MD5 dedupe per user on the server.
- Per-device offline availability and the green check.
- One-time first-enable migration of existing books and images, with a sync-or-delete prompt.
- The per-language shelf limit: free 3, Pro 50, enforced on the device and on the server.
- Advertising the limit wherever free and Pro are compared.

**Non-goals**

- **No sharing.** A book is visible to its owner only (SPEC-113 G2). No public links, no shared shelves.
- **No cross-user dedupe.** Dedupe is per user. Two users uploading the same book store two copies. Cross-user dedupe would reveal whether another user holds a given file, and would make deletion depend on other users.
- **No text or highlight sync.** Notes, highlights and per-word state stay on the device (SPEC-065 § Non-Goals still applies to them).
- **No conversion.** EPUB/PDF/PNG/JPEG/WebP are stored as uploaded.
- **No server-side reading of content.** No OCR, parsing or indexing on the server. The image OCR result is a separate question (D7).
- **No quota in bytes.** The per-kind byte cap (SPEC-113) is the only storage bound. The shelf limit is a count, not a byte quota (D2).
- **No auto-download.** A remote-only book is never downloaded in the background.

## Data Model

Two new kinds in the SPEC-113 registry; one new shelf table for per-book metadata. No new
upload, download or delete path (SPEC-113 G8).

### Registry entries (Flask, `utils_user_files.py`)

```python
FILE_KINDS['ebook'] = FileKind(
    owner_types=('book',),
    mimes=('application/epub+zip', 'application/pdf'),
    magic=(b'PK\x03\x04', b'%PDF-'),     # EPUB is a ZIP; the mimetype entry is checked on the head
    max_bytes=EBOOK_MAX_BYTES,            # D4; default proposal 128 MiB
    replaces_slot=False,                  # a book is identified by md5, not a slot
    disposition='attachment',             # EPUB/PDF may embed script: never inline (SPEC-113)
)

FILE_KINDS['image'] = FileKind(
    owner_types=('image',),
    mimes=('image/png', 'image/jpeg', 'image/webp'),   # raster only; no SVG, no HEIC (SPEC-090)
    magic=(b'\x89PNG\r\n\x1a\n', b'\xff\xd8\xff', b'RIFF'),  # RIFF is checked with 'WEBP' at offset 8
    max_bytes=IMAGE_MAX_BYTES,            # default proposal 16 MiB
    replaces_slot=False,
    disposition='inline',                 # raster only, nosniff always
)
```

`ebook` and `image` are both appending kinds: many live files per owner, no `live_key`.
The shelf's "one row per book" is enforced by the `md5` rule below, not by the store.

### `public.user_book_files` — the per-user MD5 index

The store's `user_files.file_id` is client-generated (SPEC-113). Dedupe needs a
server-computed key, so a metadata row is added alongside it. One row per (user, kind, md5)
live file.

```sql
create table public.user_book_files (
  user_id      uuid   not null references auth.users(id) on delete cascade,
  kind         text   not null,                 -- 'ebook' | 'image'
  md5          text   not null check (md5 ~ '^[0-9a-f]{32}$'),  -- computed by the server on complete
  file_id      text   not null,                 -- the user_files row that holds the bytes
  l2           text   not null,                 -- language the book belongs to ('' for images in v1, D6)
  title        text   not null default '',
  author       text   not null default '',
  byte_size    integer not null,
  mime         text   not null,
  added_at     bigint not null,                 -- client clock, ms
  updated_at   bigint not null,                 -- server clock, ms (LWW)
  deleted_at   bigint,                          -- shelf tombstone (SPEC-065 pattern)
  primary key (user_id, kind, md5)
);

-- the per-language limit is a count over live shelf rows
create index user_book_files_shelf
  on public.user_book_files (user_id, kind, l2) where deleted_at is null;
```

Why this shape:

- **The key is `(user_id, kind, md5)`.** That is the dedupe rule, in the schema. A second
  upload of the same bytes for the same user and kind is a conflict that resolves to the
  existing row (§ Dedupe), never a second row.
- **A book is a shelf entry; a file is bytes.** Several shelf entries can never point at
  one file, because the key is the md5. So the 1:1 mapping is kept and deletion is simple:
  a shelf delete tombstones the row and the bytes are removed with it (§ Deletion).
- **`l2` is on the row**, so the per-language limit is a single indexed count, and the
  server does not need to parse the file to know the language.
- **RLS**: owner-only, the same policy shape as `user_files` (SPEC-113 § RLS and grants).

Reading progress stays in SPEC-065's `epub_book` rows, keyed by the same `md5` (it
replaces the local `bookId`; see D1).

## Dedupe (MD5, server side)

The requirement is that dedupe happens on the server. The rule:

1. **Client computes MD5 before upload** and sends it with the file's byte size in the
   upload **init** call. (Web: a pure-JS MD5 — `crypto.subtle` has no MD5. Mobile: the
   same digest already computed for local dedupe in `apps/mobile/lib/epub-store.ts`.)
2. **Server checks** `user_book_files` for `(user_id, kind, md5)` with `deleted_at is null`.
   - **Hit**: the server answers `200 { "duplicate": true, "fileId": … }`. No bytes are
     sent. The client adds the shelf row pointing at the existing file. (A hit on a
     tombstoned row un-tombstones it: the user is re-adding a book they removed.)
   - **Miss**: the server answers `202 { "upload": true }` and the normal chunked upload
     runs (SPEC-113 § Long takes).
3. **Server re-hashes on complete.** The client's MD5 is a claim. `complete` computes the
   MD5 of the assembled bytes while streaming (`md5_file` on the assembled temp file, in
   the same pass as the sha256 check). A mismatch is `422 file_hash_mismatch` and the
   parts are kept (SPEC-113). Only the server-computed MD5 is written to
   `user_book_files`.
4. **The unique key makes a race safe.** Two devices uploading the same book at once: the
   loser's insert hits `23505` and resolves to the winner's row, and its duplicate bytes
   are swept (the same best-effort delete SPEC-113 uses for a voided row).

The pre-check trusts the client's MD5 only to find *the user's own* row. A wrong claim can
only make the device reference a file with different bytes than the user expects — the
device's own book, on its own account. The re-hash at complete is what keeps the stored
MD5 honest.

Dedupe is **per user and per kind.** An ebook and an image with the same bytes are not
merged (they are different kinds with different rules).

## Lifecycle

### States of a shelf item (per device)

| State | Meaning | Shown as |
|---|---|---|
| **Local only** | Added on this device; not yet uploaded | No cloud icon; counts toward the limit (see Pro Gate) |
| **Uploading** | Upload in progress (chunked) | Progress indicator on the card (D8) |
| **Online only** | On the server; no local copy on this device | Cloud icon; tap downloads then opens |
| **Available offline** | Server copy and a local copy on this device | **Small green check** |
| **Upload failed** | Upload stopped; retried on next open or when online | Warning icon with retry; the local copy still works |
| **Unreadable** | Local copy missing or corrupt, server copy present | Re-downloads on open; ADR-0049 path if the server copy also fails |

Availability is **device state**, not synced. Two devices can differ: a book can be
available offline on the phone and online-only on the laptop. The offline set is not
written to the server.

### Upload on open

When the user **opens** a local-only book in the reader:

1. The reader opens immediately from the local copy. Uploading does not block reading.
2. The client runs the upload init (§ Dedupe). A duplicate completes at once.
3. Otherwise the file uploads in 4 MiB parts while the user reads (SPEC-113 § Long takes).
4. On success the item is **Online only** on this device **plus** it keeps its local copy,
   so it is **Available offline** on this device. The green check is shown. (The check
   means "a local copy exists here", so uploading a book the user opened also gives it a
   check on the device that uploaded it.)
5. On failure the item stays **Upload failed**. It retries on the next open and when the
   app next has a connection. No upload runs for a book that is only on the shelf and
   never opened — that is the "on open" rule.

Upload progress: shown on the shelf card and in the reader's header while in flight
(D8). The reading-progress bar (SPEC-065 `progress`) is unchanged.

### Opening a remote-only book

1. Tapping an **Online only** card downloads the bytes from `GET /files/<file_id>?…`
   (Range-capable, SPEC-113), with progress on the card.
2. The download is written to the local store, the item becomes **Available offline** on
   this device, and the reader opens.
3. A download that fails leaves the card **Online only** with an error and a retry. No
   partial file is kept as readable.

Making a book available offline from the action menu runs the same download with no
reader open.

### Action menu

The item action menu gains one entry that toggles the device's availability:

- **Make available offline** — for an *Online only* item; downloads it to this device.
- **Make online only** — for an *Available offline* item; deletes the **local** copy on
  this device only. The server copy and other devices are untouched. The green check
  goes away.

Other menu items (remove from shelf, etc.) keep their current behaviour, with the
deletion rules in § Deletion. For a *Local only* item the entry is hidden until the item
has been uploaded.

### First enable: existing books (migration)

When a user first gets this feature (on each app, once per account), existing local books
and images that have no server row are not uploaded silently. Before anything uploads, the
app shows a prompt:

> Sync your books to the cloud? Your N books and M images will be uploaded so they show up
> on your other devices.
>
> **[Sync all]**   **[Delete all]**   *(Not now — ask me later)*

- **Sync all** — every local book and image runs the upload path above, in the background,
  with the shelf showing progress. (Explicit, so it uploads everything, not just opened items.)
- **Delete all** — every existing local book and image is removed from this device. The
  prompt says so, and asks for a second confirmation because it is irreversible.
- **Not now** — nothing changes; the prompt returns on the next launch until answered.

Consequences to decide (D9): whether "Sync all" respects the free limit (it must — see the
Pro gate), and what happens to books over the limit.

Shelf counts in the prompt are the device's local counts. Books already on the shelf above
the free limit are handled by the rule in § Pro Gate, not by this prompt.

## Pro Gate

### Rule

- **Free**: at most **3 ebooks per language** on the shelf.
- **Pro (and trial)**: at most **50 ebooks per language**.
- The count is **all ebooks on the shelf for that language**, whether synced, local-only,
  or online-only. "Synced or not" is explicit in the requirement, so a local-only book
  counts.
- Images are not counted (D6 — recommended default; to be decided).
- Languages count separately. Free: 3 Spanish + 3 Japanese is allowed.

### Enforcement

- **On the device, at add time.** Adding a fourth free book in a language is blocked with an
  explanation and the Pro option. This is the only check for an unsynced local book.
- **On the server, at upload init.** `POST` init for a new `(user, kind='ebook', md5)` row
  counts live `user_book_files` rows for `(user, l2)` against the plan's limit. At the limit
  it answers `403 { "error": "…", "code": "book_limit_reached", "limit": 3, "count": 3 }`.
  A duplicate hit is **not** a new book and is allowed at the limit (it does not grow the
  shelf) — no, see D10.
- **Plan lookup**: the plan comes from the same subscription check the rest of Flask uses.
  Trial counts as Pro (ADR-0034 § Free Trial, SPEC-039 M1). Pro state is not trusted from
  the client.

### Over the limit (existing or downgraded users)

- Books already on the shelf are **never removed** by the limit. Reading them, syncing
  them and keeping them stays allowed.
- The limit blocks **adding** a book to a language at or above it. Adding is the only
  blocked action.
- A downgraded user (Pro → free) with 10 Spanish books keeps all 10 and cannot add another
  Spanish book until they are back to fewer than 3 (D10).

### Advertising (required wherever free and Pro are compared)

The limit must appear in every free-vs-Pro comparison. Known locations, from a search of
`apps/web/src` and the CSV:

- `apps/web/src/app/[l1]/[l2]/go-pro/page.tsx` — the Pro page comparison table.
- `apps/web/src/components/landing/pricing-section.tsx` — the landing pricing table.
- `translations.csv` keys `pricing.feature_library`, `pricing.free_transcripts`,
  `pricing.pro_transcripts`, `pricing.feature_*`. New keys:
  - `pricing.feature_books` — "Books on your shelf (per language)"
  - `pricing.free_books` — "3 per language"
  - `pricing.pro_books` — "50 per language"
  All 18 locales are required (AGENTS.md § Internationalization). `pricing.free_word_examples`
  is the precedent: "5 per word" must match the constant (D2 of ADR-0034).
- `apps/web/src/components/ai-chat/chat-pro-gate.tsx` and `sale-notice.tsx` only if they
  list features; check before editing.
- The **limit reached** message on web and mobile (new key `msg.book_limit_reached`): it
  names the language, the count and the Pro limit, and offers the upgrade.
- AGENTS.md § Pricing Tiers: add the line to both the Free and Pro lists.

The constants (`FREE_BOOKS_PER_LANGUAGE = 3`, `PRO_BOOKS_PER_LANGUAGE = 50`) are defined
once in `packages/shared/src/constants.ts` and read by the Flask check. If the number changes,
the CSV keys change with it, the same rule as `pricing.free_word_examples`.

## API

All endpoints are Flask, authenticated with the user's bearer JWT
(`utils_auth.authenticated_user_id()`), and extend the SPEC-113 surface rather than add a
second upload path.

| Method | Path | Purpose | Notes |
|---|---|---|---|
| POST | `/books/init` | Upload init: `{ kind, md5, byteSize, mime, l2, title, author, addedAt, fileId }` → `200 duplicate` / `202 upload` / `403 book_limit_reached` / `409` | The dedupe and limit check happen here |
| POST | `/books/<file_id>/complete` | Verify, re-hash, write row | Wraps SPEC-113 `complete` (sha256 + md5) |
| GET | `/books?kind=ebook\|image` | The user's live shelf | Returns metadata for all devices |
| GET | `/books/<md5>/url` | Short-lived download URL | SPEC-113 `url`; 300 s TTL |
| PUT | `/books/<md5>` | Update title/author/`updatedAt` (LWW) | Shelf metadata only |
| DELETE | `/books/<md5>` | Remove from shelf (tombstone) and delete bytes if no other row refers to them | Owner only |

Chunk upload (`/files/<file_id>/chunk`, `/chunks`) is reused unchanged from SPEC-113.

Sync: shelf rows are appended to `user_sync_log` (entity `user_book`), so other devices learn
about adds, renames and removes through `/sync/pull`. Tombstones are required (a stale
offline PUT must not resurrect a removed book, SPEC-065). Reading progress uses SPEC-065's
`epub_book` entity, now keyed by `md5`.

Error codes: `403 book_limit_reached`, `409 book_conflict` (the same md5 under another kind
is not a conflict; reserved), `413 file_too_large` (SPEC-113), `415 file_type_mismatch`,
`422 file_hash_mismatch`, `502 file_store_unavailable`.

## Image Reader Sync

The image reader's shelf is the gallery (SPEC-090): per image, the bytes, a title, the OCR
markdown and the selection. Sync treats each image like a book with three differences:

- **Kind `image`**, not `ebook`; its own cap (D4), no language limit (D6).
- **Downscaled copy vs original.** SPEC-090 sends a downscaled copy to OCR but keeps the
  full-resolution original for display. Only the **original** is uploaded. The downscaled
  copy is regenerated on each device as needed.
- **OCR result.** The OCR markdown is text and small. Syncing it means a second device
  does not re-run a paid `/vision` call (D7).

**Prerequisite (Phase 0):** mobile's image gallery is not persisted (SPEC-090 §
Persistence). It must gain a persistent store (file-backed, like `epub_library/`) before
it can sync. Web already persists in IndexedDB (`image-reader-store.ts`).

## Phasing

Each phase is a task item (docs-first workflow: one commit per item).

0. **Mobile image shelf persistence** — the file-backed image store on mobile, with a
   migration of the in-memory gallery. Web: unchanged. Nothing synced yet.
1. **Doc supersession** — ADR-0058 (see § Documentation Impact) and the amendments to
   SPEC-065, SPEC-053, SPEC-113 and ADR-0053. No code.
2. **Server registry + `user_book_files`** — two kinds, the table, RLS, the MD5
   re-hash at complete, the `book_limit_reached` check, and unit tests (no host needed).
3. **Server endpoints** — `/books/*`, sync entity `user_book`, the `epub_book` move to md5.
4. **Web ebook sync** — MD5 in the browser, upload on open, remote-only cards,
   "make available offline", green check, first-enable prompt.
5. **Mobile ebook sync** — the same on mobile, on the existing sync engine.
6. **Image sync** — web then mobile, after Phase 0.
7. **Pro gate UI and advertising** — limit messages, the pricing and Pro copy in 18 locales.

Phases 4–7 each need a host round-trip probe (SPEC-113 § Verification) before the next starts.

## Documentation Impact

These changes are part of this feature, in the same commit as the behaviour they describe
(AGENTS.md § When You Make Changes):

1. **New ADR-0058 — "Reader content syncs through the user-file store; the shelf limit"**.
   It supersedes, in part: SPEC-065 § Non-Goals (binary upload; remote-only entries), SPEC-053
   Phase 2 (EPUB shelf local-only), SPEC-113 § Future kinds (reader content), and ADR-0053
   decision 11 (storage bounded by retention, not plan — amended to allow the per-language
   count). It also restates ADR-0034 D5 with the reader exception, if D2 is accepted. Add the
   Metadata block and a row in `docs/adr/README.md`.
2. **Amend SPEC-065**: replace the Non-Goals and the "Dedupe" paragraph with a pointer to
   SPEC-130; state the sync key moves from SHA-256 to MD5 (D1).
3. **Amend SPEC-113**: move reader content from "Future kinds" to a Kind Rules entry that
   points at SPEC-130; add the `ebook` and `image` registry entries.
4. **Amend SPEC-085 / SPEC-089 / SPEC-090**: Persistence sections now describe the synced
   shelf; mobile image persistence (Phase 0) is recorded.
5. **Amend AGENTS.md § Pricing Tiers** and the pricing copy (§ Advertising).
6. **ROADMAP.md**: add the feature under Phase 5 when Phase 2 starts.
7. **User docs** (`apps/web/content/docs/`): a short "Sync your shelf" page, written for a
   learner, with the limit stated. Translations regenerated per AGENTS.md.

## Logging

All logs use the app's logger with the bracketed prefix (`[LP Web]`, `[LP Mobile]`,
`[LP Admin]` for admin). Info level (`log()`) by default. Log at least:

- the upload init decision: `duplicate` / `upload` / `book_limit_reached`, with `md5`, `kind`,
  `l2`, the current count and the limit;
- the server MD5 vs the client MD5 at complete, and any `422`;
- each state transition of a shelf item (local → uploading → online-only → offline);
- the first-enable prompt outcome (`sync all` / `delete all` / `not now`) with the counts;
- every download start, end and failure, with byte count and duration.

Do not log book titles, file names or any content. MD5 and file ids are fine.

## Testing

- **Dedupe**: same bytes twice → one row, one file, `duplicate: true` on the second; a
  client MD5 that does not match the bytes → `422`, nothing written; two concurrent inits for
  the same md5 → one row (`23505` resolved); a tombstoned md5 is re-added on a duplicate hit.
- **Limit**: free: the 4th ebook in a language → `403`; the same book again is not a new
  book; another language is counted separately; Pro: the 51st → `403`; trial counts as Pro;
  a downgraded user keeps all books and cannot add one.
- **Ownership**: another user's `md5` → `404`, never bytes; the dedupe is not visible across users.
- **Kinds**: an EPUB whose bytes are not a ZIP → `415`; a PDF with an EPUB MIME → `415`;
  an SVG as image → `415`; `ebook` is always `attachment`; `image` is `inline` with `nosniff`.
- **Offline state**: "make online only" deletes only the local copy; the server row and the
  other device are unchanged; the green check follows the local copy, not the server.
- **Remote-only open**: a failed download leaves the card online-only with retry; no partial
  file is readable; a download interrupted and resumed uses the chunk path.
- **First enable**: the prompt is shown once; "not now" re-prompts on next launch; "sync all"
  uploads every local book and image; "delete all" needs the second confirmation and removes
  only local copies.
- **Deletion**: removing a shelf entry tombstones it and deletes the bytes when no other live
  row refers to them; account deletion (SPEC-041) removes the user's `user_book_files` rows
  and the objects (`delete_all_for_user`, SPEC-113).
- **Host probe** (SPEC-113 § Verification): init → upload → complete → download (`206`) →
  delete, for one EPUB and one PNG, with the real host.
- **Typecheck and build**: `npx turbo typecheck`, `npm run build:check -w apps/web`. No native
  build without explicit consent (AGENTS.md § Commands).

## Acceptance Criteria

| # | Criterion |
|---|---|
| A1 | Opening a local-only book uploads it; the shelf shows it on another signed-in device as online-only |
| A2 | Tapping an online-only book downloads it and opens it; it then shows the green check on that device |
| A3 | The action menu offers "Make available offline" / "Make online only" and changes only the current device |
| A4 | The same bytes uploaded twice by one user produce one stored file and one shelf row |
| A5 | The server recomputes MD5 on complete; a wrong client MD5 is refused |
| A6 | First enable shows the sync-or-delete prompt before anything uploads; nothing uploads without a choice |
| A7 | A free user cannot add a fourth book in one language, counting synced and unsynced books |
| A8 | A Pro user can add up to 50 per language; a trial user is treated as Pro |
| A9 | A user over the limit keeps all books; only adding is blocked |
| A10 | The limit is stated in the Free and Pro comparison on the Pro page, the landing pricing table, and AGENTS.md |
| A11 | Image sync works on web and mobile; mobile images persist across restarts |
| A12 | No client ever receives a shared-host URL or a store key |
| A13 | Deleting a book on one device removes it from every device and frees its bytes when no other row refers to it |

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| MD5 is not collision-resistant | MD5 is used only as a per-user dedupe key; integrity is the sha256 check at complete (SPEC-113) plus the server re-hash. A collision would require one user to craft a file that matches another of their own books |
| Large EPUB/PDF exceed the 32 MiB SPEC-113 default | `EBOOK_MAX_BYTES` is a separate decision (D4); the chunk path already handles the host envelope |
| Offline device adds books past the limit | Device enforces at add time; server enforces at init; the over-limit upload is refused and the book stays local-only with a clear state (D10) |
| Uploading on open surprises a user on mobile data | Open does not block; the upload progress shows; a Wi-Fi-only setting is an open question (D8) |
| Users lose local books on "delete all" | Second confirmation; the prompt states the loss; the default is "not now" |
| A book whose local file is lost on one device | "Unreadable" re-downloads from the server; ADR-0049 path only if the server copy also fails |
| EPUB embedding script | `attachment` disposition only; the reader renders its own content (SPEC-113 Future kinds) |
| Copyright of user-supplied books stored on our host | Decision D3; storage is private and owner-only, but ownership of the content question is for the product owner |

## Decisions Needed

Each has a recommended default. The spec cannot move past draft until D1–D3 are decided.

1. **D1 — Dedupe key.** MD5 (requested) is the server dedupe key. The SPEC-065 sync key is
   SHA-256, and web's IndexedDB id is SHA-256. **Recommended:** MD5 as the server dedupe key
   (per user); keep SHA-256 as the integrity check at complete; move `epub_book.bookId` to MD5
   and keep the local SHA-256 id on web as a local-only key. Note that web needs a pure-JS MD5
   (no `crypto.subtle` support).
2. **D2 — Is a per-language book count a plan gate the architecture allows?** ADR-0053 decision
   11 says storage is bounded by retention, not plan; ADR-0034 D5 says core content is not
   paywalled. **Recommended:** accept it as a count limit on the shelf (not bytes, not attempts),
   record the exception in ADR-0058, and keep reading, opening and deleting free for every
   plan. If the product owner rejects it, the gate is removed and the free plan is unlimited.
3. **D3 — Hosting user books server-side.** SPEC-113 flags a copyright question for hosting
   user-supplied books; the store is private and owner-only. **Recommended:** proceed with
   private owner-only storage and state it in the privacy copy (SPEC-113 § Privacy), with the
   product owner confirming the legal position.
4. **D4 — Per-kind byte caps.** SPEC-113 default is 32 MiB. **Recommended:** `ebook` 128 MiB,
   `image` 16 MiB. Both are chunked, so the host ceiling (512 MB) is not reached.
5. **D5 — PDFs in scope?** PDFs are on the web shelf only (SPEC-089; mobile has no PDF reader).
   **Recommended:** include PDFs on web in v1; mobile PDF sync is deferred until a mobile PDF
   reader exists.
6. **D6 — Do images count toward the limit?** The requirement limits ebooks only.
   **Recommended:** images are not counted and have no language limit in v1; revisit with
   real usage.
7. **D7 — Sync the OCR result?** **Recommended:** yes, store the OCR markdown with the image row
   (text, small), so another device does not re-run `/vision`. It is cache-keyed by bytes, and
   the downscaled bytes differ per device, so the server cache would not help.
8. **D8 — Upload progress and Wi-Fi.** The requirement says "the progress bar should now
   reflect that". The existing reader progress bar shows reading position, so this is
   ambiguous. **Recommended:** a separate upload indicator on the card and in the reader header;
   the reading progress bar is unchanged. Also ask: upload on Wi-Fi only, with a setting?
   **Recommended:** upload on any connection by default, with a Wi-Fi-only toggle later.
9. **D9 — First-enable prompt for over-limit users.** A free user with 10 Spanish books: "Sync
   all" uploads them? **Recommended:** "Sync all" uploads up to the limit for each language and
   leaves the rest local-only with a "Over your plan limit — upgrade to sync" state. "Delete all"
   is unaffected.
10. **D10 — Limit on duplicates and downgrades.** **Recommended:** a duplicate of an existing
    book never counts (it does not grow the shelf), so it is allowed at the limit. A downgraded
    user keeps all books and cannot add until below the limit.

## Open Questions

1. **Unsynced books on a second device.** If a book is only on the laptop and never opened,
   it is not on the phone. Is that the intended "on open" behaviour, or should "Sync all" run
   on every device? (Current spec: opening is the trigger, as requested.)
2. **Trial.** Recommended: trial counts as Pro (ADR-0034). Confirm.
3. **Deleting from the shelf vs making online only.** Current spec: "remove from shelf" deletes
   the server copy for everyone; "make online only" touches only this device. Confirm that
   removing a book on any device removes it everywhere (it is the Dropbox-style reading of
   "delete"), which is irreversible after the grace window.

## Dependencies

- **SPEC-113** — the store, the chunked upload, `Range`, ownership and the sweep. This spec adds two registry entries and one table.
- **SPEC-065** — `epub_book` progress rows and the sync entity. Its non-goals are superseded here.
- **SPEC-053** — the mobile sync engine (`sync.db`, outbox, pull). The shelf rides it.
- **SPEC-090 / SPEC-089 / SPEC-085** — the reader surfaces and their persistence. Phase 0 changes the mobile image gallery.
- **ADR-0049** — unreadable-file recovery, reused for the "unreadable" state.
- **ADR-0034 / ADR-0053** — the pro-gate and storage decisions amended by D2.
- **SPEC-041** — account deletion must remove shelf rows and bytes.
- **SPEC-039 / ADR-0023** — Flask is the only gateway, and the subscription check is the plan source.
