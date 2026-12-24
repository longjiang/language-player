# ADR-0065 — Run Web Reader searches through Flask

**Date**: 2026-12-17
**Status**: accepted
**Related**: [SPEC-145](../specs/145-web-reader-search.md), ADR-0052, ADR-0063

## Decision

Use the [DeepSeek Search API](https://api-docs.deepseek.com/guides/search/)
from Flask with the existing DEEPSEEK_API_KEY. A direct search returns ranked
links and snippets without a generated answer. Append the learning language
filter. Send no user ID, location or credentials from the learner to DeepSeek.
Both clients use authenticatedFetch. All signed-in accounts can search.

Share a 24-hour SQLite cache across workers on the same host under the backend
cache directory. Hash a cache version, language and query for the key. As of 2026-12-24,
request up to 50 result cards once (the documented provider maximum; no
cursor and same per-request price), share that cache across web and older
clients, and slice to the requested limit (legacy default 10). Store display fields only.
Limit uncached requests to 15 per account per minute. Cache hits still require
authentication. Expired rows are pruned on writes. Separate hosts have separate
caches and limits.

## Consequences

Direct client calls would expose the provider secret. Fetching every result to
extract images adds latency and visits pages the learner did not select. Use
provider images when available. For availability (not image discovery), the
clients may run the existing reader proxy for the leading three results and
later results that stay in view, with bounded concurrency and a short initial
display deadline (SPEC-145). Do not add a search-provider request or fetch every
result eagerly.
