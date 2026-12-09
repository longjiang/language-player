# SPEC-133 — Cross-Platform Promotion (web ↔ mobile ↔ Chrome extension)

## Metadata

- **Spec ID**: SPEC-133
- **Feature**: In-product discovery between `apps/web`, `apps/mobile` and `apps/chrome-extension`, driven by what each surface is actually better at
- **Status**: draft (pre-spec — ideas for discussion, nothing approved, nothing implemented)
- **Created**: 2026-12-08
- **ROADMAP Phase**: 5 (Content Features) / 7 (Mobile) / Chrome Extension — growth, not a product feature
- **See also**: [SPEC-049 — Web → Mobile Feature Parity](049-mobile-feature-parity.md) · [SPEC-052 — iPad Layout Parity](052-mobile-large-screen-ipad-layout-parity-with-web.md) · [ADR-0013 — App Store Strategy](../adr/0013-app-store-strategy.md) · [ADR-0031 — Full Offline Dictionary Downloads](../adr/0031-full-offline-dictionary-downloads.md) · [ADR-0046 — No China-Blocked Third-Party Hosts](../adr/0046-china-blocked-third-party-hosts.md) · [ADR-0054 — A Sale Is a Featured Coupon](../adr/0054-sale-window-on-coupon-row.md) · [ADR-0060 — Product Navigation Lives in `packages/shared`](../adr/0060-shared-navigation-registry.md) · [SPEC-014 — Subscription & Payment](../specs/014-subscription-payment-system.md) · [SPEC-069 — Web → Mobile Universal Links](069-web-mobile-universal-links.md) (draft) · [SPEC-073 — About Page](073-about-page-contact.md) · [SPEC-074 — Chrome Web Store Deployment](074-chrome-web-store-deployment.md) · [SPEC-075 — Webpage Tokenization](075-webpage-tokenization.md) · [SPEC-086 — Extension Side Panel](086-chrome-extension-side-panel-redesign.md) · [SPEC-089 — PDF & Image Reader](089-pdf-and-image-reader.md) · [SPEC-112 — Coupon-Driven Sales](112-coupon-driven-sales.md) · [ARCH-019 — Chrome Extension Architecture](../arch/019-chrome-extension-architecture.md)

> **This is a pre-spec.** It exists so the direction can be argued about before
> any code is written. Sections 6–8 are a menu of _ideas_, not a plan; section
> 14 lists the decisions that are genuinely the owner's. Nothing here changes
> behavior on its own, and no acceptance criterion is claimed to be met.
>
> **Revision note (2026-12-08, same day).** The first draft cited the PDF reader,
> the grammar browser, the drag-select dictionary and "a big screen and a
> keyboard" as web advantages. The owner corrected this: mobile↔web parity is the
> intent for the first three, and an iPad with a keyboard is the same ergonomics
> as a desktop. Purchase (IAP, coupon price) is deliberately never advertised.
> §3 now separates durable differences from gaps being closed, the gap-based idea
> ("Open on the web" rows) is dropped from §7, and the web copy no longer leans on
> screen size.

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
| Make **any web page** tappable-translatable ("Make Text on Page Interactive") | ❌ | ❌ | ✅ | [SPEC-075](075-webpage-tokenization.md) |
| Sits beside the page you are already on (side panel), which no app-owned surface can do | ❌ | ❌ | ✅ | [SPEC-086](086-chrome-extension-side-panel-redesign.md) |
| Offline dictionaries, offline tokenization, **Offline Mode** | ❌ | ✅ | ❌ | [ADR-0031](../adr/0031-full-offline-dictionary-downloads.md) · [SPEC-013](013-mobile-offline-dictionary.md) · [SPEC-053](053-mobile-offline-mode.md) — mobile-only *by design*, not a parity goal |
| Review (SRS) while offline — local test generation fallback | ❌ (online-only) | ✅ | ❌ | [SPEC-066 § platform matrix, row 19](066-srs-review-page.md) — mobile-only by design |
| Ruby (furigana/pinyin/jyutping) typography | flat ruby runs | native ruby (iOS TextKit / Android spans) | flat (web components) | [ADR-0038](../adr/0038-native-ruby-text-rendering.md) · [ADR-0039](../adr/0039-flat-ruby-run-web.md) |
| Camera → OCR (photograph a page) | ❌ | ✅ | ❌ | [SPEC-090 § Mobile-only keys](090-image-reader.md) — `action.take_photo` |
| No install, any browser, the account's canonical home (docs, subscription) | ✅ | ❌ | ❌ | inherent |
| Review (SRS) at all | ✅ | ✅ | ❌ | [SPEC-066](066-srs-review-page.md) — the extension has no review surface (`apps/chrome-extension/src/components/` has no review component) |

