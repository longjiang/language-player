# SPEC-146 — Widget dashboard

## Metadata

- **Spec ID**: SPEC-146
- **Feature**: A configurable, auto-packed dashboard for the current language pair
- **Status**: in-progress — web delivered 2026-12-17; mobile parity delivered 2026-12-17
- **Created**: 2026-12-17
- **ROADMAP Phase**: Not scheduled
- **Source**: the hand-drawn widget sketch supplied with the request, plus the
  corrections in that request. The request wins where the two differ — most
  importantly, **Continue Watching is 2×1, not 2×2**.
- **Delivery note (2026-12-17)**: the web half shipped first at the request's
  direction ("web only for now"). The shared widget catalogue, packer and
  SettingsV2 section are in place, and web has all 15 widgets (the original 14
  plus Live TV) plus the entry points and Settings category. A follow-up request
  lifted the mobile deferral: mobile now has the dashboard at
  `/(tabs)/(media)/dashboard` with the Media > Dashboard entry, the grid and
  all 15 widgets, the entry points and Settings > Dashboard, and the shared
  navigation registry declares Dashboard on both platforms. See
  [Mobile delivery — 2026-12-17](#mobile-delivery--2026-12-17) for the mobile
  adaptations and what was verified.

## Dashboard design refinement

This amendment supersedes the earlier layout and interaction rules below.
Use compact and standard widget headers (32 and 36), a compact borderless
Customize control with a sliders icon and legible localized labels. On both platforms,
show the localized dashboard title as a compact visible heading beside
Customize (approved 2026-12-29, SPEC-046 §4). Allow long titles to wrap.
The SPEC-160 mobile approval supersedes the hidden native page title.
Keep Customize reachable while the title wraps. Prioritize resuming and review on
small screens. Keep pointer and keyboard paging. On touch, support swiping
with dots for short collections and a position counter for longer ones.
Saved Words shows the linked dictionary lemma and its short level badge when available, falling back to the saved form.
Explore Media keeps an Explore Videos link below recommendations with the unfiltered L2 video count when available. Opening Explore preserves saved filters.
Expanded Explore features a lead video. Expanded books and vocabulary
provide additional reading context. Preview media with captions and progress
when known. Keep Web Reader search available alongside history.

For Chinese only, exclude NTD from dashboard playback, recovery and selection.
Show the active channel name, localized country and available categories
below the stream. The full Live TV directory is unchanged.

At zero due, Review displays the three zeros and caught-up message without a secondary action.

Use the development Design Workbench to compare card and page surfaces and
inspect widget sizes, loading and empty states in the active language pair.
The [SPEC-160 mobile audit](160-web-redesign-and-mobile-parity.md#mobile-audit-plan)
tracks verification against the December 29 web redesign separately from
the original widget delivery.

## Follow-up amendment — 2026-12-17

The follow-up request changed several of the layouts and controls below. This
amendment supersedes the older wording wherever the two differ.

### Variable footprints and automatic fill

- Each widget keeps a default footprint and may also accept larger footprints:

| Widget | Default | Additional footprint |
| --- | --- | --- |
| Continue Watching | 2×1 | — |
| Explore Media | 2×2 | 4×2 (eight 16:9 thumbnails per page) |
| Playlists | 1×1 | 2×1 (two rows: 16:9 thumbnail left, title right) |
| Liked Videos | 1×1 | 2×1 (same two-row layout as Playlists) |
| Review | 1×1 | 2×1 (larger numbers and labels) |
| Image Reader | 1×1 | 2×1 (two images per slide) |
| Books | 2×1 | 2×2 (two rows of portrait covers) |
| Web Reader | 2×1 | — |
| TV Shows | 2×1 | — |
| Live TV | 2×2 | — |
| Channels | 2×1 | 2×2 (eight channels per page) |
| Notes | 2×1 | 2×2 (four rows) |
| AI Chat | 2×1 | 2×2 (four rows) |
| Saved Words | 2×1 | 2×2 (twelve cards) |
| Study Tools | 2×1 | — |

- Auto-fill runs after the normal dense pack: while an allowed larger footprint
  can be chosen without adding a grid row and reduces the number of empty
  cells, the packer takes it. It tries **Explore Media first, then Books**, then
  the remaining resizable widgets in catalogue order. Base packing order,
  priority placement, reading order and deterministic selection are unchanged.
- A widget never shrinks below its default because of auto-fill. A widget that
  is off or unavailable is never a resize candidate.

### New Live TV widget

- **Live TV** is a 2×2 widget in the Media widget set and in Settings > Dashboard.
  Tapping or clicking the preview toggles playback. The paused preview shows an
  accessible Play control and does not attach a stream or run the channel
  failover timer until playback is requested. Choosing a channel while paused
  selects it without starting playback. Explicit play/pause lasts for that widget
  mount. The full Live TV page keeps its own controls and playback behavior.
- The preview autoplays on Wi-Fi, but starts paused when the native device or
  browser reports cellular. Native waits for a known connection before
  autoplay. Web also respects a reported data-saving preference; when a browser
  does not report connection type, existing muted autoplay is preserved unless
  data saving is reported. Network speed is not used to infer cellular.
- Every mount starts muted (`muted` and `defaultMuted` set before any source is
  attached); the mute state is not persisted. The only way to hear sound is
  the explicit header mute toggle, which is reset to muted on the next mount.
- The header mute button uses localized Mute/Unmute labels. The header chevron
  opens Live TV on the currently playing channel (`/live-tv?tvgID=<id>`).
- While playback is requested, if the selected channel has not reached playable state (`canplay` /
  `loadeddata` / `playing`) within five seconds, the widget advances to the
  next channel. The five-second grace window also applies to fatal HLS errors.
- A channel-logo carousel sits under the 16:9 stream. Pressing a logo switches
  the stream to that channel; the active channel is marked with text/ARIA
  state as well as styling. Failed/missing logos use a fallback icon.
- Channels come from the existing `/live-tv/channels` endpoint; no new backend.

### Follow-up layout corrections

- Carousel previous/next controls are visually half their previous size
  (22px circles and 10px icons) with an invisible extension preserving the
  44px hit target. Header "open full section" chevrons are half size (8px icon)
  while their hit target stays 44px.
- All video thumbnails keep the original 16:9 aspect ratio (Continue Watching,
  Explore Media, TV Shows, Playlists, Liked Videos, and the Live TV stream).
  Books use a portrait 2:3 cover; the 2×1 widget fits four or five covers per
  page depending on the measured body, 2×2 fits two rows. Covers are ordered
  most-recently-read first (never-read books follow by newest addition), and
  every cover shows a small reading-progress bar at its bottom edge.
  PDF covers show the bookshelf's small top-right **PDF** badge (SPEC-089),
  including on online-only cards and saved dashboard previews.
  Hide visible book titles on dashboard covers in both widget sizes,
  including missing-cover placeholders. Retain book names for accessibility
  and in the full bookshelf. On web and mobile, the Books title and its
  chevron open the bookshelf without resuming the last-read book; tapping
  an individual cover still opens that book.
- The empty Books widget keeps its existing 2×1 or 2×2 footprint. Its dashed
  upload area centers a single prominent Upload action with the upload icon,
  followed by the supported book formats and localized per-file size limit on
  separate, centered lines. Format labels can wrap between whole formats on
  narrow widths; the action and limit never squeeze them into a horizontal
  row. Web keeps the entire drop area clickable and keyboard-operable; native
  opens the same existing file picker. Loading, error and populated behavior
  stay unchanged.
- TV Shows hides any show with neither a poster nor a YouTube thumbnail, and
  hides a tile whose images fail to load.
- Review has no dots: large blue/red/green numbers on top, labels underneath,
  the total due below a gap, and larger typography in the 2×1 footprint.
- Saved Words cards put the word left and its level badge right, use short
  labels (`b1`, `N4`, `HSK 3` using the HSK 2025 scale only), and show the total
  saved-word count as a header badge instead of in the title.
- Study Tools shows its level badge immediately next to the title (inline, not
  right-aligned) and has a title icon. Playlists, Liked Videos and Review also
  have title icons; their 1×1 title text is smaller to fit.
- Channels show the avatar above the title with no border or background card,
  four channels per slide (eight per 2×2 page), subscribed still first.
- Web Reader widget: first row is the visited site, second row is the recent
  search keywords. With no visited sites and no searches, the empty state is a
  search bar using the normal URL/search placeholder, submitting through the
  existing URL-vs-search reader input logic.
- The Web Reader page search field has one clear control only: the custom clear
  button remains; the browser's duplicate native search cancel is suppressed.

## Follow-up amendment — Study Time (2026-12-27)

[SPEC-157](157-study-time-intervals.md) adds one current-L2 **Study Time**
2×1 widget after Review in the shared catalogue, with a default-on
signed-in preference and localized toggle. Today, This week and measured
lifetime use authoritative overlap-deduplicated V3 intervals, with larger labels
and duration text. Show no version suffix or legacy line in the widget; the
separate legacy estimate appears only in Study Time detail. A title/chevron opens the same
current-language detail page on web and mobile. Follow existing auto-packing,
priority order, semantic styling, offline/empty states and field-safe widget
settings; no manual resizing. This is the scoped exception to the earlier
defer-new-data-sources decision. See the [illustrative SVG](assets/study-time-dashboard.svg).

## Overview

Add a dashboard for the current L1/L2 pair. It turns existing media, reading,
review and study destinations into a compact set of widgets. Each widget has a
fixed footprint in a square grid and shows a short, glanceable slice of content
that already exists elsewhere in the app.

The grid fills itself. A learner chooses which widgets are on, but never drags,
resizes or reorders them. Continue Watching and Explore Media are laid out
first so they remain at the top whenever they are enabled. Opening a widget
item goes straight to the content; opening the widget's title goes to its full
page. A widget with no content stays in its footprint and offers the action
that starts or creates that content.

## Scope and non-goals

In scope:

- A Dashboard entry in Media for both web and mobile.
- Logo activation as a second way into the dashboard, including the web's
  return to `/index` when the logo is activated again from the dashboard.
- The 15 widgets in the catalogue below, their fixed sizes, content sources,
  carousels and empty states.
- The language home: `/{l1}/{l2}` and the post-language-selection destination
  go to the dashboard instead of Explore.
- The dashboard page header and its Settings link.
- An automatic, responsive layout with explicit top priority for Continue
  Watching and Explore Media.
- A Dashboard page in Settings with one on/off switch per widget.

Not in scope:

- Dragging, resizing, manual ordering, saved custom layouts, or multiple
  dashboard presets.
- New content types, new backend records, or a new content API. Widgets read
  the same data as their full pages through the existing clients and stores.
- Redesigning the destination pages, or changing how their data is collected,
  ordered or synced. In particular, Web Reader history and recent searches stay
  device-local as specified by SPEC-145.
- Other widgets that are not in this catalogue, such as tasks, live TV or local
  media.

## Existing documentation

| Source                                                                                                   | Verdict            | What this spec uses or changes                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ADR-0060](../adr/0060-shared-navigation-registry.md)                                                    | Consistent; extend | The Media > Dashboard link belongs in the shared navigation registry, with one route id and per-platform paths. Existing destination entries and L2 gating stay shared.                                 |
| [ARCH-011](../arch/011-settings-architecture.md)                                                         | Consistent; extend | Widget visibility is another synced SettingsV2 preference, using the existing local/cloud settings load and save path. No new settings transport.                                                       |
| [SPEC-004](004-phase3-explore-video.md), [SPEC-140](140-explore-and-channel-content-filters.md)          | Consistent         | Explore Media uses the current Explore recommendation feed and its saved filters.                                                                                                                       |
| [SPEC-052](052-mobile-large-screen-ipad-layout-parity-with-web.md)                                       | Consistent         | Responsive breakpoints and web/mobile parity follow the existing large-screen layout rules.                                                                                                             |
| [SPEC-003](003-phase2-auth-navigation.md), [SPEC-011](011-language-switcher-ui.md)                       | Superseded in part | The older landing and redirect notes sent the language root or a fresh language selection to Explore. This spec makes Dashboard that destination; their other redirect and language-switch rules stand. |
| [SPEC-066](066-srs-review-page.md)                                                                       | Consistent         | Review uses the existing due-today counts and the same new/learning/review counts summed in the header Saved Words badge.                                                                                        |
| [SPEC-071](071-classic-route-redirect-adapter.md)                                                        | Consistent         | The existing top-level `/dashboard` redirect is untouched. The new dashboard is language-scoped: `/{l1}/{l2}/dashboard`.                                                                                |
| [SPEC-115](115-ai-chat-roleplay.md)                                                                      | Consistent         | The AI Chat widget uses the existing conversation list, plan gate and sign-in state.                                                                                                                    |
| [SPEC-126](126-word-list.md), [SPEC-127](127-vocabulary-level-test.md), [SPEC-129](129-learning-path.md) | Consistent         | The Study Tools shortcuts use these existing destinations and their gating.                                                                                                                             |
| [SPEC-130](130-ebook-and-image-cloud-sync.md)                                                            | Consistent         | Books and Image Reader read the existing per-language shelves. Empty-state uploads use the existing upload and shelf pipeline, not a second one.                                                        |
| [SPEC-145](145-web-reader-search.md)                                                                     | Consistent         | Web Reader shows the current L2's visited sites and recent searches. Their existing device-local scope does not change.                                                                                 |

No existing spec or ADR defines a widget dashboard. Classic and the legacy GO
app have no equivalent to reuse. This is a new user-visible surface. The only
conflict is the older Explore landing default recorded in SPEC-003 and
SPEC-011; this spec explicitly supersedes that default while leaving their
other redirect rules intact.

## Entry points and navigation

1. **Media > Dashboard.** Add `Dashboard` as the first item in the shared Media
   group on both platforms. It uses the existing shared navigation registry and
   resolves to the language-scoped dashboard route. The other Media items and
   their order do not change.
2. **Web route.** `/{l1}/{l2}/dashboard` is directly addressable. It is not the
   legacy top-level `/dashboard` route and must not inherit that route's
   redirect.
3. **Language home.** On both platforms, choosing a language pair or opening
   the bare language route (`/{l1}/{l2}` on web) lands on the dashboard. The
   bare route redirects to `/{l1}/{l2}/dashboard` instead of Explore. Changing
   language while on the dashboard stays on the dashboard for the new pair.
4. **Logo, web.** Inside a language-pair page, activating the logo goes to the
   current pair's dashboard. If the dashboard is already the active page when
   the logo is activated again, that activation goes to `/index`. This is a
   second activation, not a double-click gesture and not a timed tap count.
   `/index` must resolve to the existing public landing experience; today that
   content is served at `/`, so `/index` may be an alias or redirect to it.
   Implementation: `/index` is a request-time (`force-dynamic`) server redirect
   to `/?landing=1`. It is deliberately not prerendered: as a static redirect
   page it produced `server/app/index.meta`, which Netlify's Next runtime
   expected during prerender assembly but could not find in the production
   build (deploy `6b2488e3`), failing the deploy. Dynamic routing removes the
   static artifact and the redirect still resolves at request time.
5. **Logo, mobile.** Inside a language-pair page, activating the logo goes to
   the dashboard. If the dashboard is already showing, it scrolls that page to
   the top. There is no mobile equivalent of the web landing page.
6. **Page header.** The page begins with an H1 in the form
   `{localized language name} Dashboard` — for example, `Spanish Dashboard` in
   an English interface. Use the learning language's display name localized
   for the current interface locale, and make the whole title a parameterized
   translation string rather than concatenating translated words. Directly
   below it, in muted text, show: `Widgets can be turned off and on from the
Settings.` The word `Settings` is a link to Settings > Dashboard. Keep the
   subtitle's link inline without changing the surrounding text's muted style;
   give the link its normal interactive and focus styling. The heading and
   subtitle stay visible in every dashboard state, including no widgets on.
7. **Language.** The dashboard is a current-pair page: its content and links
   use the active L2. Changing L1 or L2 while on the dashboard keeps the learner
   on the dashboard and replaces all content with the new pair's content. A
   stale response from the previous pair must never appear.
8. **Return visits.** Back from a destination returns to the dashboard. On
   return, refresh widgets whose actions may have changed their data (for
   example a saved word, a new book, or a finished video) without reloading the
   whole app. Do not show an empty state before that refresh has settled.

## Grid and automatic layout

### Units

The grid's unit is a square cell. Its side is approximately half the width of a
video card in the current video grid; a height unit is the same as a width unit.
A 2×1 widget therefore has the width of one video card and is half as tall as
it is wide.

The dashboard has twice as many columns as the current video grid for the same
app width. Reuse the video grid's existing breakpoints rather than introduce new
ones:

| App width   | Current video-grid columns | Dashboard grid columns |
| ----------- | -------------------------: | ---------------------: |
| `< 640`     |                          1 |                  **2** |
| `640–1023`  |                          2 |                  **4** |
| `1024–1279` |                          3 |                  **6** |
| `≥ 1280`    |                          4 |                  **8** |

Thus a phone has 2 units across, a portrait iPad has 4, and a wide window has
up to 8. The dashboard uses the existing content width and max-width, not a
full-bleed width. Cell side is `(grid width − horizontal gaps) / columns`; cell
height equals that side. Horizontal and vertical gaps use the same design-token
spacing. A widget's footprint is its column span plus the gaps between those
columns, and its row span plus the gaps between those rows, so a 2×2 widget is a
square and a 2×1 widget is half as high as it is wide.

The column count is a layout result, not a setting. Rotation, split view, window
resize or a breakpoint change recomputes the layout immediately; it does not
save a new order.

### What is placed

Only widgets that are both **enabled** and **available for the active L2** take
part. Unavailable means an existing feature is gated off for that language,
such as Word List or Level Test where the shared navigation already hides them.
A disabled or unavailable widget leaves no reservation or placeholder.

Widget sizes are fixed:

| Size | Widgets                                                                                            |
| ---- | -------------------------------------------------------------------------------------------------- |
| 2×1  | Continue Watching, Books, Web Reader, TV Shows, Channels, Notes, AI Chat, Saved Words, Study Tools |
| 2×2  | Explore Media                                                                                      |
| 1×1  | Playlists, Liked Videos, Review, Image Reader                                                      |

The hand-drawn sketch's 2×2 Continue Watching is superseded. Its content fills a
2×1 footprint with the same thumbnail-strip treatment used by TV Shows.

### Packing rules

1. **Priority first.** Place enabled, available Continue Watching, then Explore
   Media, before any other widget. If either is disabled, the other still goes
   first and the remaining widgets move up; there is no reserved gap.
2. **Dense fill.** Place each remaining widget at the topmost, then leftmost,
   free rectangle that fits its fixed footprint. Fill an existing gap before
   opening a lower row. The scan is top-to-bottom, then left-to-right; widgets
   are never rotated or resized.
3. **Stable packing order.** After the two priority widgets, place larger
   footprints before smaller ones (2×2, then 2×1, then 1×1). Break ties with the
   catalogue order in the next section. This is a deterministic dense pack; an
   exhaustive search for a globally minimum height is not required.
4. **Keep the promise visible.** No non-priority widget may start above a
   placed priority widget. Other widgets may fill free cells beside the priority
   widgets in those top rows. Adding or removing a later widget must never move
   Continue Watching or Explore Media below any other widget.
5. **No collapse on state changes.** Loading, empty, signed-out, plan-gated and
   error states keep the widget's footprint. Only turning it off, losing its L2
   availability, or a viewport reflow removes it from the layout.
6. **Empty dashboard.** If nothing is enabled or available, show a single
   empty-state card explaining that no widgets are on, with a button to
   Settings > Dashboard. Do not show a grid of blank widgets.

The layout is recalculated from the same inputs — enabled widgets, current L2,
viewport width — every time one changes. There is no persisted position per
widget. The accessible and DOM reading order is grid order: row first, then
column.

## Widget catalogue

All titles and accessible labels are localized. Tapping an item opens that
specific item; tapping the header chevron opens the section page. Side arrows
only page the carousel.

| Widget                | Size | Shows and opens                                                                                                                                                                                                                                                                                               | Empty state                                                                                                                                         |
| --------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Continue Watching** | 2×1  | A thumbnail strip of unfinished videos for the current L2, newest watched first. Layout follows TV Shows: thumbnails rather than a title-and-lines list. Each tile has a thin resume-progress bar and resumes the video at its saved position.                                                                | **Start watching** → Explore.                                                                                                                       |
| **Explore Media**     | 2×2  | Four recommendation thumbnails per page from the same feed and saved filter selection as Explore. Tapping a thumbnail opens that video. Show the current level label as an optional badge beside the title.                                                                                                   | **Open Explore** → the Explore page, where filters can be changed.                                                                                  |
| **Playlists**         | 1×1  | One playlist tile per page, in the Playlists page's order. Tap opens that playlist.                                                                                                                                                                                                                           | **Create a playlist** → Playlists (or sign in when signed out).                                                                                     |
| **Liked Videos**      | 1×1  | One liked-video thumbnail per page, in the Liked Videos page's order. Tap opens that video.                                                                                                                                                                                                                   | **Find videos to like** → Explore (or sign in when signed out).                                                                                     |
| **Review**            | 1×1  | The current pair's due-today counts for new, learning and review; the total due; and the existing Review blue/red/green semantics; the header Saved Words badge shows their sum. Tapping opens Review.                                                                                                                                         | At zero due, show the zero counts with **You're caught up**. No blank panel.                                      |
| **Image Reader**      | 1×1  | The most recently opened image fills the tile. Tap reopens it in Image Reader. The side arrows step through the current L2's recent local images, most recent first. If none are local, the first online-only image from that language's shelf fills the tile. The tile has no persistent title bar; its accessible name identifies it.                                                                       | A drop/upload placeholder only when both local images and the account shelf are empty. Web accepts drop and file selection; mobile opens the image picker.                                                      |
| **Books**             | 2×1  | Up to three book covers per page, most recently opened first, each with its reading-progress indicator. Tap resumes the book.                                                                                                                                                                                 | A full-widget drop zone with an **Upload** button, visually and behaviorally like the bookshelf's upload area. Use the existing shelf upload flow.  |
| **Web Reader**        | 2×1  | The latest visited page for this L2, with favicon and title, plus up to two recent-search chips. Page tap opens that page; a chip runs that search in Web Reader. The side arrows page through older visited pages for the same L2; the recent-search chips stay fixed.                                       | **Enter a URL or search** → Web Reader with its input ready, when both the visited-site and recent-search lists are empty.                          |
| **TV Shows**          | 2×1  | A thumbnail-only strip in TV Shows directory order. Tap opens the show. Titles are available to assistive technology and on focus, not permanently printed under the thumbnails.                                                                                                                              | **Browse TV shows** → the TV Shows directory (or the normal no-content/error action when that directory is unavailable).                            |
| **Channels**          | 2×1  | Channel tiles with name and avatar. Subscribed channels come first and carry a checkmark badge; other channels follow in directory order. Tap opens the channel.                                                                                                                                              | **Find channels** → the Channels directory.                                                                                                         |
| **Notes**             | 2×1  | Recent note previews for the current L2, showing title and a one-line excerpt. Tap opens that note.                                                                                                                                                                                                           | **Start a note** → the Notes reader in its new-note flow.                                                                                           |
| **AI Chat**           | 2×1  | Recent conversations, most recently updated first, with title and a short subtitle. Tap opens the conversation.                                                                                                                                                                                               | **Start a chat** when allowed. Signed-out learners get sign-in; learners without Pro get the existing upgrade path instead of a new-chat promise.   |
| **Saved Words**       | 2×1  | Up to six saved words per page, with their level badges where a level is known. Show the saved count in the title. Tap a word to open its dictionary entry.                                                                                                                                                   | **Save words from Explore** → Explore.                                                                                                              |
| **Study Tools**       | 2×1  | Direct shortcuts: **Dictionary**, **Word List** (Study > Word List; "Vocab List" in the sketch), **Learning Path**, **Level Test**, **Apps** (Where to study), and **Grammar** (Chinese only), each with its recognizable icon and localized label. Show the current level label as an optional badge in the title. There is no header chevron and no carousel. | None; these are actions rather than content. Omit a shortcut when its existing shared-navigation gate says that feature is unavailable for this L2. |

Rules shared by the catalogue:

- **Review** and **Study Tools** are the only widgets without side carousel
  controls. Every other widget has the controls described below whenever it has
  more content than fits its body.
- A header chevron goes to the full section: Watch History for Continue
  Watching, Explore, Playlists, Liked Videos, Review, the Books shelf, Web
  Reader, TV Shows, Channels, Notes, AI Chat, and Saved Words. Study Tools has
  no header chevron. Image Reader is a special case: its whole 1×1 tile is the
  link to the reader, so it has no separate title strip or header chevron.
- Level badges appear only on Explore Media and Study Tools. Use the current
  learner level for the active L2 when one exists; omit the badge when it does
  not. Level names and scale formatting follow the existing level UI.
- Review counts must come from the same shared due-count calculation as the
  existing Review quick-access button — including the learner's settings, Pro
  limits and day boundary — not from a new approximation. The three dots are
  never the only way to tell the values apart.
- The body of a widget is a finite page of items, not an embedded full page.
  There is no vertical scrolling inside a widget; text is single-line truncated
  or omitted where the catalogue says thumbnail-only. Full titles and progress
  values remain available through accessibility labels.
- Item order follows the source's normal order unless the catalogue states
  otherwise. Widgets do not introduce a second sorting preference. Data is
  scoped to the active L2; switching L2 replaces every widget's contents, not
  its enabled preference.

## Carousels and interactions

For every widget the catalogue marks as carousel-capable:

- Left and right page controls sit inside the widget at its vertical midpoint,
  overlaying the left and right edges of the body — not in the title row. They
  are visually distinct from the header chevron and never trigger it.
- One activation moves one page of items. Pages are composed from the items that
  fit the fixed body at the current width, not from a fixed item count. A
  trailing page may contain fewer items.
- The carousel does not loop. The previous control is disabled on the first
  page and the next control on the last. If all content fits on one page, do
  not show dead controls. A change in content clamps the current page to the
  new last page.
- Touch users can swipe or drag horizontally; a swipe within the carousel must
  not navigate away or change the app page. Pointer users can use the hover
  controls, horizontal trackpad/wheel scrolling, or both controls. Keyboard
  users can focus the controls and move between pages. Controls do not
  auto-advance.
- On hover-capable pointers, the controls appear on widget hover and stay
  visible while either control or content inside the carousel has keyboard
  focus. They are never the only route: don't hide an interactive element from
  the keyboard. On touch and other no-hover devices they remain visible at the
  sides whenever there is more than one page.
- Use the platform's reduced-motion setting: paging is immediate when motion is
  reduced. Arrow icons and start/end behavior mirror in right-to-left layouts;
  labels mean Previous and Next, not literal left and right.
- Paging is view state, not a setting, and is not written to the URL. Returning
  from an item should preserve the page when the returned content still has
  that page; otherwise clamp it. A language change starts at page one.

## Empty, loading, error and account states

- Each widget loads independently. Do not wait for the entire dashboard. Show a
  low-emphasis skeleton in the widget's fixed footprint on first load. A later
  refresh keeps the previous content until new data arrives instead of flashing
  a loader over it.
- **Empty** means the request settled and there is no content. Use the
  catalogue's action. Style it as a compact version of the destination's
  existing empty state; personal widgets offer the action that creates or adds
  the missing content. Do not show a generic "No data" message.
- **Error** is not empty. Keep the widget in place, show a short message and a
  Retry action, and keep other widgets usable. Do not tell a learner to create
  content when loading failed.
- **Signed out** does not hide the dashboard. Account-backed widgets that
  cannot show personal content use an inline sign-in action instead of
  pretending the account is empty. Existing authentication and entitlement
  rules are unchanged: no private history, words, notes or conversations can
  leak into a signed-out view, and AI Chat keeps its Pro gate.
- **Book and image uploads** starting in an empty widget use the same picker,
  validation, size limits, multipart flow and shelf update as their full pages.
  On web, the Books empty area is a real drop target as well as an Upload
  button. A rejected or failed upload is reported in the widget, not swallowed
  or mistaken for an empty shelf.
- A widget whose data becomes non-empty while the dashboard is visible updates
  without a page reload. If its data disappears (for example a video is
  deleted), it returns to its empty state in the same footprint.

## Offline dashboard previews

Extend the refresh behavior above across navigation and network loss. This
is a device-local read-only display cache, not a new sync domain, media
download feature, or source of truth. Mobile follows [SPEC-053](053-mobile-offline-mode.md);
web does not gain a new Offline Mode toggle or a cold-start offline shell.

### First slice

- Keep the last successful first page of cards and display-size images for
  Explore Media, Continue Watching, TV Shows, and Channels. Books reuses
  downloaded books and covers, and remembers cloud shelf cards and their
  thumbnail bytes without downloading any book. Live TV may show remembered
  channel information, but does not open a stream offline. Existing Review,
  Saved Words, and Notes keep their current local stores; do not mirror them
  again here. No audio/video bytes, book files, full image-reader originals,
  transcripts, or conversation bodies are saved by this cache.
- On a previously visited language pair, show saved cards immediately and
  refresh in the background when connected. Successful empty results replace
  old cards; errors and cancelled requests do not. A widget with saved cards
  keeps them on failure and shows a localized saved-preview cue. A widget
  without a saved result shows an offline message rather than an empty-shelf
  prompt. Reconnection refreshes in place and removes the cue after success.
- Preview cards for remote-only items are labelled as requiring a connection
  while offline; local items remain usable. A missing thumbnail gets artwork
  fallback without hiding its card. Persist image bytes, not expiring signed
  URLs. On web, cache only preview responses already readable by the browser;
  unsupported or blocked images fall back to artwork without a new proxy.
- Scope data by account, full interface/study language pair, widget, and
  request inputs that change the feed (for example Explore filters). Never
  show another account's snapshot. Keep snapshots on the device only and purge
  the account's snapshots and private image files on sign-out or account
  switch; in-flight writes from a prior session must not recreate them.
- Use an evictable disk cache, not secure storage or an in-memory collection
  of all thumbnails. Initial budget: 32 MiB of image bytes across
  up to eight recently visited language pairs, oldest unused entries first;
  per-widget metadata is limited to the initial page. Cache failures must
  not block a successful live response. Keep only the active on-screen
  images decoded; files may be evicted without evicting otherwise useful cards.

### Notes, library, AI Chat and Image Reader follow-up

- Mobile Notes renders recent locally available titles and excerpts using the
  existing Notes list and note stores (including pending local notes created
  by that account). For older unowned Notes lists, one successful online fetch
  verifies which IDs belong to the current account; no note bodies are copied.
  An offline tap routes to the existing local-capable Notes reader. On web,
  an already-open tab keeps its last successfully loaded Notes previews in
  memory; note titles and bodies are not persisted by Dashboard on web, and
  the server-backed reader and new-note action still need a connection.
  Do not create a second Notes store.
- Playlists and Liked Videos use their existing library feeds. Save only
  first-page display metadata and small thumbnail bytes using the same
  account and language-pair budget as the other Dashboard previews.
  Offline does not permit playlist mutations or streaming liked videos.
- AI Chat uses the existing account- and language-bound conversation mirror
  (SPEC-115), not a second transcript cache. Keep sign-in and Pro gates.
  Offline, show mirrored rows and allow reading only where the existing
  reader can do so; creating or sending a chat requires a connection.
- Image Reader still prefers a downloaded gallery image. Cache only a
  size-bounded preview of its current online-only tile; if artwork is absent
  or evicted, show the online-only fallback. The preview is not a download
  or import and does not make the cloud image available offline. Opening
  an online-only image waits for a connection.

### Acceptance

1. Open a language online with recommendations and cloud-only books; return to
   Dashboard after losing connectivity. The same cards and previously saved
   thumbnails appear; existing local content still opens and remote actions
   explain that a connection is needed.
2. Verify both automatic network loss and mobile's manual Offline Mode, and
   repeat after a mobile app relaunch. On web, test an already-loaded app tab
   going offline and coming back; a cold offline page load is out of scope.
3. Verify first-visit offline state, failed refresh, successful empty refresh,
   reconnection, image eviction, language/filter switching, and sign-out or
   account switching while a refresh is running. No remote media is downloaded
   by opening Dashboard offline.

### Verification

On an iPad 10, first load the dashboard online, then enable the app's Offline
Mode. The iPad retained video cards, book covers, and last-channel metadata
without a live player. Saved previews returned after relaunch with the override
still on; turning it off removed the saved-preview cues and returned the
player. This used a Metro-connected development build, not an airplane-mode
cold launch. Brave was smoke-tested online; open-tab outage/reconnect, empty
replies, storage limits, and owner-switch invalidation are covered by automated
regressions. The original preview pass did not change the Notes widget; the follow-up
above covers it separately.

The follow-up was verified on an iPad 10 after visiting the dashboard online
and relaunching with the app's Offline Mode still on. Notes, Playlists,
Liked Videos, and AI Chat retained previews; the Image Reader tile displayed
actual cached picture bytes. No full cloud image was opened. The prior
Offline Mode preference was preserved. Brave startup was smoke-tested
online; web offline retention and request gating are tested automatically.

## Settings and persistence

Add a **Dashboard** category to Settings on web and mobile, using the existing
searchable list-to-detail settings pattern. It lists the 15 widgets with their
localized names and a switch each. The switch is the only ordering/resizing
control. Turning a widget off immediately removes it and repacks the grid;
turning it back on immediately places it again. Its content is never deleted.

- **Default:** all available widgets are on for a learner who has never changed
  this preference.
- **Scope:** visibility is a global display preference, not per-L2. One map
  applies to every language pair on both platforms. A widget hidden by an L2's
  feature gate keeps its saved preference; it simply does not lay out until it
  is available again. Do not show an unavailable widget's switch as an
  actionable on/off control for that L2.
- **Persistence:** add an additive `dashboard` section to `SettingsV2` with a
  widget-id-to-boolean map (for example `dashboard.widgets.<id> = false`).
  Missing ids mean the default, so an older settings blob loads with every
  current widget on. Unknown ids are ignored and preserved. Use the existing
  settings normalization, local persistence and cloud sync; do not introduce a
  separate dashboard store. A stale read or write must not erase a switch made
  on another platform.
- **Settings search:** Dashboard and each widget name are searchable through the
  existing settings search data, using the same translation keys and locale
  behavior as the rest of Settings.
- A widget that is switched off does not fetch its content. This is both a
  performance and an expectation rule: off means not shown and not updating in
  the background.

## Platform parity and accessibility

- Web and mobile have the same widget set, sizes, grid rules, order, empty
  actions, settings and carousel behavior. Platform differences are limited to
  native affordances: hover-styled controls versus visible touch controls,
  drag-and-drop upload on web versus a file picker on mobile, and the web-only
  logo-to-`/index` behavior above. Neither platform silently drops a widget.
- Each widget is a labelled section with a heading; Image Reader's heading is
  visually hidden because its tile has no title strip. The heading link has a
  descriptive accessible name, and icon-only controls have localized labels and
  a visible focus ring. Carousels expose their current page and total pages and
  announce a page change without moving focus away from the control in use.
- All icon-only buttons have at least a 44×44 CSS-pixel/point hit target. Never
  make hover the only way to discover or operate a control. Focus order follows
  grid reading order; after a repack on a settings change, return focus to the
  changed switch.
- Do not encode meaning in color alone: Review's dots and counts have text
  labels, subscribed channels have a written badge or accessible label, and
  progress indicators expose their numeric value.
- All new UI copy and accessibility labels use translation keys and all 18
  interface locales; reuse an existing key when it says the same thing. Counts
  and dates use the interface locale and the existing formatters. Layouts must
  work in right-to-left interface languages.
- Decorative images have empty alt text; covers, thumbnails and channel
  avatars use the item's title (and show a token-based fallback when an image
  is missing). Remote image text is always treated as text, never markup.

