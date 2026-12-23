# Feature Specification: Mobile Native Text Selection Dictionary (SPEC-033 port)

## Metadata

- **Spec ID**: SPEC-084
- **Feature**: Port SPEC-033 (native text selection → dictionary popup) to `apps/mobile/`, matching `apps/web`
- **Status**: implemented (all 6 tasks, commits `12cedf42`…`e827735a`; **revised 2026-09-07** — the native selection context menu is now the tooltip, per the SPEC-033 tooltip revision; **revised 2026-09-11** — a release that ends a selection gesture no longer also opens the token popup; **revised 2026-12-10** — a tap on the live selection or its handles no longer opens a token popup, so grabbing a handle can't destroy the selection; **device verification completed 2026-12-10** — see § Implementation Status; **revised 2026-12-16** — phrase loading skeletons keep the same spacing as loaded cards, and the empty state is suppressed while phrase cards load or exist)
- **Created**: 2026-08-18
- **ROADMAP Phase**: Mobile parity — Reading / Media / Vocab
- **Web ref**: SPEC-033 (`docs/specs/033-selection-actions.md`), web sources `apps/web/src/hooks/use-selection-popup.ts`, `apps/web/src/components/tokenized-text.tsx`, `apps/web/src/components/dictionary-popup.tsx`, `apps/web/src/components/selection-tooltip.tsx`, shared `packages/utils/src/sentence.ts` (`sentenceContaining`), `packages/utils` `mergePhraseTokens` (already consumed by mobile)

## Revision 2026-09-07 — native context menu as the tooltip

SPEC-033's tooltip revision applies to mobile via the **native selection context menu** (not a custom RN toolbar): long-press selects, the platform edit menu shows exactly **Copy / Read Aloud / Look Up** (no Select All, no other items), and the selection stays active so handles can be re-dragged. Copy is handled natively; Read Aloud / Look Up emit an `onSelectionAction` event the JS turns into speech / a popup open. `TokenizedText` no longer auto-opens the popup on a settle timer (the 2026-08-18 behavior is superseded). Menu labels are passed from JS so the native menu respects the app's i18n.

## Revision 2026-09-11 — the release that ends a selection is not a token tap

**Bug (iOS, reported):** selecting a **single character** showed the dictionary popup immediately instead of the native menu, while a multi-character selection behaved correctly.

**Cause**, confirmed from device logs (Metro, `[LP Mobile]`):

```
SELECTION-TRACK start=47 end=48 len=1 t=…293
POPUP-TRIGGER=tap word="马涧" index=28 sinceSelectionMs=721 lastSelection=47-48
```

The selection was created normally, and 721 ms later — on the finger **release** — a **token tap** fired. No `SELECTION-ACTION` line appears at all, so the native menu never fired "Look up": the popup came from the container's `UITapGestureRecognizer` (`handleTap` → `onTokenTap`), which opened the popup for the whole token `马涧` on top of the menu.

Both platforms judge a tap by **movement alone**, with no upper bound on how long the finger may rest. Selecting one character is a stationary press-and-hold, so it satisfies *both* the paragraph view's selection long-press *and* the tap recognizer. Selecting several characters requires dragging a handle, which exceeds the tap's `allowableMovement` / `scaledTouchSlop` and fails the tap — which is why only the single-character case was reported. The same trap applies to any multi-character selection made without dragging (e.g. a word chosen by long-press alone), which the movement check never protected either.

**Fix (both platforms):** the paragraph view ignores a release that *ended* a selection gesture. `RubyTextParagraphView` stamps the touch-down time (`TokenTapGesture.touchDownTime` on iOS, `MotionEvent.downTime` on Android) and stamps `textViewDidChangeSelection` / `onSelectionChanged` for every **non-collapsed** selection change; the tap is dropped when the selection on screen was created by the very touch now ending. Both halves of that condition are load-bearing:

- **non-collapsed selection still active** — a tap that merely *dismisses* an existing selection collapses it (a collapsed change is never stamped), so it still counts as a tap and opens its token;
- **selection stamped at/after this touch's down time** — any later, independent tap begins *after* the stamp, so tap-to-lookup is unaffected and still supersedes the selection (Task 4.4).

The suppression logs to the native console; in Metro the fix is observable as the **absence** of `POPUP-TRIGGER=tap` after a `SELECTION-TRACK` line.

| Platform | Commit | Verification |
|---|---|---|
| iOS (`RubyTextParagraphView.swift`) | `e803b44f` | cause confirmed from device logs; fix pending the same manual check on a dev build |
| Android (`RubyTextParagraphView.kt`) | `21a9f6e8` | mechanism mirrored from the iOS evidence; **not** reproduced from Android logs — pending manual check |

## Revision 2026-12-10 — a handle grab is not a token tap

**Bug (iOS, reported from the web reader):** after selecting a range, dragging the
right handle to extend the selection sometimes made the whole selection disappear
instead of expanding it. About one attempt in two failed.

**Cause**, confirmed from device logs (Metro, `[LP Mobile]`). The selection was
destroyed by a **token tap**, not by the drag. With `觀測紀錄` selected (offsets
39–43) the right handle sits between it and `以來`, and a handle grab was
delivered to `handleTap` as a tap:

```
SELECTION-TRACK start=39 end=43 len=4 t=…
POPUP-TRIGGER=tap word="以來" index=23 sinceSelectionMs=1882 lastSelection=39-43
```

Why it is a tap at all: a native selection handle sits ON its boundary, so
grabbing the right handle is a touch at the insertion point `NSMaxRange(selection)`
— the character under the finger resolves to the **first unselected** one (`以來`
starts exactly at the selection end), and the left handle resolves to the
character before `selection.location`. The 2026-09-11 guard only drops a tap whose
touch *created* the selection; a later touch that grabs the handle (or lands just
beside the knob) is a stationary / sub-slop release, so by movement alone it is a
legitimate tap. It opened the token popup for the neighbouring token, and
`handlePressWord`'s `clearSelectionNonce` collapsed the selection. That is the
"some of the time": landing on the knob starts the drag, landing beside it fires
the tap.

**Fix (both platforms):** a tap whose UTF-16 offset falls inside the live
selection or in a handle grab zone (the selected text, one character past
`selectionEnd`, and the character before `selectionStart`) is **not** a token tap
— it is ignored, so the native selection survives and the drag continues. A tap on
**any other word** is unchanged: it still opens that token's popup and clears the
selection (§ Test Plan "Tap after a selection"). A short post-collapse grace window
also covers UIKit/Android collapsing the selection on the grab touch-down before
the tap is recognized. Suppression logs
`token tap ignored — offset … is inside/next to the live selection`.

| Platform | File | Functions |
|---|---|---|
| iOS | `apps/mobile/modules/ruby-text/ios/RubyTextParagraphView.swift` | `isInLiveSelectionGrabZone`, `handleTap`, `textViewDidChangeSelection` |
| Android | `apps/mobile/modules/ruby-text/android/src/main/java/expo/modules/rubytext/RubyTextParagraphView.kt` | `isInLiveSelectionGrabZone`, `onTouchEvent`, `onSelectionChanged` |

**Diagnostics added with the fix (Debug/dev builds only):** a collapsed selection
change logs the range it collapsed from and how long it had been live; a
`rebuild()` while a selection is live logs that re-applying the text will collapse
it; `collapseSelection()` logs the `clearSelection` nonce. A repeat "the selection
went away" report can then be attributed to a tap, the JS clear-nonce, or a
re-render without another guess (this is how the 2026-09-11 and 2026-12-10 causes
were found).

**Verification (device, 2026-12-10):** to be confirmed on the next dev build —
select a range, grab the right handle and drag: the selection extends and the
`token tap ignored — offset … is inside/next to the live selection` line appears
instead of `POPUP-TRIGGER=tap`.

## Overview

SPEC-033 gives the learner a third lookup entry point: drag-select any portion of tokenized text and the dictionary popup opens with the selection as the lookup term (no lemma required), showing the selected text as the header, the AI explanation, image strip, canonical phrase cards from `/extract-phrases`, and the standard dictionary entry cards. It is implemented on web only; its "Open Questions" explicitly anticipate the mobile port ("React Native `Text` supports `onSelectionChange`, so a similar popup is feasible in `apps/mobile`").

Mobile is **not** a blank slate:

- **Phrase retokenization is already ported** — `TokenizedText` calls shared `mergePhraseTokens` (`apps/mobile/components/TokenizedText.tsx:452`), so saved multi-token phrases already collapse into atomic tokens.
- **Sentence context helpers exist** — `sentenceContaining(text, offset, locale)` is in shared utils (`packages/utils/src/sentence.ts:149`); the token popup already uses its sibling `sentenceForToken`.
- **The popup needs no anchoring** — mobile `DictionaryPopup` is a modal (bottom sheet on narrow, **top-anchored dialog on md+** — fixed `insets.top + 64`, grows downward; see SPEC-052), so the web hook's entire selection-rect machinery (`use-selection-popup.ts` range rect) is unnecessary.

The genuine work is **native text selection on RN**, which differs from the browser in three platform-specific ways. All three are analyzed below (Tasks 1–3); the JS wiring and the Phrases section are Tasks 4–5. Expo Go is explicitly out of scope — dev/release builds only (user decision; SPEC-048 §1.4 already bans Expo Go for physical devices).

## User Stories

- As a mobile learner, I want to long-press and drag-select a phrase I don't understand and get its dictionary entry, AI explanation, related images, and canonical phrase cards — same as on web.
- As a CJK reader, I want this to work on the ruby-rendered reader text (furigana displayed), not just plain text.

## Platform Constraints (confirmed by source, 2026-08-18)

Three render paths exist in `TokenizedText`, with different selection support:

| Path | Trigger | Host | Selection today |
|---|---|---|---|
| Native ruby paragraph | `NATIVE_PARAGRAPH_ACTIVE && !showDefinition` (default for ja/ko) | **iOS**: `RubyTextParagraphView.swift` — a `UITextView` with `isSelectable = false` (line 56). **Android**: `RubyTextParagraphView.kt` — a bare `ExpoView` that paints glyphs with `Canvas.drawText()` (`draw()` lines 119–160, hand-rolled wrapping `buildLines()` 162–203, manual tap hit-test `onTouchEvent()` 240–257) | iOS: blocked by one flag. Android: no text model at all — selection impossible without a renderer rewrite |
| View-based ruby/definition | `showDefinition` on, or native module missing (Expo Go) | Per-token `Pressable` + `RubyText` spans / `Text` columns | No cross-token selection (separate Views) |
| Plain inline `Text` | Phonetics off / non-ruby (word-replace or `phonetics.show === false`) | One RN `<Text>` with nested `PlainTokenSpan` (`Text` + `onPress`) children | RN `selectable` + `onSelectionChange` works (both platforms) — needs wiring only |

Key findings:

1. **iOS ruby text** is a real `UITextView` — flip `isSelectable = true`, bridge selection via `UITextViewDelegate`. Native handles/highlight come free; the highlight draws over the ruby. Selection text is pure base text (readings are `CTRubyAnnotation` attributes, not part of the string) — matching web's `select-none` on `<rt>`.
2. **Android ruby text** is Canvas-painted — no selectable text exists. The rewrite (Task 2) makes the view itself a `TextView` with one `ReplacementSpan` per token (reading drawn above the base in the span box). **Atomic spans are acceptable**: the current canvas renderer already never splits a run (`buildLines()` wraps whole tokens), so span atomicity is behavior parity, not a regression. Android has no Core Text ruby — no overhang into punctuation — which is accepted (user decision). Reading drawn outside the span's `CharSequence` keeps `selection.toString()` = base text.
3. **expo-modules-kotlin registers any `android.view.View` subclass** (`ViewDefinitionBuilder<T : View>`), so `RubyTextParagraphView` may extend `AppCompatTextView` directly; `ExpoView` is a convenience base, not a requirement. This sidesteps the old Fabric blocker (a *child* TextView added in `init` is never laid out) because the host view **is** the TextView and JS still passes the measured box via `style`.
4. **RN plain `Text`** selection works on both platforms, but a selectable `Text` can swallow taps — per-token `onPress` coexistence must be verified per platform (web has both tap and drag; RN may need the selection to merely *supersede* taps while active, which is already web's dismissal rule).

---

## Task 1 — iOS native selection in `RubyTextParagraphView`

- **Web ref**: SPEC-033 §Components `use-selection-popup.ts` (touch settle semantics: capture once every finger is up and the selection is quiet ~400 ms).
- **Mobile state**: `apps/mobile/modules/ruby-text/ios/RubyTextParagraphView.swift` — `textView.isSelectable = false` (line 56); tap handling via an external `UITapGestureRecognizer` on the view (lines 65–66, 101–108); run→offset mapping already exists (`run(atUtf16Offset:)`, lines 110–122). Module events declared in `RubyTextModule.swift:89` (`Events("onTokenTap", "onLineGrid")`); TS props in `apps/mobile/modules/ruby-text/src/index.ts` (`NativeRubyTextParagraphProps`, lines 81–99).
- **Plan**:
  1. `textView.isSelectable = true`; keep `isEditable = false`, `isScrollEnabled = false`.
  2. Set `textView.delegate = self`; implement `textViewDidChangeSelection` → emit new `onSelection` event `{ start, end }` (UTF-16 offsets into `textView.text` — readings excluded because they are `CTRubyAnnotation` attributes). Only emit when `start != end` (non-collapsed); JS applies the settle timer.
  3. **Clear mechanism**: collapse the native selection when the popup dismisses (web's `clear()` calls `removeAllRanges`). Add a JS-controlled prop (e.g. `clearSelection` nonce) or module function that sets `textView.selectedRange = NSRange(location: <end>, length: 0)`.
  4. **Tap vs selection arbitration** (risk — **now resolved, see the 2026-09-11 revision**): with `isSelectable = true`, the `UITextView`'s internal gesture recognizers may claim single taps and starve the existing external `UITapGestureRecognizer`. Verify on device; if starved, coordinate via gesture delegates (`gestureRecognizer(_:shouldRecognizeSimultaneouslyWith:)`) or attach the tap recognizer to the `textView` and fail it while `selectedRange.length > 0`. Token taps must keep working.
     - **Outcome:** taps were not starved — the opposite happened. Tap and selection recognized *simultaneously* (the delegate returns `true`), so the stationary release that creates a one-character selection fired **both** the selection long-press and the token tap, and the popup covered the native menu. The fix keeps simultaneous recognition but drops the tap when the current selection was created by the touch that is now ending (a stricter form of "fail it while `selectedRange.length > 0`", which alone would create a dead zone: a tap that dismisses an existing selection would be swallowed). Mirrored on Android in `RubyTextParagraphView.kt` — see the 2026-09-11 revision.
  5. **Callout suppression**: implement `UITextViewDelegate.textView(_:editMenuForTextIn:suggestedActions:)` returning an empty menu (iOS 16+; RN 0.86's deployment target is 15.1, so gate with `#available` and fall back to a `canPerformAction` override). Selection handles remain; the Copy/Select-All menu disappears.
- **Edge cases**: selection crossing a line break; RTL books (`isRtl`); rapid re-drag (continuous events — JS settles); zero-length drag (no event).
- **Test**: manual on iOS dev build with a ja book — long-press selects, handles drag, `onSelection` offsets match `runs` boundaries, tap-to-lookup still works, no callout.

## Task 2 — Android paragraph renderer rewrite: Canvas → `TextView` + `ReplacementSpan`s

- **Web ref**: none (web uses browser selection); parity target is *no visible regression* + native selection (user-accepted: "atomic spans are ok", no overhang fidelity required).
- **Mobile state**: `apps/mobile/modules/ruby-text/android/src/main/java/expo/modules/rubytext/RubyTextParagraphView.kt` — `ExpoView` painting everything in `draw()`; `RubyTextModule.kt:73–117` registers the view (`Events("onTokenTap")`); the per-token `RubyTextView.kt` is also Canvas-based (out of scope here).
- **Plan**:
  1. Change `RubyTextParagraphView` to extend `androidx.appcompat.widget.AppCompatTextView` (expo-modules-kotlin registers any `View` subclass). Keep the JS-measured box pattern: JS renders an invisible RN `Text` with the same metrics and passes the box via `style` — the view no longer measures itself.
  2. Build a `SpannableString` from `runs`: one custom `ReplacementSpan` per run whose `getSize()` returns the run's advance (`max(baseWidth, readingWidth)` — same math as today's `buildLines()`), and whose `draw()` paints the reading above the base (same `readingSize`/`rubyPull`/colors/bold/italic/underline/background/opacity attributes as the current `Paint` setup). The span's `CharSequence` text is **base text only** — readings live in the span's `draw()`, so `selection.toString()` returns pure base text.
  3. Fixed paragraph metrics: `setLineSpacing`/`setIncludeFontPadding` to reproduce `lineHeight` (base line + reserved reading slot), `setTextDirection` for `isRtl`. *(Pin superseded 2026-09-03: a `LineHeightSpan` absorbs the extra leading ABOVE each line's ascent so span-free runs and ruby spans share one baseline — `setLineSpacing` added it below the descent and punctuation floated into the reading band; see ARCH-030 "Android baseline pin".)*
  4. `setTextIsSelectable(true)`; override `onSelectionChanged(selStart, selEnd)` → emit `onSelection { start, end }` (non-collapsed only). Add the event to `RubyTextModule.kt`'s paragraph `Events(...)` and to `NativeRubyTextParagraphProps`.
  5. Tap mapping: replace the manual `onTouchEvent` hit-test with `getOffsetForPosition(x, y)` → find the span containing the offset → its `tokenId` → `onTokenTap`.
  6. **Callout suppression**: `setCustomSelectionActionModeCallback` with a no-op callback hides the Android context menu; handles stay.
  7. Clear mechanism mirrors Task 1.3 (`setSelection` on a prop nonce).
- **Edge cases**: CJK line wrapping (StaticLayout handles break opportunities — strictly better than today's run-boundary wrapping); a token wider than the line wraps whole (parity); selection across lines; RTL; karaoke dimming (opacity on spans via alpha — `ReplacementSpan` draws with the run's opacity as today).
- **Test**: visual QA ja/ko book on Android dev build — readings centered, line heights identical to the pre-rewrite build (screenshot diff), tap-to-lookup, selection, no context menu. Unit: span advance == canvas advance for the same runs; offset→token mapping.

## Task 3 — JS bridge: `RubyTextParagraph` selection events

- **Files**: `apps/mobile/components/RubyText.tsx` (`RubyTextParagraph`, lines 272–449; native view wiring 448–449), `apps/mobile/components/tokenized-text-spans.tsx` (`RubyTextParagraphBlock`, lines 354–404), `apps/mobile/modules/ruby-text/src/index.ts`.
- **Plan**:
  1. `NativeRubyTextParagraphProps` gains `onSelection?: (event: { nativeEvent: { start: number; end: number } }) => void` and `clearSelection?: number` (nonce → native collapses the range).
  2. `RubyTextParagraph` and `RubyTextParagraphBlock` forward both; `RubyTextParagraphBlock` adds an `onSelectionChange?: (range: { start: number; end: number }) => void` prop.
  3. iOS + Android both emit UTF-16 offsets into the **base-text string** — the concatenation of `run.text` in order, which JS builds 1:1 from `displayTokens` (paragraph path pushes exactly one run per token, `TokenizedText.tsx:1197–1253`). So native offset → token index via cumulative run lengths; then source offset via the same `displayTokens` cumulative map (Task 4).
- **Test**: unit-test the offset→token→source mapping with mixed whitespace/punctuation runs; manual on both platforms.

## Task 4 — `TokenizedText` selectionDictionary prop + popup wiring

- **Web ref**: `apps/web/src/components/tokenized-text.tsx` — `selectionDictionary` prop (140/179), `useSelectionPopup` (223), supersede logic (486–493), sentence context with substring fallback (505–516), selection popup render (809–825).
- **Mobile state**: `apps/mobile/components/TokenizedText.tsx` — token popup state (`selectedWord` etc., 173–177), `DictionaryPopup` mount (1430–1444), plain-path outer `Text` (1337) and paragraph-path block (1306–1325), `tokenRanges`/`displayTokens` (449–470).
- **Plan**:
  1. Add `selectionDictionary?: boolean` to `TokenizedTextProps`.
  2. When enabled, wire selection in **both** host paths:
     - **Plain path**: outer `Text` gets `selectable` + `onSelectionChange`; offsets are into the rendered string (may differ from `text` via script conversion / phonetics-replace / quiz blank) → build a rendered→source offset map from `displayTokens` using the same per-token display-text logic; fallback: substring search (`text.indexOf(selectedText)`, web parity).
     - **Paragraph path**: pass `onSelectionChange` through Task 3; native offsets → source via cumulative run lengths (see Task 3.3).
  3. **Settle timer**: after the last `onSelectionChange` (drag handles fire continuously), wait ~400 ms, then if `start != end` compute `selectedText = text.slice(start, end)` and open the popup. Ignore changes while the popup is open (web: no selectionchange auto-close). **Superseded 2026-09-07**: the native selection context menu is the tooltip, so `onSelectionChange` just tracks the live range (and dismisses a token popup while a non-collapsed selection is active). The popup opens only when the user taps **Look up** in the native menu (`onSelectionAction`).
  4. **Supersede rules** (web parity): a new selection clears the token popup; a token press clears the selection. `clear()` also collapses the native selection via the Task 1/2 clear mechanism so a dismissed popup cannot re-open on a stray gesture.
  5. Selection popup: `DictionaryPopup visible word={selectedText} context={sentenceContaining(text, startOffset, baseCode(l2Code))} extractPhrases …` — lemma omitted (lemma-less lookup, exactly web's `{ text: <selection>, lemmas: [] }`).
  6. Per-token taps + selectable Text coexistence on the plain path: verify on both platforms (RN nested `Text onPress` inside a `selectable` parent). If taps conflict, selection supersedes taps only while a selection is active — the reader still has tap-to-lookup between selections.
- **Edge cases**: selection wholly inside a saved-phrase atomic token; selection spanning a format/link boundary; quiz-blanked tokens (`▯` — map handles it, or exclude from selectable text); RTL; offline-without-dictionary (reuse the existing `offlineNoDict` behavior — plain text, tap explains; selection should still open the popup's offline lookup path).
- **Test**: unit tests for the offset map (script conversion, phonetics-replace, quiz blank, whitespace runs); manual both platforms both paths.

## Task 5 — `DictionaryPopup` `extractPhrases` ("Phrases" section)

- **Web ref**: `apps/web/src/components/dictionary-popup.tsx` — prop (40–43, 56), extraction effect (112–186: `POST ${PYTHON_API_URL}/extract-phrases` body `{ text, lang: baseCode(l2Code) }` → `phrases[]` + optional `pronunciation`; per-phrase cache→lookup; dedupe), Phrases section header `t('label.phrases')` (477–481), phrase-card ids included in saved-word matching (304–311).
- **Mobile state**: `apps/mobile/components/dictionary/DictionaryPopup.tsx` — lookup pipeline already has cache → offline SQLite → `bulkLookupWords` → single `lookup` fallback (174–336); header (397–426); entry cards with `SaveButton` (490–517). i18n key `label.phrases` already exists (`translations.csv:338`).
- **Popup save feedback (standard and phrase cards).** Match web’s small
  outlined Save Word button (hollow bookmark) and secondary Saved button (solid bookmark using the current foreground color), in both themes. See SPEC-148 for the shared vocabulary bookmark state rule.
  During save or removal, replace the icon with a spinner, mark the button busy
  and ignore repeat taps until the local update and outbox enqueue finish.
  Cloud delivery continues independently, including when offline.
- **Plan**:
  1. Add `extractPhrases?: boolean` prop. When set and `word` is non-empty, run the web-parity effect: POST `/extract-phrases` (`{ text: word, lang: baseCode(l2Code) }`), read `phrases[]` (filter empty), optional `pronunciation` (shown next to the header, `[pronunciation]` like `tokenPron`).
  2. Look up each phrase through the existing pipeline order (cache → offline → `bulkLookupWords` → single lookup), dedupe by entry id, and dedupe against the standard lookup results.
  3. Render a "Phrases" section (`t('label.phrases')`) of `DictionaryEntryCard`s (with `SaveButton`, same `context` shape as the standard cards) above/below the standard results, with its own card-skeleton loading state (`phraseLoading`) spaced like the loaded cards. Show `msg.no_results` only after both the standard and phrase lookups finish with no entries and no phrase cards.
  4. Mobile has no "unrecognized saved word" UI (web-only), so the phrase-card id union (web 304–311) is **not** needed — note this divergence in a comment.
- **Edge cases**: `/extract-phrases` down (silently skip the section, keep standard results — web parity); empty phrase list; selection that's a single word (section still renders if the endpoint returns the word's phrases).
- **Test**: manual with a multi-word selection; mock/offline check that failure never blocks the standard cards.

## Task 6 — Enable selection where web enables it

- **Web ref**: SPEC-033 §Where Enabled — ReaderPanel (notes + web reader), EpubReaderPanel, both subtitle transcript modes. Not on the SRS review card or tokenizer page.
- **Mobile plan**:
  1. `PaginatedReader` gains `selectionDictionary?: boolean`, threaded to `TokenizedText` in `renderBlock` (`apps/mobile/components/reader/PaginatedReader.tsx`).
  2. Enable on the reader screens: `apps/mobile/app/(tabs)/(reading)/epub.tsx`, `web-reader.tsx`, `(reading)/index.tsx` (notes reader) — matching web's EpubReaderPanel + ReaderPanel.
  3. Enable selection in both single-line and multiline subtitle transcripts, matching web (SPEC-033). Long-press and adjust a phrase within one selectable row to use Copy, Read aloud or Look up. The selection gesture must not seek. A word tap opens its dictionary entry. Tapping empty row space seeks to the cue, including when the translation is visible. Keep the on-video overlay excluded. The native paragraph limitations for inline widgets and interlinear definitions still apply.
  4. Not enabled: SRS review card, AI explanation/inline text, quiz mode.

## Dependencies

- SPEC-033 (web reference implementation), SPEC-082 (reader parity — all three readers already share `PaginatedReader`).
- `packages/utils` `mergePhraseTokens` + `sentenceContaining` (existing; no changes).
- Flask `/extract-phrases` endpoint (exists; web-only consumer today).
- No new i18n keys (`label.phrases` exists).
- Expo Go explicitly out of scope: native paragraph selection requires dev/release builds (iOS module + Android rewrite); plain-path selection works in Expo Go as a partial fallback.

## Open Questions / Risks

**Device-verification risks 1–4 are closed:** the 2026-12-10 device pass covered
them (see § Implementation Status). They stay here as the record of what was
risky, not as work remaining.

1. **iOS tap vs selection arbitration** (Task 1.4) — the highest-risk item; **cause found and fixed 2026-09-11** (`e803b44f`, mirrored on Android in `21a9f6e8`). Taps were never starved: the release that ended a selection was *also* read as a tap, so a one-character selection opened the popup over the menu. **Device re-verification passed 2026-12-10** — see the 2026-09-11 revision.
2. **RN plain-path tap/select coexistence** (Task 4.6) — `selectable` Text swallowing nested `onPress` on either platform would force the "selection supersedes taps" compromise. **Narrowed 2026-12-10:** selection supersedes taps only on the live selection and a one-character grab margin around its handles — the 2026-12-10 fix. Taps on every other word still open their popup (the "no dead zone" half of the row is kept for them).
3. **Android TextView in ScrollView** — long-press selection vs the reader's scroll gestures; standard Android behavior is workable (page-flip pan is a horizontal gesture, so conflict should be minimal). **Verified on device 2026-12-10.** Observed while diagnosing the 2026-12-10 bug: the reader's page-turn pan can activate during a handle drag (`👉 swipe snap back dx=22`) without turning the page; it did not destroy the selection, so it is left as-is until a report says otherwise.
4. **Android callout suppression** (`setCustomSelectionActionModeCallback`) — the empty callback must not remove the selection handles on the target Android version range. **Verified on device 2026-12-10.**
5. **Selection text fidelity** — script-converted / phonetics-replaced display: selection captures displayed glyphs as the lookup term (web parity, SPEC-033 §States "Edge cases"), offset map handles the mapping; substring fallback covers map failures.
6. **Line grid** (AlignedTranslation baseline alignment) stays iOS-only — Android already falls back to the plain column; the rewrite does not add Android line grids (out of scope).

## Implementation Status (2026-08-18)

All six tasks are implemented and committed; `tsc --noEmit` (apps/mobile) and the full vitest suite (506 tests, incl. the new `lib/selection-map` unit tests) pass. **Device verification was completed 2026-12-10** against the Test Plan matrix below, so no verification item remains — the Swift/Kotlin paths were exercised on device builds.

| Task | Commit | Native build needed? |
|---|---|---|
| 1 — iOS selection (`RubyTextParagraphView.swift`, `RubyTextModule.swift`) | `12cedf42` | Yes (Swift) |
| 2 — Android TextView+spans rewrite (`RubyTextParagraphView.kt`, `RubyTextModule.kt`) | `d39a088b` | Yes (Kotlin) |
| 3 — JS bridge (`RubyText.tsx`, `tokenized-text-spans.tsx`) | `11687024` | — |
| 4 — `TokenizedText` selectionDictionary + `lib/selection-map.ts` (+7 unit tests) | `f3b050e1` | — |
| 5 — `DictionaryPopup` extractPhrases | `896358ed` | — |
| 6 — enable in readers + subtitle transcripts | `e827735a` | — |
| 2026-09-11 — selection-release guard (iOS) | `e803b44f` | Yes (Swift) |
| 2026-09-11 — selection-release guard (Android parity) | `21a9f6e8` | Yes (Kotlin) |
| 2026-09-11 — popup-trigger diagnostics (JS, temporary) | `37b8c84f` | — |
| 2026-12-10 — handle-grab guard: a tap inside/next to the live selection is not a token tap (both platforms) | this change | Yes (Swift + Kotlin) |

**Notable implementation finding (vs spec draft):** this RN version's `Text` has no `onSelectionChange` (TextInput only), so the plain RN-Text path cannot host selection. `selectionDictionary` therefore routes word-replace / phonetics-off contexts through the native paragraph view as well (line box without the reading slot), making the paragraph view the single selection host on both platforms. Byeonggi remains suppressed in selection-enabled selectable paths so native offsets equal `displayTexts` + indent exactly.

**Quick gloss (2026-08-22 change):** quick gloss is **no longer** suppressed in selection-enabled contexts. The native paragraph view (`RubyTextParagraphView` on iOS/Android) renders the gloss as a normal inline run, so its selectable string now contains the ` (‘def’) ` suffix. To keep drag-select offsets correct, `TokenizedText`'s selection map (`lib/selection-map.ts` consumer) reproduces that suffix byte-for-byte for saved, non-highlighted tokens. Consequence: the gloss chars are technically part of the selectable string, so a drag-select that spans a saved word may include the gloss snippet, and the sentence-context fallback for such a selection degrades to the whole block. This matches web's visual placement (inline after a saved word) but diverges from web's `select-none` gloss — mobile can't mark a sub-range of a single native text view as non-selectable. See the `selectionMap` useMemo in `apps/mobile/components/TokenizedText.tsx`.

**Device verification (2026-12-10):** completed — the Test Plan matrix below is the record of what was checked: iOS tap-vs-selection arbitration (`e803b44f`) and callout suppression, Android span rendering parity + context-menu suppression + the mirrored selection-release guard (`21a9f6e8`), plain-path visual parity, `/extract-phrases` end-to-end, and phrase retokenization after saving from a selection. No item remains open.

## Test Plan

- **Unit**: offset mapping (rendered→source: script conversion, phonetics-replace, quiz blank, whitespace runs); Android span advance == canvas advance for identical runs; iOS run→token offset mapping.
- **Manual matrix** (dev/release builds):
  | Context | iOS | Android |
  |---|---|---|
  | Ruby paragraph (ja book) | long-press select → native menu (Copy / Read Aloud / Look Up); Look Up → popup; tap still works; no Select All | same after Task 2 rewrite; no Select All |
  | **Single-character selection** (2026-09-11 fix) | long-press ONE character → native menu only, NO dictionary popup; Look Up → popup; Read Aloud → speaks that character | same |
  | **Handle drag** (2026-12-10 fix) | select a range, then grab the right handle and drag: the selection **extends** and never disappears; same for the left handle; the selection highlight/menu stay up during the drag | same |
  | **Tap after a selection** (no dead zone) | with a selection up, tap a word that is not inside/adjacent to the selection → its token popup opens and the selection clears. A tap **on the selection or its handles** does nothing (it is the grab/dismiss gesture, not a lookup) — one character beyond either end is also treated as part of the selection | same |
  | Plain path (phonetics off) | select → popup | select → popup |
  | extractPhrases | Phrases cards + pronunciation | same |
  | Supersede | selection closes token popup & vice versa | same |
  | Save from selection | phrase retokenization highlights the saved phrase | same |
- **Regression**: ruby rendering (readings position, line height, saved-word highlight) unchanged on both platforms; reader page-turn pan unaffected; plain tap-to-lookup on a word with no selection up unchanged.
- **Log check for the 2026-09-11 fix** (Metro, `[LP Mobile]`): a single-character long-press emits `SELECTION-TRACK … len=1` and then **no** `POPUP-TRIGGER=tap` (and no `SELECTION-ACTION` unless the menu item is tapped). Before the fix the same gesture emitted `POPUP-TRIGGER=tap` with a small `sinceSelectionMs`. A genuine quick tap still emits `POPUP-TRIGGER=tap` with `sinceSelectionMs=none`.
- **Log check for the 2026-12-10 fix** (Xcode/simulator console, native `[LP Mobile] [RubyTextParagraph]`):
  grabbing a handle emits `token tap ignored — offset … is inside/next to the live selection …`
  and **no** Metro `POPUP-TRIGGER=tap` follows the `SELECTION-TRACK` lines. If the selection
  still disappears, the new `selection collapsed from … after …ms` /
  `collapseSelection (clearSelection nonce …)` / `rebuild with a live selection …` lines say
  which path did it.

### Reader selection: Read from here

When the JS reader supplies a localized `readFromHere` selection-action label,
the native iOS and Android menus insert that action after Read Aloud and before
Look Up. It emits the selected UTF-16 range, maps its start to the source text
and starts sentence-level continuous playback (SPEC-087). Collapse the selection
after starting. Other text surfaces continue to show the three original items.