One row needs a caveat: the extension having no review is durable *today*, but it
is a scope decision rather than a platform limit, so §14 asks whether it stays
that way — C2 depends on the answer.

### 3.2 Gaps being closed — **not** promotion material

These are real differences today. None of them may be used to sell a surface:
the owner's intent is parity, and a promotion built on a gap becomes a lie the
moment the gap closes.

| Gap | Today | Parity status |
| --- | --- | --- |
| PDF reader | Web only | [SPEC-089](089-pdf-and-image-reader.md) (in progress). Mobile's reading tab is EPUB / web reader / image reader / notes — no PDF. **Not yet listed in the SPEC-049 parity inventory** |
| Chinese grammar browser | Web only | [SPEC-119](119-grammar-browser.md) implemented on web; mobile has no grammar route and `packages/shared/src/nav.ts` declares `platforms: ['web']`. **No mobile parity spec exists yet** |
| Drag-select / gesture dictionary | Web; mobile in progress | [SPEC-084](084-mobile-selection-dictionary.md) (all six tasks implemented, device verification pending). [SPEC-049 §8](049-mobile-feature-parity.md) still calls native selection "N/A on native", which is now stale — the two docs disagree |
| Large screen + hardware keyboard | Web **and iPad** | [SPEC-052](052-mobile-large-screen-ipad-layout-parity-with-web.md) — an iPad with a keyboard is the same ergonomics, so "big screen" is **not** a web hook |

### 3.3 Not promoted, by decision

IAP purchase, the featured-coupon price, and Pro upgrade offers are never used to
move a user between surfaces. SPEC-014 keeps mobile on store billing and
SPEC-112 makes coupons web-only and USD-only, but the rule here is stronger than
those constraints: we do not advertise how or where to pay. Do not reintroduce
this as a "cross-sell" idea.

### 3.4 Reading the three roles

- **Web** is the canonical home — sign in from any browser with nothing to
  install, and manage the account, docs and subscription there.
- **Mobile** is the anywhere surface — offline dictionaries, offline review,
  native text, the camera.
- **Extension** is the in-the-wild surface — the words on the pages the learner
  already reads and watches, beside the page itself.

Notice what is *not* in that list: screen size, PDFs, and grammar. The promotion
ideas in §6–§8 are the ones that survive that list.

## 4. What exists today (the real estate available)

