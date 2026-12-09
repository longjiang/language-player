# SPEC-134: Pro upgrade surfaces — banners, gates and upsell links (web, mobile, extension)

## Metadata

- **Spec ID**: SPEC-134
- **Feature**: Every Pro upsell surface in the three apps — what triggers it, which copy keys it uses, where its CTA goes, and the shared auth-aware contract
- **Status**: complete (inventory + contract); per-surface conformance gaps are listed in §7 and are follow-up work, not part of this documentation pass
- **Created**: 2026-12-09 (as the AI-explanation banner spec); **broadened** to all Pro banners 2026-12-09
- **ROADMAP Phase**: cross-cutting — ADR-0034 gating (Phase 3 transcript limit, Phase 4 dictionary/AI, review settings)
- **Governing decisions**: [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) (Pro gating), [ADR-0033](../adr/0033-ui-translation-locale-support.md) (18 locales), [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md) (auth through Flask)
- **Related specs**: [SPEC-086](086-chrome-extension-side-panel-redesign.md) §8.3 (extension AI explanation), [SPEC-112](112-coupon-driven-sales.md) (sale/coupon notice), [SPEC-033](033-selection-actions.md), [SPEC-084](084-mobile-selection-dictionary.md), [SPEC-087](087-paginated-reader.md)
- **As-built**: [ARCH-019](../arch/019-chrome-extension-architecture.md) § "Pro Gating (ADR-0034)"; [ARCH-022](../arch/022-payment-subscription-mailerlite.md)
- **Files** (upsell surfaces):
  - Web: `apps/web/src/components/ai-explanation.tsx`, `video/subtitle-display.tsx`, `video/subs-search-results.tsx`, `settings/review-settings.tsx`, `ai-chat/chat-pro-gate.tsx`, `ai-chat/chat-conversation.tsx`, `ai-chat/new-chat-form.tsx`, `textbook/roleplay.tsx`, `app/[l1]/[l2]/profile/page.tsx`, `components/sale-notice.tsx`
  - Mobile: `components/dictionary/AiExplanation.tsx`, `video/SubtitleDisplay.tsx`, `video/SubsSearchResults.tsx`, `settings/ReviewSettings.tsx`, `ai-chat/ChatProGate.tsx`, `ai-chat/ChatConversationView.tsx`, `app/(tabs)/(vocab)/ai-chat/new.tsx`, `textbook/Roleplay.tsx`, `app/(tabs)/(me)/profile.tsx`
  - Extension: `src/transcript-app.tsx`, `src/components/DictionaryCard.tsx`, `src/page-dictionary-frame.tsx`, `src/components/AccountModal.tsx`, `src/use-is-logged-in.ts`
  - Copy: `translations.csv`; limits in `packages/utils/src/fsrs-scheduler.ts`, `apps/web/src/components/video/subtitle-display.tsx`, `apps/web/src/components/video/subs-search-results.tsx`

## Overview

Pro status lives on the **account**, not the device. A learner can be signed out
on a fresh browser profile, a second device, or a just-reloaded extension while
already paying for Pro. Every upsell surface must therefore do two jobs:

1. **Sell correctly** — say what is gated and offer the upgrade CTA.
2. **Let an existing Pro member in** — when the learner is signed out, add a
   smaller "If you have Pro, please log in." line, so the banner never reads as
   a dead paywall.

This spec is the single reference for **all** Pro banners, gates and upsell
links across web, mobile and the Chrome extension: an inventory of the shipped
surfaces, the shared contract they should follow, and the list of surfaces that
still deviate (follow-ups). It does not change gating rules — ADR-0034 remains
the source of truth for what is free vs Pro.

**Adding a new Pro surface?** Follow §2 and add a row to the §3 inventory (with
its trigger, copy keys and CTA destination) in the same change.

## 1. Copy and i18n

All user-visible copy comes from `translations.csv` (18 locales, ADR-0033); no
surface hardcodes English.

