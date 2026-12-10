# SPEC-133 — Cross-Platform Promotion (web ↔ mobile ↔ Chrome extension)

## Metadata

- **Spec ID**: SPEC-133
- **Feature**: In-product discovery between `apps/web`, `apps/mobile` and `apps/chrome-extension`, driven by what each surface is actually better at
- **Status**: in-progress — accepted 2026-12-08 (owner review, three rounds); implementation started the same day. Task items and deferrals are in §18.
- **Created**: 2026-12-08
- **ROADMAP Phase**: 5 (Content Features) / 7 (Mobile) / Chrome Extension — growth, not a product feature
- **See also**: [SPEC-049 — Web → Mobile Feature Parity](049-mobile-feature-parity.md) · [SPEC-052 — iPad Layout Parity](052-mobile-large-screen-ipad-layout-parity-with-web.md) · [ADR-0013 — App Store Strategy](../adr/0013-app-store-strategy.md) · [ADR-0031 — Full Offline Dictionary Downloads](../adr/0031-full-offline-dictionary-downloads.md) · [ADR-0046 — No China-Blocked Third-Party Hosts](../adr/0046-china-blocked-third-party-hosts.md) · [ADR-0054 — A Sale Is a Featured Coupon](../adr/0054-sale-window-on-coupon-row.md) · [ADR-0060 — Product Navigation Lives in `packages/shared`](../adr/0060-shared-navigation-registry.md) · [SPEC-014 — Subscription & Payment](../specs/014-subscription-payment-system.md) · [SPEC-069 — Web → Mobile Universal Links](069-web-mobile-universal-links.md) (draft) · [SPEC-073 — About Page](073-about-page-contact.md) · [SPEC-074 — Chrome Web Store Deployment](074-chrome-web-store-deployment.md) · [SPEC-075 — Webpage Tokenization](075-webpage-tokenization.md) · [SPEC-086 — Extension Side Panel](086-chrome-extension-side-panel-redesign.md) · [SPEC-089 — PDF & Image Reader](089-pdf-and-image-reader.md) · [SPEC-112 — Coupon-Driven Sales](112-coupon-driven-sales.md) · [ARCH-019 — Chrome Extension Architecture](../arch/019-chrome-extension-architecture.md)

> **Accepted 2026-12-08.** The idea menu in §6–§8 is the agreed scope; §18
> tracks what has shipped, what is deferred, and why. Acceptance criteria live in
> §11 and are checked off as the task items land.
>
> **Revision note (2026-12-08, same day).** The first draft cited the PDF reader,
> the grammar browser, the drag-select dictionary and "a big screen and a
> keyboard" as web advantages. The owner corrected this: mobile↔web parity is the
> intent for the first three, and an iPad with a keyboard is the same ergonomics
> as a desktop. Purchase (IAP, coupon price) is deliberately never advertised.
> §3 now separates durable differences from gaps being closed, the gap-based idea
> ("Open on the web" rows) is dropped from §7, and the web copy no longer leans on
> screen size.
>
> **Second revision (2026-12-08, same day).** The owner reviewed every idea; the
> decision log is in §2 and the affected items were rewritten: the review
> hand-off is now a footer at the bottom of each review page (A8 / B4) instead of
> an offline-completion card; the extension's version moved under the Save button
> (C2); streaming sites moved from the watch page to Explore (A6) while the watch
> page sells YouTube's own features (A5); both Web Readers now promote the
> extension's in-place mode (A7 / B5); "Where to study" must carry per-platform
> anchors and every About dialog links to it — which exposed that the docs
> renderer derives heading ids from *translated* text, so anchors there would
> only work in English (resolved in the third revision by moving the page).
>
> **Third revision (2026-12-08, same day).** The owner decided the remaining
> questions: the "Where to study" content lives on **`/get-apps`**, translated
> from `translations.csv` (no docs page — the docs pipeline translates headings,
> which is exactly what made anchors unstable); English ids are fine for
> anchoring; C2 becomes a **dismissible banner** under the Save button; the C2
> "web" link goes to the **review page** and must survive the login redirect with
> the right language pair (`zh-Hans` / `zh-Hant` have a hyphen in the L1 — test
> them); dismissals are **synced per account and platform-scoped** (browser vs
> mobile); extension install detection is deferred; and the extension will
> **never** get a review surface.

---

## 1. Problem

The product now ships on three surfaces, and a learner's account, saved words,
review queue and subscription follow them across all three:

- `apps/web` — the full app (videos, live TV, dictionary, readers, textbook, review)
- `apps/mobile` — the native iOS/Android app (`ca.zerotohero.go`)
- `apps/chrome-extension` — interactive subtitles on streaming sites and on any web page

