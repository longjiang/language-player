# SPEC-134: Pro upgrade surfaces — one unified banner (web, mobile, extension)

## Metadata

- **Spec ID**: SPEC-134
- **Feature**: One banner design for every Pro upsell — feature line + `[ Upgrade → ]` + sale line + log-in prompt — with a single Pro color token
- **Status**: **design agreed 2026-12-09 — implementation pending.** This revision is spec-only: no application code has been changed yet. §7 is the implementation plan.
- **Created**: 2026-12-09 (as the AI-explanation banner spec); rewritten 2026-12-09 as the unified Pro-banner design
- **ROADMAP Phase**: cross-cutting — ADR-0034 gating (Phase 3 transcript limit, Phase 4 dictionary/AI, review settings)
- **Governing decisions**: [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) (Pro gating), [ADR-0033](../adr/0033-ui-translation-locale-support.md) (18 locales), [ADR-0011](../adr/0011-shared-design-tokens.md) (shared design tokens), [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md) (auth through Flask)
- **Related specs**: [SPEC-086](086-chrome-extension-side-panel-redesign.md) §8.3 (extension AI explanation), [SPEC-112](112-coupon-driven-sales.md) (featured coupon / sale), [SPEC-033](033-selection-actions.md), [SPEC-084](084-mobile-selection-dictionary.md), [SPEC-087](087-paginated-reader.md)
- **As-built**: [ARCH-019](../arch/019-chrome-extension-architecture.md) § "Pro Gating (ADR-0034)"; [ARCH-022](../arch/022-payment-subscription-mailerlite.md)
- **Files** (surfaces, and the planned shared pieces):
  - Web surfaces: `apps/web/src/components/ai-explanation.tsx`, `video/subtitle-display.tsx`, `video/subs-search-results.tsx`, `settings/review-settings.tsx`, `ai-chat/chat-pro-gate.tsx`, `ai-chat/chat-conversation.tsx`, `ai-chat/new-chat-form.tsx`, `textbook/roleplay.tsx`, `app/[l1]/[l2]/profile/page.tsx`
  - Mobile surfaces: `components/dictionary/AiExplanation.tsx`, `video/SubtitleDisplay.tsx`, `video/SubsSearchResults.tsx`, `settings/ReviewSettings.tsx`, `ai-chat/ChatProGate.tsx`, `ai-chat/ChatConversationView.tsx`, `app/(tabs)/(vocab)/ai-chat/new.tsx`, `textbook/Roleplay.tsx`, `app/(tabs)/(me)/profile.tsx`
  - Extension surfaces: `src/transcript-app.tsx`, `src/components/DictionaryCard.tsx`, `src/page-dictionary-frame.tsx`, `src/components/AccountModal.tsx`
  - Planned shared pieces: a `ProBanner` component per app (web/mobile/extension), `packages/shared/src/tokens.ts` (`pro` token), a shared featured-coupon helper, an extension `use-featured-coupon` hook
  - Copy: `translations.csv`; limits in `packages/utils/src/fsrs-scheduler.ts`, `apps/web/src/components/video/subtitle-display.tsx`, `apps/web/src/components/video/subs-search-results.tsx`

## Overview

Pro status lives on the **account**, not the device. A learner can be signed out
on a fresh browser profile, a second device, or a just-reloaded extension while
already paying for Pro.

Today every Pro surface has grown its own banner: different copy lengths,
different CTA labels ("Upgrade to Pro", "Go Pro", "Upgrade"), a sale line only on
web, a log-in hint only on the AI-explanation banner, and text links vs filled
buttons. This spec replaces all of them with **one banner design**: three slots
in a fixed order, one CTA label, one Pro color.

```
1. feature line   — what needs Pro (surface-specific copy) + [ Upgrade → ]
2. sale line      — the featured sale, when one is on (web + extension only)
3. log-in prompt  — only when the learner is signed out (smaller)
```

Gating rules are unchanged: ADR-0034 remains the source of truth for what is
free vs Pro.

### Decisions recorded (agreed 2026-12-09)

1. **Sale slot** renders on **web and the extension only**; mobile keeps no sale
   line (store billing cannot honour a Stripe coupon — SPEC-112 §7). The
   extension is a legitimate sale consumer because its upgrade CTA opens the web
   checkout.
