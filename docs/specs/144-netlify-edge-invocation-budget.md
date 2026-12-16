# SPEC-144: Netlify Edge Function invocation budget

## Metadata

- **Spec ID**: SPEC-144
- **Feature**: Attribute and reduce Next.js middleware requests on languageplayer.io
- **Status**: draft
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

## Phased action plan

Run each change separately. Record the deployed revision, reporting timezone, complete dates, traffic mix and before/after counts here. Skip phases whose measured opportunity is negligible. Stop adding mitigations once the budget holds.

### Phase 1 — Attribute requests before changing behavior

- [ ] Record seven complete days of team web, edge and serverless totals and project HTTP totals. Recheck late data after rollover. Mark deploys and bursts separately.
- [ ] Before any proxy return, sample 1% of invocations uniformly. Emit one structured event through the gated `[LP Web]` info logger with a temporary opt-in switch and expiry. Classify route family, static asset group, request kind (document, RSC, other), prefetch marker, coarse agent class and response decision (pass, redirect, rewrite). Keep unknowns. A crawler label is self-reported.
- [ ] Never record raw URLs, search terms, user agents, IPs, cookies, headers, identifiers or tokens. Verify synthetic requests appear in the deployed logs and confirm retention and truncation limits before extrapolating. Export only aggregate counts daily. Disable sampling after comparison.
- [ ] Compare ordinary and peak hours. Rank groups by estimated avoidable invocations, show sample sizes and avoid double-counting overlapping categories. If logs are incomplete or no burst recurs, report that limitation and leave the burst cause open.

**Exit when** a reproducible request class has measurable volume and a safe intervention. If attribution fails, first check deployed matcher coverage and log delivery. Do not block traffic based on the chart alone.

### Phase 2 — Avoid unnecessary middleware execution

- [ ] Test exact public paths and directory boundaries against the deployed matcher. Start with measured traffic under `/img/`, `/fonts/`, `/mock-apps/` and verified root assets. Exclude only paths proven to need no cookie, redirect, locale or access decision. Avoid a blanket extension rule for dotted words and slugs.
- [ ] Preserve existing API/CDN bypasses. Review redirects separately. Move only unconditional, equivalent redirects to [Netlify configuration](../../netlify.toml) after proving rule order, status, query handling and edge bypass. Keep cookie-dependent Classic routing intact.
- [ ] Test positive and negative matcher cases, then compare identical request sets on a deploy preview. Verify assets return the same status, content type and cache headers with no proxy execution using deterministic preview diagnostics.

**Exit when** verified bypasses disappear from middleware traffic and the routing checks below pass. Revert the matcher or redirect change if any protected route bypasses a decision.

### Phase 3 — Reduce speculative navigation where measured

- [ ] If prefetch is material, reproduce a fixed Explore or channel grid scroll without clicks in a production-mode preview. Identify the actual links issuing requests. Compare with `prefetch={false}` on those links only. Keep intentional header and primary navigation prefetch.
- [ ] Repeat with fresh browser profiles, the same viewport, network, content and scroll distance. Count requests and measure click-to-visible-content p75 over at least 30 navigations per variant. Verify guest counters and login redirects on both scroll and click.

**Exit when** speculative requests fall and p75 increases by no more than 100 ms (proposed tolerance). Restore link defaults if the benefit is negligible or navigation regresses.

### Phase 4 — Investigate residual bursts

- [ ] Separate repeated redirects, client retries, internal jobs and crawler-like patterns. Fix confirmed first-party loops at their source. Check that a suspected automated client can be distinguished from legitimate learners and search engines.
- [ ] For confirmed excessive automation, assess a narrowly scoped upstream rule. Verify availability, cost and execution before the edge handler. Review expected matches in observation mode if available. Obtain approval before production enforcement. Preserve verified search crawlers and avoid broad agent or country blocks.
- [ ] Monitor unexpected 403/429 responses, indexing and login failures. Disable the rule immediately on legitimate traffic impact. A rejection inside the proxy still invokes it.

### Phase 5 — Verify the budget and close

- [ ] Compare matched seven-day windows including spikes. Report both absolute totals and edge invocations per 1,000 team HTTP requests. Check per-site serverless calls and runtime for displaced work. Investigate any rise under SPEC-108.
- [ ] After one complete, settled billing cycle, record whether usage stayed below 2M and whether the 1.6M target held. If either misses, quantify the gap and reopen the largest supported opportunity. Remove temporary diagnostics and document retained controls in ARCH-029.

## Regression checks for each rollout

- [ ] Verify anonymous and signed-in visits, guest limits, protected routes, callback URLs, affiliate attribution, Classic cookies, valid and invalid language pairs, deep links, dotted dictionary terms, 404s, robots and sitemaps.
- [ ] Confirm cached language shells still serve the correct locale and no personalized data crosses sessions. Verify API, thumbnail and glyph-font requests retain their existing behavior.
- [ ] Run relevant unit tests, workspace typecheck, changed-file lint and docs checks. Follow AGENTS.md build consent for routing changes. Use a matching existing preview when available. Record the previous deploy for rollback.

This work affects Netlify web delivery only. Native mobile and Classic clients require no implementation changes. Preserve existing shared links and Flask contracts.