Inside each surface there is **no path to the other two**. The marketing page
gets it right — `useLandingPlatforms()` in [`apps/web/src/app/(public)/page.tsx`](<../../apps/web/src/app/(public)/page.tsx>)
lists Web, iOS, Android and Chrome with store links and the line
`msg.landing_platforms_desc` ("One account. Your saved words, progress, and
subscription follow you …") — but a signed-in user never sees that page again.
The About dialogs, which are the natural "where else can I use this?" screen,
link support, Discord, docs and the tokenizer test, and nothing else
([`about-content.tsx`](../../apps/web/src/components/about/about-content.tsx),
[`AboutDialog.tsx`](../../apps/mobile/components/about/AboutDialog.tsx),
[`AboutModal.tsx`](../../apps/chrome-extension/src/components/AboutModal.tsx)).

So the account's main structural advantage — _one account, three surfaces, each
good at something different_ — is asserted once to strangers and never again to
the people who would benefit from it.

## 2. Goal and non-goals

**Goal.** For every user, on every surface, make it one obvious, honest,
dismissible step to reach the surface that does the thing they are trying to
do — and make the reason specific ("offline", "your streaming sites", "a big
screen and a keyboard"), not generic ("download our app").

**A promotion may only rest on a durable difference.** If the other surface is
going to get the capability, the gap is parity work ([SPEC-049](049-mobile-feature-parity.md)),
not a reason to switch surfaces — a card that says "PDFs live on the web" has to
be deleted the day PDF lands on mobile, so it should not exist in the first
place. §3 separates the durable differences from the gaps.

**Approval status (owner review, 2026-12-08).** A1–A9, B1–B5 and C1–C5 are
approved as written or with the changes noted in each item. The original B4 (an
offline-review completion card) is rejected: the review hand-off is now a footer
at the bottom of the review page on both platforms (A8 on web, B4 on mobile), and
the extension's version is a dismissible banner under the Save button (C2). The
"Where to study" page is no longer a docs page — it is part of `/get-apps`
(§9.1). The
durable-difference matrix was corrected twice: purchase and ruby are not
advertised (§3.3), the gap features are parity work (§3.2), and the Web Reader is
the limited form of the extension's in-place tokenization (§3.1).

**Non-goals.**

- Paid acquisition, app-store optimisation, review solicitation, email
  journeys, push notifications, or affiliate/referral programs. The affiliate
  program (SPEC-102) is a separate acquisition mechanism.
- A fourth product surface, a second marketing site, or a site-wide banner.
- Cross-device login (QR sign-in), entitlement syncing, or anything that
  changes how auth or subscriptions work.
- Feature parity work, and no promotion may depend on the parity work being
  unfinished (§3).

## 3. What each surface is genuinely better at

Two rules bound what this spec may build on:

1. **Only durable differences count.** A capability the other surface is going
   to get is parity work, not promotion material (§3.2).
2. **Purchase is never a promotion hook** (§3.3) — a product decision, not a
   technical limitation.

### 3.1 Durable differences (safe to build promotion on)

| Capability | Web | Mobile | Extension | Evidence |
| --- | --- | --- | --- | --- |
| Interactive subtitles **on streaming sites** (Netflix, Prime Video, Disney+, Hulu, Max, YouTube pages) | ❌ | ❌ | ✅ | [SPEC-074 § Permissions](074-chrome-web-store-deployment.md) · manifest `content_scripts` |
| Tokenizes **the page you are already on, in place** — no URL to paste, the page's own login/paywall/scroll state intact | only through the Web Reader (paste a URL) | only through the Web Reader (paste a URL) | ✅ | [SPEC-075](075-webpage-tokenization.md) · [SPEC-086](086-chrome-extension-side-panel-redesign.md) · web reader route `/[l1]/[l2]/web-reader?url=` |
| Offline dictionaries, offline tokenization, **Offline Mode** | ❌ | ✅ | ❌ | [ADR-0031](../adr/0031-full-offline-dictionary-downloads.md) · [SPEC-013](013-mobile-offline-dictionary.md) · [SPEC-053](053-mobile-offline-mode.md) — mobile-only *by design*, not a parity goal |
| Review (SRS) while offline — local test generation fallback | ❌ (online-only) | ✅ | ❌ | [SPEC-066 § platform matrix, row 19](066-srs-review-page.md) — mobile-only by design |
| Camera → OCR (photograph a page) | ❌ | ✅ | ❌ | [SPEC-090 § Mobile-only keys](090-image-reader.md) — `action.take_photo` |
| Nothing to install, any browser, the account's canonical home (docs, subscription) | ✅ | ❌ | ❌ | inherent |
| Review (SRS) at all | ✅ | ✅ | ❌ | [SPEC-066](066-srs-review-page.md) — the extension has no review surface (`apps/chrome-extension/src/components/` has no review component) |

Two rows need a caveat:

- **In-place tokenization.** The apps already read a page through the **Web
  Reader** (paste a URL, get a tokenized article). The extension's advantage is
  that it acts *in place*: no paste, and pages the reader cannot fetch. A promo
  must say "in place", never "we can also read pages" — the apps can, less well.
  If the Web Reader ever gains in-place reading, this row and the ideas built on
  it (A7, B5) go away.
- **No review in the extension** is permanent, not a temporary gap: the owner has
  decided the extension will not get a review surface ("there's no point"). C2
  can rely on it.

### 3.2 Gaps being closed — **not** promotion material

These were real differences when this spec was written; the table keeps them as
the record as they close. None of them may be used to sell a surface: the
owner's intent is parity, and a promotion built on a gap becomes a lie the
moment the gap closes.

| Gap | Today | Parity status |
| --- | --- | --- |
| PDF reader | Web only | [SPEC-089](089-pdf-and-image-reader.md) (in progress). Mobile's reading tab is EPUB / web reader / image reader / notes — no PDF. Recorded as [SPEC-049](049-mobile-feature-parity.md) §9.9; the approach is decided in [ADR-0061](../adr/0061-mobile-pdf-native-rendering-module.md) (a local native renderer), implementation not started |
| Chinese grammar browser | **Closed** — 2026-12-10 | [SPEC-119](119-grammar-browser.md) § Mobile port: mobile now has the browser, both HSK scales, the level/keyword/field-scoped/category/lecture filters, the category tree, the detail route with `‹`/`›` and SPEC-120 progress, and the matched 2010 point is a link on both platforms ([SPEC-121](121-focus-on-form-chips.md)). `packages/shared/src/nav.ts` resolves Study → Grammar for both apps. **No promotion may use this gap** — it is closed |
| Drag-select / gesture dictionary | **Closed** — 2026-12-10 | [SPEC-084](084-mobile-selection-dictionary.md) — all six tasks plus **device verification complete (2026-12-10)**: native long-press/drag selection on the ruby paragraph and plain paths, the native edit menu as the tooltip (Copy / Read Aloud / Look Up), the sentence-context popup with Phrases cards, and the selection/tap supersede rules. [SPEC-049 §8](049-mobile-feature-parity.md) is updated to Ported. **No promotion may use this gap** — it is closed |
| Large screen + hardware keyboard | Web **and iPad** | [SPEC-052](052-mobile-large-screen-ipad-layout-parity-with-web.md) — an iPad with a keyboard is the same ergonomics. The argument is valid **against a phone** ("more room on an iPad or a computer"), never as a web-only claim |

**A closed row stays here as the record.** Two rows have closed since this spec
was accepted: the Chinese grammar browser (2026-12-10, SPEC-119 § Mobile port)
and the drag-select dictionary (2026-12-10, SPEC-084 device verification
complete and SPEC-049 §8 updated). Neither is a difference to describe any more —
copy that sends a learner to the web "for grammar" or "for drag-select" is now
false, exactly as the paragraph above warns. The `Today` column says **Closed**
rather than repeating the old state.

### 3.3 Not promoted, by decision

- **Purchase.** IAP, the featured-coupon price and Pro upgrade offers are never
  used to move a user between surfaces. SPEC-014 keeps mobile on store billing
  and SPEC-112 makes coupons web-only and USD-only, but the rule here is
  stronger: we do not advertise how or where to pay. Do not reintroduce it as a
  "cross-sell".
- **Ruby typography.** Real and native on mobile ([ADR-0038](../adr/0038-native-ruby-text-rendering.md)),
  but too technical to advertise. It belongs in the docs, not in a promo card.

### 3.4 Reading the three roles

- **Web** is the canonical home — sign in from any browser with nothing to
  install, and manage the account, docs and subscription there.
- **Mobile** is the anywhere surface — offline dictionaries, offline review,
  the camera.
- **Extension** is the in-place surface — the words on the page the learner is
  already on, without leaving it.

Notice what is *not* in that list: screen size, PDFs, grammar, ruby, and
purchase. The ideas in §6–§8 are the ones that survive that list.

## 4. What exists today (the real estate available)

| Surface | File | Today | Notes |
| --- | --- | --- | --- |
| Landing platform cards | `apps/web/src/app/(public)/page.tsx` → `useLandingPlatforms()` | 4 cards, store links, `platform.*` keys | Copies are near-identical across the two store cards; nothing explains _why_ to pick one |
| Web About | `apps/web/src/components/about/about-content.tsx` | Build info, Contact card, Links card (docs, tokenizer test) | The Links card is the obvious slot for "elsewhere" rows |
| Mobile About | `apps/mobile/components/about/AboutDialog.tsx` | Build info, Contact, links via `Linking.openURL` / `router.push` | Same-shaped card is available |
| Extension About | `apps/chrome-extension/src/components/AboutModal.tsx` | Website + privacy policy buttons | `openExternal(LANGUAGE_PLAYER_URL)` already exists |
| Extension account modal | `apps/chrome-extension/src/components/AccountModal.tsx` | Links "My activities" to the web `watch-history` via `languagePlayerPath()` | Precedent: the extension already hands off to the web when it cannot do something |
| Extension popup | `apps/chrome-extension/src/popup.html` + `popup.js` | Language pair, page-interactivity toggle, sign-in state, and an **existing contextual web hand-off**: `#open-in-web-btn` offers "Watch in Language Player" (`/watch/{id}`) or "Read in Language Player" (`/web-reader?url=…`), with a language-mismatch warning | Opened deliberately by the user — the safest place for a static row, and the pattern already exists |
| Web Reader (both apps) | `apps/web/src/app/[l1]/[l2]/web-reader/page.tsx` · `apps/mobile/app/(tabs)/(reading)/web-reader.tsx` | Paste a URL → tokenized article | The limited form of what the extension does in place (§3.1); promotion surfaces at A7 / B5 |
| Review page (both apps) | `apps/web/src/app/[l1]/[l2]/review/page.tsx` · `apps/mobile/app/(tabs)/(vocab)/review.tsx` | Card flow, with `DictionaryEntryTabs` shown after the answer | The footers from A8 / B4 go at the very bottom, below those tabs |
| Extension dictionary card | `apps/chrome-extension/src/components/DictionaryCard.tsx` | Shared by the side panel and the page-dictionary popup; Save/bookmark button gated on auth | C2's banner sits directly under the Save button here — one implementation, two surfaces (§14 Q2 asks whether the popup should get it) |
| Web `/[l1]/[l2]/…` app shell | `apps/web/src/proxy.ts` | Guests get an explicit 3-navigation budget (`GUEST_NAV_LIMIT`, `GUEST_NAV_FREE_SEGMENTS`) | Promo pages must not consume it; content pages are free |
| Docs (web + mobile) | `packages/docs/content/`, inlined for mobile by `packages/shared/src/docs.ts` | Feature docs, no "where do I study?" page | A platform page here is readable in all three surfaces |

Two gaps in the current setup are worth naming up front:

1. **The store URLs exist in exactly one place** — `useLandingPlatforms()` in
   `page.tsx` hardcodes the App Store id, the Play package and the Chrome Web
   Store item id. The extension hardcodes only `https://languageplayer.io`
   (`apps/chrome-extension/src/web-links.ts`). A cross-surface campaign will
   multiply those URLs; they need one source before they are multiplied.
2. **Signup cannot tell us where a user came from** — `ACQUISITION_SOURCES` in
   [`packages/shared/src/constants.ts`](../../packages/shared/src/constants.ts)
   offers `app_store`, `google_play`, `youtube`, `google_search`, … but **no**
   Chrome Web Store option, and [SPEC-100](100-admin-signup-analytics.md) records
   that there is no acquisition-source breakdown in analytics. Without a small
   addition, a cross-promotion effort cannot be evaluated at all.

The extension's popup is the exception worth naming: it already hands off to the
web *contextually* ("Watch in Language Player" / "Read in Language Player").
That is the right shape for every idea in this spec — a hand-off attached to a
task the user is already doing, not a standalone advert — and it means C1 is an
addition to an existing row rather than a new mechanism.

## 5. Constraints and guardrails (these bind every idea below)

1. **No third-party host on the web.** ADR-0046 forbids loading hosts mainland
   China blocks. Consequence: no remote QR-image service, no analytics SDK, no
   badge/widget CDN. QR codes are generated locally or committed as static SVG.
2. **Purchase is never promoted — by decision.** SPEC-014 keeps mobile on store
   billing and SPEC-112 makes coupons web-only, USD-only, but the rule here is
   stronger: we do not advertise price, purchase or upgrade as a reason to move
   between surfaces, on any platform. Do not reintroduce it as a cross-sell. (If
   a future change ever *does* want a purchase-adjacent link, it must first check
   the current App Store review guidelines for our storefronts — the rules on
   external purchase links have changed repeatedly and are not safe to assume.)
3. **Store metadata stays generic.** SPEC-074 records the 2026-08-16 rejection
   for keyword spam in the Chrome Web Store listing. Cross-promotion is
   in-product UI; it never goes into the listing Summary/description, and the
   extension's promo surface must not read as an unrelated advertisement
   (single-purpose policy).
4. **Promotion is not navigation.** ADR-0060 makes `NAV_GROUPS` the single source
   of product destinations. A platform promo is not a destination; it does not
   belong in the nav menus. Use About cards and contextual cards — not a nav item.
5. **Everything is translated.** All new strings go through `translations.csv`
   (18 locales). The extension's keys must be **flat and dot-free** and go
   through `CSV_LOOKUP` / `generate-locales.js`; a dotted key silently returns
   `""`.
6. **Logging follows the house rules.** `log()` at `LOG_LEVEL=3` with the
   bracketed prefix (`[LP Web]`, `[LP Mobile]`, `[LP Extension]`), never bare
   `console.*`, never `logwarn()` for an impression. Never log a URL that can
   carry user data.
7. **Dismissible and never modal.** Every promo has a "don't show again" that
   is synced per account and scoped per platform class (§9.5); at most one promo
   per screen; never on login/register/checkout/onboarding; never during the
   first session of a new account. **There is no frequency cap**: the dismissal
   is the only control. A timestamp cap was considered and dropped — it would
   add local state for a card that can already be dismissed for good, and the
   "one promo per screen" rule does the rest.
8. **The sale banner owns the landing banner slot.** ADR-0054/SPEC-112: a
   featured coupon drives the landing banner. Platform promotion lives in the
   platform section, never in that slot.
9. **Only promise what exists.** Web → app Universal Links are _draft_
   (SPEC-069): today a `languageplayer.io/...` link opened on a phone goes to
   the browser, not the app. A mobile link to the extension opens the browser
   (the Chrome Web Store needs desktop Chrome). Copy must not imply otherwise.
10. **Accessibility.** Web: real anchors with `rel="noopener noreferrer"` and
    localized accessible names. Mobile: `Pressable` with
    `accessibilityRole="link"` and a label; external links open with
    `Linking.openURL`, not an in-app WebView (a store page is not content).

## 6. Proposal A — web users discover mobile and the extension

The web user is at a desk, mid-task, and has the most to lose from an
interruption. So: hand off at a moment where the *other* surface is genuinely
better, plus one permanent, quiet location.

**A1 — Reframe the landing platform cards so they argue, not enumerate.**
The four cards currently describe the same product four times. Give each a
one-line reason to exist: Web "the full app in any browser, nothing to install";
iOS/Android "offline dictionaries and review, in your pocket"; Chrome
"subtitles on your streaming sites and any page". Keep the existing `platform.*`
keys and edit their copy (no new keys). Effort: S. Measurement: none needed.

> A large screen is a fair argument **against a phone**, never a web-only claim:
> on a small screen the honest line is "more room on an iPad, or in a browser on
> a computer" (§3.2). An iPad with a keyboard is the mobile app, not the web app.

**A2 — "Language Player elsewhere" rows in the About Links card.**
Add rows under docs/tokenizer in
[`about-content.tsx`](../../apps/web/src/components/about/about-content.tsx):
iOS, Android, Browser extension, plus a **Where to study** row that opens
`/get-apps` (§9.1). Each platform row deep-links its own section
(`/get-apps#ios`, `#android`, `#extension`). This is the permanent,
always-available path and it mirrors the extension's own About. Effort: S. No
dismissal needed.

**A3 — A QR hand-off after the learner has invested.**
Trigger: the first time a signed-in desktop user has N saved words (suggest 5)
and opens the dictionary or a watch page. Card copy: "Take these on your
phone." QR encodes `https://languageplayer.io/get-apps` (§9.1), which resolves
the store from the user agent — one QR works for both iOS and Android. Actions:
"Don't show again" (persisted per device, never per session). Never on the
first session; never stacked with a Pro upsell. Effort: M (card + local QR).
Why it should work: a QR is the only interaction the phone cannot do for the
desktop user, and saved words are the moment the account starts to have
switching cost.

**A4 — Bookshelf hand-off: "Continue reading your book in the mobile app,
right where you left off."**
Shown on the EPUB bookshelf (not inside the immersive reader, which is a
full-screen surface), with the phrase "mobile app" linked. The copy promises the
behavior EPUB progress sync already provides ([SPEC-065](065-epub-progress-sync.md)),
and reading is the session a pocket device wins.

The link is the **relative path `/get-apps`**: it is an in-app navigation, so it
uses `next/link` semantics and keeps the user on the current host. The owner
dropped the `?src=` campaign tag and the `#mobile` anchor for this one link
(2026-12-08) — every other internal `/get-apps` link uses the relative
`getAppsSrcPath()` form and keeps its tag (§9.4). Dismissal is
`webReadOnPhone` (`browser` scope). Effort: S.

**A5 — Watch page (YouTube): "Watch this on youtube.com with the extension."**
The web watch page plays the video in an iframe, so the learner loses
YouTube's own page — comments, descriptions, recommendations, the video's
channel. The extension puts the same interactive subtitles on youtube.com, so
they can use both. Copy direction: "Get these subtitles on youtube.com itself —
comments and all." Link: the extension's listing. Effort: S–M. Dismissible.

> The pitch is *YouTube's own features*, not tokenization — the web app already
> tokenizes this video (§3.1). Only YouTube: the catalog is YouTube, so the
> "same video" promise is true here and nowhere else.

**A6 — Explore (discover): the streaming-extension banner.**
Streaming sites belong on the discovery surface, not the watch page: the learner
is choosing what to watch, and Netflix/Prime Video/Disney+/Max are where they
already watch. Shipped 2026-12-08 to the owner's mockup, as a row above the
grid:

- a 2×2 cluster of **app-icon style brand tiles** on the left, vertically
  centred against the sentence: Netflix (red N on black), Prime Video (white
  wordmark on its blue), Disney+ (white wordmark on navy), and a muted "+" tile
  for "and more";
- the sentence "You can also install our <ext>Chrome browser extension</ext> to
  watch videos from Netflix, Prime Video, Disney+ and more." with the linked
  phrase being the **only** call to action — a separate "Get the extension"
  button was added to the mockup and then removed by the owner;
- the dismiss × in the top-right corner, using the same `webStreamingExtension`
  id as before, so anyone who dismissed the earlier card does not see this one.

Brand artwork lives in `apps/web/public/img/platforms/` as committed SVGs — the
Netflix "N" from Simple Icons, the Prime Video 2024 wordmark and the Disney+ logo
from Wikimedia Commons (both PD-textlogo), with white variants generated for the
coloured tiles. Nothing is fetched from a third-party host at runtime
(ADR-0046). The tile colours are **literal brand colours, not theme tokens**:
AGENTS' design-token rule governs UI chrome, and a brand mark is content — the
component says so at the constant.

> **The service marks are typographic placeholders.** The repository ships no
> service logos, and ADR-0046 forbids loading a third-party host at runtime, so
> each tile is a monogram drawn with design tokens (`N`, `prime`, `D+`, `+`).
> Official marks dropped into `apps/web/public/img/platforms/` replace them
> inside `SERVICE_TILES` without touching the layout. Confirm the usage terms
> before committing brand artwork.

Keep it out of the coupon banner slot (ADR-0054) and out of the grid itself.
Effort: M. Dismissible.

**A7 — Web Reader: the popup-dictionary banner.**
The Web Reader asks for a URL and returns a tokenized article. Shipped (owner
request, 2026-12-08) as the **same banner design as Explore without the brand
tiles**: the sentence "Download our <ext>Chrome browser extension</ext> and use
our popup dictionary directly on any browser tab." with the linked phrase as the
only call to action, and a dismiss ×. Both surface banners are the one
`ExtensionBanner` component; Explore passes the tile cluster, the Reader passes
nothing.

Placed in the reader's **empty state**, above the reading suggestions — not
under the article. The reader is paginated, so an article footer would only
appear on the last page, and the empty state is exactly the moment a URL is
about to be pasted, which is what the extension removes. Dismissal is
`webReaderExtension` (`browser` scope). Effort: S.

**A8 — Review page footer: "You can continue reviewing these cards from the
mobile app."**
At the very bottom of the review page — *below the dictionary tabs when they are
shown* — one muted line, where "mobile app" links to `/get-apps#mobile`. No
button, no card, no dismissal. The review page is the longest deliberate session
in the app, which makes it the natural moment to mention the pocket device.
Effort: S.

**A9 — Safari Smart App Banner (iOS only), if verified.**
One meta tag — `apple-itunes-app: app-id=6520385296`, emitted through the
route's `metadata.other` — gives Safari on iPhone/iPad a native install banner
with zero JS and no third-party host. Options to weigh: scope it to content
routes rather than the whole app, and confirm it renders sensibly next to any
in-page promo. Must be verified on a real device before adoption; it is an
OS-controlled banner, so it cannot be dismissed-with-memory from our side.
Effort: S if adopted.

## 7. Proposal B — mobile users discover the extension and the web

The mobile user is on a device that cannot install a browser extension, and —
once parity lands (§3.2) — the phone will not be missing any study feature. So
the honest hand-offs are: (a) a way to _carry the link to a computer_, (b)
explaining the multi-surface account, and (c) giving a phone-sized screen a
larger alternative without pretending the web app is the only big-screen client.

> **Dropped from an earlier draft:** "Open on the web" rows for PDF and the
> grammar browser (they pointed at gaps that parity would close — the grammar gap
> **closed 2026-12-10**, SPEC-119 § Mobile port; PDF's is still open), and the
> offline-review completion card (owner: no). See §14 for the decision log.

**B1 — "Other platforms" card in the mobile About dialog.**
Rows: Web app, Browser extension, and a **Where to study** row that opens
`/get-apps`; the rows deep-link `/get-apps#web` and `/get-apps#extension`. The
dialog already closes itself before opening a URL and already links to
support/docs, so this is a data addition. Effort: S.

Optional, phones only (never on an iPad): one muted line under the card —
"More room on an iPad, or in a browser on a computer." This is the §3.2
screen-size argument used honestly: it points at a *bigger device*, not at a
platform decline.

**B2 — "Send it to my computer."**
From the About card and from the B1 rows, a second action opens the native
share sheet (`Share.share`, no new dependency) with `https://languageplayer.io/get-apps`.
Copy: "Send this to your computer to add the extension." Why this and not a
QR: you cannot scan a QR with the phone that displays it. The share sheet is the
transport (AirDrop, Messages, Slack, Notes). Effort: S.

**B3 — Cross-surface sync reassurance (no CTA).**
In Offline Mode / Offline Dictionaries, one line under the description:
"Saved words and reviews sync to the **web app** and the **Chrome browser
extension**." Both phrases are tappable and open `/get-apps#web` and
`/get-apps#extension`. No button, no dismissal — it explains why the
offline work is worth doing and quietly answers "what is this account for?".
Effort: S.

**B4 — Review page footer: "You can continue reviewing these cards on the web."**
At the very bottom of the review page — *below the dictionary tabs when they are
shown* — one muted line, where "web" links to the website's review page for the
current language pair (`https://languageplayer.io/{l1}/{l2}/review`). Mirrors A8.
Effort: S.

**B5 — Web Reader: "The extension does this in place."**
The mobile Web Reader also takes a URL and returns a tokenized article. One
line: "On a computer, the browser extension does this in place — no pasting, any
site." Link: `/get-apps#extension` (mobile cannot install an extension, so do not
link the store listing directly). Mirrors A7. Effort: S.

> Shipped placement (2026-12-08): the **empty state**, above the reading
> suggestions, not the end of the article. The reader is paginated, so an
> article footer would only appear on the last page; the empty state is exactly
> the moment the learner is about to paste a URL, which is what the extension
> removes.

## 8. Proposal C — extension users discover the web and mobile

The extension user is in a desktop browser with an app store one click away, and
the extension is the surface with the most to *gain* from the others: it can
save words but cannot review them.

**C1 — One row in the extension popup: "Get Language Player on your phone."**
The popup already carries a contextual web hand-off (`#open-in-web-btn`, §4);
add a sibling row — one link that opens `https://languageplayer.io/get-apps` in
a new tab (`chrome.tabs.create`, the pattern `UserMenu.tsx` already uses). The
popup is opened deliberately and is small, so a single static row is not
intrusive and keeps the single-purpose story clean. Flat key, e.g.
`getMobileApp`. Effort: S.

**C2 — A dismissible banner under the Save button: "You can review your saved
words on the web or from our mobile app."**
The earlier draft proposed a side-panel footer for "these words", which had no
referent until something was saved, and then a quiet line under the Save button.
The owner's decision is a **dismissible banner** in that position: inside
[`DictionaryCard.tsx`](../../apps/chrome-extension/src/components/DictionaryCard.tsx),
directly under the Save/bookmark button. The card is rendered by the **in-page
dictionary popup only** — the side panel has not used dictionary cards for a
long time, and the owner confirmed that is where it belongs (§14 Q2 resolved).

- **Dismissible, once and for all.** A visible × (and an accessible label) writes
  the dismissal to the synced per-account map (§9.5) under the `browser` scope,
  so it is gone for that account in every browser it signs in from — and stays
  gone on the web, which shares the `browser` scope — but not on mobile, which
  shows its own promos under the `mobile` scope.
- Show it **after** the word is saved in that card (the button reads as saved),
  so "your saved words" is literally true.
- "web" links to `languagePlayerPath(l1, l2, 'review')` — the helper already
  exists in [`web-links.ts`](../../apps/chrome-extension/src/web-links.ts). That
  URL must survive the web's auth gate and land on the review page for the same
  pair, including when the L1 is `zh-Hans` or `zh-Hant` (see C2a).
- "mobile app" links to `/get-apps#mobile`, not a store listing (the extension
  does not need to know the user's phone platform).
- Effort: S. This is the strongest idea in the set because it completes a loop
  the extension cannot complete, so it reads as a feature, not an advertisement.

**C2a — The review deep link must survive sign-in, with the pair intact.**
`https://languageplayer.io/{l1}/{l2}/review` is behind the web auth gate
(`AUTH_REQUIRED_SEGMENTS` in [`proxy.ts`](../../apps/web/src/proxy.ts) contains
`review`), which redirects to `/login?callbackUrl=<path>`, and the login form
honours an explicit `callbackUrl` ahead of the restored last-used pair
([`login/page.tsx`](<../../apps/web/src/app/(public)/login/page.tsx>)). So the
mechanism already exists — what needs proving is the pair:

- [ ] Signed-out extension user → review link → login → lands on
      `/{l1}/{l2}/review`, not on explore or the last-used pair.
- [ ] L1 = `zh-Hans` and L1 = `zh-Hant`: the hyphenated segment survives the
      redirect and is not normalized to `zh` (these are the only supported L1
      codes containing a hyphen; `SUPPORTED_L1S` owns the list).
- [ ] A pair with no due cards shows the review page's own empty state — it does
      not bounce the user to another language.
- [ ] The extension builds the path with `encodeURIComponent` (it already does in
      `languagePlayerPath`), so nothing re-encodes the hyphen.

**C3 — "Other platforms" rows in the extension About modal.**
The About modal already has Website and Privacy buttons; add iOS, Android, Web,
and a **Where to study** link, deep-linking `/get-apps#web`, `#ios`, `#android`.
Same card shape as A2/B1, same source of URLs (§9.2). Effort: S.

**C4 — A help entry that explains the account, not the extension.**
The extension Help modal (`HelpModal.tsx`) has four fixed topics; add a fifth,
"Language Player elsewhere", whose body states that saved words, review and
subscription work on web, iOS and Android, and links to `/get-apps` via
`languagePlayerPath` (`/get-apps` is a top-level route, so build it from
`LANGUAGE_PLAYER_URL`, not from the language-pair helper). Effort: S (plus
translations).

**C5 — Signed-out popup: a path to create an account.**
The popup's signed-out state is the highest-intent moment in the extension, and
today it offers email/password **login only** (`#auth-logged-out`) — no register
link. One link to the web register page, no modal, and say what an account
unlocks (saved words + review + sync). Effort: S.

## 9. Shared plumbing (needed by more than one idea)

### 9.1 The destination: `https://languageplayer.io/get-apps`

One public page — `apps/web/src/app/(public)/get-apps/page.tsx` — top-level like
`/login`, `/register`, `/docs`, so it is **not** under `/[l1]/[l2]` and is not
charged against the guest navigation budget. It does **both** jobs: it explains
the three surfaces and it is where every install/open action lands.

**Sections and ids** (the page authors the ids, so they are stable by
construction — see "why this is not a docs page"):

| Section | id | Contents |
| --- | --- | --- |
| Web app | `#web` | What it is for, "works in any browser, nothing to install", **Open the web app** |
| Mobile apps | `#mobile` | Heading + one group note ("Offline dictionaries and review, in your pocket."), then two sub-cards |
| ↳ iOS | `#ios` | Real Apple mark, **Download on the App Store** badge, store QR |
| ↳ Android | `#android` | Real Android mark, **Get it on Google Play** badge, store QR |
| Browser extension | `#extension` | Real Chrome mark, **Available in the Chrome Web Store** badge |

**Real store marks, not text links.** The CTAs are the official badges:
`app-store-badge.svg` (Apple's US-UK white variant) and `google-play-badge.svg`
(English) from Wikimedia Commons; the Apple, Android and Chrome marks are Simple
Icons SVGs recoloured white for the dark card header. Google publishes no stable
SVG for the Chrome Web Store badge that this repo can vendor, so that one is
**composed in JSX** in the same badge style (black pill, Chrome mark, two-line
white label).

> The badges are **fixed English artwork** — Apple and Google ship localized
> badge files, but this page only vendors the English ones. The page's own
> headings/labels are translated; the badge text and its alt text stay English
> because the alt has to describe the visible artwork. Add localized badge files
> only if the page's non-English traffic justifies it.

**Behaviour**

- A primary action resolved from the user agent (iOS → App Store, Android → Play,
  desktop → "open the web app"), with every other link still visible — never hide
  an option because of a UA guess.
- The **mobile cards carry a QR** (§9.3) on desktop widths — one to the App
  Store, one to Google Play — hidden below `md` because a phone cannot scan a
  code shown on itself.
- Every promo link in §6–§8 points here, page top or section:
  `#web`, `#mobile` (which `#ios` / `#android` sit under), `#extension`.
- The landing platform section (A1) keeps its own cards; `/get-apps` is the
  printable, linkable, explainable version that the *product* links to.

**Copy source: `translations.csv`, for now.** The owner chose CSV over the docs
pipeline: it is the shortest path, and it keeps the page out of the translated-
heading problem that made anchors unstable. The cost is acknowledged — this is a
lot of prose to add as individual keys (§15 lists them) and it will bloat
`translations.csv`. A docs-like pipeline for long-form marketing/help copy is
**deferred**; when it exists, this page can migrate without changing its URLs or
ids.

**Why not a docs page.** The docs pipeline translates the page before rendering,
and both renderers derive heading ids from the translated heading text (`rehype-
slug` on web, a hand-written `slugify()` on mobile that mirrors it). So `## Web
app` is `#web-app` in English and something else in French — an anchor that has
to work from an About dialog in 18 locales cannot come from a translated
heading. `/get-apps` is a normal route where ids are authored, so the problem
never arises. (The owner deferred making the docs system locale-anchor-stable;
it is not needed for anything in this spec.)

### 9.2 One source of truth for the store URLs

`packages/shared/src/platforms.ts` — data and pure functions only, so ADR-0003
still holds:

```ts
export const PLATFORM_LINKS = {
  web: 'https://languageplayer.io',
  ios: 'https://apps.apple.com/us/app/language-player-3/id6520385296',
  android: 'https://play.google.com/store/apps/details?id=ca.zerotohero.go',
  chrome:
    'https://chromewebstore.google.com/detail/language-player/cbkhenammkocfidciagbbibkleoenbej',
} as const;
```

plus a `platformForUserAgent(ua)` helper and the promo `src` values (§9.4).
Web, the extension (it already bundles `@langplayer/shared` via esbuild aliases in
`build.mjs`) and mobile can all import it, so a store URL is edited once.
Landing `page.tsx` then stops hardcoding them. Note: the extension imports the
shared _barrel_ today — exporting from the barrel is consistent, but confirm the
bundle size does not jump (the barrel also carries the docs blob).

### 9.3 QR codes: committed static SVG, generated once

The QR is a **committed SVG asset**, not a runtime generator and not a hosted
image service (ADR-0046 would rule out the latter, and it would leak the URL and
the visitor's IP). Two files:

- `apps/web/public/img/platforms/qr-ios.svg` → the App Store listing
- `apps/web/public/img/platforms/qr-android.svg` → the Play listing

They were generated once with `segno` (pure-Python, MIT) into a throwaway
`--target` directory — no repo dependency, no build step — and committed. They
render inside a white chip (a QR needs its light quiet zone in the dark theme),
20×20 at `md` and up, and are hidden below `md`: a phone cannot scan a code that
is displayed on its own screen.

Regenerate only if a store URL changes:
```bash
python3.10 -m pip install --target /tmp/qrtools segno
PYTHONPATH=/tmp/qrtools python3.10 -c "import segno; segno.make('<url>', error='m').save('apps/web/public/img/platforms/qr-ios.svg', kind='svg', scale=8, border=2, dark='#111111', light='#ffffff', xmldecl=False)"
```

### 9.4 Attribution that fits what exists today

There is no analytics backend, and SPEC-100 records that signups cannot be
broken down by acquisition source. So attribution has to be cheap and honest:

1. **A `src` parameter** on every promo link (`?src=web-about`,
   `?src=web-take-on-phone`, `?src=web-bookshelf`, `?src=mobile-about`,
   `?src=ext-popup`, `?src=ext-review-banner`). `/get-apps` **validates** it
   against `PROMO_SRC_VALUES` (a typo must not forward junk) and forwards it to
   the two stores that read a campaign: App Store `ct=` with `mt=8`, Play
   `referrer=`. The Chrome Web Store ignores query parameters, so an extension
   install is attributed through the survey's `chrome_web_store` value instead.
   No cookie or backend is involved — the tag is used at the store redirect and
   logged at `LOG_LEVEL=3` for debugging.
   **In-app links use the relative form** (`getAppsSrcPath()` →
   `/get-apps?src=…#anchor`) so they navigate with `next/link`; the absolute
   `getAppsSrcUrl()` is only for links that leave the app (mobile, the extension,
   anything shared).

   The absolute form must join `SITE_ORIGIN` and that path — **never
   `GET_APPS_URL`**, which already ends in `/get-apps`. It did, for one day
   (2026-12-08 → 09): every out-of-app link, including the extension's C2 review
   banner, resolved to `/get-apps/get-apps?src=…#anchor`. `platforms.test.ts`
   now parses every `src` × anchor combination and asserts the pathname is
   `/get-apps`, so the doubling cannot return silently.
2. **Two new acquisition survey values**, shipped 2026-12-08:
   `chrome_web_store` and `web_app`. `ACQUISITION_SOURCES` already carries `app_store` and
   `google_play`, so the survey could already see mobile installs and simply
   cannot see extension installs. Adding a value costs: shared constant + row in
   the 18-locale CSV + confirm the Flask `/acquisition_survey` end-point stores
   the new string (it writes `user_acquisition.source`) + the analytics page is
   untouched (SPEC-100 has no source breakdown — a follow-up, not this spec).
3. **Vitest-style guard**: a test that every `src` value used in code appears in
   one list, so a typo cannot silently produce unattributable traffic.

Anything more (an events table, a dashboard) is a separate spec.

### 9.5 Dismissal state: per account, platform-scoped

"Don't show again" has to be real — the owner's rule is that a dismissed promo
never comes back — and it has to behave sensibly across devices: dismissing on
web hides it in every browser (web **and** extension, which is the same "I am at
a computer" context), but must not silence a mobile promo that is advertising
something different.

**Store it in the settings blob that already syncs.** `SettingsV2`
([`packages/shared/src/types.ts`](../../packages/shared/src/types.ts)) is a JSON
blob in `user_data.settings_v2`, read and written through `GET/PUT
/user-settings` ([`user-data-columns.ts`](../../packages/api-client/src/user-data-columns.ts)),
with last-write-wins on `ts`. Add one optional field:

```ts
/** Promo id → ISO dismissal time. Optional: absent means nothing was dismissed.
 *  Keys are `<scope>:<promoId>` with scope 'browser' | 'mobile'. */
promoDismissals?: Record<string, string>;
```

- **Scope, not surface.** Web writes `browser:<promoId>`; the extension writes
  and reads the same `browser:` keys, so one dismissal covers all browsers. Mobile
  writes `mobile:<promoId>`. A promo that exists on both declares both ids.
- **Read path.** Web and mobile already load `SettingsV2`; the extension adds a
  cached read in `chrome.storage.local`, refreshed from `/user-settings` on
  load, so the banner does not flash before it hides.
- **Write path.** The dismissal is a normal settings write. No new endpoint, no
  migration: the field is optional, so `v: 2` stays and old blobs simply have no
  dismissals.
- **Last-write-wins is acceptable here.** A stale tab can write a blob without
  the new dismissal and resurrect a banner until the next dismiss. That is a mild
  annoyance, not a data problem — do not build stronger guarantees for it, and
  never base an entitlement or a purchase decision on this field.
- **No frequency caps.** A dismissed promo never returns; nothing else limits
  repetition. If a card ever needs "not again this week", that is a separate,
  local timestamp — do not overload this map with it.

If the settings blob later proves unsuitable (it is whole-blob LWW), a dedicated
promo-dismissal endpoint is a follow-up, not part of P2.

## 10. Phasing

Each phase is independently shippable, and each is a candidate task item for a
later implementation run (none is started here).

| Phase | Contents | Why first |
| --- | --- | --- |
| **P0 — plumbing** | `platforms.ts` + `promoDismissals` on `SettingsV2` + `src` list + the `/get-apps` page with its authored section ids + QR SVG | Everything else links here; doing it first means the store URLs and the anchors exist once, before five surfaces start hardcoding them |
| **P1 — quiet, permanent** | A1 landing copy, A2 web About rows, B1 mobile About card, B3 sync line, C1 popup row, C3 About rows, C4 help entry, A8 + B4 review footers | In-context or one-row placements, no frequency caps needed, low risk, immediately testable |
| **P2 — contextual** | A3 take-on-phone card, A4 bookshelf hand-off, A5 watch-page YouTube card, A6 Explore streaming card, A7 + B5 Web Reader footers, B2 share-to-computer, C2 save-card banner (with synced dismissal) | Needs the dismissal map; these are the ones that will actually move numbers |
| **P3 — measurement** | §9.4: `src` wiring end-to-end, survey values, store `ct`/`referrer` pass-through | Only meaningful once P1 + P2 exist and produce clicks |
| **P4 — optional / experiment** | A9 Safari banner, post-signup install step, extension-install detection (deferred by the owner) | Needs evidence from P2/P3 before spending effort |

Note: `promoDismissals` moving into P0 is deliberate — C2 ships in P2, and a
dismissible banner with no synced store would have to be rebuilt on a local hack.

## 11. Acceptance criteria (to be sharpened into testable items per phase)

P0:

- [x] `/get-apps` exists in all 18 locales and its sections carry `id="web"`,
      `id="mobile"`, `id="ios"`, `id="android"`, `id="extension"`; each id is
      reachable by URL and survives a locale switch (the ids are authored, so
      there is no slug to recompute).
- [ ] The two mobile cards on `/get-apps` show a scannable QR on desktop widths
      and no QR below `md` (a phone cannot scan its own screen).
- [x] Every store URL in the web app and the extension comes from
      `PLATFORM_LINKS`; no second copy of the App Store id, Play package or
      Chrome Web Store item id.
- [x] `promoDismissals` round-trips through `GET/PUT /user-settings`; an older
      settings blob without the field loads unchanged (no migration, `v` stays 2).

P1:

- [x] About dialogs each show their other-platform rows (web: iOS, Android,
      extension; mobile: web, extension; extension: web, iOS, Android) plus a
      Where-to-study row, and each row opens the right `/get-apps` section on the
      right platform (external browser on mobile, new tab in the extension).
- [x] The review footer appears at the very bottom of the review page **below the
      dictionary tabs when they are shown**, on web and on mobile, with the
      opposite platform linked.
- [x] Extension: `node apps/chrome-extension/build.mjs` passes, every new message
      key is flat (no dots), and the popup/About/help strings render in each
      locale.
- [ ] `npm run check:docs` passes; `npx turbo typecheck` passes;
      `npm run build:check -w apps/web` passes (web code changed).

P2:

- [ ] C2's banner appears under the Save button after a save, and its × removes
      it **everywhere it should**: gone on web and in the extension (same
      `browser:` keys), still present on mobile (`mobile:` keys are separate).
- [ ] The C2 review link survives a signed-out round trip and lands on
      `/{l1}/{l2}/review`; verified for a Latin pair and for `zh-Hans` **and**
      `zh-Hant` as L1 (see C2a).
- [ ] Every other contextual promo is dismissible, and dismissal survives a
      reload / app restart (the synced map, platform-scoped).
- [ ] At most one promo appears per screen; none appears during
      login/register/checkout/onboarding, or in a new account's first session.
- [ ] No promo is a modal; no promo blocks the primary action; the Explore card
      does not occupy the coupon banner slot (ADR-0054).
- [ ] Streaming brand names appear in product copy only — never in store
      metadata or screenshots (SPEC-074).

P3:

- [x] Each `src` value appears in exactly one list and reaches `/get-apps`.
- [x] `chrome_web_store` is selectable in the registration survey on web and
      mobile, and is stored in `user_acquisition.source`.
- [x] `[LP Web]` / `[LP Mobile]` / `[LP Extension]` log one line per impression
      and per click at `LOG_LEVEL=3`, containing surface and target only.

## 12. What "working" would look like

There is no analytics pipeline to lean on, so keep the bar modest and checkable:

1. Click-through per surface from the `src` values (needs P3).
2. Share of new signups choosing `chrome_web_store` in the survey, measured from
   the release that adds the value (P3) onward against the weeks before it
   existed — the only end-to-end number available today.
3. Store console numbers (App Store Connect / Play Console / Chrome Web Store)
   compared against the same weeks — directional only, not attribution.
4. Dismiss rate. If a card is dismissed more than it is clicked, delete it. The
   point of the guardrails in §5 is that a bad card is removable without a
   migration.

## 13. Alternatives considered

| Alternative | Why not |
| --- | --- |
| A site-wide "get the app" banner/sticky footer | Competes with the coupon banner (ADR-0054), consumes guest navigations, and trains users to ignore banners |
| A nav item "Get the apps" | ADR-0060: nav is product destinations. A promo in the nav is a permanent nag and would need a route on both platforms |
| A modal on first visit / after signup | Highest measured annoyance, hurts the conversion it interrupts, and in the extension it reads as unrelated promotion under the single-purpose policy |
| A separate `/download` microsite | Duplicates the landing platform section; `/get-apps` is the same artifact and can be linked from anywhere |
| Direct store links everywhere (no `/get-apps`) | The store ids then live in N places, and mobile→extension cannot work anyway (no install from the phone), so a landing page that explains the hand-off is required regardless |
| Promoting Netflix/Prime/Disney+ on the **watch page** | Owner decision: the watch page is where the learner is already committed to YouTube; streaming sites belong on Explore, where they are choosing what to watch (A6) |
| Promoting the extension on the watch page as "more tokenization" | False: the web app already tokenizes that video. The watch-page card sells YouTube's own page and features (A5) |
| A side-panel footer for "these words" (no saved words yet) | Nothing to refer to before a save. Moved under the Save button in the word card (C2) |
| Advertising ruby typography | Too technical a difference to mean anything to a learner; it belongs in the docs (§3.3) |
| Advertising purchase channels / coupons across surfaces | Deliberate product decision (§3.3) |
| Hosting "Where to study" in the **docs system** | Rejected by the owner: the docs pipeline translates headings before rendering, so anchors would be locale-dependent. `/get-apps` authors its own ids (§9.1). A docs-like pipeline for long copy is deferred |
| Local-only dismissal of C2 | Rejected: the owner wants per-account sync, platform-scoped (§9.5) |
| QR code on mobile | A phone cannot scan its own screen; use the share sheet (B2) |
| Survey option only, with no in-product links | Measurement without a channel is useless — but the reverse (channel without measurement) is what we have today, so §9.4 keeps them together |

## 14. Open questions (decisions for the owner)

Decided in the 2026-12-08 review (recorded, no longer open): A1–A9, B1–B5 and
C1–C5 approved; the offline-review completion card rejected; review hand-offs are
review-page footers (A8/B4); C2 is a dismissible banner under the Save button;
"Where to study" lives on `/get-apps` (CSV copy, ids authored, no docs page);
dismissals sync per account and are platform-scoped; the C2 "web" link is the
review page and must survive sign-in with the pair intact; extension-install
detection is deferred; the extension will never get a review surface; mobile docs
get no anchor param.

1. ~~Do we add survey values `chrome_web_store` and `web_app`?~~ **Resolved:
   yes** — added to `ACQUISITION_SOURCES` with their 18-locale labels.
2. ~~Does C2's banner also appear in the page-dictionary popup?~~ **Resolved:
   in-page popup only.** The owner corrected the premise — the side panel has not
   rendered dictionary cards for a long time, so `DictionaryCard` is the popup's
   component and the banner lands exactly there.
3. **Should the review footer / C2 banner appear for a learner with zero saved
   words?** C2 is gated on a save, so it is moot there; A8/B4 sit at the bottom
   of a review session, which already implies saved words. Recommended: no extra
   gating.
4. **What replaces `translations.csv` for long copy?** Accepted today, and
   deferred by the owner. When it is revisited, `/get-apps` should migrate
   without changing its URL or ids (§9.1). Not a blocker for this spec.

## 15. Proposed i18n keys (all 18 locales; extension keys flat)

| Key | English copy (direction) | Used by |
| --- | --- | --- |
| `promo.elsewhere` | "Language Player elsewhere" | A2, B1, C3 card heading |
| `promo.where_to_study` | "Where to study" | A2, B1, C3 rows (opens `/get-apps`) |
| `platform.web_title` / `platform.web_desc` | already exists — edit the description to "The full app in any browser, nothing to install" | A1, B1, C3 |
| `platform.ios_title` / `platform.ios_desc` | already exists — edit the description copy only | A1, A2, B1, C3 |
| `platform.android_title` / `platform.android_desc` | already exists — edit the description copy only | A1, A2, B1, C3 |
| `platform.chrome_title` / `platform.chrome_desc` | already exists — edit the description copy only | A1, A2, C3 |
| `promo.take_on_phone` | "Take these on your phone" | A3 |
| `promo.scan_to_install` | "Scan to install. Your saved words and progress sync automatically." | A3 QR card |
| `get_apps.qr_hint` | "Scan with your phone to download" | `/get-apps` QR alt text |
| `promo.dont_show_again` | "Don't show again" | A3, A4, A5, A6, C2 |
| `promo.read_continue_mobile` | "Continue reading your book in the <app>mobile app</app>, right where you left off." | A4 |
| `promo.youtube_own_page` | "Get these subtitles on youtube.com itself — comments and all" | A5 |
| `promo.streaming_shows` | "Learn from the shows you already watch — the extension adds clickable subtitles on Netflix, Prime Video, Disney+, Hulu and Max" | A6 (in-product only; never store metadata) |
| `promo.webreader_extension_cta` | "Download our <ext>Chrome browser extension</ext> and use our popup dictionary directly on any browser tab." | A7 |
| `promo.webreader_extension_computer` | "On a computer, the browser extension does this in place — no pasting, any site." | B5 |
| `promo.review_continue_web` | "You can continue reviewing these cards on the web." | B4 (`web` is the link) |
| `promo.review_continue_mobile` | "You can continue reviewing these cards from the mobile app." | A8 (`mobile app` is the link) |
| `promo.save_review_anywhere` | "You can review your saved words on the web or from our mobile app." | C2 banner (`web` and `mobile app` are links) |
| `promo.dismiss_label` | aria-label for the banner's ×, e.g. "Don't show this again" | C2 |
| `promo.send_to_computer` | "Send this to your computer to add the extension" | B2 |
| `promo.syncs_everywhere` | "Saved words and reviews sync to the web app and the Chrome browser extension." | B3 (`web app` and `Chrome browser extension` are links) |
| `promo.more_room` | "More room on an iPad, or in a browser on a computer." | B1 optional phone line |
| `promo.get_mobile_app` | "Get Language Player on your phone" | C1 (flat ext key `getMobileApp`) |
| `promo.help_elsewhere_title` / `_body` | "Language Player elsewhere" / one paragraph | C4 (flat ext keys) |

Reuse `platform.*` and `action.download` wherever the copy already says the
right thing — the existing keys were verified in `translations.csv`, and adding
near-duplicates is how the locale files drift.

**Sentence-with-links copy.** Five strings (A8, B3, B4, C2, B5) embed tappable
phrases inside a sentence. Each needs its link text as its own key so a
translator can move it within the sentence without breaking the markup — do not
split with string concatenation in code. Extension versions need flat key names
through `CSV_LOOKUP`, and the `placeholders` block if the sentence is
parameterised.

**`/get-apps` is the exception that will bloat the CSV.** The page's explaining
copy (roughly 40–60 keys, including the per-platform paragraphs and the action
labels) goes into `translations.csv` because the owner chose that over the docs
pipeline for now. Keep it to short paragraphs, reuse `platform.*` and
`action.download`, and do not duplicate the landing page's card copy — the two
should diverge only where the reason to pick a surface differs.

## 16. Logging to add (all at `LOG_LEVEL=3`, all `log()`)

```ts
log('[LP Web] promo: shown', { surface: 'about', target: 'mobile' });
log('[LP Web] promo: click', { surface: 'qr-card', target: 'get-apps', src: 'web-qr' });
log('[LP Web] promo: click', { surface: 'review-footer', target: 'get-apps#mobile' });
log('[LP Mobile] promo: click', { surface: 'about', target: 'chrome' });
log('[LP Mobile] promo: click', { surface: 'review-footer', target: 'web-review' });
log('[LP Extension] promo: shown', { surface: 'save-banner', target: 'review' });
```

No `logwarn()` / `logerr()` here — an impression or a click is not an error, and
constraint 6 plus `AGENTS.md` § "Logging defaults to INFO" make that explicit.
These lines exist to answer "did the card render, and which one fired?" during a
live pass; they are not an analytics pipeline (§12).

## 17. Documentation this would require

- **`/get-apps` copy** in `translations.csv` (18 locales) via
  `scripts/add-translation-key.mjs` + `scripts/sync-translations.mjs`, one payload
  at a time. This is the accepted cost of not using the docs pipeline; note the
  bloat in the change description so the deferred "docs-like pipeline for long
  copy" (§14 Q4) is not forgotten.
- **A settings-schema note.** `promoDismissals` is an additive optional field on
  `SettingsV2` (`v: 2` stays). ARCH-011 (settings architecture) should say it
  exists and that it is platform-scoped, so the next reader does not treat the
  blob as purely user-preference state. No migration doc is needed.
- **Rotating a promo id is a product decision.** Because dismissals are keyed by
  `<scope>:<promoId>` and synced, changing a promo's id revives it for every user
  who dismissed it. Say so in the code next to the id constants.
- **The parity record this spec depends on (now complete, implementation open).**
  The owner's intent is mobile↔web parity for the PDF reader, the grammar browser
  and the drag-select dictionary (§3.2). All three are written down: SPEC-119
  § Mobile port for grammar, SPEC-049 §8 for native selection (SPEC-084, device
  verification complete), and — since 2026-12-10 — SPEC-049 §9.9 for the PDF
  reader, whose approach is [ADR-0061](../adr/0061-mobile-pdf-native-rendering-module.md).
  What remains is implementation, not a missing record; the PDF row stays in §3.2
  until the reader ships.
- **An ADR only if** the platform link table (§9.2) grows into a policy question
  (*is it product data that belongs in `packages/shared`?* — ADR-0060 is the
  precedent for yes) or if dismissals move off the settings blob to their own
  endpoint. A plain data module and an optional settings field need only the spec.
- `docs/README.md` spec table row, and a `ROADMAP.md` line once a phase ships.

## 18. Implementation plan and status

Task items, in order. Each is one commit; the governing checks for the code it
touches are run before the commit (see `AGENTS.md` § Commands — `build:check` for
web, `typecheck` per package, `build.mjs` for the extension).

| # | Item | Scope | Status |
| --- | --- | --- | --- |
| 1 | Spec accepted | This document: status, §18, `docs/README.md` row | ✅ 2026-12-08 |
| 2 | Shared plumbing | `packages/shared/src/platforms.ts` (`PLATFORM_LINKS`, `PROMO_IDS`, dismissal key helpers, `src` values), `SettingsV2.promoDismissals` + normalizer, unit tests | ✅ 2026-12-08 |
| 3 | Web: destination + quiet rows | `/get-apps` page with authored ids, landing `PLATFORM_LINKS`, About rows (A2), review footer (A8, gated to the live review flow) | ✅ 2026-12-08 |
| 4 | Mobile: quiet rows | About card + sync line (B1, B3), review footer (B4), share-to-computer (B2), Web Reader notice (B5) | ✅ 2026-12-08 |
| 5 | Extension: quiet rows | Popup row (C1), About rows (C3), Help entry (C4); flat keys through `generate-locales.js` | ✅ 2026-12-08 |
| 6 | Extension: C2 banner | Dismissible banner under Save, synced `browser:` dismissal | ✅ 2026-12-08 |
| 7 | Web: contextual cards | A3 (dictionary hub, 5+ saved words), A4 (EPUB bookshelf), A5 (watch), A6 (Explore), A7 (Web Reader), synced dismissal hook + `PromoCard` | ✅ 2026-12-08 |
| 8 | Verification | `npx turbo typecheck`, `npm run build:check -w apps/web`, extension build, §11 checklist | ✅ 2026-12-08 |

**Verification run (2026-12-08):** `npx turbo typecheck` 7/7 successful;
`npm run build:check -w apps/web` passed with `/get-apps` and the three promo
surfaces in the route list; `node apps/chrome-extension/build.mjs` passed
(build `1.0.110.147`) and the banner code is in the in-page
`page-dictionary-frame.js` only; `npm run check:docs` clean.

**Also verified live against the running dev stack (2026-12-08, web on
:3000, Flask on :5001):**

- `/get-apps` serves all five anchors (`#web`, `#mobile`, `#ios`, `#android`,
  `#extension`) and they survive a locale switch (`NEXT_LOCALE=ja|fr|ar`).
- `/get-apps?src=web-about` puts the campaign on the store URLs —
  `apps.apple.com/…?ct=web-about&mt=8` and
  `play.google.com/…&referrer=web-about` — and an invalid `src` is rejected:
  the bare store URLs come back instead.
- The review page's auth gate preserves a hyphenated L1:
  `/zh-Hans/ja/review` → `307 /login?callbackUrl=%2Fzh-Hans%2Fja%2Freview`, and
  the same for `zh-Hant`.

**Still needs a signed-in pass** (no test credentials in this checkout —
`.env.e2e` is absent, and starting/stopping Flask is not the agent's job):

1. `promoDismissals` round-trips through `PUT`/`GET /user-settings` (the field is
   optional; the server stores the blob opaquely, which is why no backend change
   was needed).
2. The C2 banner hides after × and stays hidden on the web (same `browser:` key)
   but not on mobile — needs the extension loaded in a signed-in Chrome profile.
3. The review footer's **post-login** landing on `/{l1}/{l2}/review` for
   `zh-Hans` / `zh-Hant` (the redirect is verified above; the login form's
   preference for `callbackUrl` was verified by reading
   `login/page.tsx`, not by signing in).
4. The dismissal cards' placement in real layouts (one promo per screen).

**Deferred, with reasons:**

- **P3 measurement — shipped 2026-12-08.** `web_app` and `chrome_web_store` are
  in `ACQUISITION_SOURCES`; every `/get-apps` link carries `?src=` from the
  shared list; the page validates the tag and forwards it to the App Store
  (`ct` + `mt=8`) and Play (`referrer`). The Chrome Web Store takes no campaign
  parameter, so extension installs are read from the survey instead. Still
  open by design: any dashboard over these numbers (SPEC-100 has no
  acquisition-source breakdown).
- **P4 (Safari Smart App Banner, post-signup step, install detection).** Optional
  by definition; install detection was deferred by the owner.
- **A3's card still has no QR.** The asset problem is solved — `/get-apps` now
  ships committed QR SVGs for both stores (§9.3), generated offline with segno.
  A3 can reuse those two files; what is missing is only the card's layout slot
  (and a decision on which store to point at for an unknown phone platform).

- **Placements that moved from the sketch, recorded above:** B5 to the reader's
  empty state, A3 to the dictionary hub (it needs saved-word context), A4 to the
  EPUB bookshelf (the immersive reader is full-screen).
- **§14 Q2 default.** C2's banner is rendered in the side panel only; the shared
  `DictionaryCard` gets it behind a prop so the in-page popup can opt in later.
