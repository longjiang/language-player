# SPEC-134: Auth-aware "Pro feature" banner (web, mobile, extension)

## Metadata

- **Spec ID**: SPEC-134
- **Feature**: The AI-explanation Pro gate tells signed-out learners to log in and signed-in free learners to upgrade
- **Status**: complete
- **Created**: 2026-12-09
- **ROADMAP Phase**: Phase 4 — Dictionary
- **Governing decisions**: [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) (Pro gating), [ADR-0033](../adr/0033-ui-translation-locale-support.md) (18 locales)
- **Related**: [SPEC-086](086-chrome-extension-side-panel-redesign.md) §8.3 (extension AI explanation), [SPEC-033](033-selection-actions.md), [SPEC-084](084-mobile-selection-dictionary.md), [SPEC-087](087-paginated-reader.md)
- **As-built**: [ARCH-019](../arch/019-chrome-extension-architecture.md) (extension Pro-gating table)
- **Files**:
  - Web: `apps/web/src/components/ai-explanation.tsx`
  - Mobile: `apps/mobile/components/dictionary/AiExplanation.tsx`
  - Extension: `apps/chrome-extension/src/components/DictionaryCard.tsx`, `apps/chrome-extension/src/page-dictionary-frame.tsx`
  - Copy: `translations.csv` → `msg.ai_pro_feature`, `msg.ai_pro_feature_login`, `action.upgrade`

## Overview

The "Let DeepSeek explain" surface is Pro-gated on web, mobile and the Chrome
extension. Its free-user gate previously rendered one message for everyone —
*"Pro feature: Get AI explanations of words in context."* — with no action. A
learner who **already has Pro** but is signed out saw no path forward, and a
signed-in free learner had no upgrade path from the banner.

The banner keeps its message + upgrade CTA in every auth state, and adds a
second, smaller line for signed-out learners:

| Auth state | Banner |
|---|---|
| Signed out | **Primary line:** `msg.ai_pro_feature` + a small **Upgrade →** button (`action.upgrade`) to the platform's Go Pro destination. **Secondary line (smaller):** `msg.ai_pro_feature_login` — "If you have Pro, please **log in**." — with the linked phrase opening the platform's login flow. |
| Signed in, not Pro | Primary line only: `msg.ai_pro_feature` + the **Upgrade →** button. No login hint (they are already signed in). |
| Auth still resolving | Primary line only; the login hint is withheld until auth resolves so it cannot flash for a signed-in learner. |

The upgrade CTA is a real button (small, warning/amber-filled) rather than a
text link, so it reads as the primary action; the login hint below it is the
secondary, smaller line.

This matters because Pro status lives on the account, not the device: a learner
on a fresh browser/extension profile may already be paying, and the old banner
looked like a paywall with no way to use what they had bought.

## Copy and markup

One CSV row carries the signed-out sentence, with the linked phrase wrapped in
`<login>…</login>` so translators can move it within the sentence (the same
rich-tag convention as `promo.*` / `saveReviewAnywhere`):

```
msg.ai_pro_feature_login = If you have Pro, please <login>log in</login>.
```

Each platform parses the same row with its existing helper — next-intl
`t.rich` on web, `renderTaggedText` on mobile (`apps/mobile/lib/tagged-text.tsx`)
and in the extension (`apps/chrome-extension/src/tagged-text.tsx`). Unknown tags
render literally so a missing renderer is visible. `action.upgrade` is the
signed-in link label; no new "upgrade" string was added.

## Per-platform behaviour

### Web — `AiExplanation`

- Every auth state renders `msg.ai_pro_feature` + a small amber
  `<Link href="/{l1}/{l2}/go-pro">` button labelled `action.upgrade` (the same
  destination the AI-chat Pro gate uses).
- Signed out (`useSession()` resolved with no user) adds a smaller second line:
  `t.rich('msg.ai_pro_feature_login')` with the linked phrase as
  `<Link href="/login">`.
- `sessionStatus === 'loading'` → primary line only, no login hint.

### Mobile — `AiExplanation`

- Every auth state renders `msg.ai_pro_feature` + a small amber `Pressable`
  button labelled `action.upgrade` that pushes the native Go Pro screen
  (`/(tabs)/(me)/go-pro`) — mobile purchases stay in the app (ADR-0034), so it
  does not open the website.
- Signed out (`useAuth().user` null, `authLoading` false) adds a smaller second
  line: `renderTaggedText` with the linked phrase as a `<Text onPress>` that
  pushes `/login`.
- `authLoading` → primary line only, no login hint.

### Extension — dictionary card and line explanation

- The dictionary modal (`DictionaryCard`) already has `isLoggedIn` from
  `SavedWordsProvider` and `onRequireLogin` (the Save flow's login dialog).
  Every auth state renders `aiProFeature` + an `action.upgrade` **button**
  (`.lpv-explain-pro-button`, warning/amber fill) linking to the Language Player
  web Go Pro page (`languagePlayerPath(l1, l2, 'go-pro')`, new tab), matching
  SPEC-086 §8.3 ("link the upgrade action to the Language Player web Go Pro page").
- Signed out (`!wordsLoading && !isLoggedIn`) adds the smaller
  `aiProFeatureLogin` line whose `<login>` phrase is a button opening that login
  dialog.
- The line-explanation modal renders outside `SavedWordsProvider`, so it reads
  the same auth state (plus a `loading` flag) through `src/use-is-logged-in.ts`;
  its login button reuses the frame's login dialog and restores the explanation
  surface after sign-in.
- `wordsLoading` / auth-resolution → primary line only, no login hint.

## Acceptance criteria

- Every learner sees the Pro-feature sentence with a working, small
  amber/yellow Upgrade button to the platform's Go Pro destination.
- A signed-out learner additionally sees the smaller "If you have Pro, please
  log in." line with a working login link.
- A signed-in free learner does not see the login hint.
- While auth state is unresolved, the login hint is not rendered.
- All copy comes from `translations.csv` in all 18 locales; no hardcoded English.
- Extension: the login card opened from the banner is clamped to the same 28rem
  card width as the web login card (see ARCH-019).

## Non-goals

- No change to who is gated (the binary Pro check, ADR-0034) or to the AI
  request/prompt path.
- No new signup/upgrade flow: web and mobile reuse their existing login and
  Go Pro destinations; the extension reuses its login dialog and opens the
  website for purchase.
- No quota/trial messaging (ADR-0034's deferred quota options).
