# SPEC-113: User File Store

## Metadata

- **Spec ID**: SPEC-113
- **Feature**: A private, per-user byte store on the shared host — per-kind policy, resumable chunked upload, owner-only playback and deletion — for files users create (first kind: a student's task recording)
- **Status**: **in progress — backend implemented and host-verified (2026-11-25).** The eight PHP endpoints are deployed and pushed to `zerothero-server`, `utils_user_files.py` + `routes/user_files.py` are in the backend, the `user_files` migration is applied, and `scripts/probe-user-files.sh` passes 18/18 against the live host. No client uses the store yet; the first consumer's UI is SPEC-111 Phase 2/3.
- **Created**: 2026-11-25
- **ROADMAP Phase**: Phase 5 (first consumer is the interactive textbook; the store itself is cross-cutting)
- **Governing decision**: [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) revisions 1–4
- **Consumers**: [SPEC-111](111-task-data-sync-and-recordings.md) — task state sync, with `task_recording` as the first registered kind
- **Backend ref**: `zerotohero-python-server/routes/user_files.py` (new), `utils_user_files.py` (new); the cache tier this follows is `remote_cache.py`
- **Host ref**: [SPEC-037](037-two-tier-remote-cache-offload.md), [ARCH-034](../arch/034-video-lemmatization-cache.md)
- **Related**: [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md) (Flask is the only gateway), [ADR-0043](../adr/0043-textbook-media-hosted-on-shared-host.md) (authored content stays public on `/data/`), [ADR-0046](../adr/0046-china-blocked-third-party-hosts.md) (no client-addressable storage host), [SPEC-041](041-delete-account.md) (account deletion), [SPEC-039](039-full-database-migration-supabase.md) (Supabase is the row store)

## Overview

The project needs somewhere to put files its users create: today a student's spoken
answer to a task; later profile images, attachments on a note, exported decks. None of
those are authored content, so none can live on the public `/data/` tree; none is a row,
so none fits in Supabase; and a client must never reach a storage backend directly
(ADR-0023, and `*.supabase.co` is TLS-filtered in mainland China per ADR-0046).

This spec defines one private store for all of them:

- **bytes** in a tree on the shared host, outside the web root, reachable only through
  PHP endpoints behind a dedicated key that only Flask holds;
- **metadata** in one `user_files` table, with the domain meaning carried by
  `kind` / `owner_type` / `owner_id` / `slot` rather than by a table per feature;
- **rules** per kind in a Flask registry: MIME allow-list, magic-byte check, byte cap,
  whether the kind replaces its slot or appends, and how it may be served.

Flask is the only client of the store. Browsers and apps upload to Flask, stream from
Flask, and never learn a host path, a key, or a URL that bypasses ownership checks.

The design exists so the second kind is a registry entry plus a client surface — not a
second table, endpoint family, retention rule and deletion path. [SPEC-111](111-task-data-sync-and-recordings.md)
is the first consumer and supplies the `task_recording` kind entry.

Bounded **support-report evidence** is deliberately not library storage:
[ADR-0069](../adr/0069-feedback-screenshot-evidence.md) and [SPEC-156](156-feedback-intake-and-support-triage.md)
define a narrow exception for up to three voluntary, sanitized screenshots
stored transactionally on a private report child table and readable only by
authorized support staff. The normal owner-only user file store, permissions,
host tree, upload protocol and user-data access remain unchanged.

## Non-Goals

- **No sharing.** No public links, no teacher/staff access, no link expiry, no "anyone
  with the URL" mode. Owner-only is the only access rule.
- **No direct client → store path.** No signed host URLs, no CDN, no bucket
  credentials in a client.
- **No processing.** No transcoding, thumbnailing, speech-to-text, waveform analysis or
  virus scanning in v1.
- **No version history.** A kind either replaces its slot or appends; there is no
  revision list for a file.
- **No per-user quota in v1.** The plan's storage is unlimited (measured 2026-11-25:
  18 TB volume, 3.9 TB free); a per-kind byte cap plus one-live-file-per-slot is the
  bound.
- **No authored media.** Textbook audio and images stay on the public content tree
  (ADR-0043); this store is for user-created bytes only.
- **No client-side MIME trust.** The declared type is verified against magic bytes.
- **No soft-delete UI.** Deletion voids the row and removes the bytes; the metadata
  history stays for the owning feature.

## Goals and Acceptance Criteria

| # | Goal | Acceptance |
|---|---|---|
| G1 | Files are private by default | The tree is not web-reachable (`GET /zerothero-user-files/` → `404`); only Flask holds the key |
| G2 | Only the owner can read their bytes | An unauthenticated or other-user request is refused; every read resolves a `user_files` row for the caller first |
| G3 | One enforcement path per kind | MIME allow-list, magic bytes, byte cap and replace/append are applied once, from the registry; an unknown kind is rejected |
| G4 | Replace or append is a kind's decision, enforced in the database | `replaces_slot` kinds cannot end up with two live files for one slot (partial unique index); appending kinds are unconstrained |
| G5 | A large upload survives a bad connection | Uploads are 2 MiB multipart parts with resume; parts are listed, assembled in order, verified by sha256 and swept when abandoned |
| G6 | Playback streams | `Range` requests return `206` with a correct `Content-Range`, relayed by Flask |
| G7 | Deletion is real | Replacing or deleting a file removes its bytes; account deletion removes the user's tree prefix |
| G8 | A second kind needs no new infrastructure | Adding a kind is a registry entry plus a client surface — no migration, no new endpoints, no new deletion path |
| G9 | Resources are bounded | A `Content-Length` over the cap is refused before the body is read; bodies stream to disk so `memory_limit` never binds |

## Current State (As-Built, Verified)

The store does not exist yet. What exists is the host tier it follows, and the absence
of any upload path in our applications:

