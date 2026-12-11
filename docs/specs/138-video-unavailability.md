# SPEC-138: Unavailable video cards

## Metadata

- **Spec ID**: SPEC-138
- **Feature**: Keep dead YouTube videos out of the feeds, on web and mobile, by
  probing the cover image; when a card is still shown (queues, non-feed
  surfaces) render it as clearly unavailable instead of a blank box
- **Status**: complete
- **Created**: 2026-12-11
- **Implemented**: 2026-12-11 — `apps/web`, `apps/mobile`, `@langplayer/utils`
  (one change set; `git log --grep=SPEC-138`)
- **ROADMAP Phase**: Cross-cutting (Phase 3 Explore — video browsing)
- **See also**:
  - [SPEC-004 — Explore + Video Player](004-phase3-explore-video.md) — the feed and `VideoCard` this filters
  - [SPEC-098 — Video Discovery](098-video-discovery.md) — the **backend** notion of `unavailable` (`videos.list` miss, `sweep_unavailable()`); this spec is the client-side complement
  - [ARCH-037 — Video Content Schema](../arch/037-video-content-schema.md) — `youtube_videos`, the legacy `unavailable_videos` table
  - [ADR-0046 — China-blocked third-party hosts](../adr/0046-china-blocked-third-party-hosts.md) — why web probes the same-origin proxy, never `img.youtube.com`
  - [SPEC-108 — Web function invocation budget](108-web-function-invocation-budget.md) — why the web probe is a CDN rewrite, not a function

## Overview

A video that is deleted, made private or blocked on YouTube stays in our
catalogue: the row, the subtitles and the difficulty score are all still there,
so it keeps being recommended. The card then shows YouTube's grey "…"
placeholder on web and, on iOS, nothing at all (a blank box), because
`RCTImageLoader` rejects any non-200 response outright.

This spec hides those videos from every video grid in both apps, and makes a
card that *is* still shown (a watch-page queue row, for example) read as
unavailable rather than broken.

Reported on the iPad release build 3.14.0 (35) for YouTube id `FP5lo-on62g`;
the same card was in the web Explore feed.

## The signal (measured, 2026-12-11)

A missing video has no thumbnails. For `FP5lo-on62g`, **every** size —
`default`, `mqdefault`, `hqdefault`, `sddefault`, `maxresdefault` — on both
`img.youtube.com` and `i.ytimg.com` answered:

| | |
|---|---|
| Status | `404` |
| Body | the same 1,097-byte 120×90 grey "…" placeholder, one sha256 |
| `HEAD` | answers `404` too, with no body |
| `oembed` | `403` (a live control id answers `200`) |

So the cover image's **HTTP status** is a free availability probe: no YouTube
Data API key, no quota, no backend round trip, and it is the very resource the
card already renders. (The backend's batched `videos.list` vetting in SPEC-098
costs API quota and runs at import/sweep time, not per feed page.)

## Behavior

### Feeds hide unavailable videos

Every `VideoGrid` surface, in both apps:

| Surface | Web | Mobile |
|---|---|---|
| Explore | `app/[l1]/[l2]/explore/page.tsx` via `hooks/use-videos.ts` | `app/(tabs)/(media)/index.tsx` |
| Search results | `app/[l1]/[l2]/search/page.tsx` | `app/(tabs)/(media)/search.tsx` |
| Channel page | `app/[l1]/[l2]/channel/[channelId]/page.tsx` | `app/(tabs)/(media)/channel/[channelId].tsx` |
| My channels | `app/[l1]/[l2]/my-channels/page.tsx` | `app/(tabs)/(media)/my-channels.tsx` |

Hiding happens **before the page enters the grid**: availability is resolved on
the fetched page while the screen is still in its loading state, so no card is
painted and then removed. It also means the queue handed to the player no
longer contains the dead video.

### A shown card reads as unavailable

The watch-page queue (`VideoQueueList`) and any other surface that deliberately
shows a known video keep the row, but the cover becomes a muted tile with a
film icon; mobile adds the localized `label.unavailable` label when the
platform reports the specific 404 (`responseCode` on the image error event). A
network failure shows the neutral tile without the label, so "offline" is never
mislabelled "deleted".

Web already gets YouTube's grey placeholder through the asset proxy; the
`onError` tile is the fallback for the proxy returning a bodyless status (which
is what `next dev` does).

### Fail-open

| Probe outcome | Card |
|---|---|
| `2xx` | shown |
| `404`, `410` | **hidden** |
| `403`, `429`, `5xx`, timeout, aborted, offline, blocked host | shown (`unknown`) |

Only an explicit "gone" hides a card. A feed must never empty itself because
the learner's network is bad or YouTube rate-limited a probe — the same reason
ADR-0046 relays media through our own origin for mainland China.

## Implementation

### Shared logic — `packages/utils/src/video-availability.ts`

Platform-agnostic, no React/RN/Next imports:

