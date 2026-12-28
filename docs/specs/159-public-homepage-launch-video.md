# SPEC-159 — Public homepage and localized launch film

## Metadata

- **Status** — Draft for design review, 2026-12-28
- **Roadmap** — Phase 1 public landing page refresh
- **Scope** — Desktop and phone browsers at [the public homepage](https://languageplayer.io/?landing=1). No release, vendor commitment or change to the signed-in dashboard.

## Overview

Let a visitor see what tapping a subtitle does before asking them to sign up. Put a short, localized film beside one invitation to start learning. Follow it with six direct language choices and a searchable directory. A visitor who skips the film should still understand the product and be able to try it.

### User stories

- A new visitor can watch the tour with sound, read it silently or go straight to the language picker.
- A Mandarin speaker learning English can see an English example explained in Chinese. An English speaker learning Chinese gets the opposite pairing.
- A visitor on a slow mainland connection can read the transcript, retry a smaller file and enter the product even when media delivery fails.
- A returning learner can get back to their dashboard or find Classic.

## Page design

### Above the fold

Use the real play mark, Inter and OS CJK fonts from [SPEC-046 §§1–3](046-brand-design-primary-color.md), the semantic tokens in [ADR-0011](../adr/0011-shared-design-tokens.md) and the controls in the [Design Workbench](142-visual-usability-diagnostics.md). Keep the user's theme. In dark mode the launch film should feel continuous with the ink background and lavender highlights. In light mode use the light primary for emphasis. Keep the photograph and subtitle scrim dark in either theme.

| Element | Content and action |
| --- | --- |
| Header | Keep the public layout, active sale strip, consent and session menu. On the landing page only, add links to Languages, How it works, Apps and Pricing. Let visitors choose the display language. Keep Log in at `/login`. |
| Hero | Show “600,000+ videos · 110 languages” above “Learn languages through video.” Emphasize “through video.” in the theme's purple. Explain dual subtitles, pronunciation and saving a word in two short sentences. Chinese headline “看视频，学语言。” |
| Primary action | “Get started free” opens `/language-select` with its existing level step. Keep the action visible and usable throughout playback. With a signed-in pair show “Open dashboard” instead. A quieter “Get the apps” leads to the platform choices. |
| Player | One reserved 16:9 frame. Use a real free stock photograph with an illustrative bilingual subtitle, a single high-contrast central play button, and the tour duration. Text and controls are live DOM. Put narration selection and transcript access immediately below. |
| Classic | Keep the single small translated notice under the hero, only “here” linked via `V2_ORIGIN` in a new tab per [SPEC-071 §8.5](071-classic-route-redirect-adapter.md). |

Use a centered container up to 1280 px, a 72 px header, roughly 43% copy and 57% media after the gap, and 48–68 px bold display text. At 1440 × 900 show the full player and language choices. Stack below about 960 px, with 20 px phone gutters, a compact header and a 36–44 px headline. At 390 × 844 the play control and primary action must both be visible without scrolling under normal text sizing. Keep landscape video on phones so changing orientation never restarts playback. Respect text zoom, safe areas, long translations, RTL and reduced motion.

### Below the hero

1. **What do you want to learn?** Use the first six `POPULAR_L2S` in order. Each tile shows a free stock photograph, localized name and video count, with a dark lower scrim. Two columns on phones. “All {count} languages” expands the family groups in place, focuses search and supports local name, native name and code. Preserve flags, counts, Experimental labels, and direct `/{l1}/{l2}` links. Clear an empty search in one action. Closing restores focus.
2. **How it works.** Let visitors try the film's example without an account. Show the line, tap the highlighted expression to look it up, then save it to a sample review card. A reading example shows how a passage from an imported book, PDF or image becomes interactive text. Keep the example clearly labeled, reversible and local to the page. Link to the corresponding moments in the tour. Mention level filtering, real examples, Pro explanations and spaced review in context.
3. **Apps.** Keep web, iOS, Android and Chrome destinations via `PLATFORM_LINKS` and `/get-apps` (SPEC-133 A1). Explain where to study on each. Associate streaming integrations with the extension. Do not promise that every external platform works in China.
4. **Pricing and footer.** Keep the public Free/Pro comparison, three billing choices and featured coupon logic. Preserve 10 transcript lines and 5 examples per word on Free. Keep registration, help and support reachable. Do not invent discounts, testimonials or usage numbers.

Use only free stock photos with a recorded photographer, source URL, license and approval. No AI-generated imagery. Keep the product's own logo and icons. Treat the poster line as an illustration, never a quote from a named show or an endorsement.

### Review mockup and device artwork

The marketing project's `Intro Video 2026/Animatics/Homepage v1/index.html` is a local review copy. Open it alongside its assets. The globe changes the English or Simplified Chinese page, including the example and device captures. The headphones change only the film and its poster line. The local directory uses the checked-in counts and the pricing section shows a normal day without a coupon. Product links lead to the live site. No review media belongs in the public repository.

Pair each worked example with a genuine device capture from the [iOS store screenshot manifest](../../apps/mobile/store-assets/screenshots/manifest.md). Use `en-US` or `zh-Hans` according to the page language. Keep the demonstration text separate from the screenshot, since the example in the actual app may use a different passage. Localize alt text, fit the full image inside a simple device outline, and allow click or keyboard enlargement in a dismissible dialog with focus return.

| Walkthrough step | Device and capture |
| --- | --- |
| Dual subtitles | iPhone 02, video with transcript |
| Word lookup | iPhone 03, dictionary popup |
| Reading | iPad 06, extracted text and translation |
| Spaced review | iPhone 08, contextual review |

The mockup uses a free [lantern market photograph by Vernon Raineil Cenzon](https://unsplash.com/photos/people-gathering-outdoor-during-nighttime-OF8U3MRdFMU). The review folder's README records all seven photo sources. Check screenshot reuse rights and visible account details before public release. If a capture lacks clearance, use the worked example alone.

## Player contract

The two review inputs are the **English and Chinese Jon Uplifting Pop Corporate Landscape v3 Fixed Mix** exports in the marketing project's `Final Videos`. Each runs **50.800 s**, 1920 × 1080, H.264/AAC, 30 fps. Display **0:51**. Use the corresponding final SRT, converted to UTF-8 WebVTT. Do not retime from a script draft. Keep the masters and rights records outside Git.

| Cue | English cut | Mandarin cut |
| --- | ---: | ---: |
| Opening example | 你终于来了！ | You made it! |
| Library and levels | 0:04.476 | 0:04.074 |
| Interactive subtitles | 0:12.296 | 0:11.897 |
| Word lookup | 0:15.296 | 0:14.663 |
| Reading | 0:22.156 | 0:21.672 |
| Saving and review | 0:32.616 | 0:31.960 |
| Apps | 0:37.096 | 0:36.595 |

- **Selection.** Use the resolved public interface locale, independent of IP and study language. A manual voice choice wins for this page. Resolve an approved exact locale, then an explicitly mapped shared narration, then English. Both Chinese scripts may use the Mandarin audio. Label the supplied captions Simplified Chinese until a reviewed Traditional track exists. Announce a fallback by showing the actual narration language. Do not show unfinished dubs.
- **Manifest.** One static, versioned entry per approved cut with voice tag, localized label, duration, relative keys for both sizes, caption tracks, transcript and chapter offsets in milliseconds. Keep poster, text and transcript available from the page origin. New dubs need their own timings and review. Publish immutable assets first, then the manifest. Roll back by reverting the manifest.
- **Idle.** Load a responsive poster eagerly, target ≤180 KB. No movie URL on the element, media preload, third-party scripts or autoplay. The page, transcript and onboarding must work without the media host.
- **Play.** On explicit activation, attach one MP4 and its matching captions to a native inline video with controls. Retain play/pause, seeking, volume, captions and fullscreen where supported. Use 720p normally and 540p on data saver or explicit low-data retry. Show a loading message after 1 s. Keep focus on the player. No account gate or automatic loop.
- **Switch.** Stop the previous source, cancel pending loads, clear the previous track and reset to the poster. Require Play again. The two narrations have different cue boundaries. Changing voice leaves the interface language alone.
- **Transcript.** Open a readable, keyboard-accessible list of timed lines. Selecting a line starts that cut at its own cue. Keep it readable after failure. Allow playback to finish and replay without moving the visitor elsewhere.
- **Failure.** On network error or 8 s without progress during requested playback, offer a smaller file from the alternate host, the transcript and retry. Resume from the last playable time in the same cut. Avoid repeated automatic downloads. Caption failure alone must leave the video playable. If no cut is approved, hide playback and show the worked example.

## Delivery recommendation

**Pilot Alibaba Cloud OSS in Hong Kong behind Alibaba Cloud CDN**, using an owned HTTPS hostname such as `media.languageplayer.io`, the VOD content type and **Global (Excluding the Chinese mainland)**. Serve the same static MP4s to all locales. Alibaba describes routing mainland visitors to nearby offshore nodes such as Hong Kong, Japan or Singapore. Cross-border performance can vary by carrier and time of day. [CDN routing and restrictions](https://www.alibabacloud.com/help/en/cdn/product-overview/limits) · [Domain and origin setup](https://www.alibabacloud.com/help/en/cdn/add-a-domain-name)

Keep the smaller copy on a separately tested first-party path. First evaluate the existing static host from [ADR-0043](../adr/0043-textbook-media-hosted-on-shared-host.md) after checking its transfer terms, range support and mainland reachability. If it passes the same tests and has adequate headroom, it is also the lowest-setup-cost pilot. Avoid streaming through Flask, a Next function or the thumbnail proxy. The film must not depend on YouTube, Google, a remote font, or a third-party player SDK ([ADR-0046](../adr/0046-china-blocked-third-party-hosts.md)).

**When mainland reliability is essential**, confirm eligibility with the provider for a mainland-enabled domain, ICP filing, entity and content requirements before using mainland nodes. Confirm applicable PSB filing requirements even for offshore delivery. Verify the entire web origin independently. A working video hostname cannot rescue an unreachable page. [Alibaba's filing guidance](https://www.alibabacloud.com/help/en/icp-filing/basic-icp-service/product-overview/use-alibaba-cloud-cdn)

### Measured planning budget

Local test encodes preserve the 30 fps landscape cut. H.264, 4:2:0, fast-start MP4, AAC 128 kbps. The 720p test uses CRF 22 with a 2.1 Mbps video cap, the 540p test CRF 25 with a 1.05 Mbps cap. Confirm small UI text, audio and captions on devices before publishing.

| Variant | English / Mandarin, decimal MB | 10,000 complete plays | AP1 transfer estimate |
| --- | --- | ---: | ---: |
| Supplied 1080p | 20.09 / 20.27 | 202 GB | US$18.0 |
| Default 720p | 6.26 / 6.23 | 62.4 GB | US$5.6 |
| Low data 540p | 3.41 / 3.37 | 33.9 GB | US$3.0 |

Estimate = mean bytes × complete plays ÷ 1 billion × 1.10 × US$0.081. This assumes an even mix, AP1's first tier and a 10% traffic allowance. At 100,000 full 720p plays budget about US$56 in transfer. Model plays, not page loads. Storage, misses, requests, posters, other regions, retries and taxes are extra. Set spend and unusual-traffic alerts. [Rates](https://www.alibabacloud.com/help/en/cdn/product-overview/billing-rules-of-basic-services) · [Billing regions and other costs](https://www.alibabacloud.com/help/en/cdn/product-overview/billing-overview) · [Metering allowance](https://www.alibabacloud.com/help/en/cdn/user-guide/query-resource-usage-1)

Require HTTPS, correct MIME types, inline disposition, byte-range GET returning 206 and a valid Content-Range, seekable cached responses and CORS for the page origin on both hosts including partial responses. Use immutable, versioned paths and long cache lifetimes. Restrict origin writes to operators. Check that a CDN cache hit and a cold request both play and seek. No public bucket listing or browser credentials.

## Implementation boundaries and reference checks

| Reference | Finding |
| --- | --- |
| Classic `zerotohero-nuxt/pages/index.vue` and [GO successor](../../apps/mobile/app/index.tsx) | Classic provides the language-entry precedent. The native root keeps login/dashboard. Web-only scope is explicit in [SPEC-052, Route gaps](052-mobile-large-screen-ipad-layout-parity-with-web.md) and [SPEC-146, Logo](146-dashboard-widgets.md). |
| [Public page](../../apps/web/src/app/(public)/page.tsx), [proxy](../../apps/web/src/proxy.ts), [SPEC-003](003-phase2-auth-navigation.md), [SPEC-059 §1.2](059-web-release-qa-checklist.md) and [SPEC-128](128-onboarding-and-level-setup.md) | The current Start Watching link goes to login. Preserve it in the web app choice. The proposed Get started free action uses the documented picker route. Preserve authenticated root routing, `/index` and `/?landing=1`. |
| [ARCH-025 §9](../arch/025-language-content-audit.md), [SPEC-105](105-video-content-index-cleanup.md) and [ADR-0030](../adr/0030-popular-l2-list-usage-data.md) | Reuse `LanguageVideoList`, `CONTENT_L2_COUNT` and `isExperimentalL2`. One live counts request via `PYTHON_API_URL` to `GET /stats/language-video-counts` over the typed snapshot. No new backend endpoint. |
| [ADR-0033](../adr/0033-ui-translation-locale-support.md), [SPEC-108](108-web-function-invocation-budget.md), [ADR-0054](../adr/0054-sale-window-on-coupon-row.md) | Keep the dynamic public locale boundary, 18 translated CSV locales, `useT()`, `SaleBanner` and `PricingSection`. Preserve existing auth and purchase paths. |
| [Roadmap, Phase 1](../../ROADMAP.md) and [ADR-0046](../adr/0046-china-blocked-third-party-hosts.md) | Existing landing and blocked-host rules are consistent. The launch player, manifest and hosting choice were undocumented. This proposal adds the design. Record the chosen infrastructure in an ADR before rollout. |

## Acceptance and rollout

- Test at 320, 390, 768, 1024 and 1440 px, light/dark, 200% zoom, keyboard and screen reader. Ensure 44 px touch targets, visible focus, AA contrast and no clipped ruby or horizontal page scroll. Check Arabic, both Chinese scripts and long German labels.
- Verify no MP4 on first paint, correct language and cue count, independent narration switch, seek, caption toggle, replay, blocked primary, blocked backup and missing captions in desktop browsers, iOS Safari, Android Chrome and WeChat's browser. Target p75 LCP ≤2.5 s and CLS ≤0.1.
- Before advertising mainland support, run the actual page on China Mobile, Unicom and Telecom without a VPN in at least two cities at peak and off-peak hours. Include cold DNS/TLS, start, mid-film seek and full playback. Sample at least 100 starts per carrier across several days. Proposed gate per carrier: ≥98% starts, p95 first frame ≤4 s, stalls under 2% of watched time. If it fails, keep transcript and example prominent, investigate the page and media hosts separately, then retest.
- Verify both cuts and music/stock clearance before publishing. Release behind a reversible landing-only switch. Compare starts of language selection and completed onboarding per eligible visit with the previous page. Track play, first frame, error, fallback and completion using consented first-party aggregates only. No new tracker. Roll back on sustained regressions or excess transfer.
