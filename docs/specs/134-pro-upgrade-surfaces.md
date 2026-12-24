# SPEC-134: Pro upgrade surfaces — one unified banner (web, mobile, extension)

## Metadata

- **Spec ID**: SPEC-134
- **Feature**: One banner design for every Pro upsell — the block explanation, the standard Pro-benefits sentence, the upgrade button, the sale banner, and the log-in prompt — with a single Pro color token
- **Status**: **implemented 2026-12-09** (design agreed the same day). Web,
  mobile and the extension each render their app's one `ProBanner`, and the
  `pro` / `proForeground` token ships on all three. §7 records what shipped.
- **Created**: 2026-12-09 (as the AI-explanation banner spec); rewritten 2026-12-09 as the unified Pro-banner design
- **Last Updated**: 2026-12-09 — implemented on web, mobile and the extension
  (three new copy keys + the "AI features" benefits sentence in all 18 locales,
  the `pro` token, the shared coupon helpers, and one `ProBanner` per app); §7
  is now the shipped record
- **Earlier revision (same day)**: fixed the five-part banner contract (block
  explanation → benefits sentence → upgrade button → sale → log-in prompt),
  added the missing block explanations for the subs-search and review banners,
  added the sentence-complete AI Chat banner reason, unified the transcript
  limit copy across platforms, and added "AI features" to the standard
  benefits sentence
- **ROADMAP Phase**: cross-cutting — ADR-0034 gating (Phase 3 transcript limit, Phase 4 dictionary/AI, review settings)
- **Governing decisions**: [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) (Pro gating), [ADR-0033](../adr/0033-ui-translation-locale-support.md) (18 locales), [ADR-0011](../adr/0011-shared-design-tokens.md) (shared design tokens), [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md) (auth through Flask)
- **Related specs**: [SPEC-086](086-chrome-extension-side-panel-redesign.md) §8.3 (extension AI explanation), [SPEC-112](112-coupon-driven-sales.md) (featured coupon / sale), [SPEC-033](033-selection-actions.md), [SPEC-084](084-mobile-selection-dictionary.md), [SPEC-087](087-paginated-reader.md)
- **As-built**: [ARCH-019](../arch/019-chrome-extension-architecture.md) § "Pro Gating (ADR-0034)"; [ARCH-022](../arch/022-payment-subscription-mailerlite.md)
- **Files** (surfaces, and the planned shared pieces):
  - Web surfaces: `apps/web/src/components/ai-explanation.tsx`, `video/subtitle-display.tsx`, `video/subs-search-results.tsx`, `settings/review-settings.tsx`, `ai-chat/chat-pro-gate.tsx`, `ai-chat/chat-conversation.tsx`, `ai-chat/new-chat-form.tsx`, `textbook/roleplay.tsx`, `app/[l1]/[l2]/profile/page.tsx`
  - Mobile surfaces: `components/dictionary/AiExplanation.tsx`, `video/SubtitleDisplay.tsx`, `video/SubsSearchResults.tsx`, `settings/ReviewSettings.tsx`, `ai-chat/ChatProGate.tsx`, `ai-chat/ChatConversationView.tsx`, `app/(tabs)/(vocab)/ai-chat/new.tsx`, `textbook/Roleplay.tsx`, `app/(tabs)/(me)/profile.tsx`
  - Extension surfaces: `src/transcript-app.tsx`, `src/components/DictionaryCard.tsx`, `src/page-dictionary-frame.tsx`, `src/components/AccountModal.tsx`
  - Shared pieces (shipped): a `ProBanner` component per app, `packages/shared/src/tokens.ts` (`pro` token), a shared featured-coupon helper in `packages/utils`, an extension `use-featured-coupon` hook
  - Copy: `translations.csv`; limits in `packages/utils/src/fsrs-scheduler.ts`, `apps/web/src/components/video/subtitle-display.tsx`, `apps/web/src/components/video/subs-search-results.tsx`

## Overview

Pro status lives on the **account**, not the device. A learner can be signed out
on a fresh browser profile, a second device, or a just-reloaded extension while
already paying for Pro.

Today every Pro surface has grown its own banner: different copy, different CTA
labels ("Upgrade to Pro", "Go Pro", "Upgrade"), a sale line only on web, a
log-in hint only on the AI-explanation banner, and — worst — some banners never
say *what* they are blocking (the subs-search banner shows only the generic
upgrade sentence). This spec replaces all of them with **one banner** that
always contains the same five parts, in this order:

```
1. explain the block   — what was reached / what needs Pro (surface-specific)
2. the standard line   — "Upgrade to Pro for complete transcripts, unlimited
                          word examples, AI features, and more."
3. upgrade button      — [ Upgrade → ]
4. sale banner         — when a featured sale is live (web + extension only)
5. log-in prompt       — when the learner is signed out (smaller)
```

Gating rules are unchanged: ADR-0034 remains the source of truth for what is
free vs Pro.

### Decisions recorded (agreed 2026-12-09)

1. **Five parts, fixed order**, on every Pro banner (§1).
2. **The block explanation is mandatory** on every banner that blocks
   something. The transcript limit is unified to the extension's wording —
   "You've reached the end of free subtitle lines." — on all three platforms.
   The subs-search banner gets a block explanation it never had
   ("You've reached the limit of free word examples."); the review banner gets
   a dedicated reason sentence (the old combined key is split).
3. **The benefits sentence is identical everywhere**: `msg.upgrade_to_pro_banner`
   — "Upgrade to Pro for complete transcripts, unlimited word examples, AI
   features, and more." Never paraphrased per surface.
4. **Sale slot** renders on **web and the extension only**; mobile keeps no sale
   line (store billing cannot honour a Stripe coupon — SPEC-112 §7). The
   extension is a legitimate sale consumer because its upgrade CTA opens the web
   checkout.
5. **One CTA**: `[ Upgrade → ]` (`action.upgrade`) with a Pro-colored fill. The
   Pro yellow becomes a first-class semantic token (`pro` / `proForeground`) —
   the same yellow as the saved-word bookmark — used for anything Pro/upgrade,
   instead of `amber-*` / warning colors.
6. **All Pro surfaces** are unified (inline banners, the AI Chat gate and the
   profile/account upsell), not only the inline banners.

## 1. The banner anatomy (normative)

### 1.1 The five parts, in order

| # | Part | Content | When |
|---|---|---|---|
| 1 | **Block explanation** | Surface-specific sentence: the limit that was reached, or the Pro feature that is blocked | Always |
| 2 | **Standard benefits sentence** | `msg.upgrade_to_pro_banner` — "Upgrade to Pro for complete transcripts, unlimited word examples, AI features, and more." | Always |
| 3 | **Upgrade button** | `[ Upgrade → ]` (`action.upgrade`), Pro-colored | Always |
| 4 | **Sale banner** | `msg.sale_banner` + `msg.sale_use_code` · `msg.sale_offer_ends` | Only when a featured sale is live, and only on **web + extension** |
| 5 | **Log-in prompt** | `msg.ai_pro_feature_login` ("If you have Pro, please `<login>`log in`</login>`.") in smaller type | Only when auth is resolved and the learner is **signed out** |

Parts 1–3 are always present and in that order: the explanation first, then the
standard benefits sentence, then the button on its own line. Parts 4–5 follow
as full-width lines. A banner is never re-ordered and never omits parts 1–3 —
with the single documented exception of the profile upsell, which has no blocked
feature (§1.2).

### 1.2 Block explanations (part 1) per surface

| Surface | Block explanation (part 1) |
|---|---|
| Transcript free limit (web/mobile/extension) | `msg.free_subtitle_limit_reached` — "You've reached the end of free subtitle lines." |
| Subs-search free limit (web/mobile) | **new** `msg.free_word_examples_limit` — "You've reached the limit of free word examples." |
| Review new-card cap (web/mobile) | **new** `msg.free_new_cards_limit_reason` — "Free accounts can add up to 20 new cards a day." |
| AI explanation (web/mobile/extension) | `msg.ai_pro_feature` — "Pro feature: Get AI explanations of words in context." |
| AI Chat gate / inline (web/mobile) | **new** `msg.ai_chat_pro_banner` — "AI Chat is a Pro feature." (sentence-complete; `msg.ai_chat_pro_title` is the alert fragment); the gate also shows `msg.ai_chat_pro_desc` as a muted detail line |
| Profile upsell (web/mobile) | — (general upsell, no blocked feature; the banner starts at part 2) |

Rules:

- The block explanation is **mandatory** wherever a specific feature or limit is
  blocked. A banner that only says "Upgrade to Pro…" without saying what was
  blocked is a defect (this is what the subs-search banner does today).
