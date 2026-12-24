# SPEC-149 — Consistent search and filter fields

## Metadata
- **Spec ID**: SPEC-149
- **Feature**: Unified search/filter field presentation on web and native
- **Status**: complete (local implementation; deployment not requested)
- **Created**: 2026-12-23
- **ROADMAP Phase**: Cross-cutting UI consistency

## Overview

The learner should recognize the same search-field affordance throughout
Language Player, whether looking up a word, filtering an existing list, or
searching in a reader. Search icons and clear buttons have drifted into
independent controls outside several fields. Consolidate their presentation
along the shared design system rather than continuing one-off layouts.

## Required behaviour

- Draw a single input border/surface. Embed the magnifying glass inside the
  field at the physical left and the clear (X) control inside the physical
  right. The icon is decorative; a nonempty search has a labelled, reachable
  clear control. Hide the clear affordance when empty. Preserve input padding
  so text, icons and caret never overlap, including right-to-left text.
- Use the platform-specific shared search-field primitive wherever practical.
  Browser and native views are separate implementations with consistent
  semantics, sizing, spacing and semantic theme colors. Do not make icons a
  competing submit control.
- Preserve the original field's controlled/uncontrolled state, query semantics,
  debounce, autocomplete, selection, disabled state, accessibility, focus and
  keyboard behavior. Clear only that field, not the surrounding filters.
  When a field requires explicit Search/Go/Enter, keep that action as before;
  a decorative magnifier is not a new submit command.
- Apply to text search and filter fields throughout the user-facing web and
  native app: global search, dictionary, dictionary popup and persistent
  search, TV shows/channels/live TV, saved words, word list, AI chat history,
  settings, grammar, reader bookshelf and in-reader search, subtitle examples
  and video queues, dashboard web-reader search, language picker and support
  documentation. Preserve distinct external buttons that are actions rather
  than input icons. Full-text editors, password fields, authentication and
  numerical page fields are not search/filter surfaces. Admin/legacy clients
  are not part of the web/native learner interface.
- Keep focus/typing visible with keyboard open. Existing accessibility labels
  for controls are retained or localized through the shared translation keys.
  Use native touch targets and avoid duplicate browser-native clear controls.

## Verification

Inventory usage by surface rather than by component name; include direct
inputs, wrapper components, user-facing filters with generic placeholder
labels, and existing correctly presented fields. Verify empty, populated and
cleared states, keyboard submit, unchanged result behavior, disabled state
and layout at narrow and wide widths. Verify relevant RTL labels and use
semantic theme tokens. Exercise the integrated web implementation via a
localhost browser session and the native implementation through the physical
iPad Debug build when possible. Record any unverified platform, screen or
behavior explicitly; do not equate a type check with a visual test.

Related: SPEC-016 interaction primitives; SPEC-011 language switcher;
SPEC-017 settings search; SPEC-085 e-book reader; SPEC-109 subtitle filters;
SPEC-119 grammar browser; SPEC-126 Word List; SPEC-145 web reader search;
SPEC-147 keyboard visibility; SPEC-148 tabbed popup dictionary.

## Implementation and acceptance (2026-12-23)

- Web: `SearchField` in `apps/web/src/components/ui/search-field.tsx`.
  Native: `SearchBar` in `apps/mobile/components/ui/search-bar.tsx`.
  Existing conforming search surfaces and migrated callsites share these
  platform-level controls; the design workbench displays the same treatment.
  Mobile uses a single bordered surface around its text input, passive icon
  and clear button; sizes are default 36pt, compact 32pt, and large 44pt.
- A persistent dictionary autocomplete response cannot reopen suggestions
  after the query has been cleared. An in-flight result is invalidated.
- Bookshelf matching uses the shared `bookShelfNameMatches` helper for local
  and online-only entries (case-insensitive NFC-normalized substring with
  whitespace-trimmed query). No results requires both filtered groups empty.
  Upload and unreadable-record affordances remain available.
- The learning-language picker and documentation search use the common
  controls. Selecting a language dismisses the keyboard before the separate
  Start Learning action; experimental status is included in accessibility text.
- Search/filter controls retain semantic colors in light and dark themes.
  Separate explicit Search/Import/Load buttons retain their submit behavior.
- Integrated automated verification: 135 focused tests across 22 suites,
  all seven workspace typechecks (Node 22), ESLint on changed web files
  (zero errors, existing warnings), and documentation/diff checks.
- Actual Brave localhost (dark theme): dictionary query, in-field clear and
  keyboard submit; local and online-only shelf matching and clear; Support
  drawer search/clear and distinct Ask AI/Close; picker search/select without
  confirming; dictionary details expand/collapse and selected subtitle form
  narrowed to two literal results. Physical iPad 10 Debug 68 (light theme):
  dictionary and subtitle filter icons, typing/clear, five meanings plus 16
  expandable, one Support title and adjacent action buttons, keyboard
  dismissal on language selection and spoken experimental label. Separate
  save-word bookmark state verified with existing saved and unsaved entries
  in both observed themes; no vocabulary mutations needed.

This is representative visual/device coverage backed by the component suites,
not an exhaustive screen-by-screen test in every locale, viewport, theme
and Android device. No web deployment or new native release was performed.

### Dropdown chevron spacing (2026-12-24)

Radix Select and native single-selects use a consistent trailing inset for the
chevron. Native browser-painted arrows ignore normal padding, so the shared
stylesheet replaces only their arrow with a 16px theme-appropriate glyph 14px
from the trailing edge, allowing enough text clearance. Explicit custom
arrows, multiple selection/listboxes, hidden form selects and forced-colors
mode keep their intended behavior. Radix retains its accessible menu and
a non-shrinking, equally inset Lucide chevron.