| Surface | File | Today | Notes |
| --- | --- | --- | --- |
| Landing platform cards | `apps/web/src/app/(public)/page.tsx` → `useLandingPlatforms()` | 4 cards, store links, `platform.*` keys | Copies are near-identical across the two store cards; nothing explains _why_ to pick one |
| Web About | `apps/web/src/components/about/about-content.tsx` | Build info, Contact card, Links card (docs, tokenizer test) | The Links card is the obvious slot for "elsewhere" rows |
| Mobile About | `apps/mobile/components/about/AboutDialog.tsx` | Build info, Contact, links via `Linking.openURL` / `router.push` | Same-shaped card is available |
| Extension About | `apps/chrome-extension/src/components/AboutModal.tsx` | Website + privacy policy buttons | `openExternal(LANGUAGE_PLAYER_URL)` already exists |
| Extension account modal | `apps/chrome-extension/src/components/AccountModal.tsx` | Links "My activities" to the web `watch-history` via `languagePlayerPath()` | Precedent: the extension already hands off to the web when it cannot do something |
| Extension popup | `apps/chrome-extension/src/popup.html` + `popup.js` | Language pair, page-interactivity toggle, sign-in state, and an **existing contextual web hand-off**: `#open-in-web-btn` offers "Watch in Language Player" (`/watch/{id}`) or "Read in Language Player" (`/web-reader?url=…`), with a language-mismatch warning | Opened deliberately by the user — the safest place for a static row, and the pattern already exists |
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
7. **Dismissible, capped, and never modal.** Every promo has a persistent
   "don't show again"; at most one promo per screen; never on login/register/
   checkout/onboarding; never during the first session of a new account.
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
interruption. So: hand off at a moment where the _other_ surface is genuinely
better, plus one permanent, quiet location.

**A1 — Reframe the landing platform cards so they argue, not enumerate.**
The four cards currently describe the same product four times. Give each a
one-line reason to exist: Web "the full app in any browser, nothing to install";
iOS/Android "offline dictionaries and review, in your pocket"; Chrome "subtitles
on your streaming sites and any page". Keep the existing `platform.*` keys and
edit their copy (no new keys). Effort: S. Measurement: none needed.

> Do **not** sell the web on "a big screen and a keyboard": an iPad with a
> keyboard is the same ergonomics (SPEC-052), and it would contradict the fact
> that the mobile app is a first-class large-screen client.

**A2 — "Language Player elsewhere" rows in the About Links card.**
Add three rows under docs/tokenizer in
[`about-content.tsx`](../../apps/web/src/components/about/about-content.tsx):
iOS, Android, Browser extension. This is the permanent, always-available path
mirroring the extension's own About. Effort: S. No dismissal needed.

**A3 — A QR hand-off after the learner has invested.**
Trigger: the first time a signed-in desktop user has N saved words (suggest 5)
and opens the dictionary or a watch page. Card copy: "Take these on your
phone." QR encodes `https://languageplayer.io/get-apps` (§9.1), which resolves
the store from the user agent — one QR works for both iOS and Android. Actions:
"Don't show again" (persisted per account, never per session). Never on the
first session; never if dismissed; never stacked with a Pro upsell. Effort: M
(card + local QR). Why it should work: a QR is the only interaction the phone
cannot do for the desktop user, and saved words are the moment the account
starts to have switching cost.

**A4 — Reader hand-off: "Read on your phone or tablet — your place syncs."**
Show once, in the reader/EPUB when a desktop user opens a book: EPUB progress
syncs across surfaces ([SPEC-065](065-epub-progress-sync.md)). Reading is the
session type where a pocket device is better (commute, bed), and the promise is
verifiable behavior, not marketing. Effort: S. Dismissible; one card
per account.

**A5 — Extension hand-off on the watch page.**
Small, dismissible card on the watch page for desktop users: "Click any word on
Netflix, Prime Video, or any web page — add the browser extension." The
justification is specific and true: the web app can only tokenize its own
content (§3). Effort: S–M. Open question: whether to detect the extension and
hide the card for users who already have it (§14 Q4).

**A6 — Safari Smart App Banner (iOS only), if verified.**
One meta tag — `apple-itunes-app: app-id=6520385296`, emitted through the
route's `metadata.other` — gives Safari on iPhone/iPad a native install banner
with zero JS and no third-party host. Options to weigh: scope it to content
routes rather than the whole app, and confirm it renders sensibly next to any
in-page promo. Must be verified on a real device before it is adopted; it is an
OS-controlled banner, so it cannot be dismissed-with-memory from our side.
Effort: S if adopted.

## 7. Proposal B — mobile users discover the extension and the web

The mobile user is on a device that cannot install a browser extension, and —
once parity lands (§3.2) — the phone will not be missing any study feature. So
the honest hand-offs are: (a) a way to _carry the link to a computer_, and
(b) explaining the multi-surface account so the web app and the extension are
not strange.