- **The cache tier already lives on the same host and works under the same shape** — `save-flask-cache.php` / `load-flask-cache.php` / `delete-flask-cache*.php`, key-gated by `X-Cache-Key` via `hash_equals()` against `apikeys.json`, writing to a tree outside the web root with sanitised bucket/key segments (`SPEC-037`, `ARCH-034`). `save-flask-cache.php` uses `file_get_contents('php://input')` + temp-file rename; `load-flask-cache.php` has no `Range` support. Neither is suitable for user files: they share one credential with the cache, and their shape is cache-shaped (`bucket`/`key`, text payloads).
- **No upload path in our applications.** Flask has no `request.files`, no multipart handling and no `MAX_CONTENT_LENGTH`; no app constructs a `FormData`.
- **The host envelope has been measured** (PHP 8.3, § The measured host envelope) and the tree position has been proven private (`~/zerothero-user-files`, created 2026-11-25, `GET` → `404`).
- **Backup retention is known**: DreamHost keeps ~2 weeks of backups, not guaranteed (§ Privacy).
- **The host's WAF refuses raw binary bodies** (2026-11-25): a POST whose body contains a NUL byte is answered `418` with a 500 page, before PHP runs. Every audio container contains NULs, so **all writes are `multipart/form-data`** (`file` part); a text body passes either way, which is why the cache endpoints' raw-body pattern worked and misled the first design.
- **The same rule applies in front of the Flask API** (2026-12-09, production). `pythonvps.zerotohero.ca` is behind a Cloudflare → Apache gate, and a **raw client → Flask** chunk body containing a NUL byte is answered `418` before Flask runs; the gateway response has no CORS header, so a browser reports it as a CORS failure. A raw **ASCII** body or any multipart `file` part reaches Flask. The chunk endpoint therefore takes the part as a multipart `file` part and every client sends one; the raw branch is kept only for local development and for builds from before this revision.
- **The docroot serves dotfiles by default.** `/apikeys.json` (with the live `cacheKey`) and the whole `/.git/` tree were publicly readable until 2026-11-25; a `.htaccess` now denies `apikeys.json`, `apikeys.example.json`, `.htaccess*` and env files and 404s `/.git` and `/.dh-diag`. The exposed keys still need rotating, and moving the repository out of the docroot is the durable fix.

## Data Model

`supabase/migrations/202611240002_user_files.sql`.

### `public.user_files` — one table for every user-generated binary

Metadata only; the bytes are in the private store (§ User File Store). The
identity of a file is its owner plus a `kind`; the domain meaning of the file is
carried by `owner_type` / `owner_id` / `slot` rather than by columns per feature.

```sql
create table public.user_files (
  user_id         uuid   not null references auth.users(id) on delete cascade,
  file_id         text   not null,           -- client-generated stable id
  kind            text   not null,           -- 'task_recording' today; the policy key
  owner_type      text   not null,           -- 'task' today
  owner_id        text   not null,           -- task id today
  slot            text   not null default '',-- 'task' | blank id | item id
  storage_path    text   not null,           -- '<user_id>/<kind>/<file_id>.<ext>'
  mime            text   not null,           -- validated, as stored
  byte_size       integer not null,
  duration_ms     integer,                   -- client-reported, display only; never validated, never used for a decision
  live_key        text,                      -- '<kind>:<owner_type>:<owner_id>:<slot>' when the kind replaces
  created_at      bigint not null,           -- client clock, ms
  voided_at       bigint,                    -- replaced or deleted; never hard-deleted
  primary key (user_id, file_id)
);

-- "one live file per slot", generic: a kind either sets live_key (replaces) or leaves it null (appends)
create unique index user_files_live_key
  on public.user_files (user_id, live_key)
  where live_key is not null and voided_at is null;

create index user_files_owner on public.user_files (user_id, kind, owner_type, owner_id);
```

Why this shape:

- **`live_key` is the retention policy in the schema.** A replacing kind writes
  `task_recording:task:<task_id>:<slot>`, so re-recording cannot leave two live
  takes even if two uploads race — the loser gets a unique violation (`23505`) and
  the endpoint answers `409`. An appending kind leaves it `null` and is
  unconstrained. Voiding never clears `live_key`, because the index ignores voided
  rows; history keeps which slot a take belonged to.
- **`kind` is the policy key, not an enum in SQL.** Adding a kind must not require a
  migration; the valid set lives in Flask's registry (§ Policy registry).