## Acceptance criteria

1. Media > Dashboard appears first in the Media menu on web and mobile, opens
   the current pair's dashboard, and is the only navigation change. Direct
   navigation to `/{l1}/{l2}/dashboard` works. The legacy top-level `/dashboard`
   redirect still works. Choosing a language pair or opening `/{l1}/{l2}` lands
   on the dashboard instead of Explore.
2. From another language-pair page, the logo opens the dashboard on both
   platforms. On web, activating the logo while already on the dashboard goes
   to `/index`; on mobile it scrolls to the top. Both behaviors use the current
   language pair and do not depend on a double-click timer.
3. At app widths below 640, 640–1023, 1024–1279 and at least 1280, the grid has
   2, 4, 6 and 8 square columns respectively. A phone therefore has 2 units
   across and a portrait iPad has 4. Rotating, resizing or changing split view
   reflows without overlap or preserving stale column spans.
4. The catalogue has the stated sizes. Continue Watching is 2×1 and uses the
   TV Shows-style thumbnail strip, including a visible resume-progress cue.
   Explore Media is 2×2 and shows four recommendation thumbnails per page.
5. With both priority widgets on, Continue Watching starts in the first row and
   Explore Media is in the top band; no non-priority widget starts above either.
   Turning one or both off leaves no reserved hole. With all widgets on, the
   packer fills a gap before opening a lower row, never overlaps widgets and
   never rotates or resizes one. The result is deterministic for the same
   enabled set, L2 and width.