> **Dropped from an earlier draft:** "Open on the web" rows for PDF and the
> grammar browser. They pointed at gaps (§3.2) that parity will close, so they
> would have to be removed later. If parity stalls for a long time, a *dated*
> stopgap is acceptable — but it is a temporary UI, not a promotion idea, and it
> must be deleted the day the mobile feature ships.

**B1 — "Other platforms" card in the mobile About dialog.**
Rows: Web app (`languageplayer.io`), Browser extension (Chrome Web Store).
The dialog already closes itself before opening a URL and already links to
support/docs, so this is a data addition. Effort: S.

**B2 — "Send it to my computer."**
From the About card and from the B1 rows, a second action opens the native
share sheet (`Share.share`, no new dependency) with `https://languageplayer.io/get-apps`.
Copy: "Send this to your computer to add the extension." Why this and not a
QR: you cannot scan a QR with the phone that displays it. The share sheet is the
transport (AirDrop, Messages, Slack, Notes). Effort: S.

**B3 — Cross-surface sync reassurance (no CTA).**
In Offline Mode / Offline Dictionaries, one line under the description:
"Saved words and reviews sync to the web app and the extension." No button, no
dismissal — it explains why the offline work is worth doing and quietly answers
"what is this account for?". Effort: S.

**B4 — (Optional) Offline review completion moment.**
After a review session that ran offline and has since flushed (the sync-status
signal already exists — `(tabs)/(me)/settings/sync-status.tsx`), one card:
"Your 20 words are already on the web." Only when the outbox is confirmed
empty; never claim a sync we have not observed. Effort: M. Kill this idea if
the sync signal is not reliable enough to make the claim.

**B5 — A docs page both apps share: "Where to study".**
`packages/docs/content/general/where-to-study.md` — one page listing the three
surfaces, what each is for, and the store links. It renders on web (`/docs`) and
in the mobile docs screen (via the inlined `packages/shared/src/docs.ts`),
so one authoring effort covers both, and the extension's Help modal can link to
it too (§8 C4). Cost: the docs i18n pipeline run
(`scripts/translate-doc.mjs`, then `scripts/build-docs-data.cjs` for the mobile
blob) — the page must not ship English-only. Effort: M.

## 8. Proposal C — extension users discover the web and mobile

The extension user is in a desktop browser with an app store one click away, and
the extension is the surface with the most to _gain_ from the others: it can
save words but cannot review them.

**C1 — One row in the extension popup: "Get Language Player on your phone."**
The popup already carries a contextual web hand-off (`#open-in-web-btn`, §4);
add a sibling row — one link that opens `https://languageplayer.io/get-apps` in
a new tab (`chrome.tabs.create`, the pattern `UserMenu.tsx` already uses). The
popup is opened deliberately and is small, so a single static row is not
intrusive and keeps the single-purpose story clean. Flat key, e.g.
`getMobileApp`. Effort: S.

**C2 — "Review these words" hand-off in the side panel (the strongest idea).**
The extension saves words but has no SRS (§3). After the user saves words in a
session (suggest 3), show a one-line footer in the saved-words view: "Review
these on the web →" linking to `languagePlayerPath(l1, l2, 'review')` — the
helper already exists in
[`web-links.ts`](../../apps/chrome-extension/src/web-links.ts). Dismissible;
once per session, and "don't show again" for good. Why it is the best of the
set: it completes a loop the extension cannot complete, so it is a _feature_,
not an advertisement. Effort: S.

**C3 — "Other platforms" rows in the extension About modal.**
The About modal already has Website and Privacy buttons; add iOS, Android, Web.
Same card shape as A2/B1, same source of URLs (§9.2). Effort: S.

