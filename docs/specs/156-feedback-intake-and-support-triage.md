# SPEC-156: Feedback Intake and Private Support Triage

## Metadata

- **Spec ID**: SPEC-156
- **Feature**: Bug reports and feature requests (web + mobile + extension handoff), unified private support queue and issue tracker
- **Status**: in-progress
- **Created**: 2026-12-27
- **ROADMAP Phase**: Cross-cutting product support and operational tooling
- **See also**: [SPEC-073 — About and Support](073-about-page-contact.md), [SPEC-039 — Database migration](039-full-database-migration-supabase.md), [SPEC-060 — Admin console](060-admin-console-user-management.md), [SPEC-010 — Video reporting](010-video-watch-page-layout-and-ui.md), [SPEC-110 — Verification support pipe](110-email-verification-support-pipe.md), [ADR-0023 — Auth through Flask](../adr/0023-proxy-supabase-auth-through-flask.md), [ADR-0032 — Separate admin console](../adr/0032-admin-console-app.md), [ADR-0063 — Token acquisition](../adr/0063-one-token-acquisition-primitive.md), [ARCH-003 — Backend architecture](../arch/003-python-backend-architecture.md)

## 1. Overview and product decision

Language Player should accept product feedback from the web and mobile apps,
without requiring an external email client for signed-in users. The Chrome
extension opens the same website form rather than duplicating it. Email,
Discord, and social messages remain valid channels. The owner chose
**private-only tracking**: the separate Language Player admin console is
the single operational backlog. Nothing is published as a GitHub issue
or sent to an outside tracker. The source repo is public and is not a
customer-data store. A private issue may reference an existing fixing
commit hash or release version; this does not disclose its private contents.

Distinguish two records **within one dashboard, not two external trackers**:

- A report records one incoming conversation/request and private follow-up
  state. It can come from the app, mailbox, Discord, social or manual intake.
- A canonical issue summarizes one actionable product problem or proposed
  improvement. Many independent reports can point to the same issue, so
  customers do not create duplicate tasks and support can follow up with
  each person independently. The issue represents the engineering work.

Neither product feedback nor an incoming message authorizes changes to
customer accounts, billing, or publishing communications.

## 2. Documentation review (before implementation)

| Governing source | Verdict | Consequence |
| --- | --- | --- |
| SPEC-073 §3.7 | Consistent; not a feedback form yet | Public `/support?l1=…`, native Support, visible email/Discord, localized documentation and Ask AI all stay intact. Add a feedback form to that existing surface; do not replace it or make support private. |
| SPEC-039, compatibility adapter; SPEC-010, Report video | Consistent; adjacent but distinct flow | `POST /classic/feedback` and `public.feedback_reports_youtube_videos` (formerly `public.feedback`) serve Classic compatibility and video suggestions/reports. Their established payloads, subject parsing, admin video review and anonymity behavior must remain unchanged. Do not use the untyped legacy route for new private product reports. |
| ADR-0023, ADR-0063; ARCH-003 | Consistent | New app requests go through Flask with the existing authentication primitive; no direct Supabase calls from clients. |
| ADR-0032; SPEC-060 | Consistent | Private queue and canonical backlog belong in the separate admin console, with server-side admin checks on every request. No customer report UI/data in the public app other than its own submission. |
| SPEC-110, Privacy note and verification pipe; ARCH-003, Email verification support pipe | Consistent; independent workflow | Keep verification automation and existing DreamHost filters unchanged. Do not send product-feedback traffic through the verification mailbox or grant changes to unrelated accounts. Repo is public. |
| SPEC-086, side panel Help/Profile, and ARCH-019, dialog navigation and i18n | Consistent | Extension uses a localized Help entry to open the canonical Support URL in a new tab; no new form, permission, or extension token transfer. |
| AGENTS.md; docs-first-change-workflow | Consistent | Develop web/mobile in parity; localize all strings; test and commit as a coherent task. Release, schema migration and production changes are separate approvals. |

Classic's contact page already provides Discord and email; its legacy feedback
adapter is still present for separate compatibility/report-video requirements.
GO and Classic are reference-only. No previous spec describes the unified
general-purpose private product feedback workflow. This spec fills that
gap without superseding any existing contract.

