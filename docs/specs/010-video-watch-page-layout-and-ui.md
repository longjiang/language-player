# Video Watch Page Layout and UI

## Metadata

- **Spec ID**: SPEC-010
- **Feature**: Subtitles-mode watch page layout — transcript/queue panels, control bar, `playback.transcriptMode`
- **Status**: Web uses the reduced bar with video actions. See the dated revisions for current behavior.
- **Created**: 2026-07-24
- **Last Updated**: 2026-12-29
- **ROADMAP Phase**: Phase 3 — Explore + Video Player
- **See also:**
  - `apps/web/src/app/[l1]/[l2]/watch/[videoId]/page.tsx` — current watch page
  - `apps/web/src/app/[l1]/[l2]/settings/page.tsx` — `playback.transcriptMode` setting
  - `apps/web/src/components/video/video-control-bar.tsx` — LP control bar
  - `apps/web/src/components/video/subtitle-display.tsx` — subtitle rendering
  - `apps/web/src/components/video/video-queue-panel.tsx` — transcript + queue tabs (formerly `transcript-queue-panel.tsx`)
  - `apps/web/src/components/video/youtube-player.tsx` — YouTube IFrame player (native controls already visible)

---

## Context

The watch page currently has two layouts (narrow / wide) but only one _viewing mode_: the transcript is displayed in a tabbed panel alongside the video, with a custom LP control bar below the player. This control bar duplicates functionality that YouTube's native player already provides (play/pause, seek, progress, volume, speed, fullscreen) and adds only a few LP-specific controls (prev/next subtitle line, prev/next queue video, rewind).

A `playback.transcriptMode` setting already exists in the settings page (`'transcript'` | `'subtitles'`) but is not yet consumed by the watch page. This ADR defines how the watch page behaves in both modes and removes the custom control bar entirely.

### Design Goals

1. **Focused viewing** — In subtitles mode, only the video and the current subtitle line are visible. All other UI is hidden.
2. **Quick line navigation** — Users can jump to the previous or next subtitle line without leaving immersive mode.
3. **Easy exit** — One tap/click returns to the full transcript mode with all study tools.
4. **Reduce custom control bar** — YouTube's native controls (play, seek, volume, speed, fullscreen) handle standard playback. LP's control bar is reduced to only LP-specific controls (prev/next line, prev/next video, sidebar toggle) with no feature overlap.
5. **Seamless toggle** — Switching between modes is instant, preserving video position and state.
6. **Play immediately while loading** — The player is rendered optimistically with
   `effectiveYoutubeId = video?.youtube_id ?? videoId` and `autoplay`, so the video
   starts right away (e.g. a URL-imported video) while metadata, channel info, and
   subtitles load in the background. Loading/error status surfaces below the
   player, never replacing it, so playback continues uninterrupted through the
   load and across mode/layout changes.
   On mobile, show loading inside the transcript tab and defer Ask AI until
   loading finishes (see SPEC-050, Step 2).

---

## Options Considered

### Option A: Overlays + Modals + Drawers

Subtitles mode renders a single-line subtitle band between the player and a thin control bar (no progress bar). Video meta and channel card go into a modal triggered by an `ⓘ` button. Queue goes into a drawer triggered by a `☰` button.

- **Pros**: Control bar remains accessible; queue and info accessible without leaving mode.
- **Cons**: Multiple interaction surfaces (modal, drawer, control bar); band position unstable on narrow screens due to variable line lengths; control bar adds visual clutter.

### Option B: Extended Tabbed Panel

Add "info" and "subtitles" tabs to the existing `TranscriptQueuePanel`. Narrow screens get a dedicated "subtitles" tab showing the current line; info becomes a tab instead of inline below the player.

- **Pros**: Simpler code — just more tabs in an existing component.
- **Cons**: Tabs compete for attention; subtitles tab on narrow requires scrolling past other tabs; doesn't feel immersive — the tab bar and surrounding chrome remain visible.

### Option C (Chosen): Split-Personality Watch Page

The watch page renders one of two completely different layouts based on `playback.transcriptMode`. There is no hybrid — the page is either in **transcript mode** or **subtitles mode**.

