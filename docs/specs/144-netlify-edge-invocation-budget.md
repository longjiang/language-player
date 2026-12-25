# SPEC-144: Netlify Edge Function invocation budget

## Metadata

- **Spec ID**: SPEC-144
- **Feature**: Attribute and reduce Next.js middleware requests on languageplayer.io
- **Status**: in-progress
- **Created**: 2026-12-16
- **ROADMAP Phase**: Cross-cutting (web deployment and operating costs)

> Separate LLM provider billing and the December 21 translation traffic analysis: [SPEC-154](154-llm-cost-optimization.md). Edge invocation counts are not a measure of model billing. **Owner-approved mitigation (2026-12-25):** dynamic translation in every app now requires a verified authenticated session (SPEC-006; implementation/verification pending). Anonymous public routes and original ten-line watch preview remain indexable/usable where otherwise permitted, but no signed-out dynamic translation requests or upstream/cache work. Do not suppress normal SEO/public content, guess crawler identity from User-Agent, or treat Edge routing as the API auth boundary. Compare authenticated traffic and anonymous blocked requests separately after rollout.

## Outcome

Keep team Edge Function usage below the 2M monthly allowance while preserving login, language routing, search indexing and navigation speed. Aim for **1.6M per cycle** to leave 20% headroom for bursts. This proposed target requires roughly 27% fewer invocations than the latest observed 2.2M. Use 51,600/day as an early warning over a 31-day cycle, not a daily traffic cap.

[ARCH-029 §2.6](../arch/029-production-deployment-runbook.md) distinguishes the team edge allowance from the per-site serverless add-on. [SPEC-108](108-web-function-invocation-budget.md) owns the separate 125K serverless goal. Verify the actual invoice before reporting savings. A small edge overage alone does not justify paid analytics or a plan change.

## Evidence as of December 16