| Export | Role |
|---|---|
| `probeCoverAvailability(url, opts)` | `HEAD` (default) or `GET`; maps status to `available` / `unavailable` / `unknown`; per-probe timeout `COVER_PROBE_TIMEOUT_MS` (2.5 s) |
| `filterVideosWithAvailableCovers(videos, { coverUrl, … })` | probes a fetched page with at most `COVER_PROBE_CONCURRENCY` (6) in flight, within a whole-call budget of `COVER_PROBE_BUDGET_MS` (3 s); preserves order; returns the videos to show |
| `getCachedCoverAvailability` / `rememberCoverAvailability` / `clearCoverAvailabilityCache` | the session verdict cache |
| `onUnavailable(id, url)` | callback each app uses to log what it hid, at `log()` level |

`coverUrl` is injected, because the two platforms must use different hosts
(§ Web / § Mobile), and `fetchImpl` is injectable for tests.

### Session cache

Verdicts are cached in memory per app session, keyed by `youtube_id`:

- **Settled answers only.** `unknown` is never remembered, so a transient
  failure is retried on the next page load instead of hiding a live video for
  the rest of the session.
- An `unavailable` verdict means the card never costs another probe, and a
  repeat level-filter switch or a navigation back to Explore re-renders
  instantly.
- The cache is deliberately not persisted: a session is short, and a deleted
  video can be restored.

### Web

- **`lib/video-availability.ts`** — `dropUnavailableVideos(videos, signal)` calls
  the shared filter with `coverUrl: (id) => youtubeThumbnail(id)`, i.e. the
  same-origin `/api/asset-proxy/img.youtube.com/vi/<id>/mqdefault.jpg` path.
  The browser must never fetch `img.youtube.com` directly (ADR-0046).
- In production `netlify.toml` rewrites `/api/asset-proxy/img.youtube.com/*`
  straight to YouTube, so a probe is a CDN request — **no function invocation**
  (SPEC-108) — and the same cached object the `<img>` then uses.
- `app/api/asset-proxy/[...target]/route.ts` gained a `HEAD` handler so
  `next dev` answers a `HEAD` probe instead of `405`; without it, local
  development would silently fail open on every card.
- The four surfaces above `await dropUnavailableVideos(...)` on the fetched page
  before `setVideos` / `setResults`.
- `components/video/video-card.tsx` renders a muted film tile when the cover
  image errors, instead of a broken image. It makes no claim about *why*, since
  the browser only reports that the image failed — YouTube's own grey "…"
  placeholder is what marks an unavailable video for a reader of the web feed.

### Mobile

- **`lib/video-thumbnail.ts`** — `videoCoverUrl(id, quality)` is the single
  cover-URL builder (`img.youtube.com`, the host the cards already used), shared
  by the card and the probe so the URL shown and the URL probed cannot drift.
- **`lib/video-availability.ts`** — `dropUnavailableVideos(videos, signal)`
  probes that direct URL with `HEAD` (mobile has no asset proxy; the cards
  already load covers from the same host).
- The four surfaces above `await dropUnavailableVideos(...)` before setting
  their list state; `hasMore` still uses the **raw** page length so a hidden
  video cannot end pagination early.
- `components/video/VideoCard.tsx` tracks the id whose cover failed and renders
  a muted tile: film icon, plus `t('label.unavailable')` when
  `onError`'s `nativeEvent.responseCode === 404` (iOS reports it through
  `RCTImageView`'s error payload; Android may not, hence the icon-only variant).

## Testing

- `packages/utils/src/video-availability.test.ts` (16 cases) — status mapping
  (`2xx`/`404`/`410`/`403`/`429`/`5xx`/throw/timeout), `HEAD` by default and
  `GET` body cancellation, order preservation, one probe per repeated id,
  concurrency cap, budget expiry keeping unresolved videos, caller abort, the
  settled-only cache (no re-probe; `unknown` retried), and the
  `onUnavailable` callback.
- `apps/web/src/lib/video-availability.test.ts` (4 cases) — probes the
  same-origin proxy path with `HEAD` (never `img.youtube.com` — ADR-0046),
  drops a 404, keeps 429, skips an empty page, and does not re-probe a judged
  video.
- `apps/mobile/lib/video-availability.test.ts` (6 cases) — `videoCoverUrl`
  builds/encodes the card URL, probes it with `HEAD`, drops 404/410, keeps
  5xx, keeps the page when the request throws, and never re-probes.
- Manual, by design (needs a network): the two Explore feeds with a dead id in
  the page. Logs to look for (`LOG_LEVEL=3`):
  - web console: `[LP Web] hid N video(s) with no cover image: <ids>`
  - mobile: `[LP Mobile] hid N video(s) with no cover image: <ids>`

## Known limitations

- **A 404 is the only evidence.** A video that exists but whose thumbnails are
  temporarily unavailable would be hidden for the session. Nothing else is
  currently known to produce a 404 for a live video, and the ID→cover mapping
  is stable, so the alternative (a `videos.list` probe per feed page) would cost
  quota for a strictly smaller signal.
- **The cache is per session.** A cold start re-probes the first page; the cost
  is one `HEAD` per unique thumbnail on page one, all served from the CDN.
- **Mobile still loads covers from `i.ytimg.com` directly** (pre-existing, ADR-0046
  covers web only), so from mainland China the probe fails open and mobile
  neither hides dead cards nor shows real thumbnails. Fixing that is a
  mobile-side asset proxy, out of scope here.
- **A hidden card reduces the page below the requested page size** rather than
  backfilling from the next page. The grid still pages normally; a page with
  many dead videos simply shows fewer cards.