| | Transcript Mode | Subtitles Mode |
|---|---|---|
| **Concept** | Study mode — all tools visible | Immersive mode — video + current line only |
| **Controls** | Reduced bar (no overlap with YT iframe) | Reduced bar in overlay band |
| **Prev / next line** | `←` `→` in control bar | `←` `→` in overlay band |
| **Prev / next video** | `⏮` `⏭` in control bar | `⏮` `⏭` in overlay band |
| **Rewind to line start** | `R` key or tap empty space around line | `R` key or tap empty space around line |
| **Subtitle display** | `SubtitleDisplay` multiline in tab panel | Overlay band, current line only |
| **Karaoke** | Spoken words brighten within the active line | Spoken words brighten within the band; unspoken words remain clearly readable |
| **Video meta** | Below player | ❌ Hidden |
| **Channel card** | Below meta | ❌ Hidden |
| **Transcript** | Tab in right sidebar (w:h > 1) / collapsible panel (w:h ≤ 1) | ❌ (switch mode to see) |
| **Queue** | Tab in right sidebar (w:h > 1) / collapsible panel (w:h ≤ 1) | ❌ (switch mode to see) |
| **Side panel** | Open by default; `◧` toggles collapse | N/A — `◧` switches to transcript mode |

- **Pros**: Each mode is purpose-built; no compromised UX in either mode; clean separation of concerns; immersive mode feels like Netflix.
- **Cons**: Two distinct render paths in `page.tsx`; need a new `SubtitlesModeBand` component.

---

## Decision

**Option C — Split-personality watch page. The LP `VideoControlBar` is reduced to only LP-specific controls.**

The watch page reads `playback.transcriptMode` from `useSettingsContext()` and renders one of two layouts. The custom LP control bar is reduced to avoid feature overlap with YouTube's native controls (play, pause, seek, volume, speed, fullscreen). The only LP-specific controls are five buttons, present in both modes:

- **`←` `→`** — prev/next subtitle line. `←` always seeks to the line before the **currently active** line (identified by the last start time ≤ the playhead) — it never replays the current line from the start. `→` always seeks to the next line. When already on the first line there is no previous line, so `←` falls back to a small rewind instead. The same behavior applies to the keyboard shortcuts (`←`/`→`), the subs-search playback modal, and local-media playback.
- **`⏮` `⏭`** — prev/next video in queue
- **`◧`** — toggles between transcript mode (full sidebar) and subtitles mode (immersive overlay band).

**Rewind** (to start of current line): no visual button. Tap any empty space around the subtitle text, or press `R`.

The mode can be toggled via:
- Settings page (persistent preference)
- ◧ button in either mode

### Layout: Wide Screen (aspect ratio w:h > 1)

