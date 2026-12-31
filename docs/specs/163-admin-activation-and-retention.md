# SPEC-163 — Admin activation and retention

## Metadata

- **Spec ID:** SPEC-163
- **Created:** 2026-12-30
- **Status:** Implemented locally, pending migration and deployment
- **ROADMAP Phase:** Phase 10, Admin Console
- **Related:** [SPEC-100 — Signup and revenue analytics](100-admin-signup-analytics.md), [SPEC-157 — Study time intervals](157-study-time-intervals.md)

## Signup cohorts

Admin Analytics gets a separate rolling table for the current UTC signup week
and 12 prior weeks. Its range is independent of the daily revenue/signup chart.
Week starts Monday. Begin Dec 29 UTC, the first full day after general
collection (SPEC-157 §13). Label the shortened first cohort by its actual start.
Include undeleted auth signups without a legacy mapping, including accounts
with no study. This measures recorded activity across the signup population.
There is no reliable compatibility flag for silent clients. Never infer churn
from missing coverage. Resets, deletions and delayed sync can revise history.

## Measurement windows

For each account, clip disjoint SPEC-157 study-day segments to elapsed 24-hour
windows from creation. Count at least 60,000 ms total within each window.
Activation is [0,7), week one [7,14), month one [28,35). Show counts and rates
among all signups (later windows include late starters), plus the intersection
with activated accounts divided by activated accounts. Withhold each column
until the entire cohort has that follow-up, conservatively using the next
Monday plus 7, 14 or 35 days. Zero denominators and pending windows display
a dash. A mature zero numerator displays 0%. Current signup counts are partial.

## Filters and privacy

Platform and target language filter study segments in every window, never
signups. Acquisition filters signups by recorded survey category, including
unknown. Offer observed survey categories and languages alongside the four supported platforms. No content, user identifiers, free
text, new telemetry or GA joins. ADR-0032 and SPEC-161 remain unchanged.
GET /admin/analytics/retention accepts optional platform, language, acquisition.
Return aggregate JSON only through the existing verified-admin Flask blueprint
and a restricted, admin-checked SQL function. Deploy migration before Flask,
then admin. No change to owner RLS. Failure must show retry, never false zeros.

## Review and verification

Check activation and week one weekly, month one monthly. Establish six to
eight weeks of baseline before setting targets. Compare mature weeks around
releases with identical filters and coverage. Verify exact thresholds, midnight
and window crossings, no-study accounts, import exclusion, partial follow-up,
filter denominators, permission denial and empty/error states.

## Implementation and rollout

Local implementation only. Apply `supabase/migrations/202612310001_admin_retention.sql`
with the migration owner, then deploy the Flask retention endpoint in
`routes/admin_analytics.py` and release Admin. Verify anonymous and ordinary accounts
are denied, then compare the first admin row with an independent aggregate.
The function requires the existing verified JWT admin check and reads only
the study-day projection. Test in isolation with the commands at the top of
`supabase/tests/admin_retention.mjs`. Never run the fixture SQL against live data.

For the Dec 29–Jan 3 cohort the three columns mature Jan 11, Jan 18 and
Feb 8, 2027 UTC. The first full signup week starts Jan 4 and matures one
week later for each measure. Review changes in coverage before comparing
to the historical watch/save proxy, which uses a different event definition.