2. **Feature line stays surface-specific** (what is gated), rather than one
   generic "You need Pro" sentence; only the structure, CTA and color are
   unified.
3. **One CTA**: `[ Upgrade → ]` (`action.upgrade`) with a Pro-colored fill on
   every banner. The Pro yellow becomes a first-class semantic token
   (`pro` / `proForeground`) used for anything Pro/upgrade — the same yellow as
   the saved-word bookmark — instead of `amber-*` / warning colors.
4. **All Pro surfaces** are unified (inline banners, the AI Chat gate and the
   profile/account upsell), not only the inline banners.

## 1. The banner anatomy (normative)

### 1.1 Slots, in order

| # | Slot | Content | When |
|---|---|---|---|
| 1 | **Feature line** | Surface-specific message saying what needs Pro, plus the **`[ Upgrade → ]`** button | Always |
| 2 | **Sale line** | `msg.sale_banner` (campaign title + percent) and `msg.sale_use_code` · `msg.sale_offer_ends` | Only when a featured sale is live, and only on **web + extension** |
| 3 | **Log-in prompt** | `msg.ai_pro_feature_login` ("If you have Pro, please `<login>`log in`</login>`.") in smaller type, linked phrase opens login | Only when auth is resolved and the learner is **signed out** |

The CTA button is part of slot 1: the feature line and `[ Upgrade → ]` sit on
one row when there is width, and the button wraps below the text on narrow
panels/phones. Slots 2 and 3 are full-width lines below.

### 1.2 Master wireframe — inline banner (web)