6. Every widget except Review and Study Tools has the side page controls when
   content overflows. The controls page without looping, disable at the starts
   and ends, are absent when everything fits, and do not activate the header
   chevron or an item. Touch, pointer and keyboard operation agree. Review has
   its header link and no page controls; Study Tools has its shortcuts and
   neither a header link nor page controls.
7. An empty widget keeps its footprint and shows its catalogue action. Books
   shows a drop zone and Upload button using the existing bookshelf upload
   flow. Image Reader and the other personal widgets offer their matching
   create/import/start action; account and plan gates show sign-in or upgrade,
   not false emptiness. A load failure shows Retry and is not styled or worded
   as emptiness.
8. Each widget can load, refresh and fail without blocking the others. No
   skeleton or empty flash appears before the first result settles; returning
   from an item refreshes affected data. Changing L2 replaces all content and
   ignores late results from the previous pair.
9. Settings has a searchable Dashboard category on both platforms with one
   switch per widget. Every available widget is on by default. A switch change
   applies immediately, syncs through the existing SettingsV2 path, and
   survives reload on web and mobile. Older blobs without a dashboard section
   load all widgets on. Turning a widget off does not delete content or stop the
   menu/section page from working, and an unavailable widget stays out of the
   layout without losing its preference.
10. With no widgets on, the dashboard shows its one empty-state card and a
    Settings action. Turning widgets on and off repacks correctly; focus returns
    to the switch after the repack.
