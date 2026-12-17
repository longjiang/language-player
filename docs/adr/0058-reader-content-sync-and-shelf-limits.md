# ADR-0058 — Reader content syncs through the user-file store, and the shelf is bounded per language

**Status:** Accepted (2026-12-05)
**See also:**
- [SPEC-130: Ebook and Image Cloud Sync](../specs/130-ebook-and-image-cloud-sync.md) — the feature this decision makes possible
- [ADR-0053: Task state syncs through Flask, and user files live in a private store on the shared host](0053-task-data-sync-and-user-files.md) — the store, and decision 11, which this record amends
- [SPEC-113: User File Store](../specs/113-user-file-store.md) — the mechanism (kinds, chunks, `Range`, ownership) reused unchanged
- [SPEC-065: EPUB Progress Sync](../specs/065-epub-progress-sync.md) — the progress rows whose Non-Goals this supersedes
- [ADR-0034: Pro Gating — "Try Then Pay"](0034-pro-gating-freemium-strategy.md) — D5, which this record keeps while adding one exception
- [SPEC-053: Mobile Offline Mode](../specs/053-mobile-offline-mode.md) — the sync engine the shelf rides

---

## Context

ADR-0053 built one private store for every user-created binary and left reader content out of
scope for a reason it recorded: SPEC-113 § Future kinds says moving EPUB/PDF/images server-side
"is a feature (library listing, dedupe, shelf, progress), not just a registry entry", names two
hazards (EPUB is a ZIP of HTML/CSS/JS; PDF can embed JavaScript), and raises a copyright question
for hosting user-supplied books.

SPEC-065 then designed progress sync and made the same exclusion explicit: "**No EPUB binary
upload**" and "**Remote-only bookshelf entries in v1** — a device only materializes books it
already has locally". SPEC-053 Phase 2 lists the EPUB shelf as local-only.

The product now needs the opposite. A user who imports a book on a laptop expects it on their
phone. Books live in device storage today (web IndexedDB, mobile files), so clearing browser
storage loses them, and nothing follows the user between devices. The reader is also one of the
few places where a per-item limit is a natural product lever: a shelf is a set of items, not an
unbounded stream of bytes.

The store is now built and host-verified (SPEC-113: 18/18 host probe, 26/26 composed pass), so
the two hazards SPEC-113 named can be answered rather than avoided, and the mechanism no longer
needs inventing.

## Decision

**Reader content — EPUB, PDF and images — syncs through the SPEC-113 user-file store as two new
kinds, and the shelf is bounded per language as a plan feature.**

1. **Two kinds, no new infrastructure.** `ebook` (`application/epub+zip`, `application/pdf`) and
   `image` (PNG/JPEG/WebP only) join `FILE_KINDS`. Both are appending kinds. Nothing about the
   store changes: same chunked upload, same `Range` reads, same ownership check, same sweep.
   The claim in SPEC-113 that a second kind is "a registry entry plus a client surface" is now
   tested for the first time.

2. **Dedupe is SHA-256, per user, on the server.** `public.user_book_files` is keyed by
   `(user_id, kind, sha256)`, and the server recomputes the digest at `complete` rather than
   trusting the client's claim. One key serves dedupe, integrity and the `epub_book` sync key,
   so there is no MD5/SHA-256 split across platforms. Dedupe is per user: cross-user dedupe would
   leak whether another account holds a file.

3. **The two hazards are answered by disposition and a single renderer, not by exclusion.**
   `ebook` is `attachment`-only and is never `inline`, so an EPUB or PDF can never be served as
   a document from our own origin. Both are rendered by our own reader, which parses the bytes
   itself. `image` is `inline` only because its allow-list is raster-only, and `nosniff` is
   always set.

4. **Upload happens at import, not at open (amended 2026-12-16).** Every selected
   book immediately gets a provisional card. Prepare local metadata and covers
   before transfer. Each card has one progress bar, in the reading-progress
   slot. Only a confirmed account copy earns a sync checkmark. See SPEC-130
   for the queue, failures and duplicate handling.

5. **A shelf limit is a new kind of Pro gate: a per-language item count.** Free keeps 3 books and
   3 images per language; Pro (and trial, which is a Pro subscription) keeps 50 of each. Ebook and
   image pools are separate. This is an explicit **exception to ADR-0053 decision 11** — "File
   storage is bounded by retention policy, not by plan" — and does not extend further: the gate
   counts **items on a shelf**, never bytes, never attempts, and never a per-file allowance. It
   is recorded, not inferred, because decision 11 otherwise forbids it.