Signed out, with a sale running (the maximal case):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Upgrade to Pro for complete transcripts, unlimited word examples,        │
│ and more.                                          [ Upgrade → ]         │
│ Summer sale: 40% off lifetime Pro                                        │
│ Use code SUMMER · Offer ends Aug 31, 2026                                │
│ · If you have Pro, please ⟨log in⟩. ·                                    │
└──────────────────────────────────────────────────────────────────────────┘
```

Signed in, not Pro (no log-in prompt; the sale still shows when live):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Upgrade to Pro for complete transcripts, unlimited word examples,        │
│ and more.                                          [ Upgrade → ]         │
│ Summer sale: 40% off lifetime Pro                                        │
│ Use code SUMMER · Offer ends Aug 31, 2026                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### 1.3 Master wireframe — mobile (no sale slot, per SPEC-112)

```
┌──────────────────────────────────────────────┐
│ Upgrade to Pro for complete transcripts,     │
│ unlimited word examples, and more.           │
│                        [ Upgrade → ]         │
│ · If you have Pro, please ⟨log in⟩. ·        │
└──────────────────────────────────────────────┘
```

Mobile renders **no sale line**: store billing charges the App Store / Play
price, which a Stripe coupon cannot discount (SPEC-112 §7). The sale slot is
simply absent, not an empty space.

### 1.4 Auth and sale state matrix

| Auth state | Sale on | Slot 1 (feature + CTA) | Slot 2 (sale) | Slot 3 (log in) |
|---|---|---|---|---|
| Signed out | yes | ✅ | ✅ web/ext only | ✅ |
| Signed out | no | ✅ | — | ✅ |
| Signed in, free | yes | ✅ | ✅ web/ext only | — |
| Signed in, free | no | ✅ | — | — |
| Auth resolving | either | ✅ | ✅ web/ext only | — (never flash) |
| Pro | either | — banner not rendered | — | — |

### 1.5 Layout variants

| Variant | Used by | Shape |
|---|---|---|
| **Inline** | limit banners (transcript, subs-search, review), AI explanation, AI Chat inline errors | Full-width card inside the content flow: tinted Pro background, Pro border, centered content |
| **Gate** | AI Chat route gate | Centered card (lock icon + feature line + description + slots) that replaces the gated page |
| **Bare** | profile / account upsell | Same slot content inside the existing plan/account card, no extra border or tint |

### 1.6 CTA label and destination (one label, platform-appropriate target)

- Label: **`action.upgrade` → `[ Upgrade → ]`** on every banner. "Go Pro" and
  the long "Upgrade to Pro" are no longer used as banner CTA labels.
- Destination: the platform's Go Pro destination — never a surface that cannot
  complete the purchase:
  - **Web:** `/{l1}/{l2}/go-pro` (signed-out visitors are redirected to
    `/login?redirect=…/go-pro` by that page).
  - **Mobile:** the native Go Pro screen (`/(tabs)/(me)/go-pro`, IAP per
    ADR-0034) — never the website.
  - **Extension:** the Language Player web Go Pro page
    (`languagePlayerPath(l1, l2, 'go-pro')`) in a new tab; the extension never
    collects payment.

### 1.7 Behaviour rules

1. **Pro users never see a banner** on any surface.
2. **In-flow, never blocking** — inline banners sit in the scroll flow at the
   limit (below the last free subtitle line, above the truncated subs-search
   list, under the review limit control). Only the AI Chat gate replaces the
   gated content, and only on the AI Chat routes.
3. **The log-in prompt never appears while auth is resolving**, and never for a
   signed-in learner.
4. **One component per app.** Every surface renders the app's shared
   `ProBanner`; no surface keeps a hand-rolled copy. Surface differences are
   props (feature line, destination, variant), not new markup.
5. **Accessibility:** the CTA is a real button/link element (not a clickable
   div), labelled by its text; the log-in phrase is a link; the banner is not
   the only path to login (the header/profile menu also has Log in); contrast is
   provided by the Pro token pair (see §2).

## 2. The Pro color token (normative)

There is **one yellow** for anything Pro: the same yellow as the saved-word
bookmark (`colors.yellow[500]`, `38 92% 50%`). It becomes a semantic token so
Pro UI never hardcodes amber/yellow values.

| Token | Light | Dark | Use |
|---|---|---|---|
| `pro` | `38 92% 50%` | `38 92% 50%` | Pro/upgrade accent: CTA fill, banner border, banner tint, Pro badges |
| `proForeground` | `30 70% 10%` | `30 70% 10%` | Text/icon on a `pro` fill (dark on yellow for contrast) |

Rules:

- **One token, all platforms.** It is defined in
  `packages/shared/src/tokens.ts` (`SemanticColors.pro` / `proForeground`) and
  mirrored into the web (`globals.css` + Tailwind `pro` colors), mobile
  (`global.css` + Tailwind) and extension (`--lpv-pro` / `--lpv-pro-foreground`
  in `content.css` and `sidepanel.css`).
- **Use it for the accent, not for body text.** Banner text uses the normal
  foreground/muted-foreground tokens (yellow text on a light background fails
  contrast); the Pro token paints the CTA fill, the banner border/tint, and any
  Pro badge. Existing `amber-*` / `--lpv-warning` usages in Pro UI are replaced
  by the Pro token. `warning` keeps its own meaning (real warnings such as the
  L2-mismatch banner).
- The token is intentionally aliased to the saved-word yellow today; a future
  brand change can move `pro` without touching `warning` or the saved-word
  bookmark.

## 3. Copy and i18n

All copy comes from `translations.csv` (18 locales, ADR-0033); no surface
hardcodes English, and no new keys are needed for this design.

| Key | Slot | English |
|---|---|---|
| `msg.upgrade_to_pro_banner` | 1 (transcript, subs-search, profile) | Upgrade to Pro for complete transcripts, unlimited word examples, and more. |
| `msg.ai_pro_feature` | 1 (AI explanation) | Pro feature: Get AI explanations of words in context. |
| `msg.free_new_cards_limit` | 1 (review cap) | Free accounts can add up to 20 new cards a day. Upgrade to Pro to set a higher daily limit. |
| `msg.ai_chat_pro_title` (+ `msg.ai_chat_pro_desc`) | 1 (AI Chat gate) | AI Chat is a Pro feature / Practise real conversations with an AI that stays in character and speaks {l2}. |
| `action.upgrade` | 1 (CTA label) | Upgrade |
| `msg.sale_banner` | 2 | {title}: {pct}% off lifetime Pro |
| `msg.sale_use_code` · `msg.sale_offer_ends` | 2 | Use code {code} · Offer ends {date} |
| `msg.ai_pro_feature_login` | 3 | If you have Pro, please `<login>`log in`</login>`. |

- The feature line stays surface-specific (§1.1): it explains *what* is gated,
  which a generic "You need Pro" sentence cannot.
- Rich text: slot 3 uses the `<login>…</login>` tag so translators can move the
  linked phrase; each platform parses the same row with its existing helper —
  next-intl `t.rich` (web), `renderTaggedText` (mobile
  `lib/tagged-text.tsx`, extension `src/tagged-text.tsx`).
- Sale copy is the SPEC-112 copy: title from the coupon's localized
  `publicTitleI18n`, code and expiry from the same response, so the banner can
  never disagree with the checkout price.

## 4. Inventory — surfaces and what the unification changes

| # | Surface | App | Component | Trigger | Feature line | Current → unified |
|---|---|---|---|---|---|---|
| 1 | AI explanation | Web | `ai-explanation.tsx` | Non-Pro taps "Let DeepSeek explain" | `msg.ai_pro_feature` | Two-line banner with an "Upgrade" text-style button and login hint → unified inline banner |
| 2 | AI explanation | Mobile | `dictionary/AiExplanation.tsx` | same | same | same → unified inline banner (no sale) |
| 3 | AI explanation (dictionary + line explain) | Extension | `components/DictionaryCard.tsx`, `page-dictionary-frame.tsx` | Non-Pro opens explain | `aiProFeature` | Two-line banner with a small amber button + login hint → unified inline banner (with sale) |
| 4 | Transcript free limit (10 lines) | Web | `video/subtitle-display.tsx` | `!isPro && lines > FREE_TRANSCRIPT_LINES` | `msg.upgrade_to_pro_banner` | Card + `SaleNotice` + text link, no login hint → unified inline banner |
| 5 | Transcript free limit (10 lines) | Mobile | `video/SubtitleDisplay.tsx` | same | same | Footer text + filled default button → unified inline banner (no sale) |
| 6 | Transcript free limit (10 lines) | Extension | `src/transcript-app.tsx` | same; CTA pulses at the last free line | `freeSubtitleLimitReached` + `upgradeToProBanner` | In-flow amber banner + outlined pill link, no sale/login → unified inline banner (with sale), keep the pulse on the CTA |
| 7 | Subs-search free limit (5 examples) | Web | `video/subs-search-results.tsx` | `!isPro && totalHits > FREE_SUBS_SEARCH_HITS` | `msg.upgrade_to_pro_banner` | Strip + `SaleNotice` + text link → unified inline banner |
| 8 | Subs-search free limit (5 examples) | Mobile | `video/SubsSearchResults.tsx` | same | same | Strip + link-style button → unified inline banner (no sale) |
| 9 | Review new-card cap (20/day) | Web | `settings/review-settings.tsx` | limit denied, or `!isPro && dailyNewLimit > FREE_SRS_DAILY_NEW_CARDS` | `msg.free_new_cards_limit` | Card + `SaleNotice` + text link → unified inline banner |
| 10 | Review new-card cap (20/day) | Mobile | `settings/ReviewSettings.tsx` | same | same | Card + link-style button → unified inline banner (no sale) |
| 11 | AI Chat gate | Web | `ai-chat/chat-pro-gate.tsx` (all `ai-chat` routes) | non-Pro opens any AI Chat page | `msg.ai_chat_pro_title` + desc | Centered card with "Go Pro" → unified **gate** variant with `[ Upgrade → ]` |
| 12 | AI Chat gate | Mobile | `ai-chat/ChatProGate.tsx` (conversation/index/new) | same | same | Centered card with "Go Pro" → unified **gate** variant (no sale) |
| 13 | AI Chat inline errors | Web | `chat-conversation.tsx`, `roleplay.tsx`, `new-chat-form.tsx` | `pro_required` error | `msg.ai_chat_pro_title` | Gate card in conversation/roleplay; message-only in new-chat form → unified inline banner everywhere |
| 14 | AI Chat inline errors | Mobile | `ChatConversationView.tsx`, `Roleplay.tsx`, `ai-chat/new.tsx` | `pro_required` error | same | Go Pro link / gate card / message-only → unified inline banner everywhere |
| 15 | Profile upsell | Web | `app/[l1]/[l2]/profile/page.tsx` | signed-in free user | `msg.upgrade_to_pro_banner` | Plan cards + "Upgrade to Pro" link + money-back line → plan cards + unified **bare** slot content (feature, `[ Upgrade → ]`, sale, no login) |
| 16 | Profile upsell | Mobile | `app/(tabs)/(me)/profile.tsx` | signed-in free user | same | Plan cards + filled button → plan cards + unified **bare** content (no sale) |
| 17 | Account subscription section | Extension | `components/AccountModal.tsx` | signed-in user opens Account | `subscription` status | Not a banner (no feature/sale/login slots): keep the section, but its Upgrade / Manage button uses the Pro token |
| 18 | Sale line | Web + extension | inside `ProBanner` | featured coupon live | `msg.sale_banner`, `msg.sale_use_code`, `msg.sale_offer_ends` | Web-only `SaleNotice` → slot 2 of every web/extension banner; mobile never renders it |

Limits: `FREE_TRANSCRIPT_LINES = 10`, `FREE_SUBS_SEARCH_HITS = 5`,
`FREE_SRS_DAILY_NEW_CARDS = 20` — ADR-0034.

## 5. Wireframes (target design)

### 5.1 Legend

```
[ Label ]      Pro-colored button (pro fill, proForeground text)
⟨Label⟩        text link
Label ↗        opens a new tab
· smaller ·    smaller secondary line
✦ / 🔒         leading icon (Sparkles / Lock)
▾              dropdown trigger
✕              close control
…              content omitted
```

Widths are schematic: the dictionary modal is ~28rem, the side panel is fluid,
web content areas are wide, and mobile fills the screen.

### 5.2 AI explanation — web (#1)

Inline banner inside the dictionary popup / reader Ask AI / video transcript.
Signed out, sale live:

```
┌─ Dictionary popup / Ask AI / video transcript ─────────────────────────┐
│  parait                                                             ✕  │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ Pro feature: Get AI explanations of words in context.            │  │
│  │                                            [ Upgrade → ]         │  │
│  │ Summer sale: 40% off lifetime Pro                                │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026                        │  │
│  │ · If you have Pro, please ⟨log in⟩. ·                            │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│  ┌ Context sentence ▾ ┐        ┌ External search ▾ ┐                   │
│  ┌─ parait ──────────────────────────────────────────────────────────┐  │
│  │ 🔊 [pa.ʁɛ]                                              CEFR A2   │  │
│  │ verb  1 … (L1 definitions)                                       │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

