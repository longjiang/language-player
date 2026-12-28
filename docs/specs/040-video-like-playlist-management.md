# SPEC-040: Video Likes + Playlist Management

## Metadata
- **Spec ID**: SPEC-040
- **Feature**: Video likes, playlist management, and user-menu navigation
- **Status**: complete
- **Created**: 2026-08-04
- **ROADMAP Phase**: Phase 6: User Features

## Overview

The web app now lets users like videos from the watch page, save videos into
playlists, manage those playlists, and browse all liked videos. The account
navigation was also consolidated: Watch History, Playlists, Liked Videos, and
Saved Words moved from the main header menus into the UserMenu.
The profile page keeps account, level, and subscription settings; Watch
History and Saved Words are reached from the UserMenu instead of being
duplicated on the profile page.

## User Stories

- As a learner, I want to like a video from the player controls so I can find it again later.
- As a learner, I want to save a video into a playlist (existing or new) while watching it.
- As a learner, I want a playlists page where I can create, rename, delete, and open playlists.
- As a learner, I want a playlist detail page where I can play or remove videos.
- As a learner, I want a liked-videos page so I can quickly resume videos I enjoyed.
- As a learner, I want account-specific pages under the profile menu instead of mixed into the content navigation.

## How It Works in Classic (Nuxt)

- `zerotohero-nuxt/store/userLikes.js` — GET `/likes`, PUT `/likes`, DELETE `/likes/<l2>/<video_id>`.
- `zerotohero-nuxt/store/playlists.js` — GET/POST `/playlists`, PUT/DELETE `/playlists/<id>`.
- `zerotohero-nuxt/components/AddToPlaylist.vue` — checkbox dialog for existing playlists plus a "New Playlist" option.
- `zerotohero-nuxt/pages/_l1/_l2/my-playlists.vue`, `.../playlist/_id.vue`, `.../youtube/likes.vue` — playlist and liked-video pages.

## Implementation (Next.js)

### Route

- `/[l1]/[l2]/playlists` — playlist management list.
- `/[l1]/[l2]/playlists/[playlistId]` — playlist detail (play/remove/rename/delete).
- `/[l1]/[l2]/liked-videos` — liked video list.

### Data Flow

1. `UserLibraryProvider` hydrates likes and playlists once per authenticated user + L2 from the Flask row APIs.
2. The watch page reads `isLiked`/`toggleLike` and opens `AddToPlaylistDialog`. Video cards (web + mobile) also open it from their `⋮` actions menu via **Add to Playlist**, matching Classic's `YouTubeVideoCard` actions modal.
3. Mutations are optimistic; failures are logged and state is rolled back where applicable.

### Components

- `providers/user-library-provider.tsx` — shared likes/playlists state and mutation API.
- `components/video/add-to-playlist-dialog.tsx` — save a video into existing playlists and/or a new playlist.
- `components/video/channel-actions-menu.tsx` (web) / `components/video/ChannelActionsMenu.tsx` (mobile) — video-card `⋮` menu with channel actions plus Add to Playlist.
- `components/video/video-control-bar.tsx` / `subtitle-display.tsx` (band mode) — heart + bookmark actions.
- `components/layout/user-menu.tsx` — account navigation links.

### API Endpoints

- `GET /likes`, `PUT /likes`, `DELETE /likes/<l2>/<video_id>`
- `GET /playlists`, `GET /playlists/<id>`, `POST /playlists`, `PUT /playlists/<id>`, `DELETE /playlists/<id>`

### States

- **Loading**: spinner while likes/playlists hydrate.
- **Empty**: dashed empty states for no playlists, empty playlist, and no liked videos.
- **Unauthenticated**: sign-in prompt on each account page.
- **Edge cases**: videos without a database `id` cannot be liked (the heart is disabled); videos without an `id` can still be added to playlists by `youtube_id`.

## Dependencies

- SPEC-039 5.3 row APIs for `/likes` and `/playlists`.
- Shared types in `packages/shared` (`LikedVideo`, `Playlist`, `PlaylistVideo`).

## Open Questions

None.

## Account menu collection counts (2026-12-27)

On both web and mobile, the current-language app header account menu shows a
muted count alongside Watch History, Playlists, Liked Videos, My Channels,
and Saved Words. The existing action labels and routes remain unchanged.
Counts represent collection sizes except Saved Words (today only), not
due-review cards: the separate global bookmark shows due cards per SPEC-066. My Channels counts subscribed channels
only (SPEC-072); Watch History counts unique YouTube IDs for the same L2 as
the history page. Saved Words counts only unique current-language saved-word records first
saved **today**, using the learner device’s local calendar day (midnight
inclusive, following midnight exclusive, including DST transitions). Use the
existing owner-confirmed hydrated roster and its first-save evidence
(`date`/legacy `savedAt`, and the earliest valid occurrence timestamp where
needed to preserve the first save across local merges); a later occurrence,
edit, review or sync timestamp does not count an older word as newly saved.
Exclude unavailable/invalid dates, and do not invent dates or modify rows.
Refresh the local day boundary at midnight, on foreground/focus and menu
opening; recalculate when the roster or selected L2 changes.
Likes and playlists count items from their existing current-language
UserLibraryProvider, not video entries inside each playlist. Hide all
nonpositive or unavailable numeric count labels; no placeholder 0 when
data is unloaded, unauthenticated, invalid, failed, or belongs to another
owner/language. The action remains available even when no number is shown. The native menu uses
its ordinary action title with a compact count suffix; web right-aligns the
count and preserves one accessible link target. The public web header outside
the language shell keeps its existing simple account navigation.

The app shell already hydrates Saved Words and User Library state; do not
request these collections again or on every header render. The local day
projection requires no added endpoint, database migration or dictionary fetch. For Watch History
and My Channels, both platforms lazily perform one authenticated summary GET
when the account menu opens. Do not request a full history or
channel/video-list or persist the summary. Scope requests and rendered data to the current
owner and L2; ignore late responses across language/account changes.
Refresh on each menu opening, coalescing an already-active request; native
may capture actions at presentation, so the first opening can omit these
two unknown counts; the next opening displays the confirmed current-scope
snapshot, and refreshes it. Hide unavailable numbers on
errors/older backends, and never block navigation. Mobile may omit the remote summary
while effectively offline. Native MenuView tap/dismissal protections and
Sync Status behavior remain unchanged (SPEC-016, SPEC-053).

### Read-only summary API

`GET /user-library-counts?l2=<base code>` (existing JWT authorization;
no caller-supplied owner ID) returns
`{ "watchHistory": number, "myChannels": number }`.
Both values are exact nonnegative integer SQL aggregate counts:
distinct history YouTube IDs matching the history query's video L2 and
subscribed channel preference rows for the same L2. Scope the SQL by
authenticated owner and language; existing owner/video indexes and aggregate
result avoid returning or serializing individual rows or adding N+1 queries.
The L2 parameter is required. A request failure or response with missing/invalid
counts never masquerades as zero. Existing collection endpoints and storage
contracts remain untouched (SPEC-039 WS-3).