| Key | Role |
|---|---|
| `msg.upgrade_to_pro_banner` | Generic "why upgrade" explanation used by the limit banners and profile/account upsells |
| `msg.free_subtitle_limit_reached` | "You've reached the end of free subtitle lines." (extension transcript) |
| `msg.free_new_cards_limit` | Free review new-card cap explanation |
| `msg.ai_pro_feature` | "Pro feature: Get AI explanations of words in context." |
| `msg.ai_pro_feature_login` | "If you have Pro, please <login>log in</login>." — the signed-out secondary line |
| `msg.ai_chat_pro_title` / `msg.ai_chat_pro_desc` | AI Chat gate title / description (desc takes `{l2}`) |
| `action.upgrade_to_pro` | Primary CTA label on limit banners and profile |
| `action.go_pro` | CTA label on AI Chat gates |
| `action.upgrade` | Short CTA label used by the AI-explanation banner button |

Rich text: `msg.ai_pro_feature_login` wraps the linked phrase in
`<login>…</login>` so translators can move it. Each platform parses the same
row with its existing helper — next-intl `t.rich` (web), `renderTaggedText`
(mobile `lib/tagged-text.tsx`, extension `src/tagged-text.tsx`). Unknown tags
render literally so a missing renderer is visible.

Sale lines (`SaleNotice`, SPEC-112) may be mounted inside the limit banners; they
render nothing when no coupon is active, and their percentage comes from the same
`GET /coupons/featured` response the checkout uses.

## 2. The shared contract (normative)

1. **Primary line.** Every Pro upsell states what is gated and shows an upgrade
   CTA to the platform's Go Pro destination.
2. **Auth-aware secondary line.** When the learner is **signed out**, add
   `msg.ai_pro_feature_login` as a smaller line beneath the primary one, with the
   linked phrase opening the platform's login flow. When the learner is **signed
   in** (Pro or free), omit it. While auth state is unresolved, omit it (never
   flash it for a signed-in learner).
3. **CTA destinations** — purchase never happens on a surface that cannot
   complete it:
   - **Web:** `/{l1}/{l2}/go-pro` (in-app checkout; the go-pro page redirects a
     signed-out visitor to `/login?redirect=…/go-pro`).
   - **Mobile:** the native Go Pro screen (`/(tabs)/(me)/go-pro`, IAP per
     ADR-0034) — never the website for purchase.
   - **Extension:** the Language Player web Go Pro page
     (`languagePlayerPath(l1, l2, 'go-pro')`) in a new tab; the extension never
     collects payment.
4. **CTA presentation.** The upgrade CTA is a real button/link element (not a
   clickable div), sized small so it does not grow the banner: warning/amber
   fill with a readable on-color (`--lpv-warning` + `--lpv-warning-foreground`
   in the extension; `amber-500`/`amber-950` on web/mobile). The login phrase in
   the secondary line is a text link, not a button — it is the fallback, not the
   primary action.
5. **Placement.** Limit banners live in the scroll flow at the limit (below the
   last free subtitle line, above the truncated subs-search list, under the
   review limit control) — never a blocking modal. Feature gates (AI Chat,
   AI explanation) replace the gated content in place.