Signed in, not Pro: same banner without the `· smaller ·` line.

### 5.3 AI explanation — mobile (#2)

No sale line (mobile). Signed out:

```
┌─ Pro banner (mobile) ─────────────────────────────┐
│ Pro feature: Get AI explanations of words in      │
│ context.                                          │
│                          [ Upgrade → ]            │
│ · If you have Pro, please ⟨log in⟩. ·             │
└───────────────────────────────────────────────────┘
```

### 5.4 AI explanation — extension (#3)

Same inline banner in the dictionary modal and the line-explanation modal. Sale
included (extension purchases complete on the web checkout). Signed out:

```
┌─ lpv-dictionary-dialog (page iframe) ──────────────────────┐
│  PARait                                               ✕    │
│  ┌─ Pro banner (inline) ─────────────────────────────────┐ │
│  │ Pro feature: Get AI explanations of words in context. │ │
│  │                              [ Upgrade → ]            │ │
│  │ Summer sale: 40% off lifetime Pro                     │ │
│  │ Use code SUMMER · Offer ends Aug 31, 2026             │ │
│  │ · If you have Pro, please ⟨log in⟩. ·                 │ │
│  └───────────────────────────────────────────────────────┘ │
│  ┌ Context sentence ▾ ┐   ┌ External search ▾ ┐            │
│  ┌─ parait … ───────────────────────────────────────────┐  │
└────────────────────────────────────────────────────────────┘

┌─ Explain line (line-explanation modal) ────────────────────┐
│  Explain line                                          ✕   │
│  ┌─ Pro banner (inline) ─────────────────────────────────┐ │
│  │ Pro feature: Get AI explanations of words in context. │ │
│  │                              [ Upgrade → ]            │ │
│  │ Summer sale: 40% off lifetime Pro                     │ │
│  │ Use code SUMMER · Offer ends Aug 31, 2026             │ │
│  │ · If you have Pro, please ⟨log in⟩. ·                 │ │
│  └───────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

The log-in phrase opens the extension login dialog and restores the explanation
surface after sign-in.

### 5.5 Transcript free limit — web (#4)

In-flow at the 10th line. Signed out, sale live:

```
┌─ Video transcript (free users see the first 10 lines) ─────────────────┐
│  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                                 │
│  … (each cue renders the L2 line plus its L1 translation)              │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Upgrade to Pro for complete transcripts, unlimited word examples, │  │
│  │ and more.                                    [ Upgrade → ]        │  │
│  │ Summer sale: 40% off lifetime Pro                                 │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026                         │  │
│  │ · If you have Pro, please ⟨log in⟩. ·                             │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### 5.6 Transcript free limit — mobile (#5)