- **Voided rows are kept.** They are the metadata history of a slot ("this task had
  a 74-second take before the current one"), which is what self-comparison and
  attempt history need; only the bytes are deleted.

### RLS and grants

```sql
alter table public.user_files enable row level security;
-- owner_select / owner_insert / owner_update / owner_delete, each
--   using ((select auth.uid()) = user_id)
grant select, insert, update, delete on public.user_files to authenticated;
```

Defence in depth, not the access path: clients never speak PostgREST (ADR-0023,
SPEC-039 decision 5) and Flask connects as its own role. It matters because
`SUPABASE_REQUIRE_APP_DB_ROLE` can pin Flask to a restricted role
(`utils_db_context.py:70-82`), and because a future client-side mistake should fail
closed.

## Store Layout

### Layout and keys

- Root on the shared host: `~/zerothero-user-files` — a **sibling of the public
  content tree**, outside the web root. Created 2026-11-25 (mode `0750`) and confirmed
  not web-reachable: a probe file inside it answers **`403`** (deny) rather than being
  served, because the docroot exposes a directory only through a symlink and this tree
  has none. (The web root now carries an `.htaccess` that also denies `apikeys.json` and
  the repository internals — see § Current State.)
- Object key: `{user_id}/{kind}/{file_id}.{ext}`. The user prefix is what makes
  account deletion a known-set delete; `file_id` makes an upload idempotent and the
  bytes immutable (no overwrite in normal operation, so no cache invalidation).
- Extension comes from the validated MIME, never from the client's filename.

### PHP endpoints (new, in `zerothero-server`, deployed to the shared host)

Four endpoints, deliberately separate from the cache endpoints so the credential and
the failure domain are separate. All require `X-User-Files-Key` matched with
`hash_equals()` against `apikeys.json` (a new field, e.g. `filesKey`), and answer
`401 Unauthorized` otherwise. All path components are validated with the same
discipline the cache endpoints use: `user` = `[A-Za-z0-9-]{8,64}`, `kind` =
`[a-z0-9_]{1,32}`, `file` = `[A-Za-z0-9._-]{8,80}`; any component containing `..`
or a separator is rejected.

| Endpoint | Method | Contract |
|---|---|---|
| `save-user-file.php` | POST **multipart `file` part** + `?user=&kind=&file=` | writes `~/zerothero-user-files/{user}/{kind}/{file}` via `move_uploaded_file` to a temp name then `rename()`, so a partial upload never becomes visible; `413` above the host ceiling; answers `OK` |
| `load-user-file.php` | GET/HEAD + same query | returns bytes (`200`) or `404`; honours `Range: bytes=start-end` with `206`, `Content-Range` and `Accept-Ranges: bytes`; answers `application/octet-stream` (Flask sets the client-facing type) |
| `delete-user-file.php` | DELETE + same query | `200 OK` or `404` |
| `delete-user-files-batch.php` | POST JSON `{"items":[{"user","kind","file"},…]}` (≤ 2 000) | deletes each, returns `{"deleted":n,"missing":n}` — the account-deletion path |
| `save-user-file-chunk.php` | POST **multipart `file` part** + `?user=&kind=&file=&index=` | writes `<file>.part<index>` atomically; `413` above the measured ceiling; answers `OK` |
| `list-user-file-chunks.php` | GET + same query | returns `{"received":[0,1,3]}` for resume |
| `complete-user-file.php` | POST JSON `{user,kind,file,total,byteSize,sha256}` | concatenates the parts in order **by streaming**, verifies size + sha256, deletes the parts, answers `OK`; `422` on mismatch (parts kept) |

The host ceiling in the write endpoints is a blunt guard set from the measured
envelope (512 MB body, 128 MB memory, 120 s — § The measured host envelope); the
per-kind cap in Flask is lower: 128 MiB for ebooks (SPEC-130), and at most 32 MiB for the other kinds. Every write streams the body
(`php://input` → temp file), never `file_get_contents`, so `memory_limit` never binds.

## Kind Rules

### Policy registry (Flask)

`zerotohero-python-server/utils_user_files.py` holds one entry per kind. Everything
kind-specific lives here: the allow-lists, the caps, and whether the kind replaces
its slot.

```python
@dataclass(frozen=True)
class FileKind:
    owner_types: tuple[str, ...]
    mimes: tuple[str, ...]
    magic: tuple[str, ...]       # verified against the bytes, not the filename
    max_bytes: int
    replaces_slot: bool          # True -> live_key, one live file per slot
    disposition: str             # 'inline' | 'attachment'

FILE_KINDS: dict[str, FileKind] = {
    'task_recording': ...        # registered by SPEC-111, the first consumer
}
```

**Kind entries are owned by the feature that introduces them**, not by this spec: the
store defines the mechanism and the enforcement, and each consumer registers its kind.
[SPEC-111](111-task-data-sync-and-recordings.md) § The `task_recording` kind is the
reference entry.

Rules the registry enforces, so a future kind cannot be sloppy:

- **MIME is verified, not trusted.** Magic bytes must match the declared container
  (WebM/EBML `1A 45 DF A3`, Ogg `OggS`, MP4 `ftyp`); a mismatch is `415`.
- **Bytes are the bound; duration is not a server rule.** The only resource a
  server must bound here is storage and request work, and both scale with bytes.
  A `duration_ms` the client sends is stored as display metadata and is never
  parsed, compared or enforced — so there is no container-duration code to write,
  test or get wrong, and a lying client gains nothing it could not already do by
  uploading to the byte cap. A duration limit belongs to the consumer that records
  the media, not here.
- **Only known kinds exist.** An unknown `kind` is `400`, not "stored with no policy".
- **Response headers are safe by construction.** `X-Content-Type-Options: nosniff`
  always; `Content-Disposition: inline` only for kinds whose policy allows it,
  `attachment; filename="<file_id>.<ext>"` otherwise. No kind may allow `text/html`,
  `image/svg+xml` or any script type — those would be an XSS vector served from our
  own origin.
- **`replaces_slot: True` computes `live_key`, `False` leaves it null.** The database
  enforces the former; the latter is append-only by having no key.

### Upload protocol

`POST /files`, `multipart/form-data`: `file` plus `kind`, `ownerType`, `ownerId`,
`slot`, `fileId`, `durationMs` (media kinds only).

1. Authenticate, rate-limit, resolve the policy for `kind`, and check the kind allows
   `ownerType`.
2. Check `Content-Length` **before reading the body** and reject over `max_bytes`
   with `413`. This is the one check that must happen first: it is what keeps a
   hostile request from being buffered, and the measured host envelope below is
   only safe because of it.
3. Validate the declared MIME against the allow-list, stream the body to a temp file
   while counting bytes (see § The measured host envelope), verify the magic bytes
   on the head, and check `ownerId`/`slot` are within the id charset they become
   path segments for.
4. Write the object to the shared host with `X-User-Files-Key` (`save-user-file.php`)
   as a **multipart `file` part** — raw bodies are blocked by the host's WAF once
   they contain a NUL byte (§ Current State). A `413` here is the host ceiling, not
   the policy cap.
5. In one transaction: compute `live_key`; if the kind replaces, void the previous
   live row for it; insert the `user_files` row; append the metadata change to
   `user_sync_log`.
6. Best-effort delete the voided row's object. A failure leaves an unreferenced
   object, which is harmless and swept later.

Idempotency has two halves, because a retry can interrupt at either step:

- **Row exists** for `fileId` → return it with `200`; nothing is re-uploaded.
- **Object exists, no row** (a crash between steps 4 and 5) → the retry writes the
  same key again (the endpoint overwrites atomically) and completes the row.

`409` is reserved for "another device won the slot". If step 5 fails, the object
written in step 4 is deleted in the error path, so a failed upload leaves no bytes.

### The measured host envelope (PHP 8.3, verified 2026-11-25)

The shared host serving `server.chinesezerotohero.com` was inspected over SSH rather
than assumed. The panel reports *Shared · Unlimited · iad1-shared-b7-13 · PHP 8.3*;
`/etc/php83/php.ini` is the effective base config, and `~/.php/8.3/phprc` contains
only `zend_extension=opcache.so` — **no per-domain overrides**:

| Limit | Value |
|---|---|
| `post_max_size` | 512 MB |
| `upload_max_filesize` | 512 MB (multipart only; Flask sends a multipart `file` part) |
| `memory_limit` | **128 MB** |
| `max_execution_time` | 120 s |
| Apache `LimitRequestBody` | unset (unlimited; there is no `.htaccess` in the web root) |
| CDN / proxy in front | none — Apache directly, no `cf-ray` |
| Disk | 18 TB volume, 3.9 TB free |

Confirmed empirically: unauthenticated POSTs of 8 MB and 32 MB returned `401` in
14 s and 55 s — both accepted and handled by PHP, the second limited only by the
tester's uplink. A 30-minute take at 24 kbps is 5.2 MiB, so the host has an order of
magnitude of headroom over the 32 MiB policy cap.

Two consequences are load-bearing:

- **`memory_limit` 128 MB is the real ceiling**, and only if the script buffers the
  body. `file_get_contents('php://input')` (the pattern the cache endpoints use) holds
  the whole body in one string; the new endpoints must instead
  `stream_copy_to_stream(fopen('php://input','rb'), $tmp)` so memory stays flat at
  the chunk size. The `Content-Length` pre-check (step 2) is what makes that safe.
- **120 s is ample** for a 32 MiB write (tens of milliseconds locally); it is the
  *client's* uplink that makes a 30-minute take slow, which is why uploads are
  chunked (§ Long takes).

### Long takes: chunked, resumable upload

A 30-minute take is expensive to lose, and on a student's connection 5–32 MiB takes
tens of seconds to minutes. Uploading it as one request means a dropped connection
loses the whole take, and a closed browser tab loses it even earlier. So uploads are
chunked with resume, in Phase 1 (not deferred):

1. The client splits the file into **2 MiB parts** and `POST`s each to
   `POST /files/<file_id>/chunk?index=<n>&total=<N>` as a **multipart `file`
   part**. Flask forwards the bytes the same way, with `X-User-Files-Key`; the host
   writes `<file>.part<n>` atomically (temp + rename). Raw bodies cannot be used:
   the gate in front of the API — and the host's WAF beyond it — blocks a body that
   contains a NUL byte, which every binary part does.
2. `GET /files/<file_id>/chunks` returns the indices already received, so a resumed
   upload skips them instead of restarting.
3. `POST /files/<file_id>/complete` concatenates the parts in index order into the
   final object with `stream_copy_to_stream` (never into memory), verifies the
   declared `byteSize` and the client-sent `sha256`, deletes the parts, and only
   **then** runs the metadata transaction (step 5 above). A mismatch is `422`, and
   the parts are kept for a retry.
4. Parts older than 24 h are swept — an abandoned upload must not leak disk.

**Part size and wire format revised (2026-12-09).** The production Flask API is
behind a gate that answers **`413`/`502` to a multipart body above roughly 2.4 MB**
(measured from a browser origin: 2.3 MiB multipart reached Flask, 3 MiB JSON and
4 MiB multipart did not) and **`418` to any raw body containing a NUL byte**. The
original 4 MiB raw parts therefore never arrived: every image/EPUB/audio part
contains NULs, and a 4 MiB multipart part was still refused. Clients now send
**2 MiB parts, each as a multipart `file` part** — a 128 MiB book is 64 parts, and an
image is a single part at its 2 MiB cap, which is exactly why that cap must stay at
or below 2 MiB. The server's `CHUNK_SIZE` stays 4 MiB as the largest part it will
accept, so local development and clients built before this revision still work.

Two details that are easy to get wrong:

- **Parts are raw byte ranges of the finished file, not standalone containers.** A
  WebM recorded with `MediaRecorder` and `timeslice` emits chunks that concatenate
  into one stream (the header is in the first); the server must never try to parse a
  part on its own.
- **The web recorder should upload while recording** (`recorder.start(4000)` emits a
  `dataavailable` every 4 s → one part per emission). Then closing the tab loses at
  most the last part instead of the whole 30 minutes. Mobile records to a file first
  and chunks that file at upload time (`expo-audio` writes to disk; the uploader
  splits it).

Chunking is also what makes the byte cap *resumable*: the cap is checked once, on
the declared `byteSize` at `complete`, and per-part `Content-Length` keeps each
request small.

## Client uploads and the production gate (WAF, 418, 401)

**Read this before adding any upload surface.** Every client → Flask write crosses a
Web Application Firewall before Flask sees it, and that gate decides the wire format.
The rule is: **`multipart/form-data` with a `file` part, ≤2 MiB per part; never a raw
body.** This was learned the hard way when SPEC-090's image sync stopped in
production: the browser sent raw parts, got `418`, and the console showed a CORS
error that looked like a bug in the web app (2026-12-09).

### What a WAF is

**WAF = Web Application Firewall** — a security layer in front of the origin that
inspects each HTTP request and blocks the bodies and patterns it treats as
malicious. In this deployment `pythonvps.zerotohero.ca` is proxied by Cloudflare to
a DreamHost Apache origin, and the `418` page is an Apache-generated 500 page — so
the block is enforced in the hosting/WAF layer **before Flask**, not by `app.py`.
The same rule also exists on the shared host that stores the bytes (§ Current
State). A blocked request has no CORS header, no JSON error shape, no auth check
and no server log line. That is why "the CORS error is real but the bug is not
CORS" (ARCH-029 § 11.4 makes the same point for gateway 502/504).

### What the status codes mean here

| Status | Produced by | Meaning in this system | What to do |
|---|---|---|---|
| **418** — "I'm a teapot" | The hosting gate, before Flask | The gate **blocked the request before Flask**. Triggers: a **raw body containing a NUL byte**, or an **OWASP CRS anomaly score** (see below). The page is an Apache 500 page and has no `Access-Control-Allow-Origin`, so the browser also logs a CORS error. | Send the bytes as a multipart `file` part. Do not chase CORS. |
| **401** — "Unauthorized" | Flask | The request **reached Flask** and `utils_auth.authenticated_user_id()` rejected it: the `Authorization: Bearer <Supabase JWT>` header is missing, expired or invalid. An unauthenticated upload probe should be `401` — that is the proof the gate let the request through. | Fix the session/token; not an upload bug. |
| **413** — "Content Too Large" | The hosting gate / Apache | The request body exceeded the gate's cap. | Send smaller parts (2 MiB); this is **not** a kind `max_bytes` refusal. |
| **502** — "Bad Gateway" | The hosting gate | The gate failed forwarding a body it had begun accepting; observed for multipart bodies above ~2.4 MB (4 MiB parts). | Same: 2 MiB parts. A browser may present it as a CORS error too. |

Standards note: **418 is a joke status code** from RFC 2324 ("Hyper Text Coffee Pot
Control Protocol"); no HTTP semantics are assigned to it — the host WAF reuses it as
its *blocked* answer, which is why it looks bizarre in DevTools. **401 is a real
status**: RFC 9110 calls it "Unauthorized", but its meaning is "unauthenticated" —
the request lacks valid credentials. (`403` would mean "authenticated but not
allowed", a different failure.)

### What the gate actually does (measured 2026-12-09 against production)

| Probe (from a browser origin) | Result |
|---|---|
| raw `application/octet-stream` body containing NUL bytes (516 B) | **418** |
| the identical bytes as a multipart `file` part | Flask answered **401** — the route was reached |
| raw body with ASCII only (no NUL) | **401** — the NUL byte is the trigger, not the content type |
| 2.3 MB multipart part | Flask **401** (accepted by the gate) |
| 4 MiB multipart part | **502** |
| 3 MB JSON body | **413** |

Consequences:

- **Raw bodies cannot carry binary data.** Every image, EPUB, PDF and audio/video
  container contains NUL bytes, so a raw-body upload is blocked before Flask. Text
  bodies pass, which is why JSON endpoints never noticed.
- **The client → Flask leg is multipart too**, not just Flask → store (which has been
  multipart since 2026-11-25).
- **Keep every part well under ~2.4 MB.** The server accepts up to `CHUNK_SIZE`
  (4 MiB) for local development, but production never receives a 4 MiB part; clients
  send **2 MiB** parts (§ Long takes, ADR-0053 rev. 5).
- **Diagnose by the Network-tab status, not the console message.** 418/413/502 and
  "CORS error" are gate outcomes; 401 is Flask.

**A 418 is not always a NUL or a size verdict (2026-12-17).** On the DreamHost
ModSecurity gate, OWASP CRS rule 930120 (`OS File Access Attempt`) treats a
flattened JSON argument name containing the literal segment `.profile` as a
local-file-access attempt. A nested settings key
`...content.explore.profileLevelAtSelection` matched; enough matches (two
language profiles scored 10) made rule 949110 answer 418 before Flask. The
request was a 2.5 KB settings JSON — no file bytes and nothing near a size limit.
The field is now `levelAtSelection` (old values are still read) and the mobile
outbox isolates request-level 413/418 per op (SPEC-053 § Gate-rejected batches
are isolated). If a JSON field ever contains a path-like word, probe the nested
payload against production, not only localhost.

### The native part shape — Expo's `fetch`, not React Native's (2026-12-10)

The gate decides whether a body may cross; the **client build** decides whether the
body is ever assembled. On mobile it is not the same code as on web:

- The app's global `fetch` is **Expo's own**. `expo/winter/runtime.native.ts`
  installs it, and it converts `FormData` itself
  (`expo/src/winter/fetch/convertFormData.ts`) instead of handing it to the native
  HTTP layer.
- It accepts exactly three part values: a **string**, a **`Blob`**, or an object
  with **`bytes()`**. React Native's proprietary `{ uri, name, type }` file
  descriptor — the shape RN's own `fetch` documents — makes it **throw
  `Unsupported FormDataPart implementation`** (there is a unit test in Expo
  asserting that).
- That throw happens while the request body is built, so **nothing leaves the
  device**: no HTTP status, no server log, and the app can only report its own
  generic failure (`msg.sync_failed` on the mobile image reader gave it away as
  `Unsupported FormDataPart implementation · uploading the bytes`).

It shipped as a release bug. The multipart switch (§ above) replaced raw bodies
with `{ uri, name, type }` parts on mobile, was verified with `curl` and in the
browser, and was never run on a device — so **every** mobile upload broke after it:
image-shelf chunks and recorded takes both. Rules:

- **Build the part with `filePart()`** (`apps/mobile/lib/form-data-part.ts`), which
  returns the object Expo's converter handles and carries the explicit filename and
  content type. Do not pass a `{ uri, name, type }` object; do not write a temp
  cache file per part (the old recipe — the bytes go through `bytes()`).
- **The content type has to be explicit where the server reads it.** `/files`
  takes the mime from the part (`uploaded.mimetype`), so a recording sends
  `audio/mp4`; the shelf chunk endpoint takes its mime from the query string, so
  `application/octet-stream` is fine there.
- **Exercise wire-format changes on a device.** Browser tests pass a real `Blob`
  and cannot fail the way the native converter does.
  `apps/mobile/tests/shelf-sync.test.ts` pins the shape now; it runs under the
  mobile vitest config (`npm run test:tokenizer-mobile -- apps/mobile/tests/shelf-sync.test.ts`).

### Checklist for a new upload surface

1. **Do not add a second upload path.** Register a kind and use `/files*` and
   `/books*` (§ API); the upload shape is this spec's.
2. **Send multipart from day one.** Web: `FormData` with a `file` part and **no
   manual `Content-Type`** (the browser adds the boundary). React Native: build the
   part with `filePart()` (§ The native part shape) — Expo's fetch rejects RN's
   `{ uri, name, type }` descriptor, and the part needs its explicit filename and
   content type.
3. **Keep part bodies ≤2 MiB** so the multipart body stays under the gate's cap.
4. **Probe production, not just localhost.** A local Flask server has no gate: a
   raw-body upload works there and breaks only after deploy.
5. **Verify with the unauthenticated multipart curl** in ARCH-029 § 3.2: `401`
   proves the gate passed the request; 418/413/502 is the wire format, not auth.
6. **Deploy Flask first, then the client.** The server accepts both formats during
   the transition; a multipart client against an old server gets `415` (the
   multipart envelope fails the magic check), while an old raw client is still
   blocked by the gate.

## Serving and Lifecycle


### Playback protocol

- `GET /files/<file_id>/url` → `{ url, expiresAt }`, TTL 300 s. The token is
  `HMAC-SHA256(file_id | user_id | exp, USER_FILES_TOKEN_SECRET)` in the query
  string, so a media element can seek without an auth header. The URL is
  absolute and must use the public scheme: the route honors
  `X-Forwarded-Proto` from the TLS-terminating proxy. Without it the route
  returns `http://` behind production, and iOS App Transport Security rejects
  the URL in release builds (ebook previews stay blank); browsers may silently
  upgrade it instead.
- `GET /files/<file_id>?t=…&exp=…` streams the object **through Flask**
  (`load-user-file.php` with `Range` forwarded), relaying `206`, `Content-Range`,
  `Content-Length` and `Accept-Ranges: bytes`. Location is
  `Cache-Control: private, max-age=0, must-revalidate` (a replaced take must not be
  served from a cache).
- Ownership is checked on every read: the row must exist for the authenticated user
  and be un-voided. Flask never asks the host for a path it did not read from a row.
- The shared-host URL, the key and the user id never reach the client.

### Replace, delete, retention

- **Replace (policy `replaces_slot`).** A new file voids the previous row, deletes its
  bytes and leaves the metadata history (time, size, duration if the kind records it).
  The `live_key` index guarantees one live file per slot.
- **Delete.** `DELETE /files/<file_id>` voids the row, deletes the object and logs a
  tombstone — the owner's delete control, and the only way bytes leave early.
- **No time-based expiry in v1.** Bounded by (one live file per slot × slots the owner
  used) for replacing kinds, and by `max_bytes` per file for appending kinds.
- **Account deletion.** `routes/auth.py` calls
  `utils_user_files.delete_all_for_user(user_id)` **before** deleting the GoTrue
  user: it reads the user's `user_files` rows, sends one `delete-user-files-batch.php`
  request, then lets the `on delete cascade` remove the rows. No cascade reaches the
  host, so this step is mandatory, and it must be in the deletion test.
- **Sweep.** Orphaned objects (upload written, row transaction failed; or a delete
  that failed) are found by comparing the tree against `user_files` over SSH. An
  operator script, run manually — not a cron.

## Privacy

The first kind holds a student's voice, which is personal data; the rules below are
the store's, and they apply to every kind:

- A file is stored for its owner only, on their own account, and is served to no one
  else — including staff.
- It is not transcribed, not sent to any model, not used for training, and not shared
  with anyone beyond our own host.
- The consumer's UI says where it went ("Saved to your account"), and the delete
  control sits next to the player, not buried in settings.
- Deleting the account deletes the bytes (§ Replace, delete, retention), and the
  privacy copy must list the kind of content explicitly when it ships.
- **Backup retention is now known**: DreamHost keeps ~2 weeks of backups and does not
  guarantee them, so the copy must say *deleted immediately from live storage; our
  host's backups may retain a copy for up to about two weeks* — never a bare "deleted".

## Cost

The store adds no line item: unlimited plan storage on a host the project already
pays for, no per-GB or egress charge (SPEC-037). A 30-minute take at 24 kbps is
5.2 MiB; a student who attempts every speaking slot in the pilot book (~6) at full
length with one take each is ≈ 31 MiB worst case, and a re-record replaces rather
than adds. Realistically most takes are 1–3 minutes, so ≈ 2–8 MiB per student per
book. The real cost is the PHP surface (a repository we cannot lint locally) and the
shared host's lack of SLA — both accepted in ADR-0053 rather than hidden.

For the record, what was given up by not using Supabase Storage: per-object policies,
signed URLs, `Range` for free, and metered quota. `Range` is re-implemented here; the
other three are covered by "Flask is the only client, and it checks ownership on every
read".

## API

All endpoints authenticate with the user's Supabase bearer JWT through
`utils_auth.authenticated_user_id()` and return `401` without one. New blueprint
`user_files_bp` (`routes/user_files.py`); helpers in `utils_user_files.py`.

| Method | Path | Purpose | Notes |
|---|---|---|---|
| POST | `/files` | Upload one file in a single request (declared `byteSize`, ≤ the kind's cap) | Short files; § Kind Rules |
| POST | `/files/<file_id>/chunk?index=&total=` | Upload one 2 MiB multipart part | § Long takes |
| GET | `/files/<file_id>/chunks` | List received part indices | Resume |
| POST | `/files/<file_id>/complete` | Assemble parts, verify sha256 + size, then write the row | `422` keeps the parts |
| GET | `/files?ownerType=&ownerId=&kind=` | List live files for an owner | The generic read path |
| GET | `/files/<file_id>/url` | Short-lived playback/download URL | 300 s TTL |
| GET | `/files/<file_id>?t=&exp=` | Stream bytes, `Range` supported | Ownership checked; `206` on range |
| DELETE | `/files/<file_id>` | Void + delete bytes | Owner only |

Errors are the house style: `{ "error": "…" }` with a status, plus a machine code
where the client branches — `401` unauthenticated, `400 file_kind_unknown` /
`400 file_owner_invalid`, `413 file_too_large`, `415 file_type_mismatch`,
`409 file_slot_taken`, `422 file_hash_mismatch`, `429 file_rate_limited`,
`502 file_store_unavailable` (the shared host did not answer).

A consumer spec may add a shaped read (SPEC-111's `GET /tasks/state` returns this
table's metadata for its own tasks); it must not add a second upload, download or delete
path.

## Testing

- **Policy registry**: an unknown kind is `400`; every entry is well-formed (non-empty
  mimes/magic, `max_bytes > 0`, `disposition ∈ {inline, attachment}`,
  `replaces_slot` implies a slot); no entry may allow HTML/SVG/script.
- **Validation**: MIME/magic mismatch → `415`; `Content-Length` over the cap → `413`
  **before the body is read**; a path component containing `..` or a separator is
  rejected; a client-supplied `durationMs` is stored as-is and never affects
  accept/reject.
- **Ownership**: another user's `file_id` → `404`/`403`, never bytes; an expired or
  foreign token is refused; the token is bound to file **and** user.
- **Replace/append**: a second upload for a live `replaces_slot` slot → `409`; the
  voided file's bytes are gone; an appending kind can hold several live files for one
  owner.
- **Chunked upload**: parts out of order assemble correctly; a resumed upload skips
  `received` indices; sha256 mismatch → `422` with parts kept; `complete` twice is
  idempotent; abandoned parts are swept after 24 h.
- **Client wire format**: every client chunk POST is `multipart/form-data` with the
  bytes in a `file` part and no client-set `Content-Type`; the web upload tests
  assert it, and the Flask chunk tests cover both the multipart production path and
  the raw local-development fallback. A raw-body regression is invisible to
  localhost tests and only shows up as `418` against production, so this is what
  keeps the format pinned (see § Client uploads and the production gate).
- **Deletion**: `DELETE` removes row and bytes; `delete_all_for_user` issues one batch
  delete and leaves no rows.
- **Shared host (probe, not unit test)**: save → load → byte-compare → range request
  (`206`, correct slice) → delete → load `404`; `GET /zerothero-user-files/` → `404`; a
  wrong key → `401`; a 32 MiB upload succeeds and a 33 MiB one is refused before the
  body is read.

## Verification

### Confirmed on the host (2026-11-25, measured over SSH / HTTP)

| Item | Status | Evidence |
|---|---|---|
| The file tree is private | ✅ **confirmed** | `~/zerothero-user-files` created (mode `0750`); a probe file inside it answers **`403`** (deny), never the bytes. Only docroot symlinks are public (`data -> ~/zerothero-server-data` serves `/data/` with 200). |
| Writes must be multipart | ✅ **confirmed** | A raw binary body containing NUL is answered **`418`** with a 500 page by the host WAF; the same bytes as a multipart `file` part reach PHP. Text bodies pass either way. |
| Client chunk writes must be multipart | ✅ **confirmed** (2026-12-09, production) | A raw `application/octet-stream` chunk body containing NUL → **`418`** from the gate in front of `pythonvps.zerotohero.ca`; the identical bytes as a multipart `file` part reach Flask (**`401`** without auth, with `Access-Control-Allow-Origin`). The same bytes with no NUL pass either way. This is why the SPEC-090 image-reader uploads failed in production with a CORS error. |
| `Range` works end to end at the host | ✅ **confirmed** | `Range: bytes=100-199` on a 1 KiB object → **206**, `Content-Range: bytes 100-199/1024`, exactly 100 bytes; whole read byte-identical; `HEAD` 200. |
| Chunked assembly | ✅ **confirmed** | Two 450-byte parts → `{"received":[0,1]}` → `complete` with the sha256 → assembled file byte-identical; a wrong digest → **422** with the parts kept. |
| Deletion | ✅ **confirmed** | Single delete → `OK`, then `404`; batch delete of one present + one absent file → `{"deleted":1,"missing":1,"invalid":0}`. |
| Key plumbing | ✅ **confirmed** | A wrong or absent `X-User-Files-Key` → **401**; the key lives in the now-denied `apikeys.json`. |
| PHP envelope | ✅ **confirmed** | PHP 8.3; `post_max_size` 512 MB, `upload_max_filesize` 512 MB, `memory_limit` 128 MB, `max_execution_time` 120 s; no per-domain overrides; no Apache body limit; no CDN. |
| Flask ↔ host, live | ✅ **confirmed** | An in-process pass through the real Flask app, the real host and the real `user_files` table: **26/26** — upload → read → range (206, `bytes 100-199/2052`) → signed URL with no JWT → listing → replace (old row voided, bytes deleted) → chunk user → complete → delete → junk refused (415). Auth was stubbed to a real `auth.users` id; scratch rows and objects were removed afterwards. |
| Disk accounting | ❌ needs uploads | Plan storage unlimited; 18 TB volume, 3.9 TB free today. |

The host probe is reproducible: `scripts/probe-user-files.sh` (needs the key in
`$USER_FILES_KEY_FILE`, default `~/.uf.key`) exits non-zero if any check fails — **18/18
pass** as of 2026-11-25. The composed pass is not committed: it stubs auth and writes
scratch rows to the live database, so it was run once, cleaned up, and its results are
recorded here. Unit tests (`test_user_files.py`, **43**) cover the same contract without
touching either the host or the database.

The end-to-end pass immediately found a real defect the unit tests could not: `open_file`
built a `Range` header and dropped it, so every seek returned the whole file with `200`.
The fake replaced `open_file` itself, which is exactly the seam a fake hides. It is fixed
and pinned by `test_open_file_forwards_the_range_header`.

Still open, and outside the host: deploying the backend to the VPS and the real take sizes
per platform (SPEC-111). The keys that were public before the `.htaccess` must be rotated
(§ Current State) — that is an operational action, not a code change.

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| One key reads or writes the whole tree | Separate `X-User-Files-Key` (never the cache key), independent rotation, `401` on a wrong key, and every byte request resolves a `user_files` row for the caller first |
| Shared host down or slow | File operations fail with `502 file_store_unavailable`; the owning feature keeps its local copy and retries; the same host already backs images, textbooks and cache |
| PHP we cannot test locally | Small endpoints, reviewed line by line, proven by the save → load → range → delete probe before any client ships |
| A future kind serves an XSS payload | Per-kind MIME allow-list, magic-byte check, `nosniff`, `inline` only where the policy says so, no HTML/SVG/script in any allow-list |
| A 30-minute take is lost to a dropped connection | 2 MiB chunks with resume; parts kept 24 h; sha256 verified at assembly |
| Upload buffer exhausts PHP memory | `Content-Length` pre-check, stream `php://input` to disk, measured 128 MB `memory_limit` recorded |
| Abandoned uploads leak disk | Part sweep after 24 h; orphan-object sweep against `user_files` |

## Future kinds (noted, not planned)

Nothing here is scheduled or designed; these are the ideas worth remembering so a future
spec does not rediscover them.

- **User avatars** — small raster images, one per user, replacing. The catch is access:
  every read today is owner-scoped (G2), and an avatar is read by *other* users or the
  public. That needs an explicit per-kind read scope, which the store does not have.
- **Reader content (EPUB, PDF, images)** — **now a registered kind (2026-12-05).** What was a
  deferred idea is [SPEC-130](130-ebook-and-image-cloud-sync.md) and
  [ADR-0058](../adr/0058-reader-content-sync-and-shelf-limits.md): the two hazards named here are
  answered by policy rather than avoidance — `ebook` is `attachment`-only and rendered by our own
  reader, `image` is raster-only and `inline`, and `nosniff` is always set. G8 was tested for the
  first time: the store needed no new endpoint, table or deletion path. The shelf adds one
  metadata table (`user_book_files`) for per-user SHA-256 dedupe and per-language limits, which is
  consumer metadata of the kind SPEC-111's shaped read also adds.
- **Attachments and exports** — appending kinds with `attachment` disposition, several
  live files per owner.

The mechanics already stretch to larger kinds — 2 MiB chunks, streaming assembly and
streaming hashing — so the practical ceiling is the host's 120 s script time (a few
hundred MB per file) plus a per-user quota, which small kinds do not need.

## Open Questions

1. **Which kind is second?** G8 claims a new kind costs a registry entry plus a client surface — a claim, not evidence, until a second shape exists. Nothing depends on it today; the store is shaped so the first real candidate is additive.
2. **Virus/malware scanning.** Irrelevant for audio; it becomes a requirement the moment a kind accepts documents or archives.
3. **Per-user quota.** Not enforced in v1 and not needed for the current kind; large kinds would change that.
4. **Export.** A student cannot yet download all their files; a zip export is a separate feature.
5. **Off-site backup tier.** DreamHost's ~2-week retention is known; whether a separate off-site copy exists is a support question.

## Dependencies

- **ADR-0053 (rev. 1–4)** — the storage decision this spec implements.
- **SPEC-037 / ARCH-034** — the cache tier on the same host: endpoint conventions, key handling, sanitisation, timeouts, and the "private tree outside the web root" fact this store relies on.
- **ADR-0043** — the contrast case: authored content is public on `/data/`; user files are private and never client-addressable.
- **ADR-0023 / ADR-0046** — Flask is the only gateway, and no client may reach a storage host directly.
- **SPEC-041** — account deletion, which must delete rows *and* objects.
- **SPEC-111** — first consumer: task responses/attempts sync, and the `task_recording` kind.

## Resolved Decisions (2026-11-25)

| Question | Decision |
|---|---|
| File backend | Private tree on the shared host, dedicated key and endpoints, Flask-only access |
| Abstraction | One `user_files` table + per-kind policy registry + `live_key`, not a table per feature |
| Credential | Separate `X-User-Files-Key`; never the cache key |
| Format | Store as recorded; no transcoding; MIME verified by magic bytes |
| Retention | Per-kind: replace the slot or append; no time-based expiry in v1 |
| Resumability | 4 MiB chunks with resume, sha256 at assembly, 24 h part sweep |
| Duration | **Not a store rule** — bytes are the bound; duration belongs to the consumer |

> **Part size amended 2026-12-09:** the resumability row's 4 MiB became **2 MiB**, and each
> part became a multipart `file` part; see § Long takes. Everything else in the table stands.

### Native ebook-cover byte cache

[SPEC-130 — persistent native book-cover cache](130-ebook-and-image-cloud-sync.md#2026-12-25--persistent-native-book-cover-cache-owner-approved) governs private local JPEG bytes keyed by authenticated owner and immutable cover ID. Signed URLs remain short-lived for network authorization only; never persist them or widen server authorization. Web HTTP-cache semantics and all other file routes are unchanged.