- The explanation is surface-specific; it is never replaced by the generic
  benefits sentence.
- The profile/account upsell has no blocked feature, so it renders parts 2–4
  (benefits, button, sale where applicable) and **no** part 5 — it is a
  signed-in surface. This is the only banner without part 1.
- **Every reason string is a complete sentence with its own terminal
  punctuation**, because it is rendered as a sentence followed by the benefits
  sentence. `msg.ai_chat_pro_title` ("AI Chat is a Pro feature") is a fragment
  used by the AI Chat error alerts; the banner uses a sentence-complete key,
  `msg.ai_chat_pro_banner` ("AI Chat is a Pro feature.").
- `msg.free_new_cards_limit` (which bundled "Free accounts can add up to 20 new
  cards a day. Upgrade to Pro to set a higher daily limit.") is superseded by
  the new reason key + the standard benefits sentence.

### 1.3 Master wireframe — inline banner (web)

Signed out, with a sale running (the maximal case):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ You've reached the end of free subtitle lines.                           │
│ Upgrade to Pro for complete transcripts, unlimited word examples,        │
│ AI features, and more.                                                   │
│                              [ Upgrade → ]                               │
│ Summer sale: 40% off lifetime Pro                                        │
│ Use code SUMMER · Offer ends Aug 31, 2026                                │
│ · If you have Pro, please ⟨log in⟩. ·                                    │
└──────────────────────────────────────────────────────────────────────────┘
```

Signed in, not Pro (no log-in prompt; the sale still shows when live):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ You've reached the end of free subtitle lines.                           │
│ Upgrade to Pro for complete transcripts, unlimited word examples,        │
│ AI features, and more.                                                   │
│                              [ Upgrade → ]                               │
│ Summer sale: 40% off lifetime Pro                                        │
│ Use code SUMMER · Offer ends Aug 31, 2026                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### 1.4 Master wireframe — mobile (no sale slot, per SPEC-112)

```
┌──────────────────────────────────────────────┐
│ You've reached the end of free subtitle      │
│ lines.                                       │
│ Upgrade to Pro for complete transcripts,     │
│ unlimited word examples, AI features,        │
│ and more.                                    │
│                        [ Upgrade → ]         │
│ · If you have Pro, please ⟨log in⟩. ·        │
└──────────────────────────────────────────────┘
```

Mobile renders **no sale line**: store billing charges the App Store / Play
price, which a Stripe coupon cannot discount (SPEC-112 §7). The sale part is
absent, not an empty space.

### 1.5 State matrix

| Auth state | Sale on | Parts 1–3 (explain + benefits + button) | Part 4 (sale) | Part 5 (log in) |
|---|---|---|---|---|
| Signed out | yes | ✅ | ✅ web/ext only | ✅ |
| Signed out | no | ✅ | — | ✅ |
| Signed in, free | yes | ✅ | ✅ web/ext only | — |
| Signed in, free | no | ✅ | — | — |
| Auth resolving | either | ✅ | ✅ web/ext only | — (never flash) |
| Pro | either | — banner not rendered | — | — |

### 1.6 Layout variants

| Variant | Used by | Shape |
|---|---|---|
| **Inline** | limit banners (transcript, subs-search, review), AI explanation, AI Chat inline errors | Full-width card inside the content flow: tinted Pro background, Pro border, centered content |
| **Gate** | AI Chat route gate | Centered card (lock icon + block explanation + description + the remaining parts) that replaces the gated page |
| **Bare** | profile / account upsell | The same parts inside the existing plan/account card, no extra border or tint; starts at part 2 |

### 1.7 CTA label and destination (one label, platform-appropriate target)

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

### 1.8 Behaviour rules

1. **Pro users never see a banner** on any surface.
2. **In-flow, never blocking** — inline banners sit in the scroll flow at the
   limit (below the last free subtitle line, above the truncated subs-search
   list, under the review limit control). Only the AI Chat gate replaces the
   gated content, and only on the AI Chat routes.
3. **The log-in prompt never appears while auth is resolving**, and never for a
   signed-in learner.
4. **One component per app.** Every surface renders the app's shared
   `ProBanner`; no surface keeps a hand-rolled copy. Surface differences are
   props (block explanation, destination, variant), not new markup.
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

- **One token, all platforms.** Defined in `packages/shared/src/tokens.ts`
  (`SemanticColors.pro` / `proForeground`) and mirrored into the web
  (`globals.css` + Tailwind `pro` colors), mobile (`global.css` + Tailwind) and
  extension (`--lpv-pro` / `--lpv-pro-foreground` in `content.css` and
  `sidepanel.css`).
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
hardcodes English. **Three new keys** are required: the two missing block
explanations and a sentence-complete AI Chat banner reason; everything else
already exists.

| Key | Part | English |
|---|---|---|
| `msg.free_subtitle_limit_reached` | 1 (transcript) | You've reached the end of free subtitle lines. |
| **`msg.free_word_examples_limit`** (new) | 1 (subs-search) | You've reached the limit of free word examples. |
| **`msg.free_new_cards_limit_reason`** (new) | 1 (review) | Free accounts can add up to 20 new cards a day. |
| `msg.ai_pro_feature` | 1 (AI explanation) | Pro feature: Get AI explanations of words in context. |
| **`msg.ai_chat_pro_banner`** (new) | 1 (AI Chat banner) | AI Chat is a Pro feature. |
| `msg.ai_chat_pro_title` (+ `msg.ai_chat_pro_desc`) | AI Chat alert copy / gate detail | AI Chat is a Pro feature / Practise real conversations with an AI that stays in character and speaks {l2}. |
| `msg.upgrade_to_pro_banner` | 2 (all banners) | Upgrade to Pro for complete transcripts, unlimited word examples, AI features, and more. |
| `action.upgrade` | 3 (CTA label) | Upgrade |
| `msg.sale_banner` | 4 | {title}: {pct}% off lifetime Pro |
| `msg.sale_use_code` · `msg.sale_offer_ends` | 4 | Use code {code} · Offer ends {date} |
| `msg.ai_pro_feature_login` | 5 | If you have Pro, please `<login>`log in`</login>`. |

- **`msg.upgrade_to_pro_banner`'s English value changes** to include
  "AI features,". Because it is rendered in every banner in every locale, all 18
  locale values must be updated in the same change — not just English.
- The new keys follow the standard all-locales payload workflow
  (`node scripts/add-translation-key.mjs` + `sync-translations`), and the
  extension's flat dot-free keys + `CSV_LOOKUP` mapping are added for them.
- `msg.free_new_cards_limit` is retired from the review banner (superseded by
  the new reason key + the standard benefits sentence).
- Rich text: part 5 uses the `<login>…</login>` tag so translators can move the
  linked phrase; each platform parses the same row with its existing helper —
  next-intl `t.rich` (web), `renderTaggedText` (mobile
  `lib/tagged-text.tsx`, extension `src/tagged-text.tsx`).
- Sale copy is the SPEC-112 copy: title from the coupon's localized
  `publicTitleI18n`, code and expiry from the same response, so the banner can
  never disagree with the checkout price.

## 4. Inventory — surfaces and what the unification changes

Parts 2–5 are constant across rows (standard benefits sentence, `[ Upgrade → ]`,
sale on web + extension only, log-in prompt when signed out), so the table only
lists each surface's block explanation and its current state.

| # | Surface | App | Component | Trigger | Block explanation (part 1) | Current → unified |
|---|---|---|---|---|---|---|
| 1 | AI explanation | Web | `ai-explanation.tsx` | Non-Pro taps "Let DeepSeek explain" | `msg.ai_pro_feature` | Two-line banner, text-style "Upgrade" button, login hint → five-part inline banner |
| 2 | AI explanation | Mobile | `dictionary/AiExplanation.tsx` | same | same | same → five-part inline banner (no sale) |
| 3 | AI explanation (dictionary + line explain) | Extension | `components/DictionaryCard.tsx`, `page-dictionary-frame.tsx` | Non-Pro opens explain | `aiProFeature` | Two-line banner + small amber button + login hint → five-part inline banner (with sale) |
| 4 | Transcript free limit (10 lines) | Web | `video/subtitle-display.tsx` | `!isPro && lines > FREE_TRANSCRIPT_LINES` | `msg.free_subtitle_limit_reached` (**missing today**) | Card + `SaleNotice` + text link, no block explanation, no login → five-part inline banner |
| 5 | Transcript free limit (10 lines) | Mobile | `video/SubtitleDisplay.tsx` | same | same (**missing today**) | Footer text + filled default button → five-part inline banner (no sale) |
| 6 | Transcript free limit (10 lines) | Extension | `src/transcript-app.tsx` | same; CTA pulses at the last free line | `freeSubtitleLimitReached` (already correct) | In-flow amber banner + outlined pill link, no sale/login → five-part inline banner (with sale), keep the pulse |
| 7 | Subs-search free limit (5 examples) | Web | `video/subs-search-results.tsx` | `!isPro && totalHits > FREE_SUBS_SEARCH_HITS` | **`msg.free_word_examples_limit` (missing today — the banner never says what was blocked)** | Strip + `SaleNotice` + text link → five-part inline banner |
| 8 | Subs-search free limit (5 examples) | Mobile | `video/SubsSearchResults.tsx` | same | same (**missing today**) | Strip + link-style button → five-part inline banner (no sale) |
| 9 | Review new-card cap (20/day) | Web | `settings/review-settings.tsx` | limit denied, or `!isPro && dailyNewLimit > FREE_SRS_DAILY_NEW_CARDS` | **`msg.free_new_cards_limit_reason`** (today the combined `msg.free_new_cards_limit`) | Card + `SaleNotice` + text link → five-part inline banner |
| 10 | Review new-card cap (20/day) | Mobile | `settings/ReviewSettings.tsx` | same | same | Card + link-style button → five-part inline banner (no sale) |
| 11 | AI Chat gate | Web | `ai-chat/chat-pro-gate.tsx` (all `ai-chat` routes) | non-Pro opens any AI Chat page | `msg.ai_chat_pro_banner` + desc detail | Centered card with "Go Pro" → five-part **gate** variant |
| 12 | AI Chat gate | Mobile | `ai-chat/ChatProGate.tsx` (conversation/index/new) | same | `msg.ai_chat_pro_banner` + desc detail | Centered card with "Go Pro" → five-part **gate** variant (no sale) |
| 13 | AI Chat inline errors | Web | `chat-conversation.tsx`, `roleplay.tsx`, `new-chat-form.tsx` | `pro_required` error | `msg.ai_chat_pro_banner` | Gate card in conversation/roleplay, message-only in new-chat form → five-part inline banner everywhere |
| 14 | AI Chat inline errors | Mobile | `ChatConversationView.tsx`, `Roleplay.tsx`, `ai-chat/new.tsx` | `pro_required` error | `msg.ai_chat_pro_banner` | Go Pro link / gate card / message-only → five-part inline banner everywhere |
| 15 | Profile upsell | Web | `app/[l1]/[l2]/profile/page.tsx` | signed-in free user | — (no blocked feature) | Plan cards + "Upgrade to Pro" link + money-back line → parts 2–4 in a **bare** layout inside the plan card |
| 16 | Profile upsell | Mobile | `app/(tabs)/(me)/profile.tsx` | signed-in free user | — | Plan cards + filled button → parts 2–4 in a **bare** layout (no sale) |
| 17 | Account subscription section | Extension | `components/AccountModal.tsx` | signed-in user opens Account | — (not a banner) | Keep the section; its Upgrade / Manage button uses the Pro token |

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
┌─ Pro banner (inline) ─────────────────────────────────────────────────┐
│ Pro feature: Get AI explanations of words in context.                 │
│ Upgrade to Pro for complete transcripts, unlimited word examples,     │
│ AI features, and more.                                                │
│                              [ Upgrade → ]                            │
│ Summer sale: 40% off lifetime Pro                                     │
│ Use code SUMMER · Offer ends Aug 31, 2026                             │
│ · If you have Pro, please ⟨log in⟩. ·                                 │
└───────────────────────────────────────────────────────────────────────┘
```

Signed in, not Pro: same without the `· smaller ·` line.

### 5.3 AI explanation — mobile (#2)

No sale line (mobile). Signed out:

```
┌─ Pro banner (inline) ─────────────────────────────┐
│ Pro feature: Get AI explanations of words in      │
│ context.                                          │
│ Upgrade to Pro for complete transcripts,          │
│ unlimited word examples, AI features, and more.   │
│                        [ Upgrade → ]              │
│ · If you have Pro, please ⟨log in⟩. ·             │
└───────────────────────────────────────────────────┘
```

### 5.4 AI explanation — extension (#3)

Same inline banner in the dictionary modal and the line-explanation modal; sale
included (extension purchases complete on the web checkout). Signed out:

```
┌─ Pro banner (inline) ─────────────────────────────────────────────────┐
│ Pro feature: Get AI explanations of words in context.                 │
│ Upgrade to Pro for complete transcripts, unlimited word examples,     │
│ AI features, and more.                                                │
│                              [ Upgrade → ]                            │
│ Summer sale: 40% off lifetime Pro                                     │
│ Use code SUMMER · Offer ends Aug 31, 2026                             │
│ · If you have Pro, please ⟨log in⟩. ·                                 │
└───────────────────────────────────────────────────────────────────────┘
```

The log-in phrase opens the extension login dialog and restores the explanation
surface after sign-in.

### 5.5 Transcript free limit — web (#4)

In-flow at the 10th line. Signed out, sale live:

```
┌─ Video transcript (free users see the first 10 lines) ─────────────────┐
│  A CE QU'IL PARAIT, J'TE COURS APRÈS ?                                 │
│  … (each cue renders the L2 line plus its L1 translation)              │
│  ┌─ Pro banner (inline) ─────────────────────────────────────────────┐  │
│  │ You've reached the end of free subtitle lines.                    │  │
│  │ Upgrade to Pro for complete transcripts, unlimited word examples, │  │
│  │ AI features, and more.                                            │  │
│  │                              [ Upgrade → ]                        │  │
│  │ Summer sale: 40% off lifetime Pro                                 │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026                         │  │
│  │ · If you have Pro, please ⟨log in⟩. ·                             │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### 5.6 Transcript free limit — mobile (#5)

```
── transcript list footer ─────────────────────────────────
  You've reached the end of free subtitle lines.
  Upgrade to Pro for complete transcripts, unlimited
  word examples, AI features, and more.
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
│  │ word examples, AI features, and more.               │  │
│  │                              [ Upgrade → ]          │  │
│  │ Summer sale: 40% off lifetime Pro                   │  │
│  │ Use code SUMMER · Offer ends Aug 31, 2026           │  │
│  │ · If you have Pro, please ⟨log in⟩. ·               │  │
│  └─────────────────────────────────────────────────────┘  │
│  ── phonetics | translation | text size | progress ──     │
└───────────────────────────────────────────────────────────┘
```

### 5.8 Subs-search free limit — web (#7)

Above the result list; signed out, sale live. Note the **block explanation** the
banner is missing today:

```
┌─ Word examples / subtitle search — 5 of 128 matches ───────────────────┐
│  [forms filter pills]   [content filters]   [Advanced…]                │
│  ┌─ Pro banner (inline) ─────────────────────────────────────────────┐  │
│  │ You've reached the limit of free word examples.                   │  │
│  │ Upgrade to Pro for complete transcripts, unlimited word examples, │  │
│  │ AI features, and more.                                            │  │
│  │                              [ Upgrade → ]                        │  │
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
│ │ You've reached the limit of free word examples.          │ │
│ │ Upgrade to Pro for complete transcripts, unlimited word  │ │
│ │ examples, AI features, and more.                         │ │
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
│  ┌─ Pro banner (inline) ─────────────────────────────────────────────┐  │
│  │ Free accounts can add up to 20 new cards a day.                   │  │
│  │ Upgrade to Pro for complete transcripts, unlimited word examples, │  │
│  │ AI features, and more.                                            │  │
│  │                              [ Upgrade → ]                        │  │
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
│  │ Free accounts can add up to 20 new cards a day.          │ │
│  │ Upgrade to Pro for complete transcripts, unlimited word  │ │
│  │ examples, and more.                                      │ │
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
│        Upgrade to Pro for complete transcripts, unlimited word        │
│        examples, AI features, and more.                               │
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
│ │ AI Chat is a Pro feature.                                      │ │
│ │ Upgrade to Pro for complete transcripts, unlimited word        │ │
│ │ examples, AI features, and more.                               │ │
│ │                              [ Upgrade → ]                     │ │
│ │ Summer sale: 40% off lifetime Pro                              │ │
│ │ Use code SUMMER · Offer ends Aug 31, 2026                      │ │
│ │ · If you have Pro, please ⟨log in⟩. ·                          │ │
│ └────────────────────────────────────────────────────────────────┘ │
```

Mobile: same without the sale lines.

### 5.14 Profile upsell — web (#15) and mobile (#16)

Bare variant: the plan card keeps its plan grid; the banner parts (no block
explanation — there is no blocked feature) sit above the plans. Web, signed in
free, sale live:

```
┌─ Profile — free account ───────────────────────────────────────────────┐
│  ( Free Account )                                                      │
│  Upgrade to Pro for complete transcripts, unlimited word examples,    │
│  AI features, and more.                                                │
│                                                    [ Upgrade → ]      │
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
│  word examples, AI features, and more.                 │
│                        [ Upgrade → ]                   │
│  ┌ Monthly ┐ ┌ Annual ┐ ┌ Lifetime ┐                   │
│  │ $10/mo  │ │ $90/yr │ │ $169     │   ← wrap / stack  │
│  └─────────┘ └────────┘ └──────────┘                   │
│  14-day money-back guarantee. Questions? ⟨Contact us⟩  │
└────────────────────────────────────────────────────────┘
```

### 5.15 Account subscription — extension (#17)

Not a banner: no explanation/benefits/button/sale/log-in parts. The section
keeps its status rows; the action button uses the Pro token when it is an
upgrade (and stays neutral for "Manage subscription").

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

### 5.16 Pro users — no banner

```
Transcript:      all lines rendered, no banner
AI explanation:  explanation + follow-up chips, no banner
AI Chat:         normal chat UI, no gate
Profile/Account: plan name + manage/cancel, no upgrade card
```

## 6. Per-surface summary

| Surface | Part 1: block explanation | Parts 2–3 | Part 4: sale | Part 5: log-in |
|---|---|---|---|---|
| AI explanation (web/mobile/ext) | `msg.ai_pro_feature` | benefits + `[ Upgrade → ]` | web+ext | ✅ signed out |
| Transcript limit (web/mobile/ext) | `msg.free_subtitle_limit_reached` | same | web+ext | ✅ signed out |
| Subs-search limit (web/mobile) | `msg.free_word_examples_limit` (new) | same | web only | ✅ signed out |
| Review cap (web/mobile) | `msg.free_new_cards_limit_reason` (new) | same | web only | ✅ signed out |
| AI Chat gate / inline (web/mobile) | `msg.ai_chat_pro_banner` (+ desc in gate) | same | web only | ✅ signed out |
| Profile upsell (web/mobile) | — (no blocked feature) | same | web only | — (signed-in surface) |
| Extension account section | — (not a banner) | action button only (`[ Upgrade → ]` / `[ Manage subscription ]`) | — | — |

The log-in phrase always opens the platform login: web `/login`, mobile
`/login`, extension login dialog (restoring the surface after sign-in).

## 7. Implementation (shipped 2026-12-09)

Shipped as five commits:

1. **Copy + Pro token + shared helpers** — `b1002f03`
   - Three new keys through the all-locales payload workflow
     (`msg.free_word_examples_limit`, `msg.free_new_cards_limit_reason`,
     `msg.ai_chat_pro_banner`); `msg.upgrade_to_pro_banner` updated with
     "AI features" in all 18 locales; the extension's flat dot-free keys,
     `CSV_LOOKUP` mappings and sale placeholders added and its locale files
     regenerated.
   - `SemanticColors.pro` / `proForeground` in
     `packages/shared/src/tokens.ts`, mirrored into web (`globals.css` +
     Tailwind), mobile (regenerated `global.css` + `tailwind.config.js` via
     `scripts/build-tokens.mts`) and the extension (`--lpv-pro` /
     `--lpv-pro-foreground` in `content.css`, `sidepanel.css`,
     `page-dictionary.css`).
   - `couponTitle` / `formatCouponDate` / `FeaturedCoupon` moved to
     `packages/utils` (`coupon.ts`); the web hook re-exports them.
2. **Web** — `a8ba61a3`: one `apps/web/src/components/pro-banner.tsx` with the
   inline / gate / bare variants (five parts, `useSession` auth state,
   `SaleNotice` folded in). Replaced the AI explanation, transcript limit,
   subs-search limit, review new-card cap, AI Chat gate and inline errors
   (conversation, role-play, new-chat form), and the profile upsell.
3. **Mobile** — `4b231582`: one `apps/mobile/components/pro-banner.tsx` (same
   API, `useAuth`, no sale part). Replaced the same seven surfaces.
4. **Extension** — `865d3ff1`: one `src/components/ProBanner.tsx` (inline
   variant; the extension has no AI Chat gate) plus
   `src/use-featured-coupon.ts` (`GET /coupons/featured` through the background
   `bgFetch` relay, ~55 s cache). Replaced the transcript limit, the
   dictionary-card AI explanation and the page line-explanation banners; the
   account modal's upgrade action uses the Pro token.
5. **Docs** — this pass: this spec, SPEC-086 §8.3, SPEC-112, ARCH-019 and
   ROADMAP.

### Shipped behaviour notes

- The AI Chat gate no longer shows a separate "Sign in to AI Chat" card. Per
  §1.5 and §1.8 (part 5), a signed-out learner sees the gate banner with the
  "If you have Pro, please log in." line — their Pro status lives on the
  account, so the banner must not read as a dead paywall.
  `msg.sign_in_to_ai_chat` is therefore unused on web and mobile.
- The extension implements the **inline** variant only (it has no AI Chat
  gate). Its sale part is live: the extension's CTA opens the web checkout, so
  it is a legitimate sale consumer.
- The transcript CTA keeps its pulse at the last free line on the extension
  (`.lpv-pro-cta.lpv-cta-pulse`), including the reduced-motion opt-out.
- `msg.free_new_cards_limit` remains in `translations.csv` for compatibility
  but is no longer rendered by the review banner.
- Checks run for the implementation: `npx turbo typecheck` (web + shared
  packages), mobile `tsc --noEmit`, `npm run build:check -w apps/web`,
  mobile/web affected vitest suites, `node apps/chrome-extension/build.mjs`,
  and `npm run check:docs`.

## 8. Acceptance criteria

- Every Pro surface renders the app's one `ProBanner`; no hand-rolled banner
  markup remains.
- Every banner that blocks something starts with a block explanation: the
  transcript limit says "You've reached the end of free subtitle lines." on all
  three platforms; the subs-search banner says "You've reached the limit of free
  word examples."; the review banner says "Free accounts can add up to 20 new
  cards a day."; AI explanation and AI Chat explain their gated feature.
- The second sentence is always `msg.upgrade_to_pro_banner` — "Upgrade to Pro
  for complete transcripts, unlimited word examples, AI features, and more." —
  on every banner, unparaphrased.
- Every reason string is a complete, terminally punctuated sentence (the AI
  Chat banner uses `msg.ai_chat_pro_banner`, not the alert fragment
  `msg.ai_chat_pro_title`).
- The third part is the `[ Upgrade → ]` button (`action.upgrade`), and its
  destination is the platform's Go Pro destination (web route, native go-pro,
  web go-pro in a new tab).
- The sale banner renders only when a featured sale is live and only on web +
  extension; mobile renders no sale line.
- The log-in prompt renders only when signed out (and never while auth
  resolves), with the `<login>` phrase opening the platform login.
- The Pro token (`pro` / `proForeground`) paints every Pro accent — CTA fill,
  banner border/tint, Pro badges — with no hardcoded amber/yellow in Pro UI, on
  web, mobile and the extension.
- Pro users see no banner; no banner blocks the page (except the AI Chat gate on
  its own routes).
- The profile/account upsell has no block explanation (nothing is blocked) and
  renders the benefits sentence once, never duplicated.
- All copy from `translations.csv` in 18 locales; no hardcoded English.

## Non-goals

- No change to what is free vs Pro (ADR-0034) or to the limits (10 lines,
  5 examples, 20 new cards/day).
- No new payment flow, pricing, trial or quota model.
- No change to the global sale banner above the web header (SPEC-112) — only the
  sale part *inside* Pro banners is in scope.
- No behaviour change in this revision: it is the design spec and wireframes;
  §7 is the implementation plan.

## Proposed watch loading behavior

Under [ADR-0067](../adr/0067-watch-transcript-access.md), show the transcript upgrade banner only after confirming guest or free access and learning that more than ten canonical lines exist. Suppress it during auth resolution, verification errors and a full fetch. A preview may render while access resolves. If Pro arrives during preview loading, immediately request the full transcript separately without resetting playback. Cancel obsolete work and check the account and request generation before committing any response, including errors and translations. Switching accounts or signing out must clear paid content immediately. Verify both response orders and a Pro refresh with no banner flash.