11. Review's numbers use the same calculation as the header Saved Words badge and
    show new, learning, review and total due with non-color labels. Explore
    Media uses the same feed and saved filters as Explore. Channels place
    subscribed channels first with a checkmark badge. Saved Words shows the
    saved count and level badges. Study Tools maps to Dictionary, Word List,
    Learning Path, Level Test, Apps (Where to study), and Grammar (Chinese only), and applies the shared gating.
12. All widget bodies, item links, title links, empty actions, sign-in/gated
    states, settings labels and accessible labels are localized in all 18
    interface locales. RTL mirrors the layout and controls. Keyboard focus is
    visible and ordered by the packed grid; touch targets meet 44 units; color
    alone never conveys a value.
13. Web and mobile pass the same content, interaction, empty, settings and
    layout checks apart from the deliberate platform affordances listed above.
14. The dashboard shows the localized `{localized language name} Dashboard` H1
    and the muted subtitle `Widgets can be turned off and on from the Settings.`
    with `Settings` linked to Settings > Dashboard. Both stay visible for a
    fresh account, after all widgets are hidden and after a language switch;
    the heading's language name follows the new pair.

## Verification

The implementation's tests must include:

- A pure layout table over widths on both sides of each breakpoint, all sizes,
  both priority widgets on/off, all-off, an unavailable widget and odd mixes
  such as one 2×1 with several 1×1 widgets. Assert footprints, order, priority
  placement, no overlap, gap filling and reflow.
