# SPEC-160 — Web and mobile redesign and parity audit

## Metadata

- **Spec ID**: SPEC-160
- **Feature**: Visual design and interaction across the learner apps
- **Status**: Implemented locally on web (`10c3967ff`), iOS and Android. Mobile verification in progress. See [device evidence](#native-verification-on-2026-12-29).
- **Created**: 2026-12-29
- **ROADMAP Phase**: Cross-cutting, tracked under [Currently Working On](../../ROADMAP.md#currently-working-on)

## Overview

This spec records the December 29 redesign, uses `10c3967ff` as the
web reference and tracks the comparison with the current
React Native app in `apps/mobile`. The earlier Watch revision `390f91d9b`
is part of the baseline. The previous Dashboard and Workbench parity checks
predate this round.

### User stories

- As a learner moving between devices, I can find the same destinations,
  recognize the selected language and filters, and resume the same activity.
- As a learner using a small screen, a keyboard or a screen reader, I can
  distinguish opening an item from acting on it and dismiss a menu without
  losing my place.
- In either theme, I can read multilingual text and tell what is selected,
  loading, empty or unavailable even when motion is reduced.

## Web implementation

Routes below are relative to `/[l1]/[l2]`. Component paths are relative to
`apps/web/src/components`. The implementation reuses existing data sources,
translation keys and preferences. It introduced no new API, schema, UI
dependency or shared token change.

| Area | Implemented in this round |
|---|---|
| Theme and hierarchy | `app/globals.css` under `apps/web/src` layers a cool light canvas and deep ink dark canvas over semantic tokens. Fine edges, light shadows and dark top highlights separate cards. Browse pages opt into the tinted background. Reading and playback keep a flat canvas. `ui/page-heading.tsx` pairs localized titles with a purple Lucide icon and optional actions. Tighter tracking is limited to selected Latin-script locales. |
| Shared controls | `ui/presentation.ts` centralizes focus, feedback, panels and overlays. Buttons, fields, switches, tabs, selects, sheets, dialogs, popovers and sidebars use the shared treatments. `ui/search-field.tsx` returns keyboard focus to the field when Clear disappears. `ui/page-state.tsx` supplies localized status and alert presentation. |
| Navigation and Dashboard | The 57 px app header marks the current destination. Menus support keyboard dismissal and focus return. The narrow drawer respects direction. The public header shares the styling. `dashboard` shows a compact localized title beside Customize. Widget shells, category icons, media previews, carousels and placeholders retain their packed footprints and 32/36 px header heights. |
| Discovery and library | `explore`, `channels`, `tv-shows`, `search`, `watch-history`, `liked-videos` and `playlists` align headings, filters, cards and actions. The video title link covers the tile while the actions button remains separately operable. Search labels results with the submitted term while the next query is edited. Loading grids reserve thumbnail space. |
| Reading and study | `epub?view=shelf` preserves the empty-only shelf heading, cloud count, sort and filter controls. `saved-words` returns focus after filter dismissal. `study-time` groups summary and detail under a common heading. Settings keeps the modal and stationary pane header, distinguishes selection, and shows save feedback for local Display edits. The reading sample uses Markdown formatting ranges and excludes the leading image from translation. |
| Workbench | The development-only `design` route links to the widget gallery and shared sections. The gallery exposes live, loading and empty variants. Paired light and dark controls have independent search, clear, level, switch and reset state. They stack on narrow screens. Only the page-level theme control writes the app preference. |

### Motion and performance

Web uses approximately 150 ms ease-out for control feedback and menu entry,
100 ms ease-in for overlay exits and up to 200 ms for sheet entry and
thumbnail transforms. Focus appears immediately. Navigation does not wait for
an entrance animation. The seek bar scales progress inside a fixed track.
Preserve Watch keyboard behavior, transcript timing, RTL cues and bounded
rendering from [SPEC-010](010-video-watch-page-layout-and-ui.md).

Motion-safe utilities and the global reduced-motion rules suppress decorative
transitions, spinner and pulse animation, smooth scrolling utilities and the
rating toast movement. The Learning Path marker stays visible. Loading status
must remain understandable. Media playback and reading preferences stay under
learner control.

### Evidence and limits

The implementation review used the running app in Brave with Chinese and
Arabic interfaces and Spanish content. Checks spanned 320–1745 CSS px, both
themes, actual feeds, Dashboard and Customize, Settings, Search, Saved Words,
the shelf, Study Time and the Workbench. The Arabic TV toolbar fit at 320 px.
Escape restored focus from navigation, video actions and Saved Words filters.
Editing a second search kept the first result label intact.

At `10c3967ff`, the isolated web build, seven typecheck tasks, 250 focused
tests and 112 shared contrast checks passed. The full web suite had 1,344
passes and 27 failures also reproduced on `390f91d9b`. Reduced-motion rules
were checked in compiled CSS. Live OS motion settings, frame timings, full
Watch playback and native device behavior remain unverified for this round.
This is a local implementation record, with no deployment implied.

## What parity means

Keep the logo, purple primary, Inter scale, script-specific fonts, learning
and Pro colors, semantic roles, destinations, state meanings and task outcomes.
Compare the rendered UI and the interaction needed to finish each task.
Use [SPEC-052](052-mobile-large-screen-ipad-layout-parity-with-web.md) for
tablet layout and [SPEC-147](147-mobile-keyboard-input-visibility.md) for
keyboard visibility.

The approved differences remain in force.

- [SPEC-046 §§4.1–4.2](046-brand-design-primary-color.md#41-web-composition-and-motion-approved-2026-12-29)
  and [SPEC-142 Decision 7](142-visual-usability-diagnostics.md#decisions-2026-12-15)
  allow web-specific surfaces, icon treatments, spacing, control shapes,
  hover, focus, elevation and timing. Native retains touch feedback,
  native menus and adaptive tab labels. Web timings are comparison points.
- Both Workbenches retain the shared specimen order and the read-only text
  palettes. Web adds section links and paired interactive controls. Native
  follows the active scheme and does not write settings from the gallery.
  [Cross-tab synchronization](143-cross-tab-theme-sync.md) is web-only.
- [SPEC-146](146-dashboard-widgets.md#dashboard-design-refinement) now shows
  the localized Dashboard title beside Customize on both platforms. Retain swipe paging,
  visible touch controls, carousel windowing and the native file picker.
  The public marketing header remains web-only.

## Native implementation

The 2026-12-29 approval extended the audit to implementation on iOS and
Android, including the visible Dashboard title. Changes are confined to
`apps/mobile` and documentation. The apps keep their NativeWind and React
Native controls, shared token values, content colors, menus, navigation,
gestures and widget footprints. No dependency or native binary change is
required by this pass.

| Cases | Implemented behavior |
|---|---|
| A | `ui/page-heading.tsx` pairs a localized, wrapping title with a purple Lucide tile and follows L1 direction. `ui/presentation.ts` and `hooks/use-palette.ts` supply shared treatments and theme-aware native colors. The Workbench uses real controls with local search, level, switch and reset state in the active scheme. |
| B–C | The phone and tablet header menus use the same route registry. Active groups, native checkmarks and shortcut states identify the current destination. Dashboard shows its compact heading beside Customize and reserves packed cells while preferences load. |
| D–F | Level pills have a checkmark and selected state. Video, channel, TV and playlist grids use percentage widths with 16 pt outer gutters and 12 pt gaps. Static video placeholders reserve thumbnail space. Search retains the submitted term with the matching results and ignores superseded replies. Media menus and Unlike are siblings of playback targets. |
| G–I | The shelf retains its empty-only heading. Its filter and sort controls can wrap. Saved Words shows an active filter indicator. Study Time groups details in panels. Settings uses labeled theme icons, selected category cues and a stationary header. The sample omits the leading Markdown image before display and translation. Save feedback is scoped to changes while the dialog is open. |
| J | `hooks/use-ui-motion.ts` shares one system preference subscription across mounted consumers. Decorative opacity and transform transitions use the native driver with 150 ms feedback, 200 ms sheet entry and 100 ms exits where mounted. Reduced motion uses the final state immediately and stops in-flight transitions. The Dashboard logo scroll respects this preference. Playback timing and transcript behavior are unchanged. |

### Native verification on 2026-12-29

The physical iPad 10 ran the current Metro development JavaScript over
Wi-Fi on iPadOS 27.2.1 in portrait at 820 × 1180 points. About displayed
v3.30.3 and development mode. The check used the installed app, the
tracked Appium helper, English UI and Spanish content. Screenshots and
accessibility trees stayed local. The original dark preference was restored.

| Cases | Observed on iPad | Remaining coverage |
|---|---|---|
| A | Opened About → Design Workbench in both schemes. Checked the gallery and controls. Selected a level, reset it, and toggled the example switch. | All specimen sizes and the production gate on a release binary. |
| B–C | Checked current menu group and checkmark, logo navigation, localized title, loading and populated widgets, and Customize in both themes. | Phone menu, widget repacking, rotation, swipe, focus and enlarged text. |
| D | Checked Explore in both themes and expanded the content filters. A first-render width jump in Search led to the shared grid fix. The repeated search opened in two columns. | Channel and TV routes, filter persistence and failed poster loads. |
| E–F | Submitted `viaje`, opened More → Add to Playlist and canceled without playback. Cleared and typed `otra`. The caption kept `viaje` until a new submit returned results for `otra`. | List queue on hardware, screen reader focus return and the other library routes. |
| G–H | Viewed local and online-only shelf tiles, opened and closed Saved Words filters and inspected the populated Study Time summary and charts. | Empty and error states, import, quota, long lemmas and filtering under load. |
| I | Opened Display via Customize. Checked light and dark settings, the sample and its translation. The selected theme changed before the full screen repainted. Both schemes settled correctly. | Profile the theme change in a release build. Verify narrow layout and save feedback timing. |
| J | Unit tests cover the initial static state, stale preference reads, shared subscription cleanup and interrupting motion. | Live OS reduced motion, playback, transcript scrolling and frame timing. |

The Live TV widget showed the category `Undefined` for one channel.
Check that feed value and the shared category formatter separately. This
pass leaves the existing channel data and formatter intact.

Metro served both platform development bundles. The focused suites passed
549 mobile tests and 86 shared and web tests. All 112 shared contrast
checks passed. Their scope is limited to the audited pairs.
The iPhone and Android hardware passes are blocked by unavailable targets.
No simulator or emulator
result is claimed. Landscape, split view, RTL and CJK on hardware, font
scaling, VoiceOver and TalkBack remain open. Use the matrix below to finish
the comparison.

## Mobile audit plan

### 1. Establish comparable conditions

- [ ] Record the web and native revisions, installed build, JS bundle source,
  device model, OS, window size, orientation, theme, font scale, motion
  setting, L1/L2 and data state. Use equivalent test data and account tier.
  Exclude private account details, device identifiers and raw user content
  from committed evidence.
- [ ] Follow [ARCH-028](../arch/028-local-development-runbook.md#ipad-10-quick-start).
  Reuse a verified development build and confirm the running screen and JS.
  Use Brave through the extension for web and the tracked Appium helper for
  physical iOS per [ADR-0062](../adr/0062-driving-physical-ios-devices.md).
  Obtain separate consent for any required build. Record unavailable targets
  as blocked and continue the others.
- [ ] Start with iPad 10 in portrait and landscape, then check a narrow
  iPhone and Android phone. Record simulator or emulator coverage separately.
  Include tablet split width where available. Compare light and dark in
  separate passes. Start with the current theme, switch once, then restore.
  Use `zh-Hans/es` and `ar/es` for CJK and RTL layout, plus `en/ja` for
  ruby and script fallbacks. Include a long translated label and enlarged text.

### 2. Compare shared components, then real entry points

Run `node scripts/audit-visual-states.mjs` and compare the two development
Workbenches first. Check `DESIGN_WORKBENCH_SECTIONS` and `VISUAL_STATE_PAIRS`
in `packages/shared/src/visual-states.ts` and `DASHBOARD_PREVIEWS` in
`packages/shared/src/dashboard.ts`. Follow each component into the real app.
A gallery pass alone cannot close a route.

For each row, compare screenshots at similar usable widths. Identify the
screen title, primary action, selection and supporting information in each.
Check alignment, spacing, type size and line height, icon meaning, card
separation, clipping and touch area. Compare the resting state with selected,
pressed, disabled, loading, empty, offline and error states where available.
For example, a native card may have a different shadow. A title that becomes
unreadable on press is a gap. Record which difference affects the learner.

Native route paths below start at `apps/mobile/app/(tabs)/`. Component paths
start at `apps/mobile/components/`.

| ID | Web reference → native entry | What to verify on device |
|---|---|---|
| A | `design` → About → `(me)/design-workbench.tsx`, `design/`, `ui/` | Compare color, text states, typography and controls in order. Check widget sizes and states. Isolate fixed-width scrolling to the preview. Confirm theme changes outside the gallery apply and the development gate hides both entry and content in production. |
| B | App header → `layout/Header.tsx`, compact and expanded `NavBar.tsx` | Match eligible destinations against `packages/shared/src/nav.ts`. Open language and account menus. Dismiss by gesture or Android Back. Check safe areas, direction, selected destination and return focus. |
| C | `dashboard` → `(media)/dashboard.tsx`, `dashboard/` | Check each registered widget size in the gallery. On the real grid, resume, swipe, rotate, open Customize, toggle and restore one widget. Verify repacking, focus, accessible heading, counts and empty actions. |
| D | `explore`, `channels`, `tv-shows` → `(media)/index.tsx`, `channels.tsx`, `tv-shows.tsx` | Change level and content filters, return and verify per-language persistence. Check wrapping, sort, badges, metadata, unavailable covers and stable grid geometry under [SPEC-140](140-explore-and-channel-content-filters.md) and [SPEC-138](138-video-unavailability.md). |
| E | `search` → `(media)/search.tsx`, `ui/search-bar.tsx` | Submit `viaje`, type `otra` without submitting, then clear. Existing results should still identify `viaje`. Verify explicit submit, tag search, localized Clear, keyboard visibility and physical icon sides in RTL per [SPEC-149](149-consistent-search-fields.md). |
| F | Video cards and library → `video/VideoCard.tsx`, `video/ChannelActionsMenu.tsx`, `(media)/watch-history.tsx`, `(me)/liked-videos.tsx`, `(me)/playlists/index.tsx` | Open and cancel More and Add to Playlist. Confirm no playback or queue change, focus returns, and pressing the tile itself opens the intended video. Check grid and list layouts. |
| G | Bookshelf → `(reading)/epub.tsx`, `reader/EpubBookshelf.tsx` | Compare empty, populated, online-only, importing and filtered-to-zero shelves. Check quota, cover fallback, filtering, sorting and action reachability. Distinguish a failed read from an empty library. |
| H | Saved Words and Study Time → `(vocab)/saved-words.tsx`, `study-time.tsx` | Filter, dismiss and reopen. Check review counts, long lemmas, loading, no matches, summary labels and chart readability. Preserve [SPEC-158](158-saved-words-filtering-performance.md) filtering and [SPEC-157](157-study-time-intervals.md) measurements. Avoid resetting data. |
| I | Settings → `settings/SettingsDialog.tsx`, `SettingsList.tsx`, `DisplaySettings.tsx` | Open from Customize and the account menu. Check active category, selection announcements, sample formatting and translation without image markup. Opening alone should produce no save feedback. Verify return to the initiating screen. |
| J | Watch and motion → `(media)/watch/[videoId].tsx`, `video/VideoControlBar.tsx`, `apps/mobile/hooks/use-ui-motion.ts` | Rotate, seek, change lines and open a long transcript. Verify active cue, reading order and smooth scrolling. Repeat drawer, dialog, carousel, loading and playback transitions with reduced motion. Record any delayed input, jumps or lost state. |

**Regression checks.** Run `apps/mobile/tests/mobile-redesign.test.ts`,
`search-bar.test.ts` and `ui-motion.test.ts` with `vitest.mobile.config.ts`.
For J, exercise the active dialog and sidebar paths in addition to Watch.
The legacy `lib/animations.ts` preset has no callers in this pass.

### 3. Record findings and close gaps

Use one row per target and scenario. Split rows when the result depends on
theme, language or device. Replace the pending entries with dated evidence.

| Target | Cases | Verdict | Evidence, issue or next action |
|---|---|---|---|
| iPad 10 | A–J | Pending | Establish the tablet baseline and check resizing. |
| iPhone | A–J | Pending | Prioritize keyboard, safe areas and compact menus. |
| Android phone | A–J | Pending | Prioritize Back, font scaling, RTL and motion settings. |

For each result, capture the steps, expected and observed behavior, exact
test conditions, and a sanitized screenshot, accessibility-tree excerpt or
timing trace as appropriate. Record **Pass**, **Approved difference** with
its governing passage, **Gap** with impact and reproduction, or **Blocked**
with the missing prerequisite. Mark inapplicable checks with a reason.

- [ ] Check at least 4.5:1 for normal text and 3:1 for large text and
  meaningful non-text UI against actual surfaces. Check selected cues beyond
  color, VoiceOver and TalkBack names, roles, order and dismissal. Measure
  Dashboard icon hit areas against SPEC-146's 44 × 44 minimum.
- [ ] Compare repeated navigation, scrolling and load transitions on the same
  device. Record timings or dropped frames when investigating a regression.
  Verify that reducing motion preserves status, completion and playback.
- [ ] Restore preferences, filters, test data and device settings. Run the
  tracked helper's `quit` after each successful Appium session.

The audit is complete when each applicable case has evidence on each target
and no case remains pending or blocked. Report confirmed gaps separately.
An untested device or assistive technology remains an explicit coverage gap.

### 4. Bring confirmed gaps to parity

1. Prioritize inaccessible or unreadable tasks, unintended playback or
   mutations, and loss of selection or navigation state. Reproduce each
   failure and add a focused regression test where practical. For E, retain
   the test that editing the field neither relabels results nor sends
   another request.
2. Group repeated failures by their native owner. Check theme resolution
   in `apps/mobile/global.css` and `lib/theme-colors.ts`, then the affected
   `components/ui/` wrapper or motion helper. Verify a component fix in the
   Workbench and on each affected screen before adding route overrides.
3. Address remaining screen-specific layout and feedback gaps. Preserve
   native navigation, gestures and keyboard behavior. Propose optional
   visual changes to approved differences separately for review.
4. For each fix, record the case ID, affected component, commit, regression
   test and before/after device evidence here. Rerun affected cases in both
   themes on iOS and Android. Recheck web for shared changes. Claim parity
   only when every applicable case passes or has an approved difference.

## Governing decisions

Keep presentation separate per [ADR-0003](../adr/0003-no-shared-ui.md) and
semantic values shared per [ADR-0011](../adr/0011-shared-design-tokens.md).
Retain the existing shadcn-style Radix wrappers on web
([ADR-0020](../adr/0020-radix-web-interaction-primitives.md)), NativeWind
and native wrappers on mobile ([ADR-0014](../adr/0014-rn-primitives-interaction-primitives.md)),
and the native motion APIs in [ADR-0016](../adr/0016-mobile-animations-layoutanimation.md).
Check the shared [navigation registry](../adr/0060-shared-navigation-registry.md),
[Settings modal](../adr/0042-settings-modal-container.md) and
[keyboard-aware layouts](../adr/0047-mobile-keyboard-aware-inputs.md)
against their existing contracts. Changes to the shared palette and framework
migration remain outside this pass. For a proposed
change to an approved difference, present side-by-side evidence and the
affected spec for a decision before implementation.
