# SPEC-142 — Visual Usability Diagnostics: Color, Typography, and Web/Mobile Consistency

## Metadata

- **Spec ID**: SPEC-142
- **Feature**: A systematic diagnosis workflow for visual usability on web and mobile — color contrast and state legibility, typography line spacing, and cross-platform visual consistency — and the two instruments it depends on: an automated token/contrast audit and a dev-only Design Workbench.
- **Status**: in progress (2026-12-15 — Tasks 1–5, 7–11 complete; Task 6 optional/deferred remains)
- **Created**: 2026-12-15
- **Last updated**: 2026-12-15 — decisions recorded (gating, AA thresholds, typography scope, level-badge migration, screenshot regression deferred); Tasks 1–5 and 7–11 complete; Task 10 `bg-level6` = theme primary verified in Brave and on the iPad 10; Task 11 normalized tokenized line pitch across Brave, Safari, and the iPad 10
- **ROADMAP Phase**: Phase 10 — Brand & Design Polish
- **Governing decisions**: [ADR-0011](../adr/0011-shared-design-tokens.md) (shared design tokens), [ADR-0003](../adr/0003-no-shared-ui.md) (no shared UI; tokens and logic are shared), [SPEC-046](046-brand-design-primary-color.md) §1.4 (the `highlight` token pair and the "exactly one highlight look" rule)
- **Related specs**: SPEC-046, SPEC-055, SPEC-056, SPEC-058, SPEC-082
- **Related arch**: — (no arch doc covers visual testing or design QA)

## Why this spec exists

Visual usability across the two apps (web and mobile) has no documented diagnostic
workflow. The tokenizer test pages (`apps/web/src/app/[l1]/[l2]/tokenizer/`,
`apps/mobile/app/(tabs)/(me)/tokenizer-test.tsx`) diagnose the **content pipeline** —
whether each language splits and lemmatizes correctly. They do not diagnose
**presentation**: whether the colors chosen for saved words, key terms, translations,
and level badges are legible in both themes; whether line spacing is consistent across
browsers, devices, and scripts; or whether the same control looks and behaves the same
on web and mobile.