```
── transcript list footer ─────────────────────────────────
  Upgrade to Pro for complete transcripts, unlimited
  word examples, and more.
                          [ Upgrade → ]
  · If you have Pro, please ⟨log in⟩. ·
── (no sale line on mobile) ──────────────────────────────
```

### 5.7 Transcript free limit — extension (#6)

Inside the scrollable cue list; the CTA keeps its pulse at the last free line.

```
┌─ Side panel → Subtitles tab ─────────────────────────────┐
│  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                   │
│  … (only the first 10 lines are rendered)                 │
│  ┌─ Pro banner (inline) ───────────────────────────────┐  │
│  │ You've reached the end of free subtitle lines.      │  │
│  │ Upgrade to Pro for complete transcripts, unlimited  │  │
│  │ word examples, and more.                            │  │
│  │                              [ Upgrade → ]          │  │
│  │ Summer sale: 40% off lifetime Pro                   │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026           │  │
│  │ · If you have Pro, please ⟨log in⟩. ·               │  │
│  └─────────────────────────────────────────────────────┘  │
│  ── phonetics | translation | text size | progress ──     │
└───────────────────────────────────────────────────────────┘
```

### 5.8 Subs-search free limit — web (#7)

Above the result list; signed out, sale live:

```
┌─ Word examples / subtitle search — 5 of 128 matches ───────────────────┐
│  [forms filter pills]   [content filters]   [Advanced…]                │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Upgrade to Pro for complete transcripts, unlimited word examples, │  │
│  │ and more.                                    [ Upgrade → ]        │  │
│  │ Summer sale: 40% off lifetime Pro                                 │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026                         │  │
│  │ · If you have Pro, please ⟨log in⟩. ·                             │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌ thumbnail ┐  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                  │
│  │           │  … (L1 translation under the line)                     │
└──────────────────────────────────────────────────────────────────────────┘
```

