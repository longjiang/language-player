# ADR-0070 — Serve approved launch films from the existing static asset host

## Metadata

- **Date**: 2026-12-28
- **Status**: Accepted for pilot, pending media-host and carrier validation
- **Governing feature**: [SPEC-159](../specs/159-public-homepage-launch-video.md)
- **Related**: [ADR-0043](0043-textbook-media-hosted-on-shared-host.md), [ADR-0046](0046-china-blocked-third-party-hosts.md), [ADR-0053](0053-task-data-sync-and-user-files.md)

The owner chose the existing DreamHost shared host over provisioning a new
Alibaba Cloud CDN/OSS account. A standalone public marketing-media directory,
`/data/launch-video/<release>/`, holds only reviewed promotional files. This
does not widen the private student upload surface or publish any student files.
Do not serve video through Flask, Next.js functions or a general asset proxy.

The web build uses an explicit versioned media base URL (and optional fallback
origin), relative locale keys and an app-bundled manifest with timed captions
and transcript. No video or remote manifest loads until the visitor activates
the player. Ship published immutable assets before enabling the landing feature,
with validated HTTPS byte ranges, MIME, CORS, transfer headroom and public
read-only access. No CDN, vendor signup or new charges are authorized. If the
host is unreachable, the landing page and transcript still work; allow one
explicit low-data retry and manual retry. Validate mainland carrier performance
before making claims about China. The reviewed 720p/540p encodes must not be
bundled into the web, mobile or extension app.