> **Video contain-fit (SPEC-010 addition):** The player is no longer locked
> to a 16:9 box in widescreen. Because YouTube letterboxes content inside the
> embed iframe, a 4:3 clip forced into a 16:9 container renders small with
> black bars. The backend now supplies a native `aspect_ratio` field on the
> video object (from YouTube's `player.embedWidth`/`embedHeight`). When it's
> present, the player additionally receives the **visible height of the left
> column**, and sizes itself to the largest rectangle of that aspect ratio
> that fits inside `column width × visible height` — its width equal to the
> column width OR its height equal to the visible part of the column,
> whichever yields the bigger fit. So a 4:3 video renders larger (e.g. 4:3,
> not letterboxed 16:9); a genuine 16:9 video is unchanged. When no
> `aspect_ratio` is available, the player falls back to a 16:9 box. The
> contain-fit runs in both transcript mode and subtitles mode, and only on
> widescreen (narrow keeps 16:9).
>
> Rewind detail: the player is centered horizontally in the column; the
> subtitle band still overlays it as before.

#### Transcript Mode (reduced control bar, side panel open)

```
┌─────────────────────────────────────┬──────────────┐
│                                     │ 📄  📋       │
│          YOUTUBE PLAYER             │              │
│     (native controls on hover)      │ transcript   │
│                                     │ (panel open) │
│                                     │              │
│  Video Title          [⏮←→⏭◧]      │              │
│  👁 1.2M  👍 45K  💬 3.2K  📅 Jan │              │
│  [A2] [zh-CN]                       │              │
│  ┌ Channel Card ───────────┐        │              │
│  └─────────────────────────┘        │              │
└─────────────────────────────────────┴──────────────┘
```

- **Mini control bar**: `[⏮ ← → ⏭ ◧]` — huddled group, right-aligned in the title flex row. No progress bar, play/pause, time display, or speed toggle.
- **Side panel**: open by default. `◧` toggles collapse/expand. Tab header: just `📄` `📋`.
- **Rewind**: tap empty space around any subtitle line, or press `R`.
- Video info below player, unchanged.

#### Subtitles Mode

```
┌──────────────────────────────────────────────────────────┐
│                     HEADER (3.5rem)                      │
├──────────────────────────────────────────────────────────┤
│                                                          │
│                                                          │
│                   YOUTUBE PLAYER                         │
│            fills h-[calc(100vh-3.5rem)]                  │
│        native YouTube controls appear on hover           │
│                                                          │
│                                                          │
│   ┌────────────────────────────────────────────────┐     │
│   │     今天天气很好，我们出去走走吧...            │     │  ← subtitle row
│   │     The weather is nice, let's go out          │     │
│   │────────────────────────────────────────────────│     │
│   │  [⏮← →⏭ ♥ 🔖 ◧]                              │     │  ← huddled control row
│   └────────────────────────────────────────────────┘     │
│                                                          │
└──────────────────────────────────────────────────────────┘
```

- Player container: `h-[calc(100vh-3.5rem)]` — full viewport minus header.
- **Overlay band**: positioned above YouTube's native controls, centered horizontally, and sized to its controls/text content. Two rows:
  - **Subtitle row**: L2 `TokenizedText` + L1 translation, centered. The text block (tokenized text + the ⋮ action-menu trigger) is at least as wide as the control row and may grow wider when the line is long.
  - **Control row**: `[⏮ ← → ⏭ ♥ 🔖 ◧]` as a huddled button group, left-aligned. Thin and compact.
  - **Karaoke mode**: passes the active line's weighted progress to `TokenizedText`; both spoken and unspoken words use light, readable band colors. The multiline L2 block uses its own language direction and leading-edge alignment; its L1 translation uses its own independent direction and alignment. Wrapped RTL ruby text must preserve logical word order across all widths, so karaoke brightens the starting words at the right edge of each line, not a visually reordered middle. Mobile uses the same language-derived leading edge while the single-line band remains centered.
  - **Positioning**: tap/click and hold an empty area of the band, then drag vertically to place it anywhere within the video frame.
  - No TTS button.
- `bg-black/70 backdrop-blur-sm rounded-t-xl`, `min-h-[6rem]`
- No `VideoControlBar`, `VideoMeta`, `YouTubeChannelCard`, or `TranscriptQueuePanel`.

### Layout: Narrow Screen (aspect ratio w:h ≤ 1)

#### Transcript Mode (controls sticky below video)

```
┌──────────────────────────────────────┐
│          YOUTUBE PLAYER              │  ← sticky top-[3.5rem]
│     (native controls on tap)         │
├──────────────────────────────────────┤
│         [⏮← →⏭◧]                    │  ← sticky, right-aligned
├──────────────────────────────────────┤  (sticky zone ends)
│  👁 1.2M  👍 45K  [A2]             │
│  ┌ Channel Card ──────────┐          │
│  └────────────────────────┘          │
├──────────────────────────────────────┤
│  📄  📋                              │  ← tab bar
│                                      │
│  transcript or queue content         │  ← scrollable
│  fills remaining screen space        │
│                                      │
└──────────────────────────────────────┘
```

- **Player + controls sticky zone**: Both the YouTube player and the `[⏮ ← → ⏭ ◧]` control bar are grouped in a single sticky container at `top-[3.5rem]`. When the user scrolls down through the transcript, the video and controls stay visible at the top.
- **Mini control bar**: `[⏮ ← → ⏭ ◧]` — huddled group, right-aligned below the player. `◧` toggles to subtitles mode (immersive overlay).
- **Side panel**: below the sticky zone, fills remaining space. Tab icons (`📄` `📋`) switch between transcript and queue.
- **Rewind**: tap empty space around any subtitle line, or press `R`.

#### Subtitles Mode

```
┌──────────────────────────────────────┐
│          YOUTUBE PLAYER              │
│          (aspect-video, 16:9)        │
├──────────────────────────────────────┤
│  ┌──────────────────────────────┐    │
│  │  [⏮← →⏭ ♥ 🔖 ◧]              │    │  ← huddled control row, centered
│  │──────────────────────────────│    │
│  │   "今天天气..."              │    │  ← subtitle row
│  │   The weather is nice        │    │     min-h-[5rem], centered
│  └──────────────────────────────┘    │
│                                      │
│  (remaining space — empty)           │
│                                      │
└──────────────────────────────────────┘
```

- **Not overlaid** when w:h ≤ 1 — fixed-height block below the player. Two rows
  (this is the **single-line mode**; the control row sits ABOVE the subtitle,
  centered, unlike the on-video overlay band below, which keeps it BELOW):
  - **Control row**: `[⏮ ← → ⏭ ♥ 🔖 ◧]` as a huddled button group, centered horizontally.
  - **Subtitle row**: L2 text + L1 translation, centered. The text block is at least as wide as the control row and may grow wider.
  - No TTS button.
- No video info. Player uses YouTube's native mobile controls.

---

### Subtitle Overlay Band Component (`SubtitlesModeBand`)

> **Note (merged):** The band was merged into `SubtitleDisplay`
> (`apps/web/src/components/video/subtitle-display.tsx`) as `band` mode —
> render `<SubtitleDisplay band ...>` with `initialLines` (SyncedLine[], API-
> embedded L1), `overlay`, video-nav, and like/save props. The watch page
> passes `initialLines={displaySubtitleLines}`. Singleline mode also gained
> click-to-seek (`onSeekToLine`). `subtitles-mode-band.tsx` was deleted.

> **Note (sidebar merged):** The watch page's transcript/queue/info sidebar
> (`TranscriptQueuePanel`) and the subs-search results list were unified into
> one shared `VideoSidebarPanel` (`apps/web/src/components/video/
> video-sidebar-panel.tsx`) with configurable `subs | queue | info` tabs, plus
> a shared `VideoQueuePanel` (`video-queue-panel.tsx`) for the queue content
> (watch page: queue videos; subs search: the search results with filter +
> sort). `transcript-queue-panel.tsx` was deleted. Subs search is always
> stacked (player → controls → sidebar) — never two-column, since it renders
> inside the dictionary panel even on large screens.
>
> **Note (video "Ask AI" tab):** The watch-page sidebar also exposes an
> **Ask AI** (`ai`) tab (mobile `TranscriptQueuePanel` parity) that opens the
> shared `AiExplanation` chat (SPEC-035) preloaded with the full subtitle
> transcript — each line prefixed by its `[MM:SS]` timestamp — as context, the
> Summarize / Difficult expressions / Grammar points presets, and tappable
> `[MM:SS]` timestamps in every reply. Tapping a timestamp calls `onSeek` (the
> caller seeks the video) and switches the sidebar back to the transcript tab.
> **There is no auto-response:** the chat opens empty (`demandMode`) and the
> model responds only when the user taps a preset button or sends a message — so
> the tab never shows a pre-loaded "please provide the subtitles" reply. The
> full subtitle transcript remains **preloaded as context** for preset prompts
> (`contentKey: 'text'`) and free-form questions.
> The transcript persists per video (`lp-ask-ai:video:<id>`, web localStorage /
> mobile AsyncStorage). Prompt responses are instructed
> (`VIDEO_AI_TIMESTAMP_INSTRUCTION`) to cite the subtitle `[MM:SS]` tokens.
>
> **Note (queue items):** The watch-page queue (`VideoQueueList`) renders the
> tv-show header as a two-row block — the show title on its own row and
> "(N episodes)" on a second row — with no Tv icon. TV-show queue rows show no
> episode number and hide the `⋮` actions menu (`showActionsMenu={false}`),
> leaving just a clean row of thumbnail + level badge + title + metadata. The
> level badge is shown only when the level resolves from `video.difficulty` +
> the L2 difficulty profile; it is **not** shown when the level can't be
> determined (no misleading fallback level).

Two-row layout. The row order depends on the presentation:
- **On-video overlay band** (wide, w:h > 1 — "band mode"): subtitle text
  (with translation) on top, controls below.
- **Below-player band** (narrow, w:h ≤ 1 — "single-line mode"): controls on
  top (centered), subtitle text below.

```
┌──────────────────────────────────────────────────────────┐
│  [⏮← →⏭ ♥ 🔖 ◧]                                  │  ← huddled control row
│──────────────────────────────────────────────────────────│
│        今天天气很好，我们出去走走吧...                    │  ← subtitle row
│        The weather is nice, let's go out                 │
└──────────────────────────────────────────────────────────┘
```

**Subtitle row** — `flex flex-col items-center px-4 py-2` (mobile
single-line surfaces use no horizontal padding so the row spans the video
width — see Revision 2026-12-14):

| Element | Notes |
|---|---|
| L2 text | `TokenizedText` — tap word for dictionary popup. The text block (tokenized text + the ⋮ action-menu trigger) spans at least the control row's width and may grow wider for long lines. |
| L1 translation | Shown below L2 (when `display.translation` is enabled) |

**Control row** — `flex items-center px-3 py-1` with buttons grouped together
(same order as the reduced `VideoControlBar` used everywhere):

| Element | Action | Icon |
|---|---|---|
| `⏮` | Previous video in queue | `SkipBack` |
| `←` | Previous subtitle line | `ChevronLeft` |
| `→` | Next subtitle line | `ChevronRight` |
| `⏭` | Next video in queue | `SkipForward` |
| `♥` | Like / unlike video | `Heart` |
| `🔖` | Add to playlist | `Bookmark` |
| `◧` | Subtitles mode → transcript mode | `PanelRightOpen` |

**Rewind**: tapping any empty space in the band seeks to the start of the current line. `R` key has the same effect. No visual button.

> **Popup-dismissal guard:** the subtitle row's tap-to-rewind is suppressed
> while a dictionary popup dialog is open and for a short window after it
> closes (`isReaderTapSuppressed`, shared with the EPUB reader). Without this,
> the click that dismisses the popup is re-targeted onto the row beneath as
> the dialog overlay unmounts, seeking back to the line start and "replaying"
> the line. Closing the popup dictionary must never affect video playback.
> The same guard covers the singleline and multiline click-to-seek surfaces.

**Positioning:**
- **Wide (w:h > 1)**: `absolute bottom-14 left-4 right-4 z-10` — overlays the video.
- **Narrow (w:h ≤ 1)**: Fixed-height block below the player (not absolute).

**Styling:**
- Wide (w:h > 1): `bg-black/70 backdrop-blur-sm rounded-t-xl`, `min-h-[6rem]`
- Narrow (w:h ≤ 1): web keeps `bg-card border-t border-border`, `min-h-[6rem]`;
  mobile single-line subtitles have no card background or dividing border and
  span the full width of the video (see Revision 2026-12-14).

---

### YouTube iFrame Native Controls

In subtitles mode, the YouTube player is created with `controls: 1` (default) so the native YouTube control bar is visible. Our custom controls are not rendered. This gives users:

- Play / pause (click video or spacebar)
- Seek (YouTube progress bar)
- Volume control
- Playback speed (YouTube settings gear)
- Fullscreen (YouTube fullscreen button)
- Captions (YouTube's own CC — can be disabled if confusing)

For **local media** (`HTML5Player` on `/local-media`), we'll need to render overlay controls in a future iteration since `<video>` elements without `controls` have no native UI by default.

---

### Implementation Plan

1. **Create `SubtitlesModeBand` component** (`apps/web/src/components/video/subtitles-mode-band.tsx`)
   - Props: `subtitleLines: SyncedLine[]`, `currentTime`, `onSeekToLine`, `onSwitchToTranscriptMode`, `hasPrevVideo`, `hasNextVideo`, `onPrevVideo`, `onNextVideo`
   - Derives the active line from `currentTime` + `subtitleLines` start times
   - Renders `TokenizedText` for the active L2 line, L1 translation, and navigation arrows

2. **Update watch page** (`page.tsx`)
   - Read `playback.transcriptMode` from `useSettingsContext()`
   - **Reduce `VideoControlBar`** — remove progress bar, play/pause, time display, speed toggle, rewind. Keep only: `⏮` `←` `→` `⏭` `◧` as a huddled button group.
   - When `'subtitles'`:
     - Don't render `VideoMeta`, `YouTubeChannelCard`, `TranscriptQueuePanel`
- Render `SubtitlesModeBand` as overlay (w:h > 1) or below-player block (w:h ≤ 1)
    - Container: `h-[calc(100vh-3.5rem)]` when w:h > 1
  - When `'transcript'`:
    - Side panel open by default (regardless of aspect ratio). `◧` toggles collapse.
    - When w:h > 1: Mini control bar in title flex row. Tab header: `📄` `📋` only.
    - When w:h ≤ 1: Panel fills remaining space below player + info. Tabs switch transcript/queue.

3. **Ensure YouTube native controls are visible**
   - `YouTubePlayer` already has `playerVars` without `controls: 0` — native controls show by default
   - Verify on both desktop and mobile that YouTube's control bar appears on hover/tap

4. **Keyboard shortcuts** — keep existing handler in `page.tsx`:
   - `←` / `→`: prev/next line (works in both modes)
   - `Space`: play/pause (YouTube handles natively)
   - `R`: rewind to start of current line
   - `Shift+←` / `Shift+→`: prev/next video in queue

---

### Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Iframe blocks pointer events on overlay band (w:h > 1) | Band is narrow and positioned above YouTube controls area; most of the player remains clickable. When w:h ≤ 1, band is not overlaid at all. |
| Subtitle lines with extreme length | `line-clamp-2` on L2 text; band has `min-h` not fixed `h` so it can grow to 2 lines. On mobile, the watch-page single-line band grows with its content and the player column scrolls if it exceeds the viewport; the playback modal keeps a fixed-height scrollable band (2026-12-14). |
| Users don't discover how to switch to transcript mode | `◧` button uses the familiar `PanelRightOpen` icon suggesting "open side panel." Tooltip reads "Show transcript & queue." |
| Queue navigation lost in subtitles mode | Users must exit to transcript mode to browse the queue. This is intentional — subtitles mode is for focused watching of a single video. |
| LP-specific controls (line nav, queue nav) hard to find | All five buttons (`⏮ ← → ⏭ ◧`) are in the reduced control bar, always visible in both modes. Keyboard shortcuts work regardless. |

---

## Revision (2026-12-11) — Mobile watch page is ONE render tree

Design goal 5 (*"Seamless toggle — switching between modes is instant, preserving
video position and state"*) and goal 6 (*"playback continues uninterrupted …
across mode/layout changes"*) were not true on mobile. The screen selected one of
three top-level branches — `subtitles + wide`, `subtitles + narrow`, `transcript`
(wide/narrow) — and each branch mounted `YouTubePlayer` in a different place in
the tree, so a **device rotation** (or a subtitles ⇄ transcript switch) destroyed
the iframe and built a new player at 0 while the rest of the screen kept its
state. A first fix cued the new player to the last polled playhead, which
preserved the timestamp but still paid an iframe reload (a black flash) on every
rotation.

`apps/mobile/app/(tabs)/(media)/watch/[videoId].tsx` now renders **one tree whose
shape never changes**:

```
root → row container → player-column ScrollView → content view
     → player wrapper (always the first child) → {player} + conditional siblings
```

The layout flags only change styles and which **siblings after** the player
render: the player column is a single `ScrollView` (scroll-enabled and
`flex-1` only in wide transcript mode; content-sized and scroll-disabled
elsewhere, with `flexGrow/flexShrink: 0` to defeat RN's ScrollView default of
filling its parent), and the landscape overlay band, the portrait band, the
transcript control bar, the load status, the video info and the transcript
panel are conditional siblings, never a different parent. Rotation and the mode
switch therefore keep the player mounted — playback continues with no reload and
no flash.

Still true: the player opens with `autoplay`, so a video that was paused resumes
playing after a rotation. Recorded rather than silently left to drift.

## Revision (2026-12-11) — Leaving the watch screen stops playback

The mobile watch screen **stays mounted** when the user navigates away (it lives
in a stack that remains in the tree, e.g. tapping Media in the app header), and a
YouTube iframe that is merely hidden keeps its audio playing — so the video
carried on behind the Explore grid. Word taps now cancel the pending row seek,
pause at the current playhead and open the dictionary. The embedded page
handles local pause messages directly. For navigation, keep unmounting the
player on blur so playback cannot continue offscreen. Render only while focused
(`useIsFocused()` in `apps/mobile/app/(tabs)/(media)/watch/[videoId].tsx`).

Coming back remounts the player and is cued to the last polled playhead
(`lastTimeRef` → `startTime`, applied by `YouTubePlayer`'s cue-seek). This is now
the **only** remount: rotation and the subtitles ⇄ transcript switch keep the
player mounted (see the previous revision). Leaving the app entirely
(backgrounding) is **not** covered by this: navigation focus does not change, so
the iframe stays mounted; that is recorded here as a known gap rather than
silently assumed fixed.

### Queue row styling

Mobile follows the web list with 80 × 48 thumbnails, a single-line title and duration before views. Only the active row has a visible outline at rest.

The mobile Info tab uses the same localized language and region name as video cards for the locale badge.

### Report video

For a loaded watch result without a catalog ID in the learning language,
replace Like with Plus and omit Report in both subtitle and transcript modes.
Ask before submitting a suggestion. Send only the YouTube ID, language, title
and channel ID through the feedback endpoint. Show a receipt toast only on
acknowledgement. Cancellation sends nothing, failure allows retry. Suggestions
never write to the catalog or upload private captions. Admin review is in SPEC-099.

For catalog videos on web and mobile, a flag beside the watch page bookmark opens a report
dialog. Choose wrong audio language, incorrect subtitles, subtitles out of
sync or Other, in that order. Only Other shows a required description (up to 2,000
characters). Disable Send until valid and during submission. Cancel or
close discards the draft. Send the current YouTube ID, learning language,
reason and applicable details to Flask /classic/feedback, backed by
`public.feedback_reports_youtube_videos` (formerly `public.feedback`; SPEC-156 §4.1.1).
The request/response and anonymity behavior remain unchanged. Confirm success
only on acknowledgement. Keep the draft available for retry on failure.

## Revision (2026-12-13) — A subtitle line switches on its cue

On the physical iPad 10 a new subtitle line could appear up to **1.48 s** after
its cue, and the delay got worse as the session went on. Two costs produced it:

- **The read interval.** `YouTubePlayer` read the playhead every 500 ms, so a
  cue crossed just after a read waited for the next one.
- **Work per read.** Every read published into React and re-rendered the whole
  watch screen plus the transcript list. In a development build each mounted
  ruby paragraph also ran a native diagnostics probe, so the JS thread spent the
  interval inside the probe and the following read arrived late — which is why
  the delay looked progressive rather than random.

Now the read is fast, the publish is selective, and nothing else runs per frame:

- `YouTubePlayer` takes `pollIntervalMs`. The watch page samples at **125 ms**
  while playing, keeps 500 ms while paused, and every other caller keeps the
  500 ms default.
- The watch page publishes a sample only when the screen would look different:
  paused, a rewind, the next cue reached, or when the shown value is already
  `PLAYHEAD_PUBLISH_INTERVAL` (0.45 s) old — the progress bar, auto-pause and
  watch history. Karaoke paints each word from `currentTime`, so it publishes at
  `KARAOKE_PUBLISH_INTERVAL` (0.25 s). Both live in
  `apps/mobile/lib/subtitle-clock.ts` (`shouldPublishPlayhead`).
- Ruby paragraph metrics are opt-in through the existing `diagnosticMetrics`
  prop instead of probing every mounted paragraph in development.
- The transcript `FlatList` renders a window (`windowSize={3}`,
  `maxToRenderPerBatch={2}`, 80 ms batches) instead of ten viewports either
  side.

A sample that is not published is not lost: the player keeps the latest read in
its own ref, which `getCurrentTime()` returns for a resume, a rewind or a word
lookup. Auto-pause still fires on the cue, because crossing the next cue always
publishes.

Measured on the iPad 10 over 25 consecutive video switches (two Spanish lessons,
rotating resume positions, same harness before and after; milliseconds,
median/p95/max):

| Measurement | Before | After |
|---|---:|---:|
| Press → screen mounted | 327 / 519 / 531 | 288 / 313 / 365 |
| Press → playback reported playing | 1,876 / 2,530 / 4,212 | 1,759 / 2,248 / 3,995 |
| Cue → highlighted line on screen | **299 / 1,229 / 1,476** | **69 / 276 / 372** |
| Gap between screen updates | 538 / 1,236 / 1,840 | 269 / 436 / 721 |

The first-five-to-last-five drift also shrank (navigation 310 → 373 ms before,
283 → 301 ms after; playback start 1,930 → 2,391 ms before, 1,771 → 2,121 ms
after), but it is reduced, not gone. **Gap:** every number above comes from a
development build connected to Metro; the release build the sluggishness was
reported on was not measured, and the remaining drift is not explained by the
playhead work.

## Revision (2026-12-14) — Mobile single-line subtitles have no card chrome

On mobile, single-line subtitles rendered as a "box in a box": the portrait
watch-page band and the subs-search playback modal wrapped the active line in a
`bg-card` surface with a `border-t`, and the modal added another inset layer of
horizontal padding around the same text. The line did not span the width of the
video above it.

Mobile single-line subtitles (`apps/mobile/components/video/SubtitleDisplay.tsx`,
`apps/mobile/components/video/SubsSearchPlaybackModal.tsx`,
`apps/mobile/app/(tabs)/(media)/watch/[videoId].tsx`) now:

- have no card background and no dividing border;
- use no horizontal padding, so the subtitle spans the same width as the video;
- keep the separating border below the modal's control row only in multiline
  mode.

The landscape on-video overlay band is unchanged (its translucent
`bg-black/70` surface is the band itself). Web's narrow band styling is
unchanged.

## Revision (2026-12-14) — Mobile single-line subtitles use the available space

A long subtitle line plus its translation could overflow the single-line
subtitle box (the box had a fixed minimum height inside a content-sized modal
card). The two mobile surfaces differ:

- **Portrait watch page:** the single-line band grows with its content, using
  the empty space below the player. The player column is a full-height
  scrollable view in this mode, so content taller than the viewport is still
  reachable; the top of the player stays fixed at the top of the column.
- **Subs-search playback modal:** the single-line area keeps a fixed height and
  scrolls its content vertically, with the scroll position reset whenever the
  shown line changes. Growing this box would move the video up and down as
  lines change, so it stays scrollable instead.

The landscape on-video overlay band still grows with its content.

## Revision (2026-12-28) — Bound transcript work on mobile web

The full transcript must remain scrollable and searchable without mounting a full interactive token renderer for every subtitle. For long tracks, render lightweight text shells at their original indexes, hydrate interactive services only near the actual scroll viewport (and the active line), and retain measured row space when leaving the viewport. Use one observer for viewport membership. Do not change ordering, timestamps, seeking, active-line auto-scroll, translation access, dictionary selection, or the ten-line preview entitlement. Native already uses a bounded FlatList; its observable behavior is unchanged. Validate a 2,000-line synthetic long track with mobile-width scrolling, seeking, active-line changes, and touch selection. Never ship a patch merely because a static HTTP smoke succeeds.

Verification: iPhone 17 Pro simulator, iOS 26.5 Safari, Chinese interface and synthetic German track (2,000 lines, local silent video). Browser-driven sequence mounted 7 interactive rows initially, 17 after scrolling to mid-track, then 12 at the playhead; scroll offset 76,136 px, clock advanced from 1.2s through a seek to 2,001.8s, clicking row 1,003 sought to 2,004s and playback advanced to 2,004.9s. The selection toolbar appeared and cleared. No actual personal device or commercial video tested. All synthetic fixtures and temporary provider overrides were removed before release.

## Revision (2026-12-29) — Responsive web Watch layout

On web, the player and study panel share the available viewport below the header.
In landscape, the panel grows with the window and takes a larger share in short
windows to leave room for controls below the video. The title and controls share
a row when they fit. Otherwise the controls sit above the wrapping title.
In portrait, the player and controls stay above the scrollable panel. The Info
tab contains the details shown under the player in landscape. When rotating
from Info to landscape, show Transcript in the panel.

Keep line and video navigation together, followed by the available video actions
and the Subtitles switch. On Watch only, size the shared tabs to their localized
labels, keeping the selected label when inactive tabs collapse to icons. Arrow
keys that move between tabs must not also seek. Space activates a focused
button. Underline the selected tab. Mark the current row with
`aria-current="time"` and a stripe on the leading edge of the learning
language. Keep unspoken words and translations legible in both
themes. These visual states must not add row height, change cue timing or
mount additional token renderers. The separate subtitle band keeps its
centered text and existing control order. Native layouts are unchanged.