The three areas this spec covers were requested together as one goal ("improve the
visual usability and consistency across web and mobile"), and they share a diagnosis
method: measure what is actually rendered, against explicit criteria, on both
platforms. This is a developer-facing diagnostic feature (a dev page and tests), not
new user-facing behavior; it is a spec rather than an ADR because it does not change
the token architecture or component boundary. The "one highlight look" rule in
SPEC-046 §1.4 stays as written — the diagnosis observes the current rendering and does
not split that look (Decision 3).

### Starting evidence (to be confirmed and completed by the inventory)

These examples are why the diagnosis must use the real component classes and not just
the semantic tokens in `packages/shared/src/tokens.ts`:

- **Saved-word highlight is not a token and already differs between platforms.**
  Web paints `bg-yellow-200/25` (`apps/web/src/components/token-span.tsx:462-463`);
  mobile paints `bg-yellow-200/20` (`apps/mobile/components/tokenized-text-spans.tsx:173,199,325,577`).
  Both are raw Tailwind colors, which `AGENTS.md` § Critical Architecture Rules 6
  forbids in components. The background is also derived by alpha-blending, so the
  effective color depends on the surface underneath and the theme.
- **Dark-mode highlight text is below AA for normal text.** SPEC-046 §1.4 records
  3.78:1 for `highlightForeground` on `highlight` in dark mode (light mode is 6.25:1).
  The token comment in `packages/shared/src/tokens.ts:194-200` already says 70%
  lightness would reach 4.46:1 and 72% 4.80:1. Highlighted words are normal-size
  reading text, so the 4.5:1 threshold applies.
- **Muted foreground on muted surfaces is below AA.** `mutedForeground`
  (`215 14% 46%` light / `215 14% 56%` dark) on `muted` measures 4.22:1 (light) and
  4.28:1 (dark) when composited over each theme's `muted`. This pairing appears in
  small text, e.g. the 11px grammar level badge in
  `apps/web/src/components/grammar/grammar-row.tsx:140-142` and muted chips.
- **Level badges use raw palette classes and white text.** `levelBgClass` maps levels
  to `bg-amber-500`, `bg-emerald-500`, etc. with `text-primary-foreground` (white in
  both themes) — `text-[10px]` on video cards and `text-xs` elsewhere
  (`apps/web/src/lib/level-colors.ts`, `apps/web/src/components/video/video-card.tsx:202-208`).
  White on amber-500 is ≈2.15:1 and on emerald-500 ≈2.54:1, far below 4.5:1 for
  small bold text. Fallbacks are hardcoded hex (`#fff`, `#6b7280`) in the same file.

**These are starting points, not the audit.** The generated baseline is
[docs/audits/2026-12-15-visual-usability.md](../audits/2026-12-15-visual-usability.md):
55 pairs, 110 light/dark checks, 61 pass and 49 fail WCAG AA, and 37 of the 55 pairs
use at least one raw color. The inventory (Task 1) is the source of truth for every
state, pairing, and class name.

**After the Task 4 fixes (2026-12-15):** the
[post-fix report](../audits/2026-12-15-visual-usability-after.md) shows the same
55 pairs / 110 checks with **110 pass, 0 fail**, and **0 raw-color pairs**. The
baseline report above is kept as the historical starting evidence.

**After the Task 7 parity expansion (2026-12-15):** the
[parity report](../audits/2026-12-15-visual-usability-parity.md) adds the seven
mobile subtle level-badge pairs: **62 pairs / 124 checks, 124 pass, 0 fail**, and
**0 raw-color pairs**.

**After the Task 8 consolidation (2026-12-15):** the
[consolidated report](../audits/2026-12-15-visual-usability-consolidated.md)
audits the shared solid/filter-pill level palette once and keeps the mobile subtle
pairs: **48 pairs / 96 checks, 96 pass, 0 fail**, and **0 raw-color pairs**. The
pill shape remains in Text states/Controls as a layout specimen.

**After the Task 9 level tuning (2026-12-15):** the same consolidated report updates
the gold/orange fills to the legacy hues at the lightest AA-passing lightness:
level 1 is **4.61:1** and level 3 is **4.67:1** against white; all 48 pairs / 96
checks still pass.

**After the Task 10 level-6 alignment (2026-12-15):** `bg-level6` equals the theme
primary (`274 60% 38%` light / `274 60% 46%` dark); level 6 is **8.88:1** against
white in light and **6.92:1** in dark. All 48 pairs / 96 checks still pass.

**After the Task 11 line-pitch normalization (2026-12-15):** long tokenized
text uses one explicit pitch per mode on web (Brave and Safari) and the iPad 10:
**39px** for ruby-on lines at the 16px × 1.625 default (26px base + 9px reading
/ 13px band), **26px** for ruby-off/non-ruby lines. The long-sample tokenizer
test pages were the test instrument; no new page was built.

## Goals

1. **Color**: every text/background pairing used by the named states passes a stated
   WCAG threshold in **both** themes, and each state the design distinguishes is
   discernible from unhighlighted text.
2. **Typography**: line spacing is measured from rendered styles (not assumed from
   tokens), is consistent per typography step across browsers, devices, and scripts,
   and is normalized where it drifts.
3. **Web/mobile consistency**: the same surfaces can be compared side by side with the
   same specimens, and unintended differences are found and fixed.
4. **Sustainable**: the checks are automated where possible, so a future token or
   class change cannot silently reintroduce a failure.

## Non-goals

- A visual redesign or brand change. The palette and brand decisions stay with
  SPEC-046 unless a separate decision amends them.
- Sharing UI components between platforms (ADR-0003). Logic, specimen data, and
  contrast math are shared; views are not.
- A new token system or build pipeline (ADR-0011). This works with the existing
  semantic tokens and generated CSS/Tailwind configs.
- Extending or replacing the tokenizer test pages. They remain content diagnostics.
- Backend, API, or product behavior changes.
- Automated screenshot regression as a required deliverable. It is an optional last
  step (Task 6) and would add a dependency, which needs its own decision.

## Terminology

- **Design Workbench** — the proposed dev-only page/screen that renders real UI
  components in a fixed set of states for visual review. "Design board" was rejected
  as ambiguous (whiteboard); "style guide" implies documentation only; "kitchen sink"
  describes a single throwaway page. Storybook is the off-the-shelf equivalent, but it
  covers web only here and cannot show web/mobile parity.
- **Specimen** — one rendered example in the Workbench: a component, a state, a theme,
  and a script/sample text. Platform-agnostic specimen descriptions and sample text
  are shared; each platform renders them with its own components.
- **Semantic state** — what the UI is communicating (saved word, key term, translation
  match, muted translation, level badge), as opposed to a token name.
- **Usage inventory** — the list of every class/token combination that produces a
  given state in the current source tree, including hardcoded classes and inline
  styles.
- **Contrast audit** — computed WCAG contrast ratios for a declared set of
  foreground/background pairs, per theme, with alpha compositing.
- **Computed metrics** — values read from the rendered element (computed line-height,
  font-size, font-family), not the token values intended to produce them.

## What is diagnosed

### 1. Color

For every required state, record the actual foreground and background (after alpha
compositing over the real surface), in light and dark:

| Semantic state | Source today (to verify) |
|---|---|
| Saved-word highlight | web/mobile token and span components; currently the raw yellow classes above |
| Key term / search highlight | `HIGHLIGHT_CLASS` from `apps/web/src/lib/highlight.ts` / `apps/mobile/lib/highlight.ts` (`bg-highlight` + `text-highlight-foreground`) |
| Translation matched-term highlight | `meta`/mark rendering in translation surfaces, same highlight tokens |
| Muted translation text | `text-muted-foreground` over background, card, and muted surfaces |
| Level badges | solid (the active filter-pill shape shares this palette), subtle, and the grammar-row badge (`level-colors.ts` on web, mobile equivalent) |
| Selected token | `bg-primary/20 text-primary` and mobile counterpart (for completeness) |

Rules:

- **Thresholds (WCAG 2.1 AA)**: 4.5:1 for normal text; 3:1 for large text (≥24px, or
  ≥18.66px bold) and for non-text UI boundaries/icons. A state used at both sizes must
  meet the normal-text threshold.
- **Composite transparent backgrounds** over the actual surface before computing; never
  compare a `/25` class to a color token as if it were opaque.
- **No raw colors** for any state after the fixes: only semantic tokens/classes,
  matching `AGENTS.md` rule 6. The audit flags `bg-amber-500`, `bg-yellow-200/25`,
  `#fff`, etc.
- **Distinctness, not only contrast**: saved word, key term, and translation match must
  remain distinguishable from unhighlighted text, including for color-vision
  deficiency. A grayscale check and a "does the user know why this word is marked?"
  question belong in the Workbench review. `SPEC-046 §1.4` deliberately keeps **one**
  highlight look for term marks, search hits, and highlighted runs, and this spec
  does not change that; the saved-word yellow is a separate, already-distinct state.
  The review does not propose splitting the highlight family — if that ever becomes
  necessary, it is a separate decision (new ADR or amended SPEC-046).

### 2. Typography

Measure **computed** line-height (px), font-size (px), and font-family for each text
style, because tokens alone do not reveal what the browser or React Native renders.
Likely drift sources: Tailwind's `text-*` utilities carry their own line-heights;
components mix explicit `leading-*`; web fonts/fallbacks change metrics; React
Native's line-height handling differs from CSS; CJK/Arabic/Thai line boxes are taller
than Latin. Check at least:

- Body sizes 12, 14, 16px and one heading step, in both themes.
- Scripts: Latin, `zh-Hans`, Japanese (with ruby/phonetics), Arabic (RTL, diacritics),
  and a Latin-with-diacritics sample (Vietnamese).
- Web in more than one browser and mobile on a device, because the question is
  cross-browser/device consistency.
- Reader text where the user controls font size — line-height must scale with the
  chosen size.
- Not clipped diacritics, ruby readings, or descenders.

Target: one declared line-height per typography step, shared by web and mobile (with
platform differences documented if unavoidable). The normalized values and their
source of truth go in this spec or in ADR-0011's token table.

### 3. UI consistency (web ↔ mobile)

The Workbench uses the same section order and the same specimen list on both
platforms, so the review can compare: control height and padding, touch target size
(≥44px), border radius, spacing, icon size, text truncation, badge sizing, and
empty/disabled/selected states. Deliberate platform differences are recorded here;
everything else is a finding.

## Proposed instruments

### A. Usage inventory and contrast audit (automatic)

- A **pure, shared contrast function** (WCAG relative luminance, alpha compositing)
  and the **state → foreground/background matrix** live in `packages/shared`, next to
  the tokens, so the test and the Workbench use the same math. No React/RN imports
  (ADR-0003).
- A **test** iterates the matrix for both themes, applies the thresholds by text size,
  and fails on any below-threshold pair. The matrix includes the required states above
  — not just generic token pairs.
- An **inventory script** (or a checked-in report) extracts the color classes that
  actually produce those states from the component sources and flags non-semantic
  colors. This is how the raw yellow and level-palette findings above are made
  durable: the audit covers what components use, not only what tokens exist.
- Acceptance: the test runs under the normal test command; a regression (e.g. changing
  `highlightForeground`) fails it; the report lists each required state and its source.

### B. Design Workbench (dev-only, both platforms)

- **Web**: inside the normal provider tree at a language-scoped route so language
  context and theme providers work. Route: `/[l1]/[l2]/design`, gated per Decision 1.
- **Mobile**: a matching dev-only screen at `/(tabs)/(me)/design-workbench` with the
  same section order, entered from the About dialog's Links card behind `__DEV__`
  (the same place the tokenizer test link lives). Gated per Decision 1.
- **Sections**: Color (token pair swatches with live ratio, theme switch), Text states
  (a paragraph showing saved word, key term, translation highlight, muted translation,
  selected token, note badge, and level badges in Latin/CJK/Arabic samples),
  Typography (scale with computed line-height/font-size printed next to each style),
  Controls (buttons, inputs, tabs, badges in every state).
- **Must import the real components and classes** — never re-create their appearance
  on the Workbench, or it will drift from the app and give false confidence. Only the
  specimen data/sample text are shared.
- The Workbench shows computed contrast and computed line-height so the reviewer reads
  numbers, not impressions.
- Acceptance: reachable on both platforms in development; renders every required state
  in both themes; web and mobile show the same specimen order; a review pass does not
  require editing component files to create a state.

### C. Fixes found by the diagnosis

Token values, raw-color replacements, and line-height declarations changed in the
same task item as the finding (with web/mobile parity), or tracked as explicit
follow-ups if they touch a decision (e.g. SPEC-046 §1.4). Each fix re-runs the audit
test and the Workbench check.

### D. Optional visual regression (future)

Screenshot the Workbench at fixed viewport/theme on web (e.g. Playwright) and capture
the mobile screen on a fixed simulator/device; compare same-platform images over time.
Cross-platform screenshots are compared structurally (sections, token choices), not
pixel-for-pixel, since fonts and native rendering differ. Adding the tooling is a new
dependency and needs a decision.

## Tasks

Each task is one commit (docs-first workflow). Tasks 1–5 are required; Task 6 is
optional. Dependencies:

| # | Task | Depends on | Required |
|---|---|---|---|
| 1 | Usage inventory + contrast baseline | — | yes |
| 2 | Design Workbench — web | 1 | yes |
| 3 | Design Workbench — mobile | 1, 2 (shared specimen list) | yes |
| 4 | Color fixes | 1 (2/3 for visual check) | yes |
| 5 | Typography normalization | 1 (2/3 for review surface) | yes |
| 6 | Screenshot regression (optional) | 1–5 | no |

### Task 1 — Usage inventory and contrast baseline

**Status**: complete (2026-12-15) — baseline report at
[docs/audits/2026-12-15-visual-usability.md](../audits/2026-12-15-visual-usability.md).

**Goal**: find every pairing that produces a required state and measure it, without
changing any appearance yet.

**Deliverables**

- `packages/shared/src/contrast.ts` — pure WCAG helpers: relative luminance, alpha
  compositing over a surface, contrast ratio. No React/RN imports. Unit tests
  (e.g. `contrast.test.ts`) with known values.
- A shared **state matrix** (e.g. `packages/shared/src/visual-states.ts`): for each
  required state, the light and dark foreground/background (token name or raw class),
  the surface it sits on, and its text-size category. This is the single list Tasks
  2–5 read from.
- A report script (e.g. `scripts/audit-visual-states.mjs`) that prints each state ×
  theme × ratio × AA pass/fail and flags raw/hardcoded colors. Commit the baseline
  report under `docs/audits/` (or as an appendix to this spec; pick one).

**Done when**

- Every state in "What is diagnosed → Color" has a light pair and a dark pair, alpha
  compositing is applied, and each ratio is shown against the AA threshold.
- Raw/hardcoded color sources are listed with file paths and line numbers.
- The contrast-math unit tests pass (`npx vitest run` at the root).

**Verification**: unit tests + run the report. No UI and no build. The report records
failures without making the suite red; the enforcing test lands in Task 4.

### Task 2 — Design Workbench (web)

**Status**: complete (2026-12-15). Implemented at
`apps/web/src/app/[l1]/[l2]/design/page.tsx` with a shared section order
(`DESIGN_WORKBENCH_SECTIONS`). Verified in Brave in dark and light mode; the About
link was checked at `/en/ja/about`; production gating is covered by the
`design-workbench-gate` unit tests.

**Implementation note**: token states use the real `TokenSpan`, note badges use the
real `NoteBadge`, and controls use the existing Button/Switch/Tabs primitives. Level
badges are inline markup in the video/grammar surfaces (the Workbench uses their
production `level*Class` helpers and mirrors that markup). Task 7 later extracted the
web `Input` primitive (used by the reader search input and the Workbench) and
switched the tabs specimen to the production `TabbedPanel`.
The cross-tab theme ping-pong found while verifying this page was fixed
separately in [SPEC-143](143-cross-tab-theme-sync.md).

**Goal**: a dev-only page that renders the required states with the real web
components, in both themes, with numbers next to them.

**Deliverables**

- Route `apps/web/src/app/[l1]/[l2]/design/page.tsx`, inside the normal layout so
  language/theme providers work. `notFound()` when `NODE_ENV === 'production'`.
- Sections, in this order: **Color**, **Text states**, **Typography**, **Controls**.
  Same section order used by Task 3.
- Specimen data (sample text per script, state list) read from the shared matrix;
  section/state ordering comes from one shared list.
- Color ratio computed with the Task 1 function; typography shows the computed
  line-height/font-size from `getComputedStyle` for each style.
- Real components only: token renderer/highlight styles, translation styles, level
  badges, note badges, and existing control primitives. No copied class strings.
- About-page link row in `apps/web/src/components/about/about-content.tsx`, rendered
  only when `NODE_ENV !== 'production'`; label through a new `translations.csv` key
  (all 18 locales, then `node scripts/sync-translations.mjs csv-to-json`).

**Done when**

- In development the route shows all four sections in both themes; every required
  state is rendered by its real component.
- Typography section prints computed values; Color section prints ratios.
- Production gating is covered by a test of the gate helper and/or verified in a
  production build (the build check needs explicit consent).
- The About link appears only in development.

**Verification**: `npx turbo typecheck`, ESLint on changed files, web tests, and the
page in Brave (light and dark). If this task changes global CSS or build tooling,
`npm run build:check -w apps/web` with explicit consent.

**Web review layout (approved 2026-12-29).** Track the implementation and
device comparisons in [SPEC-160](160-web-redesign-and-mobile-parity.md).
Apply [SPEC-046 §4](046-brand-design-primary-color.md#4-applying-brand-tokens-code)
to the existing diagnostic page. Provide in-page links to the widget gallery
and the four shared sections. Keep the controls for choosing a widget and its
state beside the live preview on wide screens and above it on small screens.
Confine any overflow of a fixed-size preview to the preview itself. Keep the
surface comparison separate from the AA results for text. Show the two
existing text palettes together and keep computed values readable on narrow
screens. Include a control comparison with both palettes visible
at once. Stack the two panels on phones. Use the real controls with local
demo state, including keyboard focus, search, clearing and selection. Neither
panel writes preferences or initiates a search. Only the page-level theme
switch changes the actual theme (SPEC-143). Keep the production gate intact.

#### Workbench navigation and controls · 2026-12-30

The owner requested equivalent navigation and examples on native. The web
sidebar links to five headings in one document. Mark the current destination
as the reader moves through the page. On native, show one section at a time
with a persistent tablet sidebar or a checked native menu on narrow screens.
Keep the existing navigation stack, swipe back, theme preference and dev
gates. Preserve local selections while switching sections.

| Destination | What to compare on both platforms |
| --- | --- |
| Dashboard | All shared widget and size combinations, live, loading and empty states, surface ratio and independent scrolling for oversized previews |
| Color | Every platform pair, resolved swatches, class hints, thresholds and AA verdict for the current scheme |
| Text states | Both scoped palettes, tokens, translations, playback, collocation widths, note badges and level treatments |
| Typography | Nine size steps, script samples and Japanese ruby. Use browser metrics on web and the applied token mapping on native |
| Controls | Independent light and dark search, clear, levels, Kids, exclusion switch and reset. Show button variants and sizes, pressable cards, plain and search inputs, language segments, tabs, badges, and enabled and disabled switches in the current scheme |

### Task 3 — Design Workbench (mobile)

**Status**: complete (2026-12-15) — verified on the iPad 10 (iPad13,18, iPadOS
27.2.1) with the tracked Appium CLI. The app was relaunched against the recorded
Metro host to load the current JS; the About → 设计工作台 link opened the screen.
All four sections rendered in the device's Chinese UI. Light and dark were checked
with a single Settings theme switch each way, then the saved theme was restored to
dark and the app returned to Explore. No app rebuild was needed for this JS-only
screen. Typecheck and unit tests pass.

**Implementation note**: the mobile screen uses `PlainTokenSpan` (the real token
renderer), `NoteBadge`, the translation inline-markdown renderer,
`levelBgClass`/`levelSubtle*`/`levelPillClass`, `Button`/`Input`/`Switch`, and
`TabbedPanel`. The state-label mapping moved to `VISUAL_STATE_LABEL_KEYS` in shared;
the shared `typography.lineHeightForStep` map and its web/mobile Tailwind wiring
landed in Task 5. The screen follows `useColorScheme()` and never changes the saved
theme.

**Goal**: the same specimens on React Native, so the two platforms can be compared
side by side.

**Deliverables**

- Route `apps/mobile/app/(tabs)/(me)/design-workbench.tsx`, registered in the
  `(tabs)/(me)/_layout.tsx` stack. Guard with `__DEV__`; in non-dev it must not
  render or be linked.
- Use the same Dashboard gallery and four diagnostic sections as Task 2.
  The shared order and translation keys drive the navigation on both platforms.
  See the navigation amendment in Task 2.
- Real mobile components: `TokenizedText`/span rendering, translation styles, level
  badges, note badges, existing `@rn-primitives`-based controls.
- Color ratios from the Task 1 function; typography shows the applied line-height and
  font-size (px) from the shared mapping, with the visual specimens.
- About → Links entry behind `__DEV__` in
  `apps/mobile/components/about/AboutDialog.tsx`; reuse the Task 2 translation key.

**Done when**

- Sections and order match the web Workbench; every state is a real component.
- On a non-dev build the screen and entry are absent (`__DEV__` false).
- Verified on the iPad 10 per ARCH-028.

**Verification**: `npx turbo typecheck`, mobile tests relevant to touched files,
ESLint, and the screen on the device (light and dark). No native build unless one is
already available — a build needs explicit consent.

### Task 4 — Color fixes

**Goal**: every required state passes AA in both themes and uses only semantic
tokens.

**Status**: complete (2026-12-15) — all 55 pairs / 110 theme checks pass AA and no
required pair uses a raw color; see the
[post-fix report](../audits/2026-12-15-visual-usability-after.md). Web verified in
Brave and mobile on the iPad 10 (both themes); isolated web build check passed.

**Implementation notes**

- Tokens: dark `highlightForeground` raised to `274 60% 72%` (4.80:1);
  `mutedForeground` set to `215 14% 43%` light / `215 14% 59%` dark (4.72:1 /
  4.76:1 on `muted`); new solid `savedWord` tokens (`48 100% 94%` light /
  `48 15% 25%` dark); new `level1`–`level7` fills and theme-aware
  `level1Text`–`level7Text` subtle-text tokens. The selected-token foreground now
  uses `highlightForeground` over `primary/20` (6.26:1 light / 6.42:1 dark).
- Web `globals.css` and `tailwind.config.ts` expose the new variables/colors;
  mobile `global.css`/`tailwind.config.js` were regenerated with
  `npx tsx scripts/build-tokens.mts`.
- Web and mobile `level-colors` helpers now return semantic classes; the video
  card, level filter, video meta, Workbench, and token spans use them.
  `bg-yellow-200/25` and `bg-yellow-200/20` are gone from the saved-word paths;
  selected-token text uses `text-highlight-foreground`.
- Task 7 extends the subtle level-badge variant to mobile (the Task 1 matrix scoped
  it web-only) and makes mobile `VideoMeta` use the same subtle tokens. The legacy
  hex palettes (`LEVEL_HEX_COLORS` / `LEVEL_TEXT_HEX_COLORS` in `levels.ts`) remain
  for the learning-path rail/headings and Chrome extension dictionary cards.
  Web and mobile dictionary cards now use the subtle badge variant. The mobile
  save button uses the active theme's foreground for its icon and spinner,
  matching its label in both themes. See ADR-0011 § Level badge palette for
  the semantic-palette/legacy-palette split.
- Added the enforcing AA test in `packages/shared/src/visual-states.test.ts`.
  Shared tests and typecheck pass; the web build check passed.
- Device note: the app loaded the current bundle via the tracked relaunch, the
  Workbench Color section showed all rows passing in dark and light, and the
  original dark theme was restored. No app rebuild.

**Deliverables**

- Dark-mode highlight: raise the pair to at least 4.5:1 (the token note says 72%
  foreground reaches 4.80:1); adjust light mode only if needed.
- Muted-on-muted: fix the ≈4.2:1 pair in both themes (change the token or the surface
  usage, whichever keeps the intended hierarchy).
- Saved-word highlight: replace `bg-yellow-200/25` (web) and `bg-yellow-200/20`
  (mobile) with semantic token(s) whose rendered color is identical on both
  platforms and theme-aware (solid per theme, no opacity blend).
- Level badges (solid/filter-pill palette, subtle): replace the raw palette classes and hex
  fallbacks with semantic tokens that pass AA for the actual small bold text sizes.
  This is the Task 4 migration from Decision 5, not a separate initiative.
- Update `packages/shared/src/tokens.ts`, the web CSS variables in
  `apps/web/src/app/globals.css`, and regenerate the mobile files with
  `npx tsx scripts/build-tokens.mts`.
- Add the **enforcing test**: the state matrix must pass AA in both themes; a
  regression fails the suite. Update the report and the Starting evidence numbers.

**Done when**

- The audit report shows all required pairs passing AA; the enforcing test is green.
- No raw palette class or hex remains in the touched state paths.
- The same states render the same colors on web and mobile in both themes.

**Verification**: unit tests; web in Brave (light/dark); mobile on the iPad 10
(light/dark); token regeneration script. Because global CSS changes,
`npm run build:check -w apps/web` is required with explicit consent.

### Task 5 — Typography normalization

**Goal**: one declared line-height per typography step, verified from rendered
values, including reader text.

**Status**: complete (2026-12-15) — one declared line height per step on web and
mobile, the Workbench shows all nine steps plus multi-script and Japanese-ruby
samples, and reader scaling is covered by tests. Verified in Brave, Safari
27.0.1 (via Safari's built-in `safaridriver --mcp` server), and on the iPad 10.

**Implementation notes (2026-12-15)**

| Step | Font size | Line height | Ratio |
|---|---|---|---:|
| `xs` | 12px (0.75rem) | 16px (1rem) | 1.33 |
| `sm` | 14px (0.875rem) | 20px (1.25rem) | 1.43 |
| `base` | 16px (1rem) | 24px (1.5rem) | 1.50 |
| `lg` | 18px (1.125rem) | 28px (1.75rem) | 1.56 |
| `xl` | 20px (1.25rem) | 28px (1.75rem) | 1.40 |
| `2xl` | 24px (1.5rem) | 32px (2rem) | 1.33 |
| `3xl` | 30px (1.875rem) | 36px (2.25rem) | 1.20 |
| `4xl` | 36px (2.25rem) | 40px (2.5rem) | 1.11 |
| `5xl` | 48px (3rem) | 48px (3rem) | 1.00 |

- **Mapping and wiring**: `typography.lineHeightForStep` in
  `packages/shared/src/tokens.ts` covers every `typography.fontSize` step. Web
  `tailwind.config.ts` imports the shared map and emits `[size, { lineHeight }]`
  entries; the mobile generator (`scripts/build-tokens.mts`) emits the same
  entries into `apps/mobile/tailwind.config.js` and throws if a step is missing.
  `5xl` uses `3rem` (48px), equivalent to Tailwind's unitless `1` at the 3rem
  font size.
- **Workbench**: both platforms now show all nine `text-*` steps. A shared
  `VISUAL_RUBY_SAMPLE` adds a Japanese ruby specimen using reader leading (web
  `leading-relaxed`; mobile `RubyText` with `readerLeadingPx(0, 1.625)` = 26px).
  Latin, `zh-Hans`, Japanese (with ruby), Arabic (RTL), and Vietnamese samples
  render without clipped diacritics or readings.
- **Intentional `leading-*` overrides** (kept and documented): reader/user
  content uses `TokenizedText`'s user leading and reader HTML/EPUB
  `leading-relaxed`; compact chrome uses `leading-none`/`leading-snug` for
  single-line badges and helper text; code/markdown blocks use
  `leading-relaxed` for readability. The audited Workbench type rows carry no
  `leading-*` override, so their computed line heights come from the step map.
  *(Amended by Task 11: block-level `TokenizedText` now emits explicit rounded
  px leading from the zoomed font size, and ruby mode adds the shared reading
  band; the EPUB `leading-[2.25]`/`leading-[2]` ruby estimates were replaced by
  the computed ruby pitch.)*
- **Reader scaling**: existing `readerLeadingPx(zoom, leading)` and
  `TokenizedText` leading already scale with the user font-size setting; added
  `apps/web/src/lib/reader-layout.test.ts` (line pitch, padding, font-size zoom,
  leading change) and `packages/shared/src/tokens.test.ts` (mapping coverage and
  invariants). Mobile uses the same formula with `textScale`. *(Amended by
  Task 11: `TokenizedText` block leading is explicit px computed from the zoomed
  font size and matches mobile's rounding.)*
- **Verification**: typecheck 7/7; shared and reader tests pass;
  `npm run build:check -w apps/web` passed. Brave and Safari 27.0.1 LAN-origin
  Workbench computed line heights — `xs` 12/16, `sm` 14/20, `base` 16/24,
  `lg` 18/28, `xl` 20/28, `2xl` 24/32, `3xl` 30/36, `4xl` 36/40, `5xl` 48/48 —
  match the table, and both compiled `.text-5xl` with `line-height: 3rem`,
  proving the map is consumed. Latin, `zh-Hans`, Japanese with ruby, Arabic
  (RTL), and Vietnamese samples render without clipping in both engines. Safari
  was driven through its built-in `safaridriver --mcp` server after enabling
  Safari Settings → Developer → Allow remote automation, under the user's
  explicit permission; the Workbench tab was closed afterwards. The iPad 10
  Workbench shows the same nine step values and the ruby specimen. The original
  dark theme was left in place and the app returned to Explore; the Appium
  session ended and server stopped. No native rebuild. Reader scaling is covered
  by unit tests; it was not separately exercised on the device.

**Deliverables**

- Add the per-step line-height mapping to `packages/shared/src/tokens.ts` (the
  existing `lineHeight` scale alone does not bind it to `fontSize` steps) and consume
  it in the web Tailwind config and the mobile Tailwind config via the token
  generator.
- Normalize conflicting `leading-*` overrides on the audited styles; keep intentional
  overrides documented.
- Reader/user-content text: line-height derived from the user's font-size setting so
  it scales; UI chrome uses the step mapping.
- Document the normalized values in this spec (or the token table in ADR-0011).

**Done when**

- Computed web line-height matches the declared mapping per step in at least two
  browsers; mobile uses the same mapping on device.
- Latin, `zh-Hans`, Japanese with ruby, Arabic (RTL), and Vietnamese samples show no
  clipped diacritics or readings.
- Reader text line-height scales with the font-size setting.

**Verification**: Workbench in Brave and Safari 27.0.1 and on the iPad 10; unit
tests for the mapping/token invariants; `npm run build:check -w apps/web` with
explicit consent if global CSS or Tailwind config changes.

### Task 6 — Screenshot regression (optional, deferred)

Only after Tasks 1–5. Capture the Workbench at a fixed viewport/theme on web (e.g.
Playwright) and on a fixed simulator/device for mobile; compare same-platform images
over time. Cross-platform comparison stays structural (sections, token choices), not
pixel-for-pixel. This adds a dependency and device assumptions, so it starts only
with an approved dependency decision (new ADR per the docs-first workflow).

### Task 7 — Workbench parity and shared control consistency

**Status**: complete (2026-12-15) — the Workbench now shows the same design
elements and order on both platforms; mobile shares the web control styling and
the subtle level badge is a real mobile state. Verified in Brave and on the
iPad 10 (both themes).

**Goal**: both Design Workbenches show the same design elements in the same order,
and the shared control primitives render consistently across platforms. The web
controls are the visual reference; mobile aligns to them, except where a platform
constraint makes a difference unavoidable.

**Deliverables**

- Mobile shows the web-only elements: subtle level badges in Color, Text states,
  and Controls; Button `xs`/`sm`/`lg`/`icon` size specimens; the same Button variant
  order; and the same tab component/container treatment.
- Mobile production uses the subtle level tokens in `VideoMeta` (replacing the
  primary tint), so the subtle level badge is a real state on both platforms, not
  just a Workbench specimen. Add the mobile subtle pairs to the shared matrix and
  audit report.
- Align shared control styles to web: level-filter pill padding/typography; Button
  radius, sizes, and destructive/outline/ghost token classes; a real web `Input`
  primitive (extracted from the reader search input) with mobile `Input` matched to
  it; mobile `TabbedPanel`/tabs matched to web's pill-tab bar; both Workbenches use
  `TabbedPanel` for the tabs specimen.
- Document deliberate platform differences in this spec: the web theme switch vs
  mobile following the system scheme, hover/focus vs press interaction states,
  shadow/elevation rendering, and the mobile tab label-adaptation rule.

**Done when**

- Both Workbenches show the same sections, specimens, and order in both themes;
  the mobile Color audit includes the subtle level pairs.
- No web-only design element remains in the Workbench unless it is documented here
  as a deliberate platform difference.
- The shared control primitives use the same tokens and visual classes on both
  platforms; new web Input primitive is used by the reader search input and the
  Workbench.
- Typecheck, lint, tests, and the Workbench audit report are green; web verified in
  Brave and mobile on the iPad 10 (light/dark), including key production surfaces
  touched by the primitive changes.

**Implementation notes (2026-12-15)**

- **Workbench coverage**: mobile Color, Text states, and Controls now include the
  subtle level badges; both Workbenches show the same Button variants in the shared
  order (`DESIGN_WORKBENCH_BUTTON_VARIANTS`), the `xs`/`sm`/`lg`/`icon` sizes
  (`DESIGN_WORKBENCH_BUTTON_SIZES`), the same Inputs, the production `TabbedPanel`
  for tabs, and the same badges/switches. The ruby specimen label now shows the same
  `26px` reader leading on both platforms.
- **Level badges**: mobile `level-colors.ts` exports `levelBgClass`,
  `levelSubtleBgClass`, `levelSubtleTextClass`, `levelSubtleClass`, and
  `levelPillClass`; `VideoMeta` now renders the subtle variant with the level
  tokens instead of the primary tint. The shared matrix gained the seven mobile
  subtle pairs: **62 pairs / 124 checks** all pass in
  [the parity report](../audits/2026-12-15-visual-usability-parity.md). Mobile
  level-filter pills and the Workbench pill use web's `px-3.5 py-1.5 text-sm
  font-medium` sizing. Task 8 later removed the duplicate `levelPillClass` color
  mapping; active pills now use `levelBgClass` + `text-primary-foreground` and
  the shared palette is audited once under solid.
- **Button**: mobile now matches web's base `rounded-lg`, `xs`/`sm`/`lg`/`icon`
  sizes, `lg` `px-8`, full destructive token in dark mode, `border-input` outline,
  and no dark-only ghost/outline overrides. `buttonTextClass(variant, size)` keeps
  existing callers working and gives `xs` a `text-xs` label.
- **Input**: new `apps/web/src/components/ui/input.tsx` (`h-9 rounded-md border-input
  bg-background text-sm shadow-sm` with the primary focus ring) is used by the
  reader search input and the Workbench. Mobile `Input` matches the height, radius,
  border, text size, weight, and token classes; its default placeholder color is
  now theme-aware.
- **Tabs**: mobile `TabbedPanel` now renders the web pill bar (`bg-muted` rounded
  list, active `bg-background` trigger, inactive muted text, `bg-card`/`border`
  container); `DictionaryEntryTabs` overrides the container when embedded, and
  `TranscriptQueuePanel` uses the default divider. Both Workbenches use
  `TabbedPanel`. Web triggers fill equal width; mobile keeps content-sized triggers
  so its label-adaptation logic never truncates the active label (documented
  platform difference).
- **Deliberate platform differences**: the web Workbench header has a theme switch
  while mobile follows the system/app color scheme; web uses hover/focus states
  while mobile uses press (`active:`) states; shadows/elevation remain native
  per-platform; mobile tab triggers are content-sized for label adaptation.
- **Verification**: forced typecheck 7/7; ESLint clean on changed web files;
  26 test files / 268 tests pass (`visual-states.test.ts` now asserts the web and
  mobile state-variant sets match). Brave LAN-origin Workbench checked in dark and
  light: Button sizes 32/36/40/44px with matching radii, Inputs 36px/6px with
  matching light/dark surfaces, `TabbedPanel` container/pill bar, and the
  solid/subtle/pill badges; no error overlay. iPad 10 checked in the Workbench
  (both themes), Explore (level-filter pills and cards), and the watch screen's
  **信息** tab (the subtle `CEFR B1` badge and the new `TabbedPanel` tabs). The
  original dark theme was restored and the app returned to Explore; the Appium
  session ended and the server was stopped. No native rebuild. This is a
  component-only change, so no production build check was required.
- **Known follow-ups**: the web `Input` primitive is not yet adopted by the other
  bespoke web `<input>` call sites; mobile `Textarea` has no web counterpart and is
  not shown in the Workbench; the destructive button's light-mode white-text
  contrast remains **3.78:1** (unchanged from web, outside the Task 1 matrix; mobile
  now matches it).

### Task 8 — Consolidate solid and filter-pill level colors

**Status**: complete (2026-12-15) — web verified in Brave and the iPad 10 visual
pass completed on retry. Follow-up found while reviewing the Task 7 Workbench: the
solid badge and active level-filter pill rendered the same fill and foreground, so
the pill color was audited twice.

**Goal**: define the level palette once. Solid video-card badges and active
level-filter pills use the same `levelN` fill with `primary-foreground`; the
filter pill's rounded shape, padding, and text size are layout/interaction
variants, not a separate color variant.

**Deliverables**

- Remove the duplicate `levelPillClass` / `PILL_CLASSES` color mapping on web and
  mobile; active filter pills use `levelBgClass` + `text-primary-foreground`.
- Keep the pill shape in the Workbench Text states and Controls as a layout
  specimen labeled `levelBgClass · filter pill`; merge the solid and pill color
  audit into one solid pair per level.
- Remove the web/mobile pill pairs from the contrast matrix and regenerate the
  audit report; keep the historical reports intact.
- While touching the filter pill classes, fix the web selected "All" pill to use
  the same `bg-primary` / `text-primary-foreground` treatment as mobile.

**Done when**

- One palette/helper drives solid badges and active filter pills on both
  platforms; no duplicate pill color rows remain in the Color section.
- Pill shape/size remains visible in Text states and Controls on both platforms.
- Typecheck, lint, tests, and the report are green; web and iPad 10 verified.

**Implementation notes (2026-12-15)**

- Removed the duplicate `levelPillClass` / `PILL_CLASSES` mapping from the web and
  mobile `level-colors` helpers. Active level-filter pills now use `levelBgClass`
  + `text-primary-foreground`, the same fill/foreground as solid video-card
  badges. While touching the web filter, the selected "All" pill was aligned to
  `bg-primary text-primary-foreground` (mobile's treatment).
- The Workbench Text states and Controls keep the filter-pill shape/size as a
  layout specimen labeled `levelBgClass · filter pill`; the Color section no
  longer duplicates the palette as a separate pill row. Both badges use the same
  computed fill/foreground (e.g. level 4: `rgb(186, 23, 23)` + white in dark).
- Removed the web/mobile pill pairs from the shared matrix. The
  [consolidated report](../audits/2026-12-15-visual-usability-consolidated.md)
  shows **48 pairs / 96 checks, 96 pass, 0 fail, 0 raw colors**; the Task 4 and
  Task 7 snapshots remain in `docs/audits/`.
- **Verification**: forced typecheck 7/7, ESLint clean, 268 tests pass, docs check
  clean. Brave Workbench (dark, localhost session): Color section lists Solid,
  Subtle, and grammar level rows only; Text states pill row is labeled
  `levelBgClass · filter pill` and its samples use `bg-levelN` + white; computed
  fill matches solid; no error overlay. Explore's active level pill and selected
  "All" pill use the shared policy classes.
- **iPad 10 retry**: two WDA attempts initially failed with `Timed out while
  enabling automation mode` (device connected and booted, Developer Mode enabled);
  after the user unlocked the device, the tracked helper started a session. In
  dark mode the Workbench Color section listed Solid/Subtle/grammar level rows
  only, the Text states pill row was labeled `levelBgClass · filter pill`, and
  Explore's active `CEFR B1` pill retained its level fill. The original theme and
  Explore screen were left in place; the Appium session ended and the server was
  stopped. Task 8's changes are theme-neutral; Task 7 covered both themes for the
  same pill tokens/classes.

### Task 9 — Tune level-1 and level-3 solid fills toward legacy gold/orange

**Status**: complete (2026-12-15) — requested because levels 1 and 3 should look
like the familiar gold/orange badges while still clearing 4.5:1 with white text.

**Goal**: move `bg-level1` and `bg-level3` closer to the legacy gold (`amber-500`
hue/saturation) and orange (`orange-600` hue/saturation), using the lightest
lightness that keeps white text at or above 4.5:1, and improve the visual separation
of level 3 from level 4.

**Values**

- `level1`: `38 92% 33%` (was `40 90% 30%`; ≈ `#a26907`). Legacy amber hue/saturation
  retained; white contrast **4.61:1**.
- `level3`: `21 91% 41%` (was `20 85% 38%`; ≈ `#c84c09`). Legacy orange hue/saturation
  retained; white contrast **4.67:1**. It is brighter and more saturated than level 4
  (`0 78% 41%`), improving their separation.
- Both values apply in light and dark themes; `level1Text` / `level3Text` stay
  unchanged and the subtle pairs remain above AA.

**Deliverables**

- Update `packages/shared/src/tokens.ts`, `apps/web/src/app/globals.css`, and
  regenerate `apps/mobile/global.css` via `npx tsx scripts/build-tokens.mts`.
- Regenerate the consolidated audit report; verify all pairs still pass.
- Verify Workbench/level badges on web and the iPad 10 in both themes; run the
  required web build check because global CSS changes.

**Done when**

- Levels 1 and 3 use the tuned gold/orange values in both themes on both platforms;
  the contrast report and enforcing test are green.
- Web and iPad 10 verified in light and dark, including the Workbench level rows.

**Implementation notes (2026-12-15)**

- Updated `level1` and `level3` in both light and dark semantic maps in
  `packages/shared/src/tokens.ts`, the web CSS variables in
  `apps/web/src/app/globals.css`, and the generated mobile `global.css` via
  `npx tsx scripts/build-tokens.mts`. `level1Text` / `level3Text` were unchanged;
  the subtle pairs still pass (level 1: 5.75:1 light / 11.24:1 dark; level 3:
  5.74:1 light / 8.33:1 dark).
- The regenerated
  [consolidated report](../audits/2026-12-15-visual-usability-consolidated.md)
  shows level 1 at **4.61:1** and level 3 at **4.67:1** against white in both
  themes; all 48 pairs / 96 checks pass with 0 raw colors.
- **Web verification (Brave)**: both `:root` and `.dark` expose `--level1: 38 92%
  33%` and `--level3: 21 91% 41%`; the Workbench Color rows show 4.61:1 / 4.67:1;
  rendered solid badges compute to `rgb(162, 105, 7)` and `rgb(200, 76, 9)` with
  white text; no error overlay. The localhost theme was not toggled during this
  check.
- **iPad 10**: relaunched to the current bundle; Workbench Color rows show the same
  ratios, and the rendered `levelBgClass`, `levelSubtleClass`, and filter-pill
  badges show the tuned gold/orange in both dark and light themes (level 3 is
  clearly more orange and lighter/more saturated than the level 4 red). Original
  dark theme restored and the app returned to Explore; Appium session ended and
  server stopped.
- **Checks**: 268 tests pass; typecheck 7/7; `npm run build:check -w apps/web`
  passed (global CSS change); `npm run check:docs` and `git diff --check` pass.

### Task 10 — Align `bg-level6` with the theme primary

**Status**: complete (2026-12-15) — keep the existing primary color and make the
level-6 badge use the same color in each theme.

**Goal**: `bg-level6` maps to the current primary token per theme rather than the
older magenta fill, so level 6 reads as the brand purple on both platforms.

**Values**

- Light: `level6 = 274 60% 38%` (same as `primary`; white text **8.88:1**).
- Dark: `level6 = 274 60% 46%` (same as `primary`; white text **6.92:1**).
- `level6Text` is unchanged; its subtle pairs still pass in both themes.

**Deliverables**

- Set `level6` to the theme primary in `packages/shared/src/tokens.ts`; add an
  invariant test that `level6 === primary` in both themes.
- Update the web CSS variables and regenerate the mobile CSS via
  `npx tsx scripts/build-tokens.mts`.
- Regenerate the consolidated report; verify Workbench level-6 rows and rendered
  badges on web and the iPad 10 in both themes; run the web build check.

**Done when**

- `bg-level6` renders identically to the theme primary on web and mobile, with AA
  contrast and all 48 pairs / 96 checks passing.
- Types, tests, report, and web/iPad light+dark verification are green.

**Implementation notes (2026-12-15)**

- `lightSemantic.level6` is now `274 60% 38%` (= `lightSemantic.primary`) and
  `darkSemantic.level6` is `274 60% 46%` (= `darkSemantic.primary`). The primary
  tokens themselves were not changed. `level6Text` stays as the subtle-badge text
  token; its pairs pass at 7.68:1 (light) and 7.77:1 (dark).
- Added a `tokens.test.ts` invariant asserting `level6 === primary` in both themes.
- Updated web `globals.css` and regenerated mobile `global.css` via
  `npx tsx scripts/build-tokens.mts`. The
  [consolidated report](../audits/2026-12-15-visual-usability-consolidated.md)
  shows level 6 solid at **8.88:1** (light) / **6.92:1** (dark); all 48 pairs / 96
  checks pass.
- **Web verification (Brave)**: `:root` and `.dark` rules expose the same values
  for `--level6` and `--primary` (`274 60% 38%` / `274 60% 46%`); the Workbench
  Color row shows 6.92:1 in the current dark theme; the rendered level-6 badge and
  the primary NoteBadge compute to the same `rgb(127, 47, 188)`. No error overlay;
  the localhost theme was not toggled during the check.
- **iPad 10**: Relaunched to the current bundle. Workbench Color rows report 6.92:1
  dark / 8.88:1 light (subtle 7.77:1 / 7.68:1), and the rendered `levelBgClass`,
  `levelSubtleClass`, and filter-pill badges show level 6 as the brand purple
  (`rgb(127, 47, 188)` dark / `rgb(105, 39, 155)` light) matching the primary
  NoteBadge. Original dark theme restored and the app returned to Explore; Appium
  session ended and server stopped.
- **Checks**: 269 tests pass; typecheck 7/7; `npm run build:check -w apps/web`
  passed; `npm run check:docs` and `git diff --check` pass.

### Task 11 — Cross-browser/device line spacing for long tokenized text

**Status**: complete (2026-12-15) — ruby-on lines reserve the reading band
uniformly across browsers and devices; ruby-off lines keep the base leading.

**Goal**: long tokenized text renders one line pitch for every ruby language and
one (shorter) pitch for every ruby-off language, identically in Brave, Safari,
and on the iPad 10.

**Instrument**: the existing About → *Tokenizer Test* long samples on web and
mobile, at the default 16px text size / 1.625 line spacing. No new test page and
no new tokenizer-page feature: the page already renders the production
`PaginatedReader` + `TokenizedText` + native ruby, so a second harness would
duplicate that path and drift. (The web tokenizer card's headings were aligned
to the reader's `inheritSize` scaling so the test surface measures the same
heading geometry as the readers and mobile; nothing was added to the page's
controls.)

**Expected values** (shared formula: `readingSize = max(8, round(fontPx × 0.55))`,
`band = round(readingSize × 1.2) + 2`, `base = round(fontPx × leading)`):

- 16px × 1.625: base **26px**, reading **9px**, band **13px** → ruby pitch
  **39px**; ruby-off/non-ruby **26px**.
- 24px heading × 1.625: base **39px**, reading **13px**, band **18px** → ruby
  pitch **57px**; 20px heading: base **33px**, band **15px** → **48px**. Ruby-off
  headings keep the base leading.

**Measured drift before the fix** (long samples, 16px × 1.625):

- **Brave (Chromium)**: every ruby-on language stayed at **26px** (the reading
  band was not reserved; readings crowded the previous line). Non-ruby **26px**.
- **Safari**: browser-native ruby growth made each ruby language different —
  ja 27.8, ko 29.7, ru 30, ar 30.4, th 32.5, zh/yue/hi 34.7px; non-ruby **26px**.
  Neither browser matched the other, nor the mobile formula.
- **iPad 10**: a ruby paragraph pinned to 39px produced a native line-grid pitch
  of **37px** (pin 41 → 39px; pin 26 → 24px) because iOS TextKit lays ruby
  paragraph lines out `rubyBaseTextOffset` (2px) shorter than the pin. Non-ruby
  text rendered at **26px**.
- **Ruby off (Safari, Japanese phonetics turned Off and restored)**: **26px**
  with no `<rt>`; restoring ruby returned 39px.

**Implementation**:

- Added shared [`packages/utils/src/ruby-layout.ts`](../../packages/utils/src/ruby-layout.ts)
  (reading size/band/pitch maths, tests in `ruby-layout.test.ts`). Mobile
  `apps/mobile/lib/ruby-layout.ts` uses it; web
  `apps/web/src/lib/tokenized-line-height.ts` uses it.
- **Web `TokenizedText`** emits an explicit `line-height`: rounded px for normal
  blocks (matching mobile) and an equivalent em+px expression for `inheritSize`
  headings (within ~0.2px of the rounded px pitch). Ruby mode is gated on
  `isPhoneticsEligible(l2Code)` + `phonetics.show === 'ruby'` + the component's
  `phonetics !== false` override; `word`/off reserve nothing. The same style
  applies to loading/plain states, so a paragraph does not jump when readings
  arrive.
- **Web pagination mirrors** (notes/web reader, EPUB, PDF, tokenizer cards) get
  the same ruby pitch via `measureRubyLineHeightRatio`; the old EPUB
  `measure-ruby-all` (`leading-[2.25]`) / `measure-ruby-hard` (`leading-[2]`)
  estimate classes were removed. Each reader's `measureNonce` now includes ruby
  mode and leading so a phonetics change re-paginates.
- **Web Korean byeonggi/Hanja annotations** (`text-[0.55em]`) get `leading-none`;
  their inherited 39px line-height on an 8.8px inline box had inflated Korean
  line boxes by 2px (41px). This is independent of ruby and also fixes other
  small inline annotations.
- **iOS native paragraph pin** (`apps/mobile/lib/native-ruby-line-pin.ts`, used
  by `RubyText.tsx`): the native paragraph view receives `linePitch + 2` on iOS
  only, so the rendered line pitch equals the JS `linePitch` (`readingSlotLineHeight=41`
  → `line-grid-tk2` 39px). Android's `LineHeightSpan` pin already lands on the
  requested height and is unchanged. JS-only change — no native rebuild.
- **Web tokenizer headings** now use `inheritSize` for heading blocks and the
  same heading zoom as the reader, so the test page's heading pitch matches the
  reader and mobile's heading scale.

**Verification (2026-12-15)**:

- **Brave** (localhost, dark, long samples ON): all nine ruby cards (zh, ja,
  ko, ru, ar, yue, hi, th, he) compute `line-height: 39px`, and measured row +
  reading pitch is **39px** (zh/ru 7 lines, ja/th 6, ko/ar/yue/he 5, hi 4; block
  height = lines × 39). All ten non-ruby cards (en, fr, de, es, vi, tr, it, id,
  nl, pt) compute and render **26px**. Minimum reading-to-previous-base gaps for
  ruby cards with readings were **8.5–14.5px** (no overlap); Hebrew has no
  `<rt>` in the sample, and ruby mode still reserves 39px.
- **Safari** (Mary test account, fresh `safaridriver --mcp` session): the same
  twenty cards measured — ruby `line-height: 39px` / pitch 39px, non-ruby
  **26px**; the explicit pitch overrides Safari's browser-native ruby growth.
  Ruby-off: Settings → Display → Show Phonetics → Off for Japanese made the
  card **26px** with 0 `<rt>`; restoring **On top of word** returned **39px**
  with readings.
- **iPad 10** (long samples ON, dark, 16px × 1.63): after the iOS pin
  compensation, `line-grid-tk2` reports **39px** for every ruby body paragraph
  (native `readingSlotLineHeight=41`) and **57px / 48px** for the 24px / 20px
  ruby headings. Pixel measurement: Chinese reading/base rows are 78px (39pt)
  apart in both short and long samples; the long-sample Chinese card's reading
  tops repeat at 78px. Non-ruby cards render through RN `Text` at **26pt**:
  Spanish and Turkish body frames are 338pt for 13 lines, Italian 260pt for 10
  lines; the Turkish long-sample base-row pitch measures ~52px (26pt). The
  long-sample toggle was restored to off; the app was relaunched to Explore;
  Appium and the device console capture were stopped.
- **Checks**: targeted tests (ruby-layout, native pin, tokenized line-height,
  mobile ruby-layout) all pass; full vitest 2359/2360 with one unrelated
  fixture failure (`apps/web/src/lib/ebook-shelf.test.ts` expects a missing
  `tmp/testing-assets/epub/es/2012…` file); `tsc` typecheck 7/7;
  `npm run build:check -w apps/web` passed; ESLint on the changed web files: 0
  errors (14 pre-existing warnings); `npm run check:docs` and `git diff --check`
  pass.

**Known gaps / not covered**:

- Android was not device-tested; its pin code is unchanged (the shared JS
  formula already matches its `LineHeightSpan` semantics).
- Ruby-off for a ruby-eligible language on the iPad was not toggled because
  Settings is per active L2 (Spanish); non-ruby cards were verified at 26pt and
  the web ruby-off path was verified in Safari. iOS serif (`typeFace: serif`) was
  not re-tested (system font verified).
- The ruby↔base gap itself remains font-metric dependent; this task normalizes
  line pitch only. Web `inheritSize` headings use an em calc (56.84px at 24px)
  versus mobile's rounded 57px — a sub-pixel difference; body text is exact px.
- Task 6 (optional screenshot regression) remains deferred.

**Done when**: ruby-on and ruby-off long tokenized line pitch is uniform across
languages in Brave, Safari, and on the iPad 10; both platforms compute it from
one shared formula; tests/typecheck/build pass; verification is recorded.

## States

The Workbench is a static dev page with no API: no loading or error states. Theme
comes from the app's theme state; script/sample comes from specimen data. In
production it must not be reachable or linked (per Decision 1); the tokenizer
test pages are unaffected.

## Dependencies

- `packages/shared/src/tokens.ts`, its generated web/mobile outputs (ADR-0011).
- Existing highlight helpers (`apps/*/lib/highlight.ts`), `level-colors` modules, and
  the components that render each required state.
- The tokenizer test pages as a structural precedent for a language-pair diagnostic
  page (SPEC-055, SPEC-056, SPEC-058).
- No new runtime dependency is required for Tasks 1–5.

## Decisions (2026-12-15)

1. **Workbench gating.** Web: the route is gated on `NODE_ENV !== 'production'` and
   returns the not-found response in production builds; its About-page link renders
   only in development. No `NEXT_PUBLIC_*` flag is introduced. Mobile: the screen and
   its About → Links entry are gated on `__DEV__` (React Native's dev flag), matching
   how dev-only screens are already handled; the route is
   `/(tabs)/(me)/design-workbench`. A new translation key for the link is added
   through the normal `translations.csv` workflow (all 18 locales) in the Workbench
   task.
2. **Threshold.** WCAG 2.1 AA is the pass/fail bar: 4.5:1 for normal text, 3:1 for
   large text (≥24px, or ≥18.66px bold) and for non-text UI. AAA is not a target.
3. **One foreground-only highlight look (owner-approved 2026-12-27).** SPEC-046
   §1.4 supersedes the earlier paired-background rule: use the same purple
   foreground for lexical and translation marks without a background. Saved-word
   yellow is a separate softened semantic background, and actual selection remains
   distinct from lexical marks and sentence-level playback. The Workbench audits
   the displayed foreground against the underlying page/card surfaces, not the
   obsolete lexical highlight tint. The Text states section additionally shows
   both theme palettes in scoped specimen containers (normal, saved, matched,
   saved+matched, selected, translation, playback), using real production token
   components. These read-only palette previews do not toggle or synchronize
   the owner's actual theme; the existing overall Workbench theme controls are
   unchanged.
4. **Typography scope.** Both UI chrome and user-content reader text are normalized.
   Reader line-height scales with the user's font-size setting.
5. **Level-badge palette migration.** Raw palette classes and hex values become
   semantic tokens in Task 4 — it is not a separate design-system initiative.
6. **Screenshot regression.** Deferred until the Workbench exists and the failures
   are fixed, at which point it becomes the optional Task 6. Adding the tooling is
   still a new dependency and needs its own decision.
7. **Control style source and Workbench parity (Task 7, amended 2026-12-29).**
   Keep the shared semantic tokens, learning colors, type scale, control
   roles, and shared specimens and their order. Retain the mobile tab label
   adaptation and native controls from Task 7. The approved web exception
   covers surface layers, icon treatments, control shapes, spacing, pointer
   and focus states, elevation and motion per SPEC-046 §4. Both Workbenches provide
   category navigation and the interactive paired theme comparison in
   Task 2 under the 2026-12-30 amendment. The approved SPEC-160 mobile follow-up adapts the
   visual hierarchy, cards, field and control states, icons and motion to
   NativeWind. Keep native gestures, menus and controls. Verify the active
   scheme in the native Workbench and real screens in both themes.
8. **Solid and filter-pill level colors share one palette (Task 8).** Solid badges
   and active level-filter pills both use `levelN` + `primary-foreground`. The pill
   is a shape/size/interaction variant, not a separate color variant; the contrast
   matrix audits the shared palette once under solid.
9. **Legacy gold/orange at the AA ceiling (Task 9).** Level 1 keeps the legacy amber
   hue/saturation (`38 92% 33%`) and level 3 the legacy orange hue/saturation
   (`21 91% 41%`), each at the lightest lightness that still clears 4.5:1 with white
   text. This preserves user-recognizable colors and keeps level 3 distinct from
   level 4.
10. **Level 6 uses the theme primary (Task 10).** `bg-level6` maps to the current
    `primary` token in each theme (`274 60% 38%` light, `274 60% 46%` dark); the
    primary color itself is unchanged.
11. **Tokenized line pitch is explicit and shared (Task 11).** Ruby-mode blocks
    reserve the shared reading band on every line and ruby-off blocks use the
    base leading, so line spacing no longer depends on browser-native ruby
    growth. Web `TokenizedText` + pagination mirrors and the mobile native
    paragraph (iOS pin compensated +2, Android unchanged) all derive the pitch
    from `packages/utils/src/ruby-layout.ts`. The tokenizer test pages are the
    verification instrument; no new test page is added.

## Acceptance criteria (overall)

- The usage inventory accounts for every required state in both themes, including
  raw-color and alpha-composited cases.
- The contrast test covers the declared matrix and runs with the normal test command.
- The Design Workbench exists on web and mobile with the same section order, uses real
  components, and displays computed contrast and line-height.
- Both Workbenches show the same design elements and specimen order; shared
  controls use the same tokens/classes on both platforms (deliberate platform
  differences are documented).
- In a production web build the Workbench route is unreachable (not-found) and its
  About entry is absent; on mobile the screen and entry are absent when `__DEV__` is
  false.
- Fixes land on both platforms and re-run green; deliberate platform differences are
  stated in this spec.
- The normalized typography values are documented and verified on a browser and a
  device.
- Tokenized long-text line pitch is uniform across ruby languages (39px at the
  16px × 1.625 default) and ruby-off languages (26px) in Brave, Safari, and on the
  iPad 10; the reading band is reserved on every ruby line and readings do not
  overlap the line above.
- No new hardcoded colors are introduced; `AGENTS.md` rule 6 is satisfied for the
  touched states.

## Dashboard surface preview (SPEC-146)

The color section previews the selected widget on the real page background.
The number above it compares the card fill with the page fill. It is a surface
comparison, separate from text legibility checks. Both apps use the same
widget list and size choices. Select a live widget, a loading skeleton or an
empty example. Review uses its real zero-due view for the empty example.
Only the selected live widget mounts. Language and theme follow the app.

Light cards stay white over a cool neutral page. The level 2 subtle label and
muted foreground use darker tokens to preserve contrast on the new background.
Run `node scripts/audit-visual-states.mjs` when adjusting these surfaces.

### Task — Interactive card and control feedback (2026-12-28)

Content cards (including homepage app tiles) retain their card surface and readable text on hover; use the existing video/channel-card border and elevation treatment, not a saturated button fill. A neutral row surface may use muted feedback, as in the existing dashboard. Outline/ghost controls and select option focus use the neutral muted surface, keeping foreground or semantic highlight text readable; native equivalents use muted press feedback. Reserve orange accent for explicitly filled accent actions, not general hover or focus. Keep keyboard focus rings and selected states independent. The Controls specimens and shared visual-state matrix must demonstrate these interactions on both platforms and pass WCAG AA contrast in light and dark modes.