6. **No upsell to Pro users**, no upsell on restricted/unsupported pages, and no
   upsell that pretends a free feature is gated (ADR-0034 § "advertised vs
   implemented").
7. **Accessibility.** Buttons are semantic (`<button>` / `<Link>` / `Pressable`),
   focusable, and labelled by their visible text; the secondary line is not the
   only path to login (the header/profile menu also has Log in).

## 3. Inventory (as-built, 2026-12-09)

`Auth-aware?` means: does the surface follow §2 rule 2 (login hint when signed
out) and rule 4 (button CTA) today?

| # | Surface | App | Component | Trigger | Copy keys | CTA → destination | Auth-aware? |
|---|---|---|---|---|---|---|---|
| 1 | AI explanation gate | Web | `ai-explanation.tsx` | Non-Pro taps "Let DeepSeek explain" | `msg.ai_pro_feature` (+ `msg.ai_pro_feature_login`) | **Upgrade** button → `/{l1}/{l2}/go-pro` | ✅ (reference implementation) |
| 2 | AI explanation gate | Mobile | `dictionary/AiExplanation.tsx` | same | same | **Upgrade** button → native go-pro | ✅ |
| 3 | AI explanation (dictionary + line explain) | Extension | `components/DictionaryCard.tsx`, `page-dictionary-frame.tsx` | Non-Pro opens explain | `aiProFeature` (+ `aiProFeatureLogin`) | **Upgrade** button → web go-pro (new tab) | ✅ |
| 4 | Transcript free limit (10 lines) | Web | `video/subtitle-display.tsx` | `!isPro && lines > FREE_TRANSCRIPT_LINES` | `msg.upgrade_to_pro_banner` + `SaleNotice` | text link `action.upgrade_to_pro` → `/{l1}/{l2}/go-pro` | ⚠️ no login hint; text link |
| 5 | Transcript free limit (10 lines) | Mobile | `video/SubtitleDisplay.tsx` | same | same | filled default `Button` → native go-pro | ⚠️ no login hint; not the amber button |
| 6 | Transcript free limit (10 lines) | Extension | `src/transcript-app.tsx` | same (`FREE_TRANSCRIPT_LINES = 10`); CTA pulses once the playhead reaches the last free line | `freeSubtitleLimitReached` + `upgradeToProBanner` | outlined amber pill link → web go-pro (new tab) | ⚠️ no login hint; not the filled amber button |
| 7 | Subs-search free limit (5 examples) | Web | `video/subs-search-results.tsx` | `!isPro && totalHits > FREE_SUBS_SEARCH_HITS` | `msg.upgrade_to_pro_banner` + `SaleNotice` | text link → `/{l1}/{l2}/go-pro` | ⚠️ no login hint; text link |
| 8 | Subs-search free limit (5 examples) | Mobile | `video/SubsSearchResults.tsx` | same | same | link-style `Button` → native go-pro | ⚠️ no login hint |
| 9 | Review new-card cap (20/day) | Web | `settings/review-settings.tsx` | limit denied, or `!isPro && dailyNewLimit > FREE_SRS_DAILY_NEW_CARDS` | `msg.free_new_cards_limit` + `SaleNotice` | text link → `/{l1}/{l2}/go-pro` | ⚠️ no login hint; text link |
| 10 | Review new-card cap (20/day) | Mobile | `settings/ReviewSettings.tsx` | same | same | link-style `Button` → native go-pro | ⚠️ no login hint |
| 11 | AI Chat gate (full card) | Web | `ai-chat/chat-pro-gate.tsx` rendered by the `ai-chat` route pages (`/ai-chat`, `/ai-chat/new`, `/ai-chat/[id]`) | non-Pro opens any AI Chat page; also `pro_required` errors | `msg.ai_chat_pro_title`, `msg.ai_chat_pro_desc` | `action.go_pro` button → go-pro page (a signed-out visitor is redirected to `/login?redirect=…/go-pro`) | ⚠️ no explicit login hint (login happens on the go-pro page) |
| 12 | AI Chat gate (full card) | Mobile | `ai-chat/ChatProGate.tsx` rendered by `ChatConversationView`, `ai-chat/index`, `ai-chat/new` | non-Pro opens any AI Chat screen; also `pro_required` errors | same | `action.go_pro` button → native go-pro | ⚠️ same |
| 13 | AI Chat inline errors | Web | `ai-chat/chat-conversation.tsx`, `ai-chat/new-chat-form.tsx`, `textbook/roleplay.tsx` | `pro_required` error (e.g. status changed mid-session) | `msg.ai_chat_pro_title` | conversation and roleplay render `ChatProGate` (Go Pro CTA); the new-chat form shows the message only | ⚠️ new-chat form has no CTA |
| 14 | AI Chat inline errors | Mobile | `ai-chat/ChatConversationView.tsx`, `app/(tabs)/(vocab)/ai-chat/new.tsx`, `textbook/Roleplay.tsx` | `pro_required` error (e.g. status changed mid-session) | `msg.ai_chat_pro_title` | conversation view: `action.go_pro` link; roleplay renders `ChatProGate`; the new-chat form shows the message only | ⚠️ new-chat form has no CTA |
| 15 | Profile subscription upsell | Web | `app/[l1]/[l2]/profile/page.tsx` | signed-in free user | `msg.upgrade_to_pro_banner` + plan cards + `msg.money_back_guarantee` | link `action.upgrade_to_pro` → `/{l1}/{l2}/go-pro` | n/a (signed-in surface) |
| 16 | Profile subscription upsell | Mobile | `app/(tabs)/(me)/profile.tsx` | signed-in free user | same | `Button` `action.upgrade_to_pro` → native go-pro | n/a |
| 17 | Account subscription section | Extension | `components/AccountModal.tsx` | signed-in user opens Account | `subscription`, `manageSubscription` / `upgradeToPro` | button → web go-pro (new tab) | n/a |
| 18 | Sale/coupon line | Web | `components/sale-notice.tsx` (embedded in #4, #7, #9) | active featured coupon | SPEC-112 keys | none (informational) | n/a |

Limits: `FREE_TRANSCRIPT_LINES = 10`, `FREE_SUBS_SEARCH_HITS = 5`,
`FREE_SRS_DAILY_NEW_CARDS = 20` — ADR-0034.

ASCII sketches of every surface, with the shipped layout and the target
annotations, follow in §3.1–§3.14.

### 3.1 How to read the sketches

Each sketch shows the **as-built** layout with the real English copy. Where the
target contract (§2) differs from what ships today, the difference is marked
`← target:`. The marks used:

```
[ Label ]      button — the Pro CTA is the small amber/warning-filled button in the target design
( Label )      outlined pill link (the current extension transcript CTA)
⟨Label⟩        text link
Label ↗        opens a new tab
· smaller ·    secondary line, rendered in smaller type
✦ / 🔒         leading icon (Sparkles / Lock)
▾              dropdown trigger
✕              close control
…              content omitted
```

Widths are schematic: the dictionary modal is ~28rem, the side panel is fluid
(narrow to ~26rem), web content areas are wide, and mobile fills the screen.
Banners never block the page — limit banners sit in the scroll flow.

### 3.2 AI explanation — web (#1)

Shipped, both auth states (the reference implementation). Hosted by the
dictionary popup, the reader's Ask AI and the video transcript.

```
┌─ Dictionary popup / Ask AI / video transcript ─────────────────────────┐
│  parait                                                             ✕  │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │        ✦ Pro feature: Get AI explanations of words in context.   │  │
│  │                                        [ Upgrade → ]             │  │
│  │        · If you have Pro, please ⟨log in⟩. ·                     │  │  ← smaller; signed out only
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌ Context sentence ▾ ┐        ┌ External search ▾ ┐                   │
│  ┌─ parait ──────────────────────────────────────────────────────────┐  │
│  │ 🔊 [pa.ʁɛ]                                              CEFR A2   │  │
│  │ verb  1 … (L1 definitions)                                       │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

Signed in, not Pro: identical without the `· smaller ·` line.
Auth resolving: primary line only, no login hint.

### 3.3 AI explanation — mobile (#2)

Shipped, both auth states. The message and the button are one wrapping row;
on narrow phones the button drops below the text.

```
┌─ Pro banner (mobile) ─────────────────────────────┐
│   ✦ Pro feature: Get AI explanations of words     │
│     in context.                                   │
│                [ Upgrade → ]                      │
│   · If you have Pro, please ⟨log in⟩. ·           │  ← smaller; signed out only
└───────────────────────────────────────────────────┘
```

### 3.4 AI explanation — extension (#3)

Shipped, both auth states. Two hosts, same banner:

```
┌─ lpv-dictionary-dialog (page iframe) ──────────────────────┐
│  PARait                                               ✕    │
│  ┌─ .lpv-explain-pro-banner (amber, centered) ───────────┐ │
│  │ Pro feature: Get AI explanations of words in context. │ │
│  │                    [ Upgrade → ]                      │ │
│  │ · If you have Pro, please ⟨log in⟩. ·                 │ │  ← 11px; signed out only
│  └───────────────────────────────────────────────────────┘ │
│  ┌ Context sentence ▾ ┐   ┌ External search ▾ ┐            │
│  ┌─ parait … ───────────────────────────────────────────┐  │
└────────────────────────────────────────────────────────────┘

┌─ Explain line (line-explanation modal) ────────────────────┐
│  Explain line                                          ✕   │
│  ┌─ .lpv-explain-pro-banner ─────────────────────────────┐ │
│  │ Pro feature: Get AI explanations of words in context. │ │
│  │                    [ Upgrade → ]                      │ │
│  │ · If you have Pro, please ⟨log in⟩. ·                 │ │  ← signed out only
│  └───────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

The login phrase opens the extension's own login dialog and restores the
explanation surface after sign-in.

### 3.5 Transcript free limit — web (#4)

```
┌─ Video transcript (free users see the first 10 lines) ─────────────────┐
│  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                                 │
│  … (each cue renders the L2 line plus its L1 translation)              │
│  …                                                                     │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │        Upgrade to Pro for complete transcripts, unlimited         │  │
│  │        word examples, and more.                                   │  │
│  │        Summer sale: 40% off lifetime Pro        ← SaleNotice only  │  │
│  │        Use code SUMMER · Offer ends Aug 31, 2026  when a coupon   │  │
│  │        is live (SPEC-112)                                         │  │
│  │                     ⟨Upgrade to Pro⟩                              │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

`← target:` amber button CTA, plus the `· If you have Pro, please ⟨log in⟩. ·`
line when signed out (gap §7.1/§7.2). No login hint today.

### 3.6 Transcript free limit — mobile (#5)

```
── transcript list footer ─────────────────────────────────
          Upgrade to Pro for complete transcripts,
          unlimited word examples, and more.
                [ Upgrade to Pro ]          ← filled default button
── (no SaleNotice on mobile) ──────────────────────────────
```

`← target:` amber button (instead of the default filled button) and the
signed-out login hint.

### 3.7 Transcript free limit — extension (#6)

Rendered inside the scrollable cue list, immediately below the last free line.

```
┌─ Side panel → Subtitles tab ─────────────────────────────┐
│  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                   │
│  … (only the first 10 lines are rendered)                 │
│  ┌─ .lpv-pro-banner (amber, in-flow) ──────────────────┐  │
│  │ You've reached the end of free subtitle lines.      │  │
│  │ Upgrade to Pro for complete transcripts, unlimited  │  │
│  │ word examples, and more.                            │  │
│  │            ( Upgrade to Pro )   ← pulses at line 10 │  │
│  └─────────────────────────────────────────────────────┘  │
│  ── phonetics | translation | text size | progress ──     │
└───────────────────────────────────────────────────────────┘
```

`← target:` filled amber button and the signed-out login hint (gap §7.1, §7.2,
§7.5).

### 3.8 Subs-search free limit — web (#7) and mobile (#8)

The list is sliced to 5 examples; the banner sits above the result list.

web (#7)

```
┌─ Word examples / subtitle search — 5 of 128 matches ───────────────────┐
│  [forms filter pills]   [content filters]   [Advanced…]                │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Upgrade to Pro for complete transcripts, unlimited word examples, │  │
│  │ and more.                                                         │  │
│  │ Summer sale: 40% off lifetime Pro · Use code SUMMER · …            │  │
│  │                                          ⟨Upgrade to Pro⟩         │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌ thumbnail ┐  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                  │
│  │           │  … (L1 translation under the line)                     │
└──────────────────────────────────────────────────────────────────────────┘
```

mobile (#8)

```
┌─ Word examples ──────────────────────────────────────────────┐
│ ┌─ strip (muted, border-b) ────────────────────────────────┐ │
│ │ Upgrade to Pro for complete transcripts, unlimited word   │ │
│ │ examples, and more.                                       │ │
│ │                                    [ Upgrade to Pro ]     │ │  ← link-style button
│ └───────────────────────────────────────────────────────────┘ │
│  result rows …                                                │
└───────────────────────────────────────────────────────────────┘
```

`← target:` amber button + signed-out login hint on both.

### 3.9 Review new-card cap — web (#9) and mobile (#10)

Shown under the "new cards per day" control when the free cap (20) is exceeded
or denied.

```
┌─ Settings → Review ──────────────────────────────────────────────┐
│  New cards per day       1 ───────────●───────────── 200          │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │ Free accounts can add up to 20 new cards a day.             │  │
│  │ Upgrade to Pro to set a higher daily limit.                 │  │
│  │                    ⟨Upgrade to Pro⟩                         │  │
│  └─────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────┘
```

mobile (#10)

```
┌─ Settings → Review ──────────────────────────────────────────┐
│  New cards per day      1 ───────────●───────────── 200      │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Free accounts can add up to 20 new cards a day.         │ │
│  │ Upgrade to Pro to set a higher daily limit.             │ │
│  │                 [ Upgrade to Pro ]   ← link-style        │ │
│  └─────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

`← target:` amber button + signed-out login hint (web keeps `SaleNotice` under
the copy).

### 3.10 AI Chat gate — web (#11) and mobile (#12)

A route-level gate: non-Pro users opening any AI Chat page get this card.

```
┌─ AI Chat ─────────────────────────────────────────────────┐
│                           🔒                              │
│                  AI Chat is a Pro feature                 │
│      Practise real conversations with an AI that stays     │
│      in character and speaks French.                       │
│                        [ Go Pro ]                          │
└────────────────────────────────────────────────────────────┘
```

Inline `pro_required` error variants (web conversation + roleplay, mobile
conversation + roleplay) render the same gate card under the error text:

```
│ AI Chat is a Pro feature                                  │
│ ┌─ gate card ──────────────────────────────────────────┐  │
│ │ 🔒 AI Chat is a Pro feature                          │  │
│ │    Practise real conversations … speaks French.      │  │
│ │                    [ Go Pro ]                        │  │
│ └──────────────────────────────────────────────────────┘  │
```

Mobile (#12) renders the same card full-screen and centered, with
`[ Go Pro ]` pushing the native go-pro screen.

Message-only variant (web `new-chat-form`, mobile `ai-chat/new`; gap §7.3):

```
│ AI Chat is a Pro feature                                  │
```

Web destination nuance: `[ Go Pro ]` opens `/{l1}/{l2}/go-pro`; a signed-out
visitor is redirected from there to `/login?redirect=…/go-pro`.

### 3.11 Profile subscription upsell — web (#15) and mobile (#16)

Signed-in free users only; Pro users see their plan instead.

```
┌─ Profile — free account ───────────────────────────────────────────────┐
│  ( Free Account )                                                      │
│  Upgrade to Pro for complete transcripts, unlimited word examples,    │
│  and more.                                                             │
│  ┌ Monthly ─────────┐ ┌ Annual ──────────┐ ┌ Lifetime ────────┐        │
│  │ $10/mo            │ │ $90/yr           │ │ $169             │        │
│  │ Billed monthly.   │ │ Billed annually. │ │ One-time payment.│        │
│  │ Cancel anytime.   │ │ Save 25%.        │ │ Lifetime access. │        │
│  │ ✓ Full transcripts│ │ ✓ Full transcripts│ │ ✓ Full transcripts│       │
│  │ ✓ Unlimited word  │ │ ✓ Unlimited word │ │ ✓ Unlimited word │        │
│  │   examples        │ │   examples       │ │   examples       │        │
│  │ ✓ All Pro features│ │ ✓ All Pro features│ │ ✓ All Pro features│      │
│  └───────────────────┘ └──────────────────┘ └──────────────────┘        │
│                        ⟨Upgrade to Pro →⟩                              │
│  14-day money-back guarantee. Questions? ⟨Contact us⟩                  │
└─────────────────────────────────────────────────────────────────────────┘
```

mobile (#16)

```
┌─ Profile ──────────────────────────────────────────────┐
│  ( Free Account )                                      │
│  Upgrade to Pro for complete transcripts, unlimited    │
│  word examples, and more.                              │
│  ┌ Monthly ┐ ┌ Annual ┐ ┌ Lifetime ┐                   │
│  │ $10/mo  │ │ $90/yr │ │ $169     │   ← wrap / stack  │
│  └─────────┘ └────────┘ └──────────┘                   │
│                [ Upgrade to Pro → ]                    │
│  14-day money-back guarantee. Questions? ⟨Contact us⟩  │
└────────────────────────────────────────────────────────┘
```

### 3.12 Account subscription — extension (#17)

Signed-in users, in the Account modal.

```
┌─ Account modal ────────────────────────────────────────┐
│  Subscription                                          │
│  Free Account                                          │
│                      [ Upgrade to Pro ]                │
│                                                        │
│  ── Pro variant ───────────────────────────────────    │
│  Subscription                                          │
│  Monthly                                               │
│  23 days remaining                                     │
│  Auto-renews                                           │
│                      [ Manage subscription ]           │
└────────────────────────────────────────────────────────┘
```

Both buttons open the Language Player web Go Pro page in a new tab.

### 3.13 Sale line — web (#18)

Informational, embedded in the limit banners (#4, #7, #9); renders nothing when
no featured coupon is live (SPEC-112).

```
Summer sale: 40% off lifetime Pro
Use code SUMMER · Offer ends Aug 31, 2026
```

### 3.14 Pro users — no banner

```
Transcript:      all lines rendered, no limit banner
AI explanation:  explanation + follow-up chips, no Pro banner
AI Chat:         normal chat UI, no gate
Profile/Account: plan name + manage/cancel, no upgrade card
```

## 4. AI explanation (the reference implementation)

The only surfaces that fully follow §2 today; use them as the pattern when
migrating the others.

The `AiExplanation` component is shared by the dictionary popup, the reader's
Ask AI, and the video transcript, so the gate below applies to all of those
hosts.

- **Web** (`AiExplanation`): primary line `msg.ai_pro_feature` + a small amber
  **Upgrade** `<Link>` to `/{l1}/{l2}/go-pro`; when `useSession()` resolves with
  no user, a smaller `t.rich('msg.ai_pro_feature_login')` line with
  `<Link href="/login">`. `sessionStatus === 'loading'` shows the primary line
  only.
- **Mobile** (`AiExplanation`): same two-line layout; the Upgrade `Pressable`
  pushes the native go-pro screen, the login phrase pushes `/login`.
- **Extension** (`DictionaryCard`, line-explanation surface): primary line
  `aiProFeature` + `.lpv-explain-pro-button` (warning fill, new
  `--lpv-warning-foreground` token) opening the web go-pro page; signed-out
  (`!wordsLoading && !isLoggedIn`, or `useIsLoggedIn()`'s `loading` for the
  line-explanation modal) adds `.lpv-explain-pro-hint` with `aiProFeatureLogin`,
  whose login phrase opens the extension login dialog and restores the surface
  after sign-in.

## 5. Transcript free-limit banner

ADR-0034: free users see the first 10 subtitle lines, then the upsell.

- **Web** (`subtitle-display.tsx`): rendered below the last free line inside the
  transcript scroll container, with `SaleNotice` and an
  `action.upgrade_to_pro` link to `/{l1}/{l2}/go-pro`.
- **Mobile** (`SubtitleDisplay.tsx`): the same block as the list footer, with a
  default `Button` to the native go-pro screen.
- **Extension** (`transcript-app.tsx`): `.lpv-pro-banner` inside the scrollable
  cue list (not pinned above the control bar), `freeSubtitleLimitReached` +
  `upgradeToProBanner`, link to the web go-pro page in a new tab; the CTA pulses
  (`.lpv-cta-pulse`) once the playhead reaches the last free line.

## 6. Other surfaces

- **Subs-search limit** (web/mobile): the list is sliced to
  `FREE_SUBS_SEARCH_HITS = 5`; the banner sits above the list with the same copy
  as the transcript banner and `SaleNotice` on web.
- **Review new-card cap** (web/mobile settings): the daily new-card limit is
  clamped to `FREE_SRS_DAILY_NEW_CARDS = 20` for free users; the banner appears
  under the limit control and explains the cap (`msg.free_new_cards_limit`).
- **AI Chat gate** (web/mobile): a full card with title, `{l2}` description and
  a Go Pro button; also rendered inline when a chat send returns `pro_required`.
- **Profile / Account** (web, mobile, extension): the signed-in free user's
  upgrade section (plan cards + money-back guarantee) and the extension Account
  modal's subscription row (Manage / Upgrade).
- **Sale/coupon line** (web): informational only, embedded in the limit
  banners; SPEC-112 owns the data.

## 7. Conformance gaps (follow-ups, not changed in this pass)

Documented so the contract can be rolled out deliberately:

1. **Login hint missing** on surfaces #4–#14. Add the
   `msg.ai_pro_feature_login` secondary line (smaller, linked phrase → login) to
   the transcript limit, subs-search limit, review cap, AI Chat gate and inline
   AI Chat errors, gated on resolved auth state.
2. **CTA presentation**: the CTA is inconsistent across surfaces — web
   transcript/subs-search/review (#4, #7, #9) use a text link, the extension
   transcript (#6) uses an outlined amber pill link, mobile transcript (#5) uses
   a filled default button, and mobile subs-search/review (#8, #10) use a
   link-style button. Standardize on the small amber button (§2 rule 4).
3. **AI Chat inline errors**: the `pro_required` error inside the web
   `new-chat-form` and the mobile `ai-chat/new` form shows the message only
   (reachable only if the Pro check passed but the API still answered
   `pro_required`); render the gate/CTA like `chat-conversation.tsx` /
   `ChatConversationView.tsx` / `Roleplay.tsx` do.
4. **Auth state plumbing**: the transcript/subs-search/review banners currently
   have no auth read. Web has `useSession`, mobile `useAuth`, the extension
   transcript renders inside `SavedWordsProvider` (`isLoggedIn`) or can use
   `src/use-is-logged-in.ts`.
5. **Extension transcript banner** should use the same `lpv-explain-pro-button`
   treatment as the AI-explanation banner for visual consistency.

Each follow-up keeps the same copy keys and destinations, so it is a
presentation/auth-plumbing change, not a pricing or gating change.

## 8. Acceptance criteria (the contract)

- Every Pro upsell shows what is gated and an upgrade CTA to the platform's Go
  Pro destination (§2 rules 1, 3).
- A signed-out learner sees the smaller "If you have Pro, please log in." line
  with a working login link on every Pro upsell; a signed-in learner does not.
- Auth unresolved never renders the login hint.
- The upgrade CTA is a semantic, small, warning-colored button; the login phrase
  is a text link.
- Limit banners sit in the scroll flow at the limit and never block the page.
- All copy comes from `translations.csv` in all 18 locales; the extension uses
  flat dot-free keys; no hardcoded English.
- Pro users never see an upsell.

## Non-goals

- No change to what is free vs Pro (ADR-0034) or to the limits (10 lines,
  5 examples, 20 new cards/day).
- No new payment flow, pricing, trial or quota model (ADR-0034's deferred
  quota options remain deferred).
- No behavior change in this documentation pass: §7 is the rollout list.