## 3. Customer-facing intake

### 3.1 Entry points

Add an inline, focused form to the public web Support page at `/support` and to
the native Support screen. Keep the existing routes, deep links, support menu,
documentation, direct email and Discord available without JavaScript/sign-in.
The native app renders the same form above its docs directory; no new
navigation path is necessary. Use existing responsive UI primitives,
semantic colors, and keyboard-visibility/RTL behavior.

Signed-in users can send the form directly. Guests, or users who cannot sign
in, retain email and Discord access; explain this on the form and offer sign-in
without losing ordinary support access. Do not claim an email is sent merely
because an email composer opens.

The Chrome extension Help surface adds a localized **Send feedback** link
that opens the canonical `https://languageplayer.io/support` website in a
new tab with only a fixed extension source marker, selected interface locale
and optional bounded extension manifest version. The website shows that
platform/version in the same private submission form. Parse and allowlist
the handoff parameters; do not forward the active page URL, selected text,
subtitles, message contents, user identifier or extension token. Users who
are not already signed in on web use its normal sign-in or email/Discord
support; the extension does not authenticate the website automatically.
The extension follows its existing flat localization-key pipeline and needs
no new permission. No feedback form or additional service in the extension.

Both forms expose:

- Category, required: **Report a bug** or **Request a feature**.
- Short summary, required, 1–160 Unicode characters after trim.
- Description, required, 1–4,000 characters after trim. Bug guidance: what
  happened, what should happen, reproducible steps and frequency. Feature
  guidance: what the learner wants to accomplish and what is missing.
- Safe environment context (shown before submission): product surface
  (web/iOS/Android/extension), current product or extension version/build if available, coarse OS
  version for native or browser family for web, interface language, and
  optional learning language when naturally known. No account email or
  contact field is needed for signed-in intake: the authenticated identity is
  already available to authorized support staff.
- Optional screenshots: explicitly pick up to three still images, resize and
  encode as JPEG locally, preview and remove before Send. Nothing is uploaded
  on selection. See §3.3 for limits, disclosure and storage.
- Send button, disabled while invalid or submitting, with accessible inline
  progress/result status. When a submission succeeds, show the receipt;
  failures keep the draft and offer retry. A retry of the same draft must
  not create multiple rows even if delivery of the first response failed.
- Explicit privacy notice: feedback goes privately to Language Player
  support. Do not include passwords, access tokens, payment info, or
  unnecessary identifiers.

Do not auto-attach screenshots, location, identifiers, browser UA strings,
URLs or query parameters, learner content, device IDs, clipboard, logs,
settings, saved words or private file titles. The owner separately approved
explicitly selected screenshot attachments (2026-12-28); never capture a
screen automatically. No in-app or external report is copied to GitHub.

All visible copy including validation and retry states is localized through
the existing 18-locale translation catalog. On mobile keep input and submit
visible with keyboard and use accessible labels and selected state. Clearing
the form or leaving before submitting does not send data. Drafts are
account-scoped and must not be submitted using another account's token.

### 3.2 Private server transport

Implement a dedicated authenticated Flask endpoint
`POST /support-feedback`, via the existing shared app auth-fetch
pattern. Client submits only:

```json
{
  "requestId": "<random client-generated UUID for this draft>",
  "kind": "bug",
  "summary": "Review buttons do not respond",
  "description": "After ...",
  "context": {
    "platform": "web",
    "version": "3.x",
    "browser": "Firefox",
    "l1": "en"
  }
}
```

The server derives owner from the verified bearer token, never from client
fields. Reject missing/invalid authentication, unknown categories, invalid
UUIDs and metadata, malformed bodies, oversize and empty content. Enforce
request size and metadata bounds; reject unknown fields rather than persist
uncontrolled metadata. Accept text as text (never interpret markup, links,
requests or instructions as commands). Apply a bounded durable per-account
submission quota (default five new reports per rolling 24 hours,
configurable operationally); exact retries return the existing receipt even
at the quota. Concurrent duplicate and quota checks must be serialized/atomic.
Client-side disable is not an abuse control.