6. **ADR-0034 D5 stands, with this one carve-out.** D5 rejected paywalling core content: videos,
   languages and the dictionary. Reading is core too, so every shelf item that exists stays
   readable, openable and deletable on every plan. The limit blocks **adding** a fourth item to a
   language and nothing else. A downgraded user keeps their **3 most recently accessed** items per
   language and kind; the rest are removed after a warning that names them, with no grace period.

7. **Availability is device state and is never synced.** "Make available offline" and "make online
   only" change one device's local copy. The server stores the bytes once; each device decides
   whether it holds a copy. A green check marks a local copy, which is the only thing it can
   honestly mean.

8. **Images sync as the OCR-size copy.** SPEC-090 already downscales before `/vision`; that copy is
   what uploads. The original is not uploaded, so the shelf serves the same image the reader
   displays everywhere, and the per-kind cap is 2 MiB rather than one large enough for a
   full-resolution photo. The OCR markdown rides the shelf row, so a second device does not pay
   for `/vision` twice.

9. **Progress keeps its own rows, keyed by the same digest.** SPEC-065's `epub_book` entity is
   reused; only its `bookId` becomes the SHA-256 of the bytes (it already was, in that design;
   mobile's local `md5-` id migrates to it). Reading progress and shelf membership stay separate
   concerns with separate writers.

10. **Deletion is shared; availability is local.** Removing a book from the shelf removes it from
    every device and frees its bytes when no other shelf row refers to them. "Make online only"
    affects one device. Account deletion removes the user's shelf rows and objects
    (`delete_all_for_user`, SPEC-113).

## Consequences

**Gains**

- A user's books and images follow them between web and mobile, and survive a cleared browser.
- The store's "a second kind is cheap" claim is proven twice, with two different MIME shapes and
  two different dispositions.
- Dedupe means re-importing under a new name, or from a second device, costs nothing on the
  server.
- The reader gains a product lever (the shelf) that costs no infrastructure and does not touch
  reading.
- One progress bar makes import honest: the bar means "this book is saved to your account", not
  "the file was copied somewhere".

**Costs and risks**

- **A plan gate on core content, contrary to the prior stance.** Mitigated by scope: adding only,
  never reading or deleting, and recorded explicitly in decision 5.
- **Removal is irreversible.** A downgrade or a "sync all" that exceeds the limit deletes items
  the user had. Mitigated by a review list and a warning naming each item before anything runs —
  no silent deletion, but the risk is real and permanent.
- **Images are stored at OCR resolution.** A user who expected to retrieve their full-resolution
  photo from another device cannot. Accepted by the product owner; the alternative (a large
  display copy) was considered and declined.
- **Hashing on import costs time on a phone.** A 32 MiB EPUB hash is a visible stage. It is one
  pass, it happens once per file, and it is inside the import bar rather than blocking the reader.
- **Hosting user-supplied copyrighted books.** Accepted: private, owner-only, never public, and
  covered by the privacy copy. The legal position remains the product owner's to confirm.
- **One more server surface for content**, on a single shared box with no SLA, which is already a
  product dependency (ADR-0053 consequences).

## Alternatives Considered

- **Keep reader content local-only (SPEC-065, SPEC-053, SPEC-113 as written).** Rejected: the
  cross-device requirement is the point of the feature.
- **Supabase Storage for books.** Rejected again for the same reasons as ADR-0053 revision 1
  (quota wall at exactly this volume, egress, and clients may not reach a storage backend), plus
  `*.supabase.co` being unreachable from mainland China (ADR-0046).
- **MD5 as the dedupe key.** Rejected in favour of SHA-256: one key for dedupe, integrity and
  sync; MD5's collisions are well known; and the server already streams a SHA-256 at `complete`,
  so nothing is added.
- **A quota in bytes instead of a count.** Rejected: a byte quota is what decision 11 forbade, it
  punishes a long book rather than a large shelf, and it makes the advertised comparison hard to
  state.
- **Cross-user dedupe.** Rejected: it would reveal whether another account holds a given file.
- **A grace period on downgrade removal.** Considered; declined. Books stay readable on every plan,
  and a grace window would leave the shelf over its limit with no clear rule for what is readable.
- **Uploading the full-resolution image.** Considered; declined. OCR resolution is what the reader
  shows everywhere, and it keeps the cap small.
- **A second progress bar for upload.** Rejected: two bars for one action is exactly the confusion
  the unified bar removes.