**C4 — A help entry that explains the account, not the extension.**
The extension Help modal (`HelpModal.tsx`) has four fixed topics; add a fifth,
"Language Player elsewhere", whose body states that saved words, review and
subscription work on web, iOS and Android, and links to the docs page from B5
(`languagePlayerPath` or the plain docs URL). Effort: S (plus translations).

**C5 — Signed-out popup: a path to create an account.**
The popup's signed-out state is the highest-intent moment in the extension, and
today it offers email/password **login only** (`#auth-logged-out`) — no register
link. One link to the web register page, no modal, and say what an account
unlocks (saved words + review + sync). Effort: S.

## 9. Shared plumbing (needed by more than one idea)

### 9.1 A canonical destination: `https://languageplayer.io/get-apps`

One public, translated page (top-level like `/login`, `/register`, `/docs` — not
under `/[l1]/[l2]`, so it is not charged against the guest navigation budget):

- Four platform cards: Web, iOS, Android, Chrome — each with the reason from
  §3, not a feature list.
- A primary action resolved from the user agent (iOS → App Store, Android →
  Play, desktop → "open the web app" + the QR), with the other links still
  visible (never hide an option because of a UA guess).
- The QR (§9.3) at desktop widths.
- A stable URL short enough to read aloud and to print: this is what the
  extension, the mobile share sheet, and any future email all link to.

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

### 9.3 QR without a dependency and without a third-party host

Two options, both ADR-0046-safe:

1. **Committed static SVG** of `https://languageplayer.io/get-apps` (one file,
   ~2 KB, no runtime code, no dependency). Recommended: the URL never changes,
   so nothing needs to generate at runtime.
2. **A tiny local encoder** (e.g. a ~4 KB MIT QR library vendored into
   `apps/web/src/lib/`) if the URL must ever vary (e.g. carry `?src=`). Adds a
   dependency and runtime cost for little gain.

Never use a QR image service — it is exactly the kind of third-party host
ADR-0046 rules out, and it would leak the URL and the visitor's IP.

### 9.4 Attribution that fits what exists today

There is no analytics backend, and SPEC-100 records that signups cannot be
broken down by acquisition source. So attribution has to be cheap and honest:

1. **A `src` parameter** on every promo link (`?src=web-about`, `?src=web-qr`,
   `?src=mobile-about`, `?src=ext-popup`, `?src=ext-review`). `/get-apps` stores
   it (cookie/localStorage) and passes it through to the store redirect where the
   store allows it (App Store `ct=` / Play `referrer=`), and includes it in the
   link to registration.
2. **Two new acquisition survey values**: `chrome_web_store` (and optionally
   `web_app`). `ACQUISITION_SOURCES` already carries `app_store` and
   `google_play`, so the survey could already see mobile installs and simply
   cannot see extension installs. Adding a value costs: shared constant + row in
   the 18-locale CSV + confirm the Flask `/acquisition_survey` end-point stores
   the new string (it writes `user_acquisition.source`) + the analytics page is
   untouched (SPEC-100 has no source breakdown — a follow-up, not this spec).
3. **Vitest-style guard**: a test that every `src` value used in code appears in
   one list, so a typo cannot silently produce unattributable traffic.

Anything more (an events table, a dashboard) is a separate spec.

### 9.5 Where-to-study docs page

The B5 page. It is the only cross-surface asset that is translated once and
read in all three products, so it should be written before the contextual cards,
and every card's "learn more" can point at it.

## 10. Phasing

Each phase is independently shippable, and each is a candidate task item for a
later implementation run (none is started here).

| Phase | Contents | Why first |
| --- | --- | --- |
| **P0 — plumbing** | `platforms.ts` + `src` list + `/get-apps` page + QR SVG + docs page (B5) | Everything else links here; doing it first avoids three copies of the store URLs |
| **P1 — quiet, permanent** | A1 landing copy, A2 web About rows, B1 mobile About card, B3 sync-reassurance line, C3 extension About rows, C4 help entry, C1 popup row | Zero nagging, no caps needed, low risk, immediately testable |
| **P2 — contextual** | A3 QR hand-off (capped), A4 reader hand-off, A5 watch-page extension card, B2 share-to-computer, C2 review hand-off | Needs the caps/dismissal machinery; these are the ones that will actually move numbers |
| **P3 — measurement** | §9.4: `src` wiring end-to-end, two survey values, store `ct`/`referrer` pass-through | Only meaningful once P1 + P2 exist and produce clicks |
| **P4 — optional / experiment** | A6 Safari banner, B4 offline-finished card, post-signup install step, extension-install detection (§14 Q4) | Needs evidence from P2/P3 before spending effort |