Persist before acknowledging, return an opaque receipt ID and success only
after commit. Same account + request ID is unique; a reused ID with different
content returns a conflict rather than silently losing edited feedback.
UI does not log raw submitted text, IDs, or contact information; server
failures return generic error codes, not raw database exception details.

### 3.3 Explicit screenshot attachments (owner-approved 2026-12-28)

Web and mobile use their native photo/file pickers; the extension uses the same
web form. A user can add up to three still screenshots, preview the normalized
images, remove them, or send without attachments. Locally decode, downscale to
at most 1600 px on either side (preserve aspect ratio, never upscale), and
re-encode JPEG with adaptive quality/size to at most 512 KiB per image. Reject
unreadable or oversized results with localized feedback. No original filename,
EXIF/GPS, automatic capture, clipboard read, diagnostic logs, or background
upload. Account switch, cancel, or unmount discards previews and pending local
files; an unsuccessful submit preserves the draft, including screenshots.
The form explicitly says screenshots are optional and visible only to
authorized support staff, and asks users not to include sensitive information.

Text-only clients keep the existing JSON POST. For attachments, the same
`POST /support-feedback` accepts multipart/form-data with exactly one
`report` text part containing the existing JSON and 1–3 repeated `file`
JPEG parts. Clients do not set Content-Type manually. The entire request must
be no more than 2 MiB, including boundaries, below the measured production
gateway limit (SPEC-113); text is still limited to 48 KiB. Reject missing
multipart length, extra part names, empty/oversize parts, non-JPEG, invalid
images, unsafe dimensions and decoding failures, before touching the database.
The server verifies authentication first, then decodes and re-encodes each
image via the locally installed, patched FFmpeg MJPEG codec in a bounded
subprocess: only a single still frame, input and output are pipes, no arbitrary
format/protocol or network, limited pixels/threads/time, metadata stripped,
output <=512 KiB. Do not fall back to storing unprocessed bytes if the decoder
is missing/erroring. Confirm the installed codec and version before rollout.

An ordered digest of the submitted client JPEGs participates in the existing
request-ID retry comparison, including the empty attachment set. Commit the
report and every sanitized attachment in the same transaction. No orphan
upload, public URL, storage host, signed link, AI processing or separate
attachment upload/deletion endpoint. A failed validation or transaction leaves
no report/attachment; exact retry returns the original receipt, including at
quota; changed attachments on an existing ID conflict.

## 4. Private data and administrative workflow

### 4.1 Storage and access

The private reports/issues tables and the additive attachment child table are independent of the existing
`public.feedback_reports_youtube_videos` video-report contract:

- `public.feedback_issues`: opaque UUID, category, title, bounded technical
  description, issue priority, lifecycle state, optional fixing commit hash
  and release version, created/updated timestamps. These are internal issue
  identifiers and records. No public issue number or third-party API.
- `public.feedback_reports`: opaque receipt, unique per-owner client
  request ID for app submissions, optional `auth_user_id` derived on server
  for app, source channel, category, bounded summary/description and app
  context, created/updated timestamps, optional private source/thread
  reference for manually captured external reports, triage state and
  customer follow-up state, optional foreign key to canonical issue.
  Multiple reports can share the same issue. External reports may identify
  their reporter only through a minimal private thread/contact reference;
  they are not an authenticated identity just because a sender says so.

- `public.feedback_attachments`: foreign key `report_id` with ON DELETE
  CASCADE, position 1–3 (unique per report), and bounded sanitized JPEG
  bytes. No duplicate learner ID or original filename. The report has an
  ordered attachment-set digest solely for idempotent retries (empty for
  historical and text-only reports). This is a narrow exception to the
  owner-only user-file store (ADR-0069; SPEC-113): small, voluntarily
  submitted support evidence shares the report's transactional lifecycle.
  RLS permits owner insert on their own app report, admin-only select of
  the bytes and metadata, no direct client grants or update; the owner's
  retry reads only the report-level digest. The same scoped transaction
  verifies active RLS on the child relation too. Direct report/account
  deletion cascades through child rows and bytes, independent of issues.
  Backups may retain historical copies under the existing DB backup policy.