- A round-trip of the settings map through normalization/sync, including an old
  blob with no dashboard key and a false value that must survive sync. Assert
  that disabled widgets do not make data requests.
- Widget-level component tests for loading → content, empty, error → retry,
  signed-out and gated states; and for no-page-change-on-swipe, clamped pages,
  page controls at ends, keyboard labels and RTL mirroring.
- The Books drop/upload acceptance path through the existing shelf flow and an
  upload refusal/failure. Cover Image Reader's picker path too.
- The navigation paths in acceptance criterion 1–2, `/index` resolution, a
  language switch while the dashboard is open, the language-root and
  post-selection landing, the page heading and its Settings link, and
  back/refresh behavior.
- Browser verification in Brave on a phone-width and wide viewport, and mobile
  verification on phone and iPad, checking light and dark themes without rapid
  switching. Include a right-to-left interface locale.

Run the normal documentation checks on this spec. This document changes no
runtime code and needs no build.

## Deferred

No blocking questions are left by this spec. The following are deliberately
deferred to a later spec: manual ordering/resizing, per-language dashboard
visibility, multiple dashboards or shareable layouts, new data sources for
widgets, cross-device sync of Web Reader history and recent searches, and
changes to the other language-switch redirect rules.

## Second follow-up amendment — 2026-12-17