[Team usage](https://app.netlify.com/teams/longjiang2005/billing/usage#compute) shows rounded counts. The November cycle rose from 2.0M to 2.2M as December 15 data filled in. The December 16–January 15 cycle still showed unavailable. The alert alone cannot establish that the new allowance was exhausted.

| Team reporting window | Edge invocations | Serverless invocations |
| --- | ---: | ---: |
| Oct 16–Nov 15 | 1.2M | 835K |
| Nov 16–Dec 15 | 2.2M | 946K |
| Nov 28 | 277K | 51K |
| Dec 8 | 195K | 31K |
| Dec 13 | 161K | 36K |
| Dec 15 | 203K | 14K |

The four days above account for about 38% of the cycle's edge usage. [Web](https://app.netlify.com/projects/language-player/security) recorded roughly 897K HTTP requests in a rolling week and [admin](https://app.netlify.com/projects/language-player-admin/security) recorded 827 in a similar window. These counts include all HTTP traffic. The dashboards do not attribute team edge invocations to individual routes or clients. [Production edge logs](https://app.netlify.com/projects/language-player/edge-functions) showed errors without useful paths or user agents.

The leading candidate is the web [Next.js proxy](../../apps/web/src/proxy.ts). Its matcher already excludes API calls, Next static chunks and image optimization. Other public files reach an in-function [static file check](../../apps/web/src/lib/static-file-path.ts). [ADR-0051](../adr/0051-cacheable-app-shell.md) reduces page rendering through caching. A cached page can still pass through middleware. Prefetch, repeated redirects and automated requests remain hypotheses.

## Production rollout — December 16, 2026

Netlify confirmed [e1ff68f6b](https://app.netlify.com/projects/language-player/deploys/6b22e65e235f63405422e11f) published by 19:31 UTC. The previous deploy was [82593ab64](https://app.netlify.com/projects/language-player/deploys/6b22e128eb38273fd71e9176) for rollback. Treat 19:28–19:31 UTC as a transition interval. The release includes the asset matcher and legacy iOS guard. Prefetch settings and firewall rules were unchanged.

| Production probe | Result |
| --- | --- |
| Six asset paths listed below, same French preference as baseline | All returned 200 with unchanged content types and `public,max-age=0,must-revalidate`. Locale cookies fell from six to zero. |
| `/imgish/logo` and `/favicon-192.pngx` | Both returned 404. The latter still set NEXT_LOCALE. |
| `/login` and anonymous `/en/ja/saved-words` | Login returned 200 and set NEXT_LOCALE. Saved words returned 307 to login with the original path encoded in callbackUrl. |

The isolated web build, 201 targeted tests, typecheck, changed-file lint and docs checks passed before rollout. Cookie absence supports the matcher change but cannot independently prove zero billed invocations. The iOS guard was tested locally. A physical wrapper check and attribution of production bursts remain open.

The first 18 minutes of pre-rollout sampling yielded eight events (four non-static passes, three redirects, one static pass). None carried a prefetch marker. This sample is too small to estimate savings or infer redirect loops. Continue the original sampling window through December 23 at 19:10 UTC.

## Phased action plan

Run each change separately. Record the deployed revision, reporting timezone, complete dates, traffic mix and before/after counts here. Skip phases whose measured opportunity is negligible. Stop adding mitigations once the budget holds.

### Phase 1 — Attribute requests before changing behavior

- [x] Record the December 9–15 team totals and rolling seven-day project HTTP baseline. Mark bursts and the production rollout separately.
- [ ] Recheck late data after rollover and align project and team reporting windows.
- [x] Before any proxy return, sample 1% of invocations uniformly. Emit one structured event through the gated `[LP Web]` info logger with a temporary opt-in switch and expiry. Classify route family, static asset group, request kind (document, RSC, other), prefetch marker, coarse agent class and response decision (pass, redirect, rewrite). Keep unknowns. A crawler label is self-reported.
- [x] Limit sample payloads to fixed categories and confirm production delivery. Retain only anonymous aggregates.
- [ ] Verify synthetic requests appear in the deployed logs and confirm retention and truncation limits before extrapolating. Export only aggregate counts daily. Disable sampling after comparison.
- [ ] Compare ordinary and peak hours. Rank groups by estimated avoidable invocations, show sample sizes and avoid double-counting overlapping categories. If logs are incomplete or no burst recurs, report that limitation and leave the burst cause open.

**Exit when** a reproducible request class has measurable volume and a safe intervention. If attribution fails, first check deployed matcher coverage and log delivery. Do not block traffic based on the chart alone.

### Phase 2 — Avoid unnecessary middleware execution

- [x] Test exact public paths and directory boundaries against the deployed matcher. Start with measured traffic under `/img/`, `/fonts/`, `/mock-apps/` and verified root assets. Exclude only paths proven to need no cookie, redirect, locale or access decision. Avoid a blanket extension rule for dotted words and slugs.
- [x] Preserve existing API/CDN bypasses. Review redirects separately. Move only unconditional, equivalent redirects to [Netlify configuration](../../netlify.toml) after proving rule order, status, query handling and edge bypass. Keep cookie-dependent Classic routing intact.
- [x] Test positive and negative matcher cases locally and repeat the six production asset probes after publication.
- [ ] Compare identical request sets on a deploy preview. Verify assets return the same status, content type and cache headers with no proxy execution using deterministic preview diagnostics.

**Exit when** verified bypasses disappear from middleware traffic and the routing checks below pass. Revert the matcher or redirect change if any protected route bypasses a decision.

### Phase 3 — Reduce speculative navigation where measured

- [x] Trace Explore and channel card navigation and identify which cards use Next Link.
- [ ] If prefetch is material, reproduce a fixed Explore or channel grid scroll without clicks in a production-mode preview. Identify the actual links issuing requests. Compare with `prefetch={false}` on those links only. Keep intentional header and primary navigation prefetch.
- [ ] If a variant is warranted, repeat with fresh browser profiles, the same viewport, network, content and scroll distance. Count requests and measure click-to-visible-content p75 over at least 30 navigations per variant. Verify guest counters and login redirects on both scroll and click.

**Exit when** speculative requests fall and p75 increases by no more than 100 ms (proposed tolerance). Restore link defaults if the benefit is negligible or navigation regresses.

### Phase 4 — Investigate residual bursts

- [x] Reproduce locally and fix the reload loop in **Language Player 2 for iOS** (the Capacitor 4 wrapper for Language Player Classic v2, built with Nuxt 2) when the WebView cannot save cookies or Netlify fails to serve Classic.
- [ ] [Verify the deployed fix](#verify-language-player-2-on-ios) in a browser simulation and record the physical-device result separately.
- [ ] Separate repeated redirects, client retries, internal jobs and crawler-like patterns. Fix any additional confirmed first-party loops at their source. Check that a suspected automated client can be distinguished from legitimate learners and search engines.
- [ ] For confirmed excessive automation, assess a narrowly scoped upstream rule. Verify availability, cost and execution before the edge handler. Review expected matches in observation mode if available. Obtain approval before production enforcement. Preserve verified search crawlers and avoid broad agent or country blocks.
- [ ] Monitor unexpected 403/429 responses, indexing and login failures. Disable the rule immediately on legitimate traffic impact. A rejection inside the proxy still invokes it.

### Phase 5 — Verify the budget and close

- [ ] Compare matched seven-day windows including spikes. Report both absolute totals and edge invocations per 1,000 team HTTP requests. Check per-site serverless calls and runtime for displaced work. Investigate any rise under SPEC-108.
- [ ] After one complete, settled billing cycle, record whether usage stayed below 2M and whether the 1.6M target held. If either misses, quantify the gap and reopen the largest supported opportunity. Remove temporary diagnostics and document retained controls in ARCH-029.

## Regression checks for each rollout

- [x] Verify anonymous login locale handling, saved-words protection and its login callback in production.
- [ ] Verify signed-in visits, guest limits, remaining protected routes and callbacks, affiliate attribution, Classic cookies, valid and invalid language pairs, deep links, dotted dictionary terms, 404s, robots and sitemaps.
- [ ] Confirm cached language shells still serve the correct locale and no personalized data crosses sessions. Verify API, thumbnail and glyph-font requests retain their existing behavior.
- [x] Run relevant unit tests, workspace typecheck, changed-file lint and docs checks. Follow AGENTS.md build consent for routing changes. Use a matching existing preview when available. Record the previous deploy for rollback.

This work affects Netlify web delivery only. Native mobile and Classic clients require no implementation changes. Preserve existing shared links and Flask contracts.

### Phase 1 field notes — December 16, 2026

The published revision at baseline was `0fcde7b`. The billing chart labels days without a timezone. Preserve those labels separately from the rolling project chart (browser displayed noon on December 16 at approximately 19:01 UTC). Recheck late counts, especially December 15. Build counts include all team projects and do not prove a production deploy.

| December day | Team HTTP | Team edge | Team serverless | Team builds |
| --- | ---: | ---: | ---: | ---: |
| 9 | 111K | 51K | 33K | 26 |
| 10 | 134K | 60K | 35K | 40 |
| 11 | 161K | 60K | 31K | 10 |
| 12 | 152K | 59K | 33K | 9 |
| 13 | 142K | 161K | 36K | 30 |
| 14 | 297K | 94K | 36K | 10 |
| 15 | 305K | 203K | 14K | 6 |
| Total (rounded inputs) | 1,302K | 688K | 218K | 131 |

The rolling web chart (Dec 9 noon through Dec 16 noon, 169 hourly points including partial hours) totaled 1,110,129 HTTP requests. Its median was 3,244. The three largest hours were Dec 9 at 15:00 (132,988), Dec 15 at 00:00 (105,339) and Dec 16 at 06:00 (133,092), together 33.5% of traffic. Hourly counts reconstructed from the chart sum to the displayed total. The last 24 hours peaked at 2,216 serverless invocations per hour. These are distinct meters. Do not divide rolling project counts into team daily totals or infer crawler identity from request volume.

The installed Next matcher accepted 32 of 33 files under `apps/web/public` (all except favicon.ico). This confirms eligibility only. Netlify may serve assets before the proxy. Compare sampled static traffic against prefetch, redirects, rewrites and unknowns before proposing any change.

#### Collection protocol

The fixed build setting `NEXT_PUBLIC_EDGE_SAMPLE_START` in [netlify.toml](../../netlify.toml) opts in the apex host from 2026-12-16 19:10 UTC until 2026-12-23 19:10 UTC, exclusive. A late publication shortens coverage. Redeploys cannot reset the clock. Unset it and redeploy for early shutdown. The global logger at zero also suppresses sampling. The [sampler](../../apps/web/src/lib/edge-sample.ts) enables only the edge-sample category and leaves responses untouched.

Read production Edge Function logs for `[LP Web] [edge-sample]`. For each UTC hour tally the joint tuple (route, asset, kind, prefetch, agent, decision) once per event. Keep aggregates only. Check the earliest and latest entries and subdivide truncated windows before estimating volume. A missing event is not evidence of zero traffic. Compare the sample size against the expected order of magnitude (about 1 per 100 eligible proxy runs). Report missing windows, hostname exclusions, stripped request markers and self-reported agents as limitations. Phase 1 stays open until deployed delivery, coverage and a reproducible source are verified.

### Phase 2 local and production verification — December 16

At 19:19 UTC the production log contained two samples, one static and one Explore. This demonstrates eligibility but cannot estimate savings. On production revision `82593ab64`, anonymous HEAD requests with French language preference to the following six assets all returned 200 and set NEXT_LOCALE.

- `/favicon-192.png`, `/avatars/ai-avatars.jpg`, `/img/logo.png`
- `/fonts/nunito-extrabold.woff`, `/mock-apps/hello-world/index.html`, `/.well-known/apple-app-site-association`

The [matcher](../../apps/web/src/proxy.ts) now skips reserved public directories and specific filenames. The [Next matcher tests](../../apps/web/src/lib/static-file-path.test.ts) cover all 33 shipped files with and without queries and check protected routes, near misses, dotted slugs and existing CDN bypasses. The six local responses were 200 without cookies. Login still set NEXT_LOCALE and anonymous saved words still redirected to login with its callback. Local dev and Netlify differ in cache directives and the font and association file MIME types. Use the production comparison below for the live results.

Keep the in-function fallback for unmatched files. Leave redirects in place because the Classic adapter depends on method, cookie precedence and query transformation. The conditional Classic CDN rule still runs after the API rules. The isolated build passed. The user subsequently published the changes. No separate preview comparison was run. Measure post-change volume before closing Phase 2.

### Phase 3 decision — December 16

Keep current prefetch settings. [Explore](../../apps/web/src/app/[l1]/[l2]/explore/page.tsx) passes a nonempty queue through [VideoGrid](../../apps/web/src/components/video/video-grid.tsx) to [VideoCard](../../apps/web/src/components/video/video-card.tsx). That branch renders an ordinary anchor and invokes playVideo on click. This corrects the per-card prefetch assumption in the October SPEC-108 baseline.

[ChannelCard](../../apps/web/src/components/video/channel-card.tsx) uses Next Link, but the isolated build lists its destination as dynamic and the route has no loading boundary. The installed Next 16.3 prefetching guide predicts automatic skipping for that combination. Standalone video cards outside a queue can use Link to a watch page with a loading boundary. Neither of the first two sampled events carried prefetch markers. Absence of markers in a tiny sample cannot rule out prefetch. Revisit specific links if Phase 1 demonstrates material volume. No variant or latency comparison was run.

### Verify Language Player 2 on iOS

This check applies only to **Language Player 2**, the legacy iPhone and iPad app. The current React Native/Expo app does not use this handoff. As described in [SPEC-071](071-classic-route-redirect-adapter.md), the Capacitor WebView opens `languageplayer.io`. The [Next.js handoff component](../../apps/web/src/components/layout/capacitor-redirect.tsx) sets `lp_legacy=1` and reloads once so Netlify can serve Classic from `v2.languageplayer.io` inside the WebView.

Count automatic reloads after the initial page load. A successful handoff keeps the user inside the app without opening Safari.

| Scenario | Expected result |
| --- | --- |
| Fresh launch without `lp_legacy` | The page saves and reads back the cookie, reloads once and displays Classic. |
| Relaunch with `lp_legacy=1` | Netlify serves Classic immediately. No automatic reload. |
| Cookie access fails or the rewrite misses | If the cookie cannot be saved or read, the page stays put. If Netlify returns Next.js after the first reload, the existing cookie prevents a second reload. Classic may be unavailable, but the page must stop reloading. |

- [ ] **Browser simulation.** Use an isolated browser session against production. Simulate Capacitor iOS before page scripts run, control cookie access and count top-level navigations across reloads. Simulate a missed rewrite by sending the cookie-free request to the server while keeping the cookie visible to the page. Test both failure cases without changing Netlify settings. No native build is needed.
- [ ] **Physical device.** On an iPhone or iPad with Language Player 2 installed, use Safari Web Inspector to inspect the WebView. Preserve the network log, check the cookie and count document loads on launch and relaunch. Record which scenarios were observed. If the legacy app is unavailable, leave this item open.

### Phase 4 findings — December 16

[Legacy iOS handoff tests](../../apps/web/src/components/layout/capacitor-redirect.test.tsx) reproduced two reloads on two mounts when cookies were refused or the Classic rewrite failed. The guard reloads once after a successful write and zero times when the cookie is already present or cannot be stored. This is a local reproduction, with no evidence tying the defect to a particular production burst. The change is in the Next.js page loaded by the legacy wrapper. Native Expo and Classic sources are unchanged.

Explore's explicit retry and the Channels reload are user actions. No scheduled crawler was identified in the repository scripts or Netlify configuration. External jobs and unmarked automation remain possible. The initial sample contains no observed redirect chain or actionable automation signature. Keep firewall and rate limits unchanged. Compare peak and ordinary intervals during Phase 1 before considering enforcement. The anonymous categories cannot establish individual client identity.

### Web search fix and local measurements

The previous effect marked the query handled before a 100 ms timer ran. Cleanup could cancel it and leave the query marked. The new effect starts immediately, ignores replay and discards stale completions. Explicit submits still search. Only a changed query replaces the history entry.

Fresh headless Chromium sessions against the existing localhost:3000 Next.js dev server, English UI and Chinese target. External traffic and local API traffic blocked, search-videos intercepted with an empty array. Counts are **search document 200 / search RSC 200 / intercepted search calls**. Each row is one action before and after. Observe 2.5 seconds per title action and 4.5 seconds per tag action after DOMContentLoaded or Enter.

| Action | Before | After |
| --- | --- | --- |
| Open hello directly | 1 / 0 / 0 | 1 / 0 / 1 |
| Resubmit hello | 0 / 1 / 1 | 0 / 0 / 1 |
| Change to world | 0 / 1 / 1 | 0 / 1 / 1 |
| Open encoded #news directly in fresh session | 1 / 0 / 0 | 1 / 0 / 1 |
| Resubmit #news | 0 / 1 / 1 | 0 / 0 / 1 |

Separate post-fix history check (2.5 seconds per step): open hello (1/0/1), push a #news entry via history.pushState (0/0/1), submit world (0/1/1), then Back (0/0/1). Back restored hello in the field and URL. All steps retained source=test. Title and tag requests used their respective API keys.

The two unchanged submissions avoided two local RSC requests. The two direct links restored two intended API calls. No production build, live search backend, production cache or billing impact was measured by this experiment.

### Channel metadata protection contract

Keep GET channel-info and the public title/thumbnail shape used by web and mobile. Use the case-sensitive, trimmed single channel ID for the fixed snippet lookup. Do not add a language-dependent database lookup to this route. Existing channel records require a language, avatar storage holds bytes, and SPEC-098 caches video resources. Coalesce concurrent identical lookups within each worker, bound public entries and timeouts, serve stale successes only for transient failures and never retain credentials, request context or upstream errors. Test with mocked upstream responses only.

Flask commit 653a5ee implements this contract. Each worker retains up to 1,024 entries and 64 in-flight keys. Fresh for one hour, a successful card can cover refresh failures for up to 24 hours from the original fetch. Empty results remove the card. Concurrent callers share one attempt with an eight-second waiter limit. Connect/read timeouts are two/five seconds, not a total wall-clock deadline. Failures suppress the same key for 15 seconds. Only explicit quotaExceeded or dailyLimitExceeded pauses new channel-info attempts across keys for 60 seconds. Fresh hits remain available. There is no shared cache across workers or restarts.

Use the [Google API key header](https://docs.cloud.google.com/apis/docs/system-parameters) with redirects disabled. The handler never returns upstream exception text. Worker-local INFO counters report fixed outcomes on the first event after a minute when logging permits. Categories include hits, attempts, joins, stale responses, suppression, quota, rate, permission, timeout, transport, invalid payloads and upstream 5xx. They do not identify channels or users.

#### Offline attempt comparison

Flask test clients against a4dbf0d and the changed handler, mocked HTTP, independent cold state per scenario, monotonic seconds. No live credentials or upstream calls required.

| Scenario | Before | After |
| --- | ---: | ---: |
| A three times | 3 | 1 |
| Four concurrent A calls | 4 | 1 |
| A, B, A | 3 | 2 |
| Three ordinary permission 403s within backoff | 3 | 1 |
| Three timeouts within backoff | 3 | 1 |
| Success at seconds 0, 3599 and 3600 | 3 | 2 |
| Success then timeouts at 3600, 3601 and 86400 | 4 | 3 |

The final scenario returned 200/500/500/500 before and 200/200/200/503 after. The 23 to 11 attempt comparison is a fixture result. No production reduction is established. After deployment verify successful card rendering, attempts per thousand requests, error categories and quota across comparable Pacific days.


### Phase 1 sampling results and billing recheck — December 23

The existing seven-day monitoring thread concluded its planned collection window at 19:10 UTC on December 23 and stopped its sampling automation. It classified **7,425** anonymous samples, assigning each to one category:

| Category | Samples | Share |
| --- | ---: | ---: |
| Automation passing middleware | 1,585 | 21.3% |
| Static-looking requests | 556 | 7.5% |
| Redirects | 522 | 7.0% |
| Rewrites | 19 | 0.3% |
| Prefetch | 4 | 0.05% |
| Remaining traffic | 4,739 | 63.8% |

The rolling project HTTP chart peaked at 242,081 requests in one hour on December 19 (about 39× the weekly hourly median). Search and unclassified browser-like requests dominated corresponding edge samples; this is not proof of bot identity or of the exact source of the spike. Static-looking requests are candidates for safe bypass only after path verification; redirects and self-reported automation are not necessarily waste. The first 35 minutes lost detailed classifications (approximately nine samples); the remainder was reconstructed within log retention. Prefetch is low priority based on the sampled markers. No production change was made during final collection.

At the scheduled cutoff, Netlify's dashboard showed 752K/2M invocations (37.6%). A read-only billing recheck December 23 at approximately 18:33 Vancouver showed 779K edge requests (39%) and 865K serverless requests, team-wide. Daily edge data through December 22: 49K, 86K, 197K, 87K, 151K, 130K, 79K (rounded, reporting days Dec 16–22). The user's separate email reports the 50% threshold; the dashboard omits December 23 edge usage, so the meters cannot yet be reconciled. Do not treat the 779K as real-time or prove an overage. The account is confirmed Legacy Pro, 2M monthly edge invocations; [Netlify's Legacy pricing table](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/legacy-pricing-plans/) lists $2 per extra million. Prefer safe targeted optimization over a plan upgrade.

Next priorities: investigate search/channel/watch automation and residual HTTP bursts, verify additional static asset bypass candidates and Classic iOS reload fix, then compare matched settled billing windows. Do not broadly block crawler or browser traffic without a reproducible signature and routing/security regression checks. Phase 1 collection has ended, but burst attribution remains open.

### December 23 follow-up — where to look first

**Web serverless usage warrants a separate SPEC-108 review.** [Project Functions](https://app.netlify.com/projects/language-player/functions) showed 896,675 calls and 54 hours of runtime for the current cycle at the 18:39 local update (about 217 ms per call). The project lists one Next.js Server Handler. Its usage tab gives no route split. This newer site count exceeds the earlier team snapshot, so compare again after both meters settle. Edge samples exclude API routes and cannot attribute serverless calls.

1. **Search, channel and watch.** Together these account for 906 of 1,585 automation passes (12.2% of all samples). Search had 454, including 451 with neither document nor RSC markers. Channel had 290 (172 documents) and watch 162 (138 documents). The agent label comes from a user-agent pattern. At the December 19 15:00 UTC peak, 219 of 566 samples were browser-like search passes and 232 browser-like other passes. Blocking recognized automation would miss both groups. Keep language validation, Classic redirects and guest limits intact.
2. **Test redundant navigation first.** The search page calls `router.replace` even when opening a link with the same query. Its ref already guards duplicate auto-search. Compare document, RSC and API counts on a direct query link, resubmit and changed query. Skip identical replacements only if a redundant request reproduces. Verify tag links and back navigation. For channel and watch, repeat public GETs within the existing one-hour cache lifetime and inspect CDN hits across identical and changed language/page keys. Both handlers already use `cachedJson`. Check misses before changing cache rules. Neither mechanism is proven to explain the burst.
3. **Static paths.** All 556 fell in `static/other`. The classifier accepts file suffixes even on missing files and dotted page paths. The matcher already covers the current public inventory, including the sole avatar. No additional shipped file was identified. Require a specific recurring path and verify its status and routing before adding an exact exclusion.
4. **Redirects.** Of 522 redirects, 442 had route `other`. The sample lacks destinations and client continuity. A Classic v2 Capacitor reload is a client navigation and need not generate a redirect. Keep the production checks above open. Test the cookie and reload count directly before attributing any savings.

These counts describe exposure. No avoidable volume is confirmed. Sampling remains closed.

### Bounded follow-up checks — search and API cache

**Local development only.** Two fresh Chromium sessions used the existing port 3000 server with external traffic blocked and empty search responses stubbed. Counts below cover the search page and search API only. Each submission used Enter.

| Action | Document 200 | Next.js RSC 200 | Stubbed search calls |
| --- | ---: | ---: | ---: |
| Open hello query directly | 1 | 0 | 0 |
| Submit unchanged hello | 0 | 1 | 1 |
| Change to world and submit | 0 | 1 | 1 |
| Open encoded #news directly | 1 | 0 | 0 |
| Submit unchanged #news | 0 | 1 | 1 |

Both links populated the input but did not auto-search within 2.5 s (title) or 4.5 s (tag). The [search page](../../apps/web/src/app/%5Bl1%5D/%5Bl2%5D/search/page.tsx) marks the query handled before its 100 ms timer fires. Effect cleanup can cancel the timer while leaving that marker set. Test effect replay and cancellation, then mark handled only when search starts. Separately skip router replacement for an unchanged path and query while preserving explicit search, other parameters, tags and history. Require one search on direct load and no RSC on identical resubmit. Verify on an existing production-like preview before claiming savings. Development RSC behavior cannot explain the weekly burst by itself.

**Production API checks.** Eight anonymous GETs returned 200. For video detail the sequence was Japanese, Japanese, Chinese, Japanese (20, 20, 0, 20 subtitle lines). For the associated Japanese channel it was pages 1, 1, 2, 1 at 24 items each. Both sequences showed the same Cache-Status pattern:

1. Durable URI miss and edge miss, stored.
2. Edge hit, TTL 3600.
3. Durable vary miss and edge miss, stored with a different body.
4. Edge hit, TTL 3599, byte-identical to the first body.

Both returned public Cache-Control. Netlify-Vary included l2 for video and l2, page and page_size for channel. The tested keys separated correctly. Keep current cache rules. These checks cover API JSON only, exclude middleware by matcher and cannot establish the fleet hit rate, HTML caching or serverless attribution. Existing SearchField and static path suites passed (15 tests).

### December 19 spike retrospective

Read-only check December 24 UTC. Compare full hours starting 15:00 and 17:00 UTC on December 19. The latter follows the burst and is close to the earlier 5,494 HTTP hourly median. Netlify displayed PDT (UTC−7, 08:00 and 10:00), while the API host access log explicitly used −0800 (07:00 and 09:00). No deployment was listed between these hours.

| Independent measurements | Peak | Control |
| --- | ---: | ---: |
| Netlify web HTTP | 242,081 | 4,998 |
| Web serverless success + error | 85,678 + 2 | 3,018 + 0 |
| Retained 1% edge samples | 566 | 24 |
| API host access entries | 52,385 | 3,634 |
| Host 2xx / 4xx / 5xx | 48,250 / 360 / 3,775 | 3,591 / 17 / 26 |
| Web referrer / absent / other | 38,194 / 13,710 / 481 | 2,555 / 393 / 686 |
| OPTIONS across routes | 8,612 | 484 |
| translate_array (including OPTIONS) | 14,153 | 549 |
| videos / recommend-videos | 7,159 / 6,041 | 220 / 35 |
| dictionary / lemmatize-video-normalized | 5,785 / 4,042 | 421 / 166 |
| channel-info / difficulty-profiles | 3,947 / 3,921 | 23 / 7 |
| search-videos | 0 | 0 |

Counts overlap across rows. API host totals include requests intercepted before Flask. Browser-like search, other and watch passes accounted for 219, 232 and 81 peak samples respectively. Search-page traffic did not translate into observed title searches. The watch page loads a channel card and the simultaneous growth in video, recommendation, translation and language processing calls is consistent with watch pages executing client code. Of 14,153 translation requests, 8,815 were POST and 5,338 OPTIONS. Web-referred requests spanned 3,890 logged source addresses (control 138). Web-referred channel lookups spanned 3,377 (control 6), at most four per address. Shared proxies, changing addresses and spoofable headers prevent identifying users or bots. A single stable source retrying cannot explain that distribution. No evidence links the burst to Classic reloads.

**Actionable failure.** channel-info contributed 3,706 of 3,775 host 5xx responses, including 3,703 HTTP 500s. All 23 control calls also failed. The peak had 1,093 distinct channel lookup request variants. The [watch card](../../apps/web/src/components/video/youtube-channel-card.tsx) fetches Flask directly. The checked-out Flask handler calls YouTube without an explicit timeout and converts exceptions to 500. Check upstream quota and sanitized error categories first. Avoid returning exception text that may contain credentials. Consider reusing existing channel metadata, coalescing identical requests and caching successful public results. No upstream failure reason or direct Netlify savings established.

**Evidence limits and next capture**

- [Security](https://app.netlify.com/projects/language-player/security) showed seven days, no blocked count and no connected drain. [Function Metrics](https://app.netlify.com/projects/language-player/metrics/functions) provided hourly bars. Series sums matched 904,093 calls including 374 errors. Hour indices use chart start and interval because accessibility labels repeated the current date. Both seven-day log pickers reached December 19. Hour queries displayed up to 200 rows. Visible serverless rows showed duration records without route attribution. Use the previously subdivided edge counts. [Legacy Observability](https://docs.netlify.com/manage/monitoring/observability/overview/) offers only a recent preview. No full historical request trace was available. The [drain](https://docs.netlify.com/manage/monitoring/log-drains/) sales option would require separate approval and cannot backfill.
- DreamHost site logs had seven dated access rotations (Dec 16–22) plus current, an observed window only. The separate nginx access file was empty and the Gunicorn journal denied access. Site error logs contained 814 vs 4 WAF-related lines including 211 vs 0 denial markers assuming host local time. Lines can repeat per request. Only one peak marker mentioned channel-info. No separate WAF audit stream verified.
- Supabase dashboard required login and the management logs API returned 401. No API gateway, PostgREST, Auth service, database log or historical CPU series verified. Read-only PostgreSQL showed UTC, an empty Auth audit table and pg_stat_statements last reset August 5. Cumulative statements and transactions cannot reconstruct the hour. Empty audit storage does not imply no authentication. [Published retention](https://supabase.com/pricing) is one day Free, seven days Pro and 28 days Team. Actual plan unverified. Sign in promptly and compare both UTC windows in Logs Explorer before expiry. Group by service, method, status and coarse caller class only. Cache hits can skip the database, direct SQL bypasses PostgREST and one API request may execute multiple statements.
- For another spike, compare existing dashboards immediately with on-host five-minute UTC counts by allowlisted route, status, method and referrer class. Keep only aggregates, suppress small groups and expire after 30 days. No paid service needed for manual review. If approved later, count outbound calls and cache outcomes per serverless route and sanitized upstream failures per Flask route. Never retain request bodies, full URLs, tokens or source addresses. No new collection was enabled.

### Channel metadata failure follow-up

**Observed.** Read-only aggregation on the production API host used the explicit −0800 offset and counted GETs to channel-info. The December 19 15:00 UTC peak had 239 HTTP 200, 3,703 HTTP 500, three 502, one 418 and one 429. The first five minutes had 183 successes and 155 HTTP 500s. By 15:20–15:25 there were zero successes and 417 HTTP 500s. At 17:00–18:00 UTC all 23 calls returned 500. A recent completed hour (December 24 01:00–02:00 UTC) had 124 successes and one 404. The failure recurs but is intermittent.

| Pacific date before midnight | 23:00 hour, 200 / 500 | Following 00:00 hour, 200 / 500 |
| --- | ---: | ---: |
| Dec 18 | 0 / 4 | 21 / 0 |
| Dec 19 | 0 / 3 | 12 / 0 |
| Dec 20 | 16 / 0 | 17 / 0 |
| Dec 21 | 0 / 50 | 11 / 0 |
| Dec 22 | 1 / 15 | 22 / 0 |

**Inference.** [Daily quota resets at Pacific midnight](https://developers.google.com/youtube/data/determine_quota_cost). The repeated recovery makes quota exhaustion plausible. HTTP 500 and response size cannot identify Google's status or [error reason](https://developers.google.com/youtube/data/reference/rest/v3/errors). The single host 429 does not establish upstream throttling. No quota reason or channel upstream error appeared in the checked site error logs, dated small application logs or bounded tails of two large logs. Journal access was denied. No configured Google Cloud CLI credentials or monitoring connector were available. Historical upstream status and project quota consumption remain unverified.

**Mechanism.** Both watch cards fetch on mount or channel change. Their cleanup ignores late responses. Neither contains an explicit retry loop. The deployed handler makes a synchronous YouTube channels.list call per valid lookup without a local cache or explicit timeout and converts exceptions to 500. Peak 500s covered 1,066 distinct request variants, at most 17 per variant. Repeated lookups across visitors create opportunities for reuse, but do not establish client retries. There were 3,377 distinct logged source addresses across 3,937 web-referred calls, with at most four calls per address. The watch traffic can amplify upstream consumption. Nothing establishes the reverse causal link to the Netlify spike.

**Proposed order, pending approval**

1. Remove exception strings from public errors. The upstream URL can include a credential. Review embedded keys, restrictions and rotation with the owner. Never record full exception text or upstream URLs.
2. Compare Google Cloud YouTube Data API project quota and response classes for the hours above. Include other methods sharing the quota. If permitted, count only allowlisted reasons (quota, rate, permission, timeout, upstream 5xx, other), outbound attempts, latency buckets and cache outcomes per UTC interval.
3. Prefer known public channel metadata, coalesce concurrent misses, cache successes and set bounded timeouts. Serve stale public data or omit the optional card on failure. Only suppress until reset on confirmed daily exhaustion. Test with mocked upstream responses, including quota and unrelated 403s, before rollout. Compare upstream attempts per 1,000 card requests, 5xx rate and metadata availability across equivalent traffic windows. Track Netlify calls separately.

### Registration comparison for the December 19 burst

The 15:00 UTC hour recorded 242,081 HTTP requests and zero registrations. The 17:00 UTC control recorded 4,998 requests and two registrations. The full 12:00–17:00 UTC burst recorded 603,141 requests and five registrations. Daily UTC registrations for December 16–22 were 36, 29, 23, 25, 34, 63 and 78 respectively. Counts follow SPEC-100, excluding deleted and migrated accounts. They include all clients. Requests include assets and repeat calls, so these numbers cannot provide visitor conversion rates or prove automation.

For private reconciliation, compare positive payment ledger events by occurrence time, currency and billing reason. Separate renewals from checkout and verify store proceeds independently. A subscription grant is not evidence of cash received. No visitor linkage or attribution window was available. Financial totals remain outside the repository.