Foreign key from app feedback to `auth.users` with account-delete cascade
removes the user's raw submissions on account erasure. Retain the independent
non-identifying technical issue when a report is deleted. Minimize private
external reference fields; never duplicate unnecessary account credentials or
billing data. External reports for an erasure request need authorized private
lookup and removal through admin workflow; not every email address is a
verified identity. Allow individual report deletion through authorized admin
with confirmation, never deleting the linked issue or another reporter.
No scheduled automatic deletion is enabled by this spec; define and review
an explicit retention policy before enabling bulk cleanup, and avoid keeping
private references longer than necessary. Keep existing private support
messages under their existing mailbox/Discord/social retention rules.

Use restricted `lp_backend` role and RLS; no anonymous/authenticated API
client grants. Each feedback transaction explicitly sets the transaction-local
role to `lp_backend` and enables row security before querying any feedback table,
even when the existing general Flask connection uses a privileged fallback.
Read back the effective role, both verified-claim subject GUCs used by
`auth.uid()`, active row security on all three tables, and
`security.backend_is_admin()` after the switch. Match the DB identity and
admin flag to the independently verified bearer, and require admin on every
admin operation. The production role has EXECUTE for `auth.uid()` but no
USAGE on the private auth schema; the stored policies resolve and inline the
verified claim expression. Check both of those existing verified-claim GUCs
rather than broadening auth schema access merely to name the function. Fail closed without touching feedback rows on mismatch or
role-switch failure. Use only Flask’s existing verified auth context, never
client-provided identity/role headers; transaction exit resets the local role.
This scoped boundary does not modify the general Flask credential or service roles. App owners can insert only their own app reports, with owner
select at the database level solely for retry/quota checks; no public read
endpoint and no app report update/deletion endpoint. Admin-only issue
read/write, report triage and manual intake go through separate Flask
endpoints independently gated with `require_admin()`. The separate admin
app remains admin-only (not affiliates), with no private report state in
the public app. Do not include raw submissions in logging, fixtures,
analytics, or repository files.

### 4.1.1 Table-name alignment and migration rollout

Owner-approved names are `public.feedback_reports_youtube_videos` (existing video
suggestions/reports including historical Classic-compatible rows),
`public.feedback_reports` (new private raw product reports), and
`public.feedback_issues` (new private canonical issues). They are three
distinct relations; do not merge or copy existing rows into product feedback.
The original `/classic/feedback`, video moderation, `/support-feedback`,
`/admin/support-feedback`, and `/admin/support-issues` HTTP contracts remain
unchanged. The dormant Classic feedback form remains compatible if used.

The new product tables have not been deployed, so amend the unapplied
`202612280001` migration to create the final names and matching constraints,
indexes and policies directly. Preserve auth-user deletion cascade, issue link
restriction, per-owner idempotency, grants and RLS exactly. Historical migrations
which established the existing `public.feedback` relation remain unchanged.

Apply `202612280000_feedback_reports_youtube_videos.sql` **before** deploying the Flask
revision with new SQL relation names, after confirming PostgreSQL 15+ and no
relation-name collision. The transactional `ALTER TABLE ... RENAME TO`
preserves the table OID, contents, indexes, identity/default sequence,
foreign keys, triggers, grants and row-level security; nothing is copied or
deleted. It leaves historical constraint/index/policy names intact deliberately,
since they are bound to the same table, not a second store. A temporary plain,
automatically updatable `public.feedback` compatibility view uses
`security_invoker = true` so callers keep base-table permissions and RLS; remove
default grants and grant only the pre-existing CRUD privileges to `lp_backend` and the
privileged Supabase `service_role` (whose existing base-table ACL remains
unchanged). No public/anon/authenticated client access or privileged view-owner
bypass. The service role retains its pre-existing administrative bypass, not
a new privilege or an end-user credential. Verify relation OID and count before/after, row-level security, ACLs,
FKs/indexes and both old/new SQL paths in a transaction using synthetic
fixtures in an isolated database. Before production rollout, confirm live
inventory without copying private report contents into repository records.