This round of design feedback supersedes the earlier layout wording where the
two differ. The web-only delivery scope is unchanged.

- **Web Reader empty state** — when there are no visited sites and no recent
  searches, the widget shows the URL/search field plus four small suggested
  keywords translated into the interface language (L1): News, Weather, Food,
  Travel. Each chip searches that word (`?q=`). The chips complement, rather
  than replace, the normal URL/search input.
- **Saved Words / Explore Media** — the count and level badges sit immediately
  after the title instead of at the far right. Explore Media tiles show the
  video title as small text below each 16:9 thumbnail.
- **Duration badges** — every video thumbnail that has a duration (Continue
  Watching, Explore Media, Playlist covers and Liked Videos) carries a small
  duration chip over the thumbnail. Liked-video rows now request the existing
  video duration field from `/likes`; no new endpoint or table is introduced.
  TV Show posters are not video thumbnails and do not get a duration chip.
- **Playlists / Liked Videos** — the 1×1 tiles show the title as small text
  below the 16:9 thumbnail, with no gradient overlay. Playlist thumbnails show
  a compact play-icon + number badge for the playlist's video count (both the
  1×1 tile and the 2×1 thumbnail row).
- **AI Chat** — each conversation row shows the conversation's AI avatar
  (using the existing `ChatAvatar` sheet crop and fallback).