## 11. Acceptance criteria (to be sharpened into testable items per phase)

P1:

- [ ] Every store URL in the web app comes from `PLATFORM_LINKS` (grep shows no
      second copy of the App Store id, Play package or CWS item id).
- [ ] `/get-apps` renders in all 18 locales with no untranslated string, no
      404 from the links, and does not count against `GUEST_NAV_LIMIT`.
- [ ] About dialogs each show their other-platform rows (web: iOS, Android,
      extension; mobile: web, extension; extension: web, iOS, Android), and each
      row opens the correct store/site on the right platform (external browser on
      mobile; new tab in the extension).
- [ ] Extension: `node apps/chrome-extension/build.mjs` passes, the popup row
      renders in each locale, and no message key contains a dot.
- [ ] `npm run check:docs` passes; `npx turbo typecheck` passes;
      `npm run build:check -w apps/web` passes (web code changed).

P2:

- [ ] Every contextual promo is dismissible, and dismissal survives a reload /
      app restart (`localStorage` on web, SecureStore on mobile,
      `chrome.storage.local` in the extension).
- [ ] At most one promo appears per screen; none appears during
      login/register/checkout/onboarding, or in a new account's first session.
- [ ] No promo is a modal; no promo blocks the primary action.
- [ ] The landing banner slot still belongs to the featured coupon (ADR-0054).

P3:

- [ ] Each `src` value appears in exactly one list and reaches `/get-apps`.
- [ ] `chrome_web_store` is selectable in the registration survey on web and
      mobile, and is stored in `user_acquisition.source`.
- [ ] `[LP Web]` / `[LP Mobile]` / `[LP Extension]` log one line per impression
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
| QR code on mobile | A phone cannot scan its own screen; use the share sheet (B2) |
| Adding extension install as an acquisition survey option only, with no in-product links | Measurement without a channel is useless — but the reverse (channel without measurement) is what we have today, so §9.4 keeps them together |

## 14. Open questions (decisions for the owner)

1. **Is `/get-apps` the right canonical page**, or should the landing page's
   platform section itself be the destination (anchor `/#platforms`)? A separate
   page keeps the QR and the extension/mobile hand-offs stable and printable;
   the landing page keeps one less page. Recommended: separate page.
2. **Do we add survey values** `chrome_web_store` (and `web_app`) to
   `ACQUISITION_SOURCES`? It is the only end-to-end measurement available, but
   it changes a shared constant used by web and mobile, and needs 18
   translations. Recommended: yes, in P3.
3. **Does the extension popup carry a promo row at all?** It is the safest
   surface we have, but the popup's job is the page-interactivity toggle and the
   language pair. Recommended: one static row, no auto-opening anything.
4. **Do we detect an installed extension** to hide "add the extension" cards on
   web? The extension's `<all_urls>` content script already runs on
   `languageplayer.io`, so it could set a DOM marker. That is real coupling for
   a promo. Recommended: skip for v1, rely on permanent dismissal.
5. **A6 Safari Smart App Banner** — adopt it, and if so, globally or only on
   content routes? It is the only install surface we do not control visually.
   Recommended: verify on device first, then scope to content routes.