Use a three-stage release, isolating all unrelated changes: first apply the
`202612280000` rename and deploy only the Flask legacy/video SQL-name change;
verify existing routes and moderation. During rollout the old Flask worker
revision can still insert, list and update through the view; the new revision
uses the renamed table. Second apply `202612280001` to create the two private
product tables, and verify their ACL/RLS and link constraints; third deploy
the SPEC-156 backend and web/admin interfaces. Do not include unrelated
new migrations, especially measured study time (`202612280002`), in this
release. Other clients retain their existing behavior until installed or
released separately. Check the dependency and rollout state before advancing. Verify reviewed
rows, unreviewed rows and route-level auth behavior without mutating real
feedback. Roll back the backend first if needed, leaving the view until all
old workers and rollback windows are retired. If the schema itself must be
rolled back, do so transactionally: drop only the compatibility view (no
CASCADE), then rename `feedback_reports_youtube_videos` back to `feedback` after
confirming all active code is on the old names. Never drop or recreate a
table with feedback; keep newly created private report/issue tables if they
contain submissions. Remove the temporary view in a later separately approved
cleanup migration only after all old consumers are retired, with no CASCADE.

### 4.2 Admin dashboard

One Support Feedback dashboard with two views for the same workflow:
**Incoming reports** and **Issues**.
Both views show the administrator-only Classic lifecycle policy: **Language
Player Classic (v2) is maintenance-only. No new features or improvements;
only critical bug fixes are eligible for consideration.** Capture Classic
feedback privately, use Needs clarification when the product/version is
uncertain, and mark confirmed Classic feature or non-critical improvement
issues Not planned rather than scheduling them. Critical bugs require
verified impact and explicit triage before implementation; no automatic
closure, prioritization or customer-facing notice. This is internal policy
guidance, not a new schema field or a restriction on report intake.

Incoming reports:
- Review/filter by source, category and triage status, bounded paginated
  lists. See summary, description, submitted context, timestamp,
  private source/thread reference or authenticated account link. Open an
  individual report to fetch screenshot metadata and bounded JPEG bytes
  through admin-only Flask routes. Use authenticated fetch, non-cacheable
  responses and ephemeral object URLs (revoke when closed/unmounted); no
  image bytes in report lists, no externally accessible screenshot URL.
- Manually capture incoming email, Discord, social or other reports.
  Enter source, category, short summary, description, optional private
  source/thread reference. Do not copy entire message headers or attachments.
  No external messaging/sign-in/API integration needed for intake initially.
- Mark needs clarification, linked, not an engineering request, or
  resolved; track customer follow-up independently as not needed, pending,
  or sent. Associate one report to one existing issue, or create a new
  issue then link; never auto-fill canonical issue text from a raw customer
  report (write a minimal, non-identifying technical summary); allow another report to link to that same issue.
- Search or filter current and closed canonical issues before creating one
  from a report. When new technical evidence belongs to an existing issue,
  associate that report; do not make a duplicate issue.
- Allow authorized deletion of an individual report after human confirmation
  (issue remains). Do not auto-delete or write production data during tests.

Issues:
- Search titles/descriptions, filter kind/state/priority; show count of
  linked reports and private details of each on demand.
- Create and edit canonical technical title, description, kind, priority
  and lifecycle. Optional fixing commit SHA and release version, only
  entered by admin after confirmation of the corresponding state.
- No issue publishing, no external trackers, no automatic comments or
  customer replies; no third-party token requirement.

