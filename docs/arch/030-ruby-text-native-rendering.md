# Native Ruby Text Rendering & The logLineFragments Incident

## Metadata
- **Arch ID**: ARCH-030
- **Feature**: Native ruby (furigana/pinyin/jyutping) rendering on mobile — architecture, pitfalls, and the 2026-08-16 Debug-only paint failure
- **Type**: as-built + reference
- **Status**: accepted
- **Created**: 2026-08-16
- **Last Updated**: 2026-12-15 (line-pitch normalization with web — SPEC-142
  Task 11; iOS paragraph pin compensation; shared ruby-layout maths); 2026-09-04
  (tap mapping — character hit-test, not boundary; Android line-grid units;
  span-free plain runs; reading-less word-run color parity + offset-based taps;
  serif exception; Android baseline pin — one baseline per line)
- **ROADMAP Phase**: Cross-cutting (mobile rendering)
- **Scope**: Mobile (`apps/mobile/modules/ruby-text`, `apps/mobile/components/RubyText.tsx`, `apps/mobile/components/TokenizedText.tsx`)
- **See also**:
  - [ADR-0038 — Native Ruby Text Rendering](../adr/0038-native-ruby-text-rendering.md)
  - [ADR-0039 — Flat Ruby Run (Web)](../adr/0039-flat-ruby-run-web.md)
  - [ARCH-028 — Local Development Runbook](028-local-development-runbook.md)
  - [Build Ledger — Incident log](../versioning/build-ledger.md)
  - [ARCH-027 — Per-aspect logging](027-per-aspect-logging.md)

---

## Overview

Japanese (and Chinese/Cantonese, Korean) text renders readings above the base
characters with the **platform text engine**, not with JS views. A local Expo
module, `apps/mobile/modules/ruby-text`, exposes two iOS views (plus Android
equivalents):

- **`RubyTextView`** (per-token): one `UILabel` per ruby segment, applying a
  `CTRubyAnnotation` to each kanji↔reading pair in the segment's attributed
  string.
- **`RubyTextParagraphView`** (paragraph): one `UITextView` holding an entire
  text block as a single attributed string, so Core Text can compute JIS-style
  **ruby overhang** across adjacent tokens (a per-token box cannot).

Both views rely on the same Core Text mechanism:
`kCTRubyAnnotationAttributeName` + `CTRubyAnnotationCreateWithAttributes`
(alignment `.center`, overhang `.auto`, position `.before`). The reading font
and color ride in the annotation's attribute dictionary
(`kCTFontAttributeName`, `kCTForegroundColorAttributeName`).

This document explains how those views are built, how they are measured
(Fabric/Yoga cannot measure custom host views), and — most importantly — a
Debug-only paint failure caused by a diagnostics helper touching the text
engine's layout manager, plus the rules that prevent it from recurring.

---

## How the renderers work

### Measurement pattern (both views)

Fabric/Yoga does not measure custom host views, so JS renders an invisible
RN `<Text>` with the same font and line box, reads its laid-out box via
`onLayout`, and hands that exact box to the native view through `style`.
The swap is layout-neutral: the fallback (JS View columns) is rendered once,
measured, and replaced by the native view of the same size.

### Per-token view (`RubyTextView.swift`)

- `UILabel`, `numberOfLines = 1`, `lineBreakMode = .byClipping`.
- The label is offset below the reserved reading slot
  (`y = readingSize - rubyPull`), so the base text baseline sits in the lower
  part of the measured box.
- `makeAttributedString()` appends each segment with base attributes, then
  adds `CTRubyAnnotation` over each segment that has a reading.
- Tap handling is a single gesture recognizer reporting the token index.

### Paragraph view (`RubyTextParagraphView.swift`)