- **Notes** — each note row has a document (`FileText`) icon before the title
  and spans the widget width (the old 48px carousel gutters are gone; the
  rounded hover card is full-width).
- **Channels** — the subscription check is outside the avatar's
  clipped circle so the whole checkmark is visible. Center each avatar and its
  two-line name area vertically as a unit so all four avatar tops line up even
  when some names wrap.
- **Live TV** — logo buttons have no rectangular white background or outline
  filter. Each logo image uses the `.logo` rule from
  `live-tv-widget.module.css`: one white
  `drop-shadow(0.5px 0.5px 0 ... / 1)` toward the bottom-right
  (`primary-foreground`, white in both themes). Keeping it in that CSS class
  makes it directly tweakable in DevTools. The buttons keep inset padding and
  the row shows five logos per page. (A
  16-layer `drop-shadow` outline was trialled first but exhausted Brave's GPU
  process on macOS — crash reports showed `IOGPUDeviceShmem` allocation
  failure — so the effect was reduced to the single lightweight shadow.) The header
  gains a Full screen button between the mute control and the chevron; it
  links to the live-tv page for the channel currently shown (`?tvgID=<id>`).
  The header controls are compact and vertically aligned with the title.
- **Header chevrons** — every widget's header is a 32px strip: the title and
  the 28px hover circle share the same centre line (16px), and that circle is
  concentric with the card's 16px corner radius. The chevron glyph is 12px.
- **Review tap target** — with loaded signed-in counts, the whole body area is
  an overlay link to Review (header title and chevron remain independent links).
- **Image Reader tap** — tapping a dashboard image tile opens the reader at
  that exact image via `?image=<id>` instead of landing on the shelf. This
  explicit parameter is the sole exception to the reader's default shelf
  landing. In both apps, a cloud fallback uses `?image=cloud:<sha256>`; the
  reader resolves it in the current account and language and uses its normal
  open-on-tap flow. The dashboard displays the existing signed shelf preview
  without adding a local copy. If the picture is unavailable, show an
  online-only card rather than an upload placeholder.
- **Level badge casing** — CEFR short labels are uppercase (`B1`, `C2`) and come
  from the shared `getLevelLabelWithFallback` helper; Chinese still uses the
  HSK 2025 labels (`HSK 3`), JLPT/TOPIK keep their existing short labels.
- **Live TV local memory** — the last watched channel id is stored only in
  `localStorage` (`lp:live-tv:last-channel:v1:<l2>`) from both the widget and
  the full Live TV page. It is not part of `lp_settings` and is never synced.
  The previous per-mount mute requirement is unchanged: mute always starts on.

## Mobile delivery — 2026-12-17

The mobile parity follow-up landed after the web delivery. It implements the
same dashboard contract in the existing React Native app and reuses the shared
pure logic (`packages/shared/src/dashboard.ts`, `dashboard-settings.ts`); no
widget data source, endpoint or table was added.

### Entry points and navigation