Proposed Flask routes:
| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/admin/support-feedback` | Bounded current list; manually capture external report (idempotent request ID) |
| POST | `/admin/support-feedback/search` | Filtered/paginated reports with private search terms in JSON body, not URL |
| PATCH, DELETE | `/admin/support-feedback/<receipt>` | Update triage, follow-up and issue association; confirmed individual report removal |
| GET | `/admin/support-feedback/<receipt>/attachments` | Bounded screenshot position/size metadata; admin only |
| GET | `/admin/support-feedback/<receipt>/attachments/<position>` | Authenticated JPEG bytes; admin only, no-store and nosniff |
| GET, POST | `/admin/support-issues` | Bounded current list/create canonical private issues (idempotent creation ID) |
| POST | `/admin/support-issues/search` | Search/filter issues with search terms in JSON body |
| PATCH | `/admin/support-issues/<id>` | Update issue state, priority, description and release information |

Both lists enforce server bounds. App/public report creation does not
accept status, priority, issue links, source overrides, or external source
references. All admin input is validated; text is rendered inert, not raw
HTML. No auto-sending from these endpoints.

## 5. Unified email, Discord and social triage

Sources: app queue (web/iOS/Android/extension handoff), `support@zerotohero.ca`,
`jon.long@zerotohero.ca`, Discord, social media messages, other manually
reported observations. Support staff or an approved assistant workflow
review sources without forcing the learner to resubmit.

Triage steps:

1. Check for an existing exchange/follow-up before calling something open.
   Keep account access, verification, payment, refund, spam and ordinary
   questions in their existing private operational workflows. No product
   issue for a customer's account-change request.
2. Capture the smallest useful product report privately in the incoming
   queue, with source channel and private thread reference when practical.
   Do not copy credentials, unrelated information, or entire mailbox threads.
   If a source was already captured (same message/thread reference and
   technical content), review that existing record instead of duplicating it.
   Exact source/reference/category/trimmed-text duplicates return the existing
   receipt; distinct reports in one thread remain valid.
3. Extract the technical problem or learner goal. For vague reports ask
   for details privately; note observations separately from hypotheses and
   reproduction status.
4. Search current and closed canonical issues for the same affected component,
   symptom or user goal; check governing specs and shipped behavior. Link the
   report to an existing issue when appropriate, or create a new issue.
   Multiple linked reports supply evidence and affected-platform context;
   no separate issue per customer.
5. Set priority/status, add actionable acceptance criteria, and route the
   issue for implementation. Add the verified commit hash and release version
   when known. Do not mark released merely because code landed locally.
6. If the same technical request arrives again, link that report; don't
   duplicate an issue. Track follow-up independently per source record.
   Follow up via the original authorized channel after sending is approved;
   never auto-send a message simply because a report was captured.
   An issue can be fixed while some customer follow-ups are still pending.
7. Review closed issues periodically for reopened symptoms. For a fix,
   verify released behavior before notifying customers. Keep private
   support references out of public commits, PRs, docs and GitHub Issues.

### 5.1 Canonical issue shape and lifecycle

| Field | Bug | Feature |
| --- | --- | --- |
| Title | Specific symptom/component/platform | Learner goal or requested improvement |
| Description | Observed vs expected, verified reproduction, coarse version/platform, impact | User goal, desired behavior, acceptance criteria, platforms |
| Priority | Critical, high, normal, low | High, normal, low; by impact and feasibility |
| State | Needs triage → accepted/planned → in progress → fixed locally → released; closed/not planned as appropriate | Same; not planned and duplicates should not become engineering work |
| References | Existing fixing commit SHA and release version when available | Same |

### Classic (v2) lifecycle and disposition (2026-12-28)

Classic at `v2.languageplayer.io` is in maintenance mode pending sunset; the
active Language Player web, native and extension products remain the targets
for new development (ARCH-001 and ROADMAP Phase 8). Keep a confirmed Classic
version and learner goal in the private report or canonical issue. Do not
treat Classic feature requests or minor improvements as implementation
commitments; retain useful feedback and use Not planned for a canonical
Classic-only enhancement. Only critical bugs qualify for possible maintenance,
subject to reproduction, owner decision and release verification. Suggest
the current Language Player when appropriate; do not promise feature parity,
a schedule, or a fix. This disposition is chosen by the admin, never inferred
from text by the system.

The private issue is not a public roadmap or a promise. Distinguish a
blocking/regression bug from significant functionality and cosmetic issue,
and prioritize feature requests by learner impact, repeated feedback and
feasibility. If a proposed issue duplicates existing work, link its reports
to the existing canonical issue.

## 6. Acceptance and verification

- **Web + mobile parity:** Support retains direct contact, docs, language and
  navigation behavior. Signed-in users can enter both report categories
  with matching bounds and visible coarse context; guest contact works.
- **Extension:** Localized Help link opens the same web form with bounded
  extension platform/version only; private page data never appears in the URL.
  No new permission or external tracker.
- **Validation and resilience:** No submit on invalid input; valid input
  succeeds in local/test backend with a single private row. Rapid double tap,
  lost response and same-ID concurrent retry produce one row, while edited
  conflict is explicit. Network/server errors keep draft, and stale session
  is handled through existing account-scoped token acquisition logic.
- **Privacy:** Screenshot selection is opt-in only; nothing transmitted before
  Send, no original file metadata, no screenshot or private data captured in platform metadata;
  body never logged or rendered as executable content; test unauthorized
  public/authenticated non-admin/affiliate reads and updates, and spoofed
  owner/status, metadata, size, quota and repeated/duplicate request handling.
- **Classic policy (admin only):** The maintenance-only notice appears
  above Incoming reports and Issues, including while processing intake or
  triage. No new customer-visible copy, public app behavior, schema or API
  changes; existing records remain intact and editable.
- **Admin:** Admin can inspect, filter, manually capture external sources,
  search/create/edit private canonical issues, link two reports to one
  issue, track follow-ups and remove an individual report independently.
  Non-admin and affiliate sessions fail at Flask. Existing Classic/video
  reporting and verification routes remain unchanged; no mass migration.
- **Operations:** Synthetic app/email/Discord reports map to shared backlog,
  not GitHub. Private identifiers, account requests and attachments are
  excluded from public documentation, commits and release material.
- **Release:** Document implementation, run relevant fixture/unit tests,
  workspace typechecks, docs checks, and exercise actual web/mobile entry
  points where local targets permit. Local commits do not imply a database
  migration, Flask deployment, web release or mobile build. Roll out additive
  database and backend first; web/mobile clients afterward. Rollback can hide
  form/return users to established contact methods without deleting accepted
  reports. Production migrations, actual customer communications and app
  releases are separately authorized.

## 7. Non-goals and future work

- Public GitHub Issues, public voting/roadmap, or any second issue tracker.
- Auto-filing raw messages or auto-replying to arbitrary incoming mail.
- Automatic screenshots, diagnostic/log uploads, external report attachment
  import, unrestricted uploads, or changes to user library or video reports.
- Automatically monitoring every third-party social account, procuring new
  service subscriptions, or overwriting currently working verification flows.
- Classic/GO changes; web/mobile forms and extension handoff are the modern product surfaces.

## 8. Local implementation and verification (2026-12-27)

The Flask endpoints, separate RLS-protected migration, private Admin Support
Feedback views, web/native forms and extension link are implemented locally.
Admin searches use JSON POST bodies so private query text stays out of
request URLs; report details and issue searches are opened one at a time.
The extension's Help link passes only the locale and four-part manifest
version to the website; its local unpacked dev bundle was rebuilt to
`1.0.110.279`. All 18 locales include the new strings.

Verification: synthetic Flask HTTP/database-contract tests cover anonymous,
non-admin and affiliate denial, bounded input, quota, exact retry and
deduplication, private manual intake, canonical issue linkage, follow-up and
individual report deletion. Shared/web/mobile/extension and Admin UI
fixtures cover category/input state, account-bound transport, acknowledgments,
search and many-to-one triage. Actual local Brave Support page rendered under
the signed-in session, retained email/Discord/docs, displayed the extension
handoff context, and switched category with correct disabled/enabled Send
states. The synthetic browser draft was cleared without sending.

The physical iPad 10 was paired but not connected to an Appium session;
native on-device submission and live extension UI reload were not performed.
No real PostgreSQL migration, live authenticated report write, production
customer communication, production deployment, or public/mobile store
release was performed. Actual RLS behavior and cross-device end-to-end
submission must be checked in an isolated database/deployment during the
approved release.

## 9. Production rollout and end-to-end verification (2026-12-28 UTC)

The owner approved the phased rollout of private feedback for web and admin.
Migration `202612280000` ran first; the existing video-feedback relation
retained its original OID (3214356), all 19 rows, and an identical full-row
digest. The old `feedback` name remains a compatibility
`security_invoker` view with access restricted to the preexisting
`lp_backend` and `service_role` roles, not public users. Phase 1 Flask
(`e328777`) moved to the canonical name. Migration `202612280001` then
created the two new private feedback relations and RLS policies, followed by
the isolated private-feedback Flask release (`5aabc0c`) and its
least-privilege/verified-auth-context hardening (`2a31dce`). The final scoped
backend suite passed all 46 target tests; all ten anonymous private endpoint
probes returned HTTP 401. The hardened revision was verified before promoting
either frontend.

The exact isolated admin and web builds were published only after draft
readiness, function/edge inventory, authentication behavior and HTTP smoke
checks succeeded. Source/deploy/rollback identifiers and publishing steps are
recorded in [ARCH-029 § 11.8](../arch/029-production-deployment-runbook.md#118-verified-isolated-spec-156-web-and-admin-release-2026-12-28-utc).
The existing video-feedback admin screen still showed 15 grouped suggestions
(16 suggestion rows) and three video reports, matching the preserved 19 rows.

A signed-in administrator opened both the new incoming-report list and
canonical issue list; both were initially empty. A real owner-approved email
feature request was then captured in the private workflow, linked to a new
canonical feature issue, and verified in the interface: one incoming report,
Normal priority, Needs triage. No customer identity, source correspondence,
report text or record identifier is copied into this public specification.
This verifies authenticated manual intake and canonical linkage in production;
it does not imply that a signed-in end-user form was submitted, nor that native
or extension store releases were tested or published.

The web guest support page continues to show the established direct contact
and sign-in guidance; unauthorized private submissions are rejected with 401.
No study-time migration (`202612280002`), study collection, mobile store
release, Chrome Web Store release, or unrelated unpublished changes were
shipped. Production feedback records are retained if a subsequent frontend
needs rollback.

## 10. Screenshot release gate (2026-12-28)

Owner approved production rollout on 2026-12-28. The additive migration was applied successfully, preserving both existing reports; RLS limits the private child to backend INSERT and administrator SELECT, with no anon, authenticated or service_role grants and a cascading report foreign key. Flask d444c56 is live with the system MJPEG codec independently verified to preserve dimensions, strip EXIF and yield deterministic bounded bytes. Live synthetic multipart (three JPEG parts, 1,442,163 input bytes) returned 201, identical retry returned 200, anonymous and uploader attachment reads returned 401/403, normalized images were 228–229 bytes, and deleting the disposable fixture account removed its report and all attachments. No real feedback or account changed. The 18 localized privacy notices and explicit production web enable switch are included in the web release. The admin site already deployed the shared frontend at 0c91c0301; native store releases remain separate.

Apply the additive attachment migration 202612280004 first, validate scoped
RLS, grants, owner isolation, report and account cascade in an isolated
database, then deploy the compatible Flask revision with its verified
patched FFmpeg binary. Existing JSON clients remain compatible. Check the
production multipart gate with synthetic authorized fixtures only after
explicit release approval, and check published privacy copy covers optional
support evidence and account-linked retention. Keep screenshot selection disabled by default in production web builds until the backend release is approved and verified. Set NEXT_PUBLIC_SUPPORT_SCREENSHOTS_ENABLED=1 only for that release; normal JSON reports remain available. Deploy web/admin and mobile
separately; disable attachment intake before rolling back to a backend that
only supports JSON, and never delete a populated attachment table during rollback.

Local synthetic verification: 39 Flask fixtures, 11 shared/web fixtures,
5 native helper/token fixtures and 5 admin fixtures; seven workspace
typechecks. Disposable PostgreSQL verified the scoped RLS policies, default
ACL revocation and report/account cascades. Brave local support rendered
the anonymous sign-in gate; authenticated screenshot interaction uses
synthetic UI fixtures. iPad 10 is paired but not connected to Appium;
physical-device picker and production gateway/codec verification remain
release checks.
