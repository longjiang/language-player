# SPEC-144: Netlify Edge Function invocation budget

## Metadata

- **Spec ID**: SPEC-144
- **Feature**: Attribute and reduce Next.js middleware requests on languageplayer.io
- **Status**: in-progress
- **Created**: 2026-12-16
- **ROADMAP Phase**: Cross-cutting (web deployment and operating costs)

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
