# ADR-0069 — Keep bounded support screenshots with their private feedback report

## Metadata

- **Date**: 2026-12-28
- **Status**: Accepted
- **Governing feature**: [SPEC-156](../specs/156-feedback-intake-and-support-triage.md)
- **Related**: [ADR-0053](0053-task-data-sync-and-user-files.md), [SPEC-113](../specs/113-user-file-store.md), [ADR-0023](0023-proxy-supabase-auth-through-flask.md), [ADR-0063](0063-one-token-acquisition-primitive.md)

The owner approved explicit screenshots on the private feedback form and
staff-only viewing. The regular private user-file store is owner-only, and
its external bytes cannot participate in a report/account deletion transaction.
Do not weaken that boundary merely to share feedback evidence with admins.

Use a report child relation, `public.feedback_attachments`, with at most
three 512 KiB normalized JPEGs. Retain no filenames or duplicate user IDs.
The report links to its authenticated owner and has the ordered attachment-set
digest for exact request-ID comparison; the child FK cascades on deletion.
A scoped RLS policy grants owner insertion for their own app report and
admin-only reads. No customer-facing retrieval URL; admin fetches the
bounded bytes through an authenticated no-store Flask endpoint. No AI,
external tracker, or public storage.

The entire authenticated multipart request must fit 2 MiB including metadata
and boundaries (SPEC-113's documented production gate). Web and mobile resize
and encode before submission. The server must independently decode and
re-encode the single bounded JPEG with stripped metadata. Use a verified
patched FFmpeg MJPEG codec in a bounded subprocess; no network, arbitrary
format dispatch, or unprocessed fallback. Python 3.10-compatible Pillow
versions predate the JPEG decoder fixes in Pillow 13, which itself removed
Python 3.10 support; do not introduce that known-vulnerable decoder. Require
a verified compatible FFmpeg binary before enabling screenshots in production.
The report and normalized bytes commit together or not at all.

This is an intentionally small exception to ADR-0053 decisions 5–8, not a
general-purpose database file store or shared library. The existing text-only
JSON contract and all library storage, role permissions, video-report
contracts and support contact channels remain unchanged. Existing report quota
also bounds daily attachment ingestion (default max 15 images / 7.5 MiB
normalized bytes per account per day). Reassess storage/retention if use grows.