6. **Which single surface owns "don't show again"?** Per account (synced) or per
   device (local)? Synced needs backend state; local is enough for P2.
   Recommended: local for now, and say so in the copy ("Don't show again on this
   device").
7. **Will the extension ever get a review surface?** C2 (the review hand-off) is
   the strongest idea precisely because the extension cannot review. If review is
   ever planned for the extension, C2 loses its reason and should be dropped
   rather than restyled. Recommended: confirm it stays out of scope, and record
   that next to §3.1.

## 15. Proposed i18n keys (all 18 locales; extension keys flat)

| Key | English copy (direction) | Used by |
| --- | --- | --- |
| `promo.elsewhere` | "Language Player elsewhere" | A2, B1, C3 card heading |
| `platform.web_title` / `platform.web_desc` | already exists — edit the description copy to "The full app in any browser, nothing to install" | A1, B1, C3 |
| `platform.ios_title` / `platform.ios_desc` | already exists — reuse, edit the description copy only | A1, A2, B1, C3 |
| `platform.android_title` / `platform.android_desc` | already exists — reuse, edit the description copy only | A1, A2, B1, C3 |
| `platform.chrome_title` / `platform.chrome_desc` | already exists — reuse, edit the description copy only | A1, A2, C3 |
| `promo.take_on_phone` | "Take these on your phone" | A3 |
| `promo.scan_to_install` | "Scan to install. Your saved words and progress sync automatically." | A3 QR card |
| `promo.dont_show_again` | "Don't show again" | A3, A4, A5, C2 |
| `promo.read_on_phone` | "Read on your phone or tablet — your place syncs" | A4 |
| `promo.words_on_streaming` | "Click any word on Netflix, Prime Video, or any web page" | A5 |
| `promo.send_to_computer` | "Send this to your computer to add the extension" | B2 |
| `promo.syncs_everywhere` | "Saved words and reviews sync to the web app and the extension" | B3 |
| `promo.review_on_web` | "Review these words on the web" | C2 |
| `promo.get_mobile_app` | "Get Language Player on your phone" | C1 (flat ext key `getMobileApp`) |
| `promo.help_elsewhere_title` / `_body` | "Language Player elsewhere" / one paragraph | C4 (flat ext keys) |

Reuse `platform.*` and `action.download` wherever the copy already says the
right thing — the existing keys were verified in `translations.csv`, and adding
near-duplicates is how the locale files drift.

## 16. Logging to add (all at `LOG_LEVEL=3`, all `log()`)

```ts
log('[LP Web] promo: shown', { surface: 'about', target: 'mobile' });
log('[LP Web] promo: click', { surface: 'qr-card', target: 'get-apps', src: 'web-qr' });
log('[LP Mobile] promo: click', { surface: 'about', target: 'chrome' });
log('[LP Extension] promo: shown', { surface: 'saved-words-footer', target: 'review' });
```

No `logwarn()` / `logerr()` here — an impression or a click is not an error, and
constraint 6 plus `AGENTS.md` § "Logging defaults to INFO" make that explicit.
These lines exist to answer "did the card render, and which one fired?" during a
live pass; they are not an analytics pipeline (§12).

## 17. Documentation this would require

- A new user-facing docs page (B5), translated through
  `scripts/translate-doc.mjs`, then `scripts/build-docs-data.cjs` so mobile sees
  it (`packages/shared/src/docs.ts`).
- An ADR only if §9.2 grows into a policy question: _is the platform link table
  product data that belongs in `packages/shared`?_ (ADR-0060 is the precedent for
  "yes, product data without JSX"). If this stays a plain data module, the spec
  is enough.
- **Parity records this spec depends on.** The owner's intent is mobile↔web
  parity for the PDF reader, the grammar browser and the drag-select dictionary
  (§3.2). Two of those are not written down anywhere a reader would find them:
  SPEC-049's inventory never mentions PDF or grammar, and its §8 still calls
  native selection "N/A on native" while SPEC-084 implements it. If parity is the
  plan, those rows belong in SPEC-049 (and a mobile grammar spec needs to exist),
  or the next reader will re-derive the same wrong conclusions this draft did.
- `docs/README.md` spec table row, and a `ROADMAP.md` line once a phase ships.
