# SPEC-147 — Mobile keyboard input visibility

## Metadata

- **Spec ID**: SPEC-147
- **Feature**: Keyboard-safe text entry across the native mobile app
- **Status**: in-progress — approved; device verification tracked below
- **Created**: 2026-12-18
- **ROADMAP Phase**: Not scheduled

## Overview

When the software keyboard opens, learners should be able to see what they are
typing and use the action that goes with the field without dismissing the
keyboard. The reported case is a free-form Ask DeepSeek follow-up in the reader
dictionary popup after a long explanation. Its existing fix is documented in
[SPEC-035](035-ai-explanation-follow-ups.md#keyboard-behavior-in-the-mobile-dictionary-popup)
and was checked on iPad; the iPhone bottom sheet still needs a direct check.
Use this case as a regression check, not as proof that other layouts work.

## Required behaviour

1. On focus, keep the active field and caret in the visible part of the layout
   without requiring a manual scroll. For a multiline field taller than the
   available space, keep the caret and active line visible and let the field
   scroll. Keep the paired action (such as Send, Apply, or Save) visible for a
   pinned composer or reachable in the same scroll surface while the keyboard
   stays open for an inline form. The first tap on the action must work.
2. Moving between fields, changing keyboard height, rotating, or dismissing the
   keyboard must not clip the active row, erase the draft, or leave a stale
   keyboard-sized gap. Respect safe areas; do not hide content behind a pinned
   row. Preserve existing submit, cancel and dismissal semantics.
3. This audit covers native iOS and Android only, including app-owned fields
   beside WebViews. Browser layouts and forms on third-party websites are out of
   scope; there is no intended change to web feature behaviour.

## Audit and implementation plan

Start with the source inventory in
[ADR-0047](../adr/0047-mobile-keyboard-aware-inputs.md#mobile-input-coverage-audit-2026-12-18).
Reconcile it against current direct inputs and shared wrappers. Record each
surface, the layout that owns it, the paired action, and a verdict: passes on
device, reproducible failure, pending device verification, or out of scope
(with reason). Do not treat code-only findings as observed defects.

| Order | Surfaces to check |
| --- | --- |
| Regression | Reader dictionary Ask DeepSeek: short and long replies, iPhone bottom sheet and iPad popup. |
| 1. High risk | Auth forms (including OTP and password reset), note editor, PDF/image page jump, and pinned chat/roleplay composers. |
| 2. Dialogs and other AI surfaces | Advanced subtitle search; playlist create/rename; video report Other; profile deletion; reader rename; AI on dictionary detail, watch, reader/text actions and help pages; EPUB table-of-contents search. |
| 3. Coverage sweep | Textbook inputs and new chat, spell review, top-aligned searches and result selection, and app-owned response fields next to WebViews. Keep already passing surfaces unchanged. |

Follow ADR-0047: use the existing shared `KeyboardAwareScrollView` for inline
inputs and keep taps on controls working with `keyboardShouldPersistTaps="handled"`.
For bottom-pinned composers, use the existing keyboard-height spacer pattern:
the scrollable content shrinks and the composer stays above the keyboard.
Opt input-bearing dialogs into the appropriate layout rather than changing
display-only dialogs. Apply keyboard avoidance once per layout; do not stack
insets, hard-code offsets by device, or add another keyboard dependency.

## Acceptance criteria

- The inventory accounts for app-owned text-entry surfaces, including shared
  screens, sheets, and dialogs. Record device, orientation, keyboard condition,
  and pass/fail or pending status. List any untested target explicitly.
- Run the high-risk flows on iPhone Pro Max, iPhone Pro, and iPhone Mini (or an
  equivalent Mini-sized simulator), plus iPad and edge-to-edge Android.
  Use a device or simulator running the change, not an older TestFlight build. Include portrait, constrained landscape, a tall or
  alternate keyboard, and long content where applicable. Check field and action
  with the keyboard still open, then verify that dismissal restores the layout.
- Reproduce and recheck each fixed issue through its actual entry point. Where
  tooling allows, assert that the field and any pinned action clear the keyboard
  edge; otherwise record the observed result. Verify a physical keyboard does
  not leave a spurious inset. Avoid recording private text in evidence.
- Use the existing native module and a compatible development build. No new
  native dependency or build is required for these layout changes.

## Dependencies

- [ADR-0047: Mobile keyboard-aware inputs](../adr/0047-mobile-keyboard-aware-inputs.md)
- [SPEC-035: AI Explanation Follow-ups](035-ai-explanation-follow-ups.md)
- [ARCH-028: Local development and device verification](../arch/028-local-development-runbook.md)

## Implementation and verification record

| Input family / layout owner | Paired action | Result |
| --- | --- | --- |
| Dictionary popup in Page/Text readers and other tokenized surfaces (existing keyboard-aware popup scroll) | Send follow-up | iPad 10 portrait: input bottom 675 pt and Send bottom 676 pt; keyboard top 898 pt. Field focused; no follow-up submitted. Phone sheet and alternate keyboards pending. |
| PDF/image Page View toolbar (shared `OriginalView`) | Confirm page | iPad 10 portrait PDF: field bottom 815 pt, Apply bottom 823 pt, keyboard top 898 pt. One Apply tap dismissed the keyboard and restored toolbar position without changing the page. The iPad's original floating numeric pad interfered with the row; it now uses numbers-and-punctuation on iPad. Image route and phone layouts pending. |
| Login, registration/referral, password reset and OTP (`AuthContainer`) | Continue/submit/verify | Converted the shared form layout to keyboard-aware scrolling. Device checks with autofill and a tall keyboard pending. The account deep-link page uses this same wrapper. |
| Note editor and standalone/embedded chat conversation | Read or Send | Shared height spacer reflows both layouts rather than overlaying their content. Existing roleplay written answers remain in TaskShell. Device checks pending. |
| Playlist create/rename/Add to Playlist, video report Other, profile DELETE | Create, Save, Add, or Send | Input and action share a bounded keyboard-aware scroll area. Device checks pending; do not submit a real report or account deletion for verification. |
| Advanced subtitle search | Apply/reset | Pinned footer, shrinking search options on both dialog sizes. The video filter above search results is top-aligned and unchanged. Device checks pending. |
| Dictionary detail, watch, grammar detail/dialog, reader/text actions, and help Ask AI | Send follow-up/question | Inline AI composer uses the owning screen/dialog scroll. Preserves a single keyboard adjustment per migrated host. Open a long transcript and focus the last input on device; pending. |
| PDF/EPUB/Notes TOC search and reader rename (notes sidebar and visited sites) | Select result or finish rename | Search header stays pinned above reflowing results; rename uses its existing inline commit behaviour inside keyboard-aware scrolling. Device checks pending. |
| Review spell, revealed review-card AI, textbook task fields (blanks, free write, mock responses, roleplay answers), and new-chat setup | Submit/continue/send | Existing keyboard handling retained. Verify long revealed AI separately; do not replace the gesture-bound review scroll view (ADR-0047). Scrabble's hidden field does not summon the software keyboard. |
| Top-aligned search/filter surfaces (media, TV/channels, reader shelf and web-reader address, dictionary/vocabulary, grammar browser, language picker, help and settings), dashboard address widget, and design controls | Select result or open address | Source-checked, with no blanket keyboard wrapper added. Device check pending: first result tap should work with the keyboard up. Third-party WebView form fields are outside the app-owned inventory. |

The iPad checks above are smoke tests, not a sign-off on every row. The
portrait phone checks below cover two entry points. Constrained landscape,
tall/alternate keyboards, physical keyboards, and the other matrix rows
still need device coverage.

### Physical iPhone follow-up

| Device (portrait; Debug build fed by Metro) | PDF page jump | Dictionary DeepSeek follow-up |
| --- | --- | --- |
| iPhone 15 Pro Max | Visible numeric field and Apply; one tap changed page 30 to 29, then restored page 30. Keyboard top 949 pt; field bottom 890 pt. | After scrolling the composer into view in the long explanation, field and Send remained visible with the keyboard open (bottoms 521/522 pt versus keyboard top 629 pt). |
| iPhone 12 Pro | Visible field and Apply; one tap changed page 1 to 2, then restored page 1. Field/Apply bottoms 802/810 pt versus keyboard top 861 pt. | With the composer initially near the keyboard edge, focusing it moved the field up 29 pt. Field/Send bottoms 536/537 pt versus keyboard top 560 pt. |
| iPhone 13 mini (dev build 57) | Field and Apply were visible with the numeric keyboard open. One tap changed page 30 to 29, then page 30 was restored. | Scrolling exposed the composer; focusing the field moved it up 43 pt. Field/Send bottoms 495/496 pt versus keyboard top 519 pt. |

No DeepSeek follow-up message was sent. These are portrait checks of two
entry points, not a full pass of the audit matrix. On the Pixel 5a the Play
Store install and retained Android Debug APK have different signatures, so
an in-place update is unavailable. Do not uninstall the Play Store app
without approval; an uninstall removes local app data.

### Android follow-up after the memory fix

On the Pixel 5a in portrait, the PDF page field and Apply cleared the numeric
keyboard (field bottom 1396 px, Apply bottom 1417 px, keyboard top 1480 px).
One tap on Apply moved from page 1 to 2; the original page was restored.
After reconnecting, the DeepSeek follow-up field and Send button both stayed
above the software keyboard (bottoms 1451/1449 px, keyboard top 1480 px).
No follow-up was sent, and the popup was closed.
