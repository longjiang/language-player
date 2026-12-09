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

The banner is now auth-aware:

| Auth state | Banner |
|---|---|
| Signed out | `msg.ai_pro_feature_login` — "If you have Pro, please **log in**." The linked phrase opens the platform's login flow. |
| Signed in, not Pro | `msg.ai_pro_feature` plus an **Upgrade →** link (`action.upgrade`) to the platform's Go Pro destination. |
| Auth still resolving | Plain `msg.ai_pro_feature`, no link, so neither variant flashes wrongly. |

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

- Signed out (`useSession()` resolved with no user) → `t.rich('msg.ai_pro_feature_login')`
  with the linked phrase rendered as `<Link href="/login">`.
- Signed in, non-Pro → `msg.ai_pro_feature` + `<Link href="/{l1}/{l2}/go-pro">`
  labelled `action.upgrade` (the same destination the AI-chat Pro gate uses).
- `sessionStatus === 'loading'` → plain message, no link.

### Mobile — `AiExplanation`

- Signed out (`useAuth().user` null, `authLoading` false) → `renderTaggedText`
  with the linked phrase as a `<Text onPress>` that pushes `/login`.
- Signed in, non-Pro → message + `<Text onPress>` pushing the native Go Pro
  screen (`/(tabs)/(me)/go-pro`) — mobile purchases stay in the app (ADR-0034),
  so it does not open the website.
- `authLoading` → plain message, no link.

### Extension — dictionary card and line explanation

- The dictionary modal (`DictionaryCard`) already has `isLoggedIn` from
  `SavedWordsProvider` and `onRequireLogin` (the Save flow's login dialog).
  Signed out → the `<login>` phrase is a button that opens that login dialog.
  Signed in, non-Pro → `action.upgrade` anchor to the Language Player web
  Go Pro page (`languagePlayerPath(l1, l2, 'go-pro')`, new tab), matching
  SPEC-086 §8.3 ("link the upgrade action to the Language Player web Go Pro page").
- The line-explanation modal renders outside `SavedWordsProvider`, so it reads
  the same auth state through `src/use-is-logged-in.ts`; its login button reuses
  the frame's login dialog and restores the explanation surface after sign-in.
- `wordsLoading` / auth-resolution → plain message, no link.

## Acceptance criteria

- Signed-out learner on every platform sees the "If you have Pro, please log in."
  sentence with a working login link, and no upgrade link.
- Signed-in free learner sees the Pro-feature sentence with a working Upgrade
  link to the platform's Go Pro destination, and no login link.
- While auth state is unresolved, no link is rendered.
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