- The Dashboard route is `/(tabs)/(media)/dashboard`; Dashboard is the first
  Media item in the shared registry on mobile and therefore appears in the
  drawer and the Media tab bar. `LanguageSwitcher` keeps a universal page
  (Dashboard, Explore, Saved Words, Review, Live TV, …) for the new pair and
  sends a content-bound page (a video, a dictionary entry, an article, a
  conversation, …) back to the dashboard; the decision is the pure
  `apps/mobile/lib/dashboard-navigation.ts`.
- Authenticated landings route to the dashboard on mobile as well: `/` (index),
  `/login` (restored or stored pair), `/verify-email`, `/select-language`, and
  `/level-setup` (including the level-test return target). A fresh account
  still goes through language selection first.
- Logo activation follows entry point 5 above: from another page it opens the
  dashboard; already on the dashboard it scrolls to the top through the
  in-process dashboard scroll event (mobile has no `/index` landing alias).
- The page subtitle's Settings link opens the app-wide settings modal on the
  Dashboard category (`/(tabs)/(me)/settings/dashboard` deep-link route).

### Mobile adaptations

- **Carousel windowing.** The mobile carousel is a native horizontal paging
  `ScrollView`. It mounts the current page and its immediate neighbours only
  (web renders the active page alone) while keeping placeholder pages so the
  paging width and swipe gestures are unchanged. This avoids preloading the
  hundreds of off-screen channel logos/avatars in the Live TV and Channels
  lineups and keeps the native view/accessibility tree small. Page memory,
  clamping, control disabling and RTL icon mirroring match web.
- **Device-local Live TV memory.** The last channel id is stored under the
  device-local AsyncStorage key `lp:live-tv:last-channel:v1:<l2>`, read by both
  the widget and the full Live TV page; it is not in `lp_settings` and never
  syncs. Mute still starts on for every widget mount. The full page accepts the
  widget's `?tvgID=<id>` link and otherwise resumes that remembered channel
  after its existing first-alive default.
- **Image Reader handoff.** The native picker returns asset URIs; the widget
  stages them in an in-memory handoff queue
  (`apps/mobile/lib/image-reader-handoff.ts`) and opens the existing Image
  Reader, which validates, persists, OCRs and shelves them through its normal
  `entryFromAsset`/append pipeline. Tapping a dashboard image opens
  `?image=<id>`, and the reader selects that image once its gallery has
  restored. No server or storage change.
- **Books and uploads.** The Books widget uses the existing `useEpub` +
  `useShelf` flow; its Upload state calls the same document picker/import path
  as the shelf. Cover URLs from `/files/:id/url` are short-lived signed URLs, so
  mobile appends a cache-buster to fetch a fresh signature and retries once on
  a failed cover before showing the fallback. The Image Reader empty state uses
  the native photo picker.
- **Web Reader.** The mobile widget reads the existing device-local visited
  sites and recent searches (`apps/mobile/lib/reader-history.ts`) and renders
  the same site tile, recent-search chips and (with neither) the URL/search
  field plus the four L1 suggestion chips. Empty-state chips keep a compact
  visual height with an extended touch target; the field submits on the
  keyboard's search key as on web.
- **Notes and AI Chat.** Notes previews fetch list rows then note bodies (a
  failed detail keeps the title without an excerpt), newest first, six at most;
  "Start a note" uses the reader's own create call and opens the created note
  through `?noteId=<id>`. AI Chat loads conversations only when signed in, the
  plan check settled and Pro, using the existing list endpoint; the signed-out
  and upgrade gates are the same as web.
- **Saved Words.** Words are sorted newest first like web's `getSavedWords`;
  each mounted page resolves level badges from the dictionary cache with one batched
  lookup for the rest. A saved id that `decomposeWordId` cannot resolve opens
  the mobile dictionary search for the head word (web's `?q=` fallback) rather
  than a dead entry page; resolved ids open the entry route with the saved list
  as the sidebar source.
- **Dashboard settings.** The mobile Dashboard category is first under
  Appearance in the settings list and renders all 15 switches through the
  existing `ToggleRow`. A switch writes `dashboard.widgets[id]` and its
  per-widget timestamp through `updateDashboardWidget`; hydrate and the pull
  bridge merge widget-by-widget with `mergeDashboardSettings`, and a newer
  local switch is resynced by enqueuing the merged settings blob.
- **Review counts.** The header Saved Words badge and the Review widget share one
  `useReviewCounts` hook (deck state, daily new limit, due total), so their
  numbers cannot drift.

### Verification (2026-12-17)

- `apps/mobile/lib/dashboard-format.test.ts` and
  `apps/mobile/lib/dashboard-navigation.test.ts` cover the pure mobile helpers;
  shared nav/dashboard/settings tests and the mobile typecheck pass.
- iPad 10 (iPadOS 27.2, dark theme, English UI / Chinese L2) against the Metro
  dev build: dashboard landing after relaunch; all 15 widgets, layout and
  thumbnails; logo scroll-to-top; carousel arrows and native swipe paging;
  Settings subtitle link and Dashboard toggles (off/on repack, persisted across
  relaunch); Live TV muted start, header mute toggle, logo channel switch,
  full-page `tvgID` open and muted reset on remount; Continue Watching → Watch;
  Notes → reader at `?noteId=`; Saved Words → dictionary entry; TV Shows →
  detail page; back/refresh returns.
- Brave against `http://localhost:3000/en/zh/dashboard`: same widget set, grid
  semantics, contents and counts (Continue Watching, Explore Media, Web Reader,
  TV Shows, Channels, Notes, AI Chat, Saved Words order, Study Tools,
  Playlists, Liked Videos, Review, Live TV controls); Explore Media duration
  badges and Saved Words newest-first order were aligned during this compare.
- Not exercised in this round: phone-width and RTL mobile layouts, mobile light
  theme, end-to-end native image-picker handoff, "Start a note" creation, the
  individual Playlists/Liked Videos/Review tile taps, and a UI language-switch
  walkthrough on the device (the route decision is unit-tested). They remain
  acceptance work for the cross-platform accessibility matrix.

### Web Reader widget spacing (2026-12-24)

Align the web widget's search input, latest visited article and recent-search
chips to one horizontal content inset (reserve the carousel's control gutter
when paged). Use consistent compact gaps and nonoverlapping rows within the
fixed dashboard cell. Preserve swipe/chevron navigation and the compact
suggested-search chips.

### Compact Books cover presentation

Keep the rounded 2:3 cover image edge-to-edge, with its progress bar and PDF
badge on the cover itself. The smaller title-only two-line caption sits below
the cover. The cover box must not stretch vertically to fill widget-row height
or introduce letterboxed padding; size the column to fit available row height.

Book cover corners use the smaller medium radius. Loading skeletons match the
measured row/column layout, 2:3 cover proportions, radius, and reserved two-line
caption height instead of stretching into generic strip placeholders.