- `UITextView`, non-editable/selectable, zero insets, `clipsToBounds = false`.
- `runs` (a flat list of text runs, each with optional `reading`) is converted
  into one `NSMutableAttributedString` with a uniform paragraph style:
  `minimumLineHeight = maximumLineHeight = lineHeight` (the UNIFORM line
  pitch — see "Line box model" below), `byWordWrapping`.
- Ruby annotations are attached per run with `CTRubyAnnotationCreateWithAttributes`.
- **Lazy-layout safeguard**: UITextView lays out lazily; setting
  `attributedText` while the container is still zero-sized can leave the text
  blank. `layoutSubviews()` therefore re-applies the attributed string once
  real bounds exist (`hasLaidOutText`).
- Taps are mapped from `UITextView` input geometry back to run/token ids.
- **Line grid (translation baseline alignment)**: the paragraph measures its
  own base-text line grid on an **in-memory TextKit 2 replica** of the exact
  live layout (same attributed string, same pinned paragraph style, same
  container width) — the live view is TextKit 2 (`textLayoutManager` present,
  confirmed 2026-08-23), so the replica's fragment boxes and base baselines
  ARE the rendered geometry. Per line it reports `y`/`height` (fragment rect)
  and `ascender` (base baseline offset from the line top =
  `textLineFragments.first!.glyphOrigin.y`, the base run's origin). The grid
  goes to JS through `onLineGrid` and drives the reader's baseline-aligned
  translation column. The Android paragraph (`RubyTextParagraphView.kt`)
  reports the same shape straight from its live `TextView` layout
  (`onLayoutChanged`). Never touches the live view's layout manager
  ([incident](#the-2026-08-16-incident-readings-silently-stop-painting-in-debug)).

### JS side (`RubyText.tsx`, `TokenizedText.tsx`)

- `RubyText.tsx` probes the native module at load time
  (`requireOptionalNativeModule('RubyText')`, plus
  `isParagraphRendererAvailable()` for the paragraph view). Expo Go lacks the
  module, so availability is a runtime check, not an assumption.
- `TokenizedText.tsx` chooses the path: paragraph native → per-token native →
  JS View-column fallback, gated by `NATIVE_RUBY_ACTIVE` /
  `NATIVE_PARAGRAPH_ACTIVE` and `showDefinition` (definitions force the
  per-token path).
- `NATIVE_RUBY_ENABLED` (module-level constant in `RubyText.tsx`) is the kill
  switch: setting it to `false` forces the JS View-column fallback everywhere,
  which renders readings as plain RN `<Text>` columns (no native typography,
  no overhang).

---

## The 2026-08-16 incident: readings silently stop painting in Debug

### Symptom

- TestFlight 3.1.2 (Release): furigana renders correctly.
- Debug builds (Metro-connected, physical iPad Air M4): the base kanji render,
  the readings **never paint**. No error, no crash — the readings are simply
  absent.

### Evidence chain (how the root cause was pinned down)

1. **Source identical to 3.1.2** — `git diff v3.1.2 HEAD -- apps/mobile`
   showed only `AboutDialog.tsx`; the user's revert was already complete.
2. **Served JS bundle current** — fetched the Metro bundle; no stale
   saved-gloss code, current `RubyText` code present.
3. **JS data healthy** — `PHONETICS` debug logs: `show=ruby`,
   `conditions=always`, all tokens carry readings (`富士→フジ`),
   `rubyShown` counts correct.
4. **Native module present & active** — `native ruby renderer available` +
   `paragraph ruby renderer available`; paragraph path taken
   (`render-path native=true paragraphView=true paragraphUsed=true`).
5. **Native view state correct** — `getParagraphDiagnosticsForTag`:
   mounted, sized (565×129 etc.), `tvTextLen > 0`, `textKit="1"`.
6. **Attributed string correct** — device console capture
   (`devicectl device process launch --console`) proved every reading was
   attached (`attach-ruby run=0 … reading="ふじ"`) and present in the string
   (`ruby-attr`).
7. **Not the JS fallback** — forcing the kill switch painted readings,
   proving the *native* paint step was the failure (and that the fallback is
   a working escape hatch).
8. **Not build flags / binary layout** — Debug↔Release setting diffs were
   standard (`-Onone`, `DEBUG=1`); forcing a monolithic debug binary
   (`ENABLE_DEBUG_DYLIB = NO`) still failed; linked frameworks identical.
9. **Not fonts / settings** — the reader never passes `fontFamily` to
   `TokenizedText` (typeFace only affects the measuring text), and the
   native side logged `fontFamily=nil`, `readingSize=11`.
10. **Device/OS split** — an identical-pipeline Debug build on an iPad 10
    (iPadOS 26.5.2) rendered correctly; the iPad Air M4 (iPadOS 26.6) failed.
    Release (TestFlight) worked on the same 26.6 device.

### Root cause

Commit `088a9439` ("debug(mobile): focus ruby diagnostics and quiet
boot/reader logs") added a `#if DEBUG` helper, `logLineFragments()`, scheduled
from `layoutSubviews()` on the main queue:

```swift
DispatchQueue.main.async { [weak self] in self?.logLineFragments() }
```

`logLineFragments()` reads `textView.layoutManager` and calls
`glyphRange(for: textContainer)` — **forcing a TextKit 1 glyph-layout pass on
the live text view after every layout**. On iPadOS 26.6 this forced legacy
layout pass breaks the view's ruby rendering: `CTRubyAnnotation`s are present
in the attributed string (proven), but the readings are never drawn. iPadOS
26.5.2 tolerated the forced pass; Release builds were never affected because
the code was `#if DEBUG`-compiled out.

The correlation was perfect across every observed build:

| Build | Runs `logLineFragments` (forces `layoutManager`)? | Readings paint? |
|---|---|---|
| iPad 10 debug (pre-`088a9439`) | No | ✅ |
| TestFlight 3.1.2 (Release; `#if DEBUG` out) | No | ✅ |
| Current Debug (with `088a9439`) | Yes | ❌ |
| Current Debug (after fix) | No | ✅ |

### Fix

Removed the entire `logLineFragments` machinery from
`RubyTextParagraphView.swift` (the `didLogLineFragments` flag, the
`layoutSubviews` scheduling, the function itself, and the redundant
`ruby-attr` enumeration in `rebuild()`). A warning comment now sits in
`layoutSubviews` explaining why `textView.layoutManager` must never be
touched there. The JS `paragraph props` log, the native diagnostics dict, and
the `attach-ruby`/`rebuild`/`layout` prints remain — none of them force
layout.

---

## Hard rules

1. **Never force layout on a live text view from diagnostics.**
   Reading `textView.layoutManager` (e.g. `glyphRange(for:)`,
   `lineFragmentRect(forGlyphAt:)`, `characterRange(forGlyphRange:)`) forces a
   TextKit 1 layout pass that can silently break `CTRubyAnnotation` painting
   on some OS versions (iPadOS 26.6, Debug builds). Inspect the **attributed
   string** (`enumerateAttribute(kCTRubyAnnotationAttributeName)`) instead —
   that is read-only and safe.
2. **Keep debug-only text-engine diagnostics out of `#if DEBUG` paint paths.**
   Release builds compile them out — the two configurations then behave
   differently, and the difference is exactly what makes a Debug-only bug
   invisible in Release QA.
3. **Diagnose ruby painting from the outside in:**
   - JS state: `PHONETICS` summary (now also logs for `ja`) and the
     `render-path` log in `TokenizedText.tsx`; `paragraph props` log in
     `RubyText.tsx`.
   - Native state without touching layout:
     `getParagraphDiagnosticsForTag` (runs, chars, bounds, tvFrame, tvTextLen,
     tvText, runTexts, textKit, readingSize, fontFamily) via the Metro log.
   - Native prints: `attach-ruby` / `rebuild` / `layout` in
     `RubyTextParagraphView.swift`, captured with
     `xcrun devicectl device process launch --console --terminate-existing
     --device <udid> ca.zerotohero.go` (these do NOT appear in Metro — they
     are native stdout).
4. **The JS View-column fallback is the escape hatch.** `NATIVE_RUBY_ENABLED
   = false` restores furigana everywhere with zero rebuild — but it sacrifices
   native typography and overhang. Use it to bisect "native paint" vs
   "everything else", never as a permanent fix.
5. **Per-install settings are not shared between builds.** App settings live
   in per-install storage; a Debug install and a TestFlight install can carry
   different state. Verify settings from logs (`show=ruby`) before blaming
   the renderer.

---

## Known limitations

- iOS draws the reading in the base run's color under some configurations —
  the reading color attribute is not reliably honored (see `RubyTextView.swift`).
- TextKit 1 is confirmed in use (`textKit="1"`); do not assume TextKit 2
  anywhere in this module.
- The debug-dylib split (`ENABLE_DEBUG_DYLIB`, Xcode 26 default for Debug) is
  **not** a ruby problem (proven by the monolith experiment) — leave it alone.
- The per-token reading color/positioning (`.center` alignment, `.before`
  position) matches web's per-kanji `<ruby>` closely but not identically;
  visual drift is expected.

### Line box model (2026-08-23 audit; updated 2026-12-15 — supersedes all earlier line-box notes)

**Line pitch is explicit, not browser-dependent (updated 2026-12-15 —
SPEC-142 Task 11).** A ruby line is the base line box (`fontSize × leading`)
PLUS the reading band (reading glyph body + gap) above it. Browser-native ruby
line-box growth is not a reliable way to get that band: at 16px × 1.625 Safari
grew ruby lines by itself from 27.8px (ja) to 34.7px (zh/yue/hi) depending on
script, while Chromium kept the root `line-height` at 26px and let readings
crowd the line above. Web now writes the same explicit pitch the mobile
renderer pins (ruby `linePitch = baseLeading + readingBand`; base leading
otherwise), so Brave, Safari and the iPad render identical pitches (39px ruby /
26px non-ruby at the default).

The earlier tuning history chased other formulas:

| Commit | Box pinned to | Result |
|---|---|---|
| `278a7806` | `baseLeading` (band removed) | reading band missing → readings crowd the line above |
| `59309fb7` / `5d587125` | reading line-box cap | Core Text slab grew (39 → 41px); reverted |
| `a7d1bbca` | `baseLeading − round(readingSize × 0.7)` | **the overlap bug**: box is ~0.5 × readingSize shorter than the reading's glyph body (≈1.2 × readingSize), so readings poke into the line above in every ruby language |
| `519a1e0e` | grid/pin divergence | translation column drifted off the render |

Today (single source of truth: the shared maths live in
`packages/utils/src/ruby-layout.ts`; mobile `apps/mobile/lib/ruby-layout.ts` →
`computeRubyLayout()` and web `apps/web/src/lib/tokenized-line-height.ts` consume
them):

- `readingBand = round(readingSize × 1.2) + RUBY_READING_GAP` — the reading's
  full glyph height (ascender + descender ≈ 1.2 em) + the target gap.
- `linePitch = baseLeading + readingBand` in ruby mode (`baseLeading`
  otherwise). One formula for every language → consistent ruby spacing
  everywhere.
- Ruby mode itself requires a phonetics-eligible language
  (`isPhoneticsEligible(l2Code)`); a suppressed language has no readings, so it
  uses `baseLeading` and reserves no reading band.
- The native paragraph pins `min = max = nativePin`. On **iOS**,
  `nativePin = linePitch + 2` (`nativeRubyLinePin()` in
  `apps/mobile/lib/native-ruby-line-pin.ts`): TextKit lays ruby paragraph lines
  out `rubyBaseTextOffset` (2px) shorter than the requested pin, so a pin of 39
  rendered a line-grid pitch of 37 and a pin of 41 rendered 39 (pin 26 → 24 on
  the same iPad 10 console capture, 2026-12-15). Android's `LineHeightSpan` pin
  already lands on the requested height and receives the raw `linePitch`. The
  JS measuring text, the plain/loading fallback, and the line grid all use
  `linePitch`; with the iOS compensation the native line grid reports
  `linePitch` too (`gridLineHeight` == the rendered pitch: e.g. 39px at
  16px × 1.625, 57px at 24px, 48px at 20px).
- **Web** emits the same `linePitch` as an explicit `line-height` on
  block-level `TokenizedText`: exact rounded px for normal blocks, an
  equivalent em+px `calc` for `inheritSize` headings (subject to sub-pixel
  difference from the rounded px pitch), and the rounded base leading when ruby
  is off or the language is phonetics-suppressed. Ruby mode is gated on
  `isPhoneticsEligible(l2Code)` + `phonetics.show === 'ruby'`, so `word`/off
  reserve nothing. The pitch is applied to loading/plain states too. Korean
  byeonggi/Hanja annotation spans use `leading-none`; their inherited 39px
  line-height on an 8.8px inline box otherwise inflated Korean lines to 41px.
  Each web pagination mirror (notes/web reader, EPUB, PDF, tokenizer cards)
  receives the same ruby pitch via `measureRubyLineHeightRatio`; the old EPUB
  `measure-ruby-all` (`leading-[2.25]`) / `measure-ruby-hard` (`leading-[2]`)
  estimates were removed, and each reader's `measureNonce` includes ruby mode
  and leading.
- The line grid is measured on the **TextKit 2 replica** — the live engine
  (confirmed `textKit="2"` 2026-08-23). Earlier tuning used a TextKit 2
  in-memory measurement while the code was being switched to a TextKit 1
  replica; both must match the live view, which is TextKit 2. Japanese
  word-level annotations grew lines (ja ~37 vs zh ~29 at the same settings);
  per-kanji Japanese furigana (`buildRuby`, 2026-08-23) equalizes the
  annotation size across scripts so the engine sizes every line the same.
- The Android paragraph gets the same `lineHeight` and draws the reading
  inside its span box; the pitch math (≥ base glyph body + reading glyph body)
  makes it fit. Its `onLineGrid` reports the live TextView layout **in dp**
  (`getLineTop/Baseline/Below ÷ density`) — Layout's raw values are px, and
  the JS side consumes dp; emitting raw px inflated the grid by the device
  density (2.75x on a Pixel 5a) and the JS side sized the view to that
  inflated height, leaving a blank band below the paragraph about as tall as
  the paragraph itself (2026-09-03 fix).

### Android baseline pin (2026-09-03 — punctuation aligned with ruby text)

**One baseline per line, owned by a `LineHeightSpan`.** The Android paragraph
(`RubyTextParagraphView.kt`) pins every line box to `dp(lineHeight)` with a
`PinLineHeightSpan` (`android.text.style.LineHeightSpan`) that **absorbs the
extra leading into the TOP of each line** — `fm.ascent = −(leadingAdd +
ascent)` in `chooseHeight` — instead of the old `setLineSpacing(add, 1f)`
which added the extra height **below each line's descent**.

The old pin produced two baselines per line. StaticLayout puts a line's
baseline at `lineTop + ascent` and the extra spacing after the descent
(`StaticLayout.out()`: `extra` added to `below`), so TextView's own glyph
path — used by the SPAN-FREE runs (punctuation, whitespace, reading-less
words; see ADR-0038) — painted HIGH in the line box, while
`RubyReplacementSpan.draw()` anchored the ruby words' base glyphs at the box
BOTTOM (`bottom − descent`). CJK punctuation floated up into the reading
band; ruby-free lines floated entirely (Android reader, pinyin on,
2026-09-03 report). AOSP evidence chain: `Layout.drawLine` →
`lbaseline = getLineTop(n+1) − getLineDescent(n)`; `getLineDescent` stores
the post-pin `fm.descent`; `chooseHeight` fires per line with the max metrics
of the line's runs (`MeasuredParagraph` records each run's paint metrics; the
ruby spans contribute the base font's metrics via `getSize`'s `fm`).

With the pin: baseline = `lineTop + leadingAdd + ascent` for EVERY run —
ruby words (`draw` now anchors at the `y` baseline parameter instead of
`bottom − descent`; pixel-identical position) and span-free runs alike. The
pin requires the TextView's own paint to carry the requested base font
(`setTextSize(dp) + typeface` in `rebuild()`), because span-free runs paint
with it and it supplies the layout's default metrics. Plain runs also carry
their per-run color/size through `ForegroundColorSpan` /
`AbsoluteSizeSpan` — neither is atomic to the line breaker, so the 2026-09-03
span-free wrapping fix stays intact (glosses were painting white and full
size; byeonggi painted at base size).

**Reading-less word runs need styling spans too (2026-09-03 — color parity).**
With phonetics on "hard words only", easy words are tappable runs with no
reading: no `RubyReplacementSpan` paints them, and — before this fix — no
other span carried their color, so they painted through TextView's own path
with the TextView's **default theme color** and rendered visibly dimmer than
ruby-bearing neighbors (screenshot measurement: p90 glyph luminance 188 vs
245 for ruby words on the same line). Fix: tappable-without-reading runs get
the same non-atomic `ForegroundColorSpan` (+ `StyleSpan`/`UnderlineSpan`/
`BackgroundColorSpan` when requested) that plain runs get; all remain
character-breakable. **Tap mapping is offset-based** (`runRanges` walk in
`onTouchEvent`, mirroring iOS `run(atUtf16Offset:)`) — a span query
(`getSpans(…, RubyReplacementSpan)`) misses exactly these runs and made easy
words un-tappable; verify from `adb logcat` with
`[RubyText] paragraph rebuild … rubySpans=N` (N < runs count is expected with
the hard-words filter on).

Verification from `adb logcat` (`[RubyText] paragraph rebuild …
pin(add=… ascent=… descent=…)`): `add + ascent + descent` must equal the
pinned `dp(lineHeight)`; the `line-grid-android` line baselines are the
ruby-correct geometry the translation column aligns to.

### Tap mapping (2026-09-04 — character hit-test, not boundary)

A tap must resolve to the token whose **glyphs** are under the finger, but
both platform primitives the paragraph views originally used return the
closest character **boundary** (insertion point) instead:

- iOS `UITextView.closestPosition(to:)` — "the position in a document that is
  closest to a specified point".
- Android `TextView.getOffsetForPosition` → `Layout.getOffsetForHorizontal` —
  "the character offset whose **position** is closest to the specified
  horizontal position" (AOSP `Layout.java`).

A tap on the **right half** of a glyph therefore resolved to the boundary
**after** it — the next run — and the next token's popup opened. The report
that exposed it: tapping the last character of a token (人) that ends a
wrapped reader line opened the next line's first token (也).

Android first excludes taps outside the laid-out line from token lookup so empty space remains available for transcript seeking (SPEC-084).

Both views now disambiguate the boundary from caret geometry
(`characterOffset(at:)` on iOS, `characterOffsetAt` in
`RubyTextParagraphView.kt` — same two rules):

1. **Past-the-line-end clamp**: a boundary on a different line than the tap
   (Android: returned offset ≥ the line's end; iOS: the boundary caret's line
   does not contain the tap y) is the next line's start — resolve to the
   character BEFORE the boundary (the tapped line's last character).
2. **Caret-side split** (same line): a tap left of the boundary caret
   (`caretRect(for:)` on iOS, `Layout.getPrimaryHorizontal` on Android; the
   right side on RTL lines/paragraphs) belongs to the character before the
   boundary.

Constraints: iOS uses only `caretRect(for:)` + `baseWritingDirection`
(UITextInput queries the selection engine already drives — never
`textView.layoutManager`, [hard rule 1](#hard-rules)). `characterRange(at:)`
was considered and rejected as the decider: its UITextView implementation is
itself boundary-derived and imprecise at glyph edges. Android's
empty-line case (`lineEnd == lineStart`, e.g. after a trailing `\n` run)
returns the boundary unchanged.

**Verification**: both platforms print a `paragraph tap` diagnostic line —
tap point, resolved offset, tokenId, and run text — so a wrong-token report
is traceable against the `attach-ruby` run ranges in the device console
(`xcrun devicectl device process launch --console` on iOS, `adb logcat` on
Android).

### Base font / CJK glyphs (2026-08-24)

The base text uses the **system font**, and each base + reading run is tagged
with the L2 BCP-47 language (`kCTLanguageAttributeName` on iOS;
`textLocale` on the Android paragraph view and on each span's paint), so the
platform's CJK fallback picks the correct script font and glyph variants
(spec: SPEC-088). `glyphFontFamily` is no longer forced on the base — forcing
Hiragino for ja grew the line pitch (45 vs the 39 pin) and broke consistent
spacing across scripts; the system font's tight, uniform metrics keep every
script on the pin, and the language tag renders the correct
simplified/traditional/Japanese/Korean forms.

**Serif (`typeFace` setting, 2026-09-03):** when the user selects serif, the
base+reading family resolves per script (`typeFaceFontFamily(typeFace,
glyphLang)`): Hiragino Mincho/Songti SC/TC on iOS, the Noto Serif CJK
families (best-effort — many Android devices ship none and fall back to their
sans CJK face) on Android, Georgia/`serif` for Latin. On web the same choice
swaps the per-script stacks in `globals.css` via the `.font-serif[lang]`
rules (the tokenized-text container carries both the class and the lang tag).
This is a documented exception to "base text uses the system font": the
system font is still the **default** path; serif is an explicit user override
whose family change reflows lines through the same measuring pipeline.

**Verification logs** (keep these; they are the audit trail):

- JS: `RUBY-PITCH` (one-shot per layout; global logger) — every input plus
  the pinned `paragraphLineHeight`/`gridLineHeight`.
- iOS native: `line-grid-tk2` (per-line y/height/ascender of the replica),
  `ruby-fit` (line 0: fragment top/height vs base baseline vs reading
  top/bottom, overlap, and the with-ruby vs ruby-free H/B deltas — this is
  the evidence if readings ever overlap or a line grows out of the pin).
- Diagnostics dict: `line0` (same numbers via
  `getParagraphDiagnosticsForTag`).
- Android native: `line-grid-android` (its own live layout).
- **Line-pitch audit (2026-12-15, SPEC-142 Task 11):** long-sample tokenizer
  cards in Brave, Safari and on the iPad 10. Native `line-grid-tk2` showed
  37px at pin 39 / 39px at pin 41 (leading to the iOS +2 compensation); after
  the fix ruby body grids are 39px and ruby heading grids 57px (24px) / 48px
  (20px). Web cards compute and render 39px (ruby) / 26px (non-ruby) in both
  browsers; Safari ruby-off measures 26px with no `<rt>`.
- **Furigana↔base gap (tuned 2026-08-23):** the readings rendered ~2px too high
  (gap too wide) on zh/yue/ru/ar. `rubyBaseTextOffset` is now `+2`, which
  raises the base toward the Core Text ruby annotation and closes the gap
  (previously `0` — tuned 2026-08-22 to the natural gap). Applies to
  `RubyTextParagraphView.swift` and `RubyTextView.swift`. The `diagnostics`
  dict reports base/reading ascender/descender/capHeight, `lineHeight`, and
  `rubyBaseTextOffset` so the gap can be verified from the Metro log.

### Anti-blank measure gate (2026-08-27)

Fabric/Yoga cannot size a custom host view, so JS measures the native
paragraph with an invisible RN `<Text>` and passes the box via `style`. That
measuring `<Text>` is `position: absolute`, so it contributes **no** height to
the wrapper. Until `onLayout` lands, the paragraph renderer used to gate the
native view behind `measured && measured.sizeKey === sizeKey` and have no other
in-flow child — so on a page-content remount (page turn, or a boundary refine
that changed the visible slice) the wrapper collapsed to height 0 and painted
nothing for a frame, and again on any content/size change that bumped
`sizeKey`. That is the reader's "flashes a blank between pages" symptom.

Rules added in `RubyText.tsx` (`RubyTextParagraph`):

1. **Never blank on the mount measure.** A visible in-flow fallback `<Text>`
   (identical `fontSize` / `gridLineHeight` (/line pitch) / `fontWeight` /
   `fontFamily` / the first run's L2 foreground color) is rendered for the
   frame before the first `onLayout`, so the wrapper always reserves its real
   height and the paragraph never collapses to a zero-height blank. The
   fallback is removed the moment a box exists.
2. **Keep the native view mounted across `sizeKey` changes.** The previous
   `measured.sizeKey === sizeKey` gate unmounted the native view (→ blank)
   until the measuring Text re-fired `onLayout`. Now it keeps painting with the
   last-known box and corrects on re-measure, so a plain→tokenized transition
   (identical `plainText`, metrics, and `sizeKey` — so the native view is not
   re-measured at all) and a width/zoom change never blank the paragraph.

`gridLineHeight` remains the real L2 pitch (linePitch), so the fallback and the
native view agree on the box. `onLineGrid` is still reported from the invisible
measuring text's `onTextLayout` and then the native view's grid, so translation
baseline alignment is unchanged. Dev log: `paragraph re-measure keep-mounted`
(in `RubyText.tsx`) plus `page content (re)mount` (in `PaginatedReader.tsx`)
correlate any remaining flash with a content remount.

---

## Reference

- Module source: `apps/mobile/modules/ruby-text/` (`ios/RubyTextView.swift`,
  `ios/RubyTextParagraphView.swift`, `ios/RubyTextModule.swift`,
  `android/…`, `src/index.ts`)
- Component plumbing: `apps/mobile/components/RubyText.tsx`,
  `apps/mobile/components/TokenizedText.tsx`
- Line metrics: `apps/mobile/lib/ruby-layout.ts` (`computeRubyLayout` —
  `readingBand` / `linePitch`), `packages/utils/src/furigana.ts`
  (`buildRuby()` — per-kanji hiragana furigana for ja, with the MeCab katakana
  reading converted by `katakanaToHiragana()`; per-character pinyin for
  zh/yue since `2eb07fcc`. Canonical language list: [SPEC-136](../specs/136-ruby-pronunciation-guides.md))
- Audit logs: `RUBY-PITCH` (JS), `line-grid-tk1` + `ruby-fit` (iOS native),
  `line-grid-android` (Android native), `paragraph ruby-height correction` (JS)
- Incident record: `docs/versioning/build-ledger.md` → "Incident log"
- Preserved known-good Debug binary (iPad 10):
  `.dev-builds/ipad10-backup/LanguagePlayer3-ipad10-working-debug-3.1.0-b3.app.zip`

## Inline italics (2026-12-16)

For SPEC-087 inline emphasis, both iOS ruby views request the italic font
trait alongside existing traits so bold and italic can coexist. They use
synthetic obliqueness only when the family lacks an italic face. On the iPad
10 the OCR Markdown contained the correct title ranges, but obliqueness
alone left the titles visually upright. Android already selects italic
typefaces and web wraps italic tokens in emphasis elements.