### 5.9 Subs-search free limit — mobile (#8)

```
┌─ Word examples ──────────────────────────────────────────────┐
│ ┌─ Pro banner (inline) ────────────────────────────────────┐ │
│ │ Upgrade to Pro for complete transcripts, unlimited word   │ │
│ │ examples, and more.                                      │ │
│ │                              [ Upgrade → ]               │ │
│ │ · If you have Pro, please ⟨log in⟩. ·                    │ │
│ └───────────────────────────────────────────────────────────┘ │
│  result rows …                                                │
└───────────────────────────────────────────────────────────────┘
```

### 5.10 Review new-card cap — web (#9)

Under the "new cards per day" control; signed out, sale live:

```
┌─ Settings → Review ────────────────────────────────────────────────────┐
│  New cards per day      1 ───────────●───────────── 200                │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Free accounts can add up to 20 new cards a day. Upgrade to Pro    │  │
│  │ to set a higher daily limit.                 [ Upgrade → ]        │  │
│  │ Summer sale: 40% off lifetime Pro                                 │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026                         │  │
│  │ · If you have Pro, please ⟨log in⟩. ·                             │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### 5.11 Review new-card cap — mobile (#10)

```
┌─ Settings → Review ──────────────────────────────────────────┐
│  New cards per day      1 ───────────●───────────── 200      │
│  ┌─ Pro banner (inline) ────────────────────────────────────┐ │
│  │ Free accounts can add up to 20 new cards a day. Upgrade  │ │
│  │ to Pro to set a higher daily limit.                      │ │
│  │                              [ Upgrade → ]               │ │
│  │ · If you have Pro, please ⟨log in⟩. ·                    │ │
│  └───────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────┘
```

### 5.12 AI Chat gate — web (#11) and mobile (#12)

Gate variant: centered card replacing the AI Chat page. Web, signed out, sale
live:

```
┌─ AI Chat ─────────────────────────────────────────────────────────────┐
│                               🔒                                      │
│                      AI Chat is a Pro feature                         │
│        Practise real conversations with an AI that stays in           │
│        character and speaks French.                                   │
│                            [ Upgrade → ]                              │
│        Summer sale: 40% off lifetime Pro                              │
│        Use code SUMMER · Offer ends Aug 31, 2026                      │
│        · If you have Pro, please ⟨log in⟩. ·                          │
└────────────────────────────────────────────────────────────────────────┘
```

Mobile (#12): same card, full-screen centered, **no sale line**.

### 5.13 AI Chat inline errors — web (#13) and mobile (#14)

The same inline banner in place of the error text (conversation, roleplay, and
the new-chat form — the last one currently shows the message only):

```
│ ┌─ Pro banner (inline) ──────────────────────────────────────────┐ │
│ │ AI Chat is a Pro feature.            [ Upgrade → ]             │ │
│ │ Summer sale: 40% off lifetime Pro                              │ │
│ │ Use code SUMMER · Offer ends Aug 31, 2026                      │ │
│ │ · If you have Pro, please ⟨log in⟩. ·                          │ │
│ └────────────────────────────────────────────────────────────────┘ │
```

Mobile: same without the sale lines.

### 5.14 Profile upsell — web (#15) and mobile (#16)

Bare variant: the plan card keeps its plan grid; the banner slots sit above the
plans. Web, signed in free (no log-in prompt), sale live:

```
┌─ Profile — free account ───────────────────────────────────────────────┐
│  ( Free Account )                                                      │
│  Upgrade to Pro for complete transcripts, unlimited word examples,    │
│  and more.                                            [ Upgrade → ]    │
│  Summer sale: 40% off lifetime Pro                                     │
│  Use code SUMMER · Offer ends Aug 31, 2026                            │
│  ┌ Monthly ─────────┐ ┌ Annual ──────────┐ ┌ Lifetime ────────┐        │
│  │ $10/mo            │ │ $90/yr           │ │ $169             │        │
│  │ Billed monthly.   │ │ Billed annually. │ │ One-time payment.│        │
│  │ Cancel anytime.   │ │ Save 25%.        │ │ Lifetime access. │        │
│  │ ✓ Full transcripts│ │ ✓ Full transcripts│ │ ✓ Full transcripts│       │
│  │ ✓ Unlimited word  │ │ ✓ Unlimited word │ │ ✓ Unlimited word │        │
│  │   examples        │ │   examples       │ │   examples       │        │
│  │ ✓ All Pro features│ │ ✓ All Pro features│ │ ✓ All Pro features│      │
│  └───────────────────┘ └──────────────────┘ └──────────────────┘        │
│  14-day money-back guarantee. Questions? ⟨Contact us⟩                  │
└─────────────────────────────────────────────────────────────────────────┘

mobile (#16)

┌─ Profile ──────────────────────────────────────────────┐
│  ( Free Account )                                      │
│  Upgrade to Pro for complete transcripts, unlimited    │
│  word examples, and more.                              │
│                        [ Upgrade → ]                   │
│  ┌ Monthly ┐ ┌ Annual ┐ ┌ Lifetime ┐                   │
│  │ $10/mo  │ │ $90/yr │ │ $169     │   ← wrap / stack  │
│  └─────────┘ └────────┘ └──────────┘                   │
│  14-day money-back guarantee. Questions? ⟨Contact us⟩  │
└────────────────────────────────────────────────────────┘
```

### 5.15 Account subscription — extension (#17)

Not a banner: no feature/sale/login slots. The section keeps its status rows;
the action button uses the Pro token when it is an upgrade (and stays neutral
for "Manage subscription").

```
┌─ Account modal ────────────────────────────────────────┐
│  Subscription                                          │
│  Free Account                                          │
│                      [ Upgrade → ]   ← Pro-colored      │
│                                                        │
│  ── Pro variant ───────────────────────────────────    │
│  Subscription                                          │
│  Monthly                                               │
│  23 days remaining                                     │
│  Auto-renews                                           │
│                      [ Manage subscription ]           │
└────────────────────────────────────────────────────────┘
```

### 5.16 Pro users — no banner (#any)

```
Transcript:      all lines rendered, no banner
AI explanation:  explanation + follow-up chips, no banner
AI Chat:         normal chat UI, no gate
Profile/Account: plan name + manage/cancel, no upgrade card
```

## 6. Per-surface feature lines and destinations

| Surface | Feature line | CTA → destination | Sale | Log-in prompt |
|---|---|---|---|---|
| AI explanation (all apps) | `msg.ai_pro_feature` | `[ Upgrade → ]` → web go-pro / native go-pro / web go-pro (new tab) | web+ext | ✅ signed out |
| Transcript limit (all apps) | `msg.upgrade_to_pro_banner` | same | web+ext | ✅ signed out |
| Subs-search limit (web/mobile) | `msg.upgrade_to_pro_banner` | same | web only | ✅ signed out |
| Review cap (web/mobile) | `msg.free_new_cards_limit` | same | web only | ✅ signed out |
| AI Chat gate / inline (web/mobile) | `msg.ai_chat_pro_title` (+ desc in gate) | same | web only | ✅ signed out |
| Profile upsell (web/mobile) | `msg.upgrade_to_pro_banner` | same | web only | — (signed-in surface) |
| Extension account section | subscription status | `[ Upgrade → ]` / `[ Manage subscription ]` | — | — |

The log-in phrase always opens the platform login: web `/login`, mobile
`/login`, extension login dialog (restoring the surface after sign-in).

## 7. Implementation plan (pending — no code changed in this revision)

1. **Pro token** — add `pro` / `proForeground` to
   `packages/shared/src/tokens.ts`; mirror into web (`globals.css` + Tailwind),
   mobile (`global.css` + Tailwind), extension (`--lpv-pro` in `content.css` and
   `sidepanel.css`); switch the existing Pro banner/button classes off
   `--lpv-warning` / `amber-*` onto the Pro token.
2. **Shared featured-coupon helpers** — move `couponTitle` / `formatCouponDate`
   from the web hook into `packages/utils` so web and the extension render the
   same sale line; the web hook re-exports them.
3. **Web `ProBanner`** — one component (inline / gate / bare variants) with
   slots 1–3, `useSession`, `SaleNotice` folded in; replace the eight web
   surfaces (#1, #4, #7, #9, #11, #13, #15) and drop their hand-rolled markup.
4. **Mobile `ProBanner`** — same component API, `useAuth`, no sale slot
   (SPEC-112); replace #2, #5, #8, #10, #12, #14, #16.
5. **Extension `ProBanner`** — same component API, `isLoggedIn` /
   `useIsLoggedIn`, a `use-featured-coupon` hook fetching
   `GET /coupons/featured` through the background `bgFetch` relay (cached
   ~55 s), and the login dialog wiring; replace #3, #6, #13 (none) and #17's
   upgrade button color.
6. **Docs** — this spec's wireframes become the shipped design; update
   SPEC-086 §8.3, SPEC-112 (extension is now a sale consumer; mobile remains
   sale-free) and ARCH-019's Pro-gating section.
7. **Checks** — web `tsc` + `npm run build:check -w apps/web`; mobile `tsc`;
   extension build + permission baseline; docs check.

Suggested commit split: token+helpers → web banners → mobile banners →
extension banners → docs final pass.

## 8. Acceptance criteria

- Every Pro surface renders the app's one `ProBanner`; no hand-rolled banner
  markup remains.
- Slot order is feature line + `[ Upgrade → ]`, then the sale line (web +
  extension only, when a sale is live), then the log-in prompt (signed out
  only).
- The CTA label is `action.upgrade` with the arrow on every banner, and its
  destination is the platform's Go Pro destination (web route, native go-pro,
  web go-pro in a new tab).
- The Pro token (`pro` / `proForeground`) paints every Pro accent — CTA fill,
  banner border/tint, Pro badges — with no hardcoded amber/yellow in Pro UI, and
  the same token is used on web, mobile and the extension.
- Pro users see no banner; auth-resolving users see no log-in prompt; no banner
  blocks the page.
- Sale copy comes from `/coupons/featured` and matches the checkout; mobile
  renders no sale line.
- All copy from `translations.csv` in 18 locales; no hardcoded English; no new
  keys.

## Non-goals

- No change to what is free vs Pro (ADR-0034) or to the limits (10 lines,
  5 examples, 20 new cards/day).
- No new payment flow, pricing, trial or quota model.
- No change to the global sale banner above the web header (SPEC-112) — only the
  sale line *inside* Pro banners is in scope.
- No behaviour change in this revision: it is the design spec and wireframes;
  §7 is the implementation plan.
