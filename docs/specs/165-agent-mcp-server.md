# SPEC-165 — Language Player MCP server

- **Status:** Draft / under discussion; no implementation or deployment approved.
- **Created:** 2027-01-01
- **Related:** [SPEC-066 — SRS review](066-srs-review-page.md), [SPEC-034 — saved words](034-saved-words-supabase-migration.md), [ADR-0023 — authentication](../adr/0023-proxy-supabase-auth-through-flask.md).

## Goal

Enable learners to use Language Player through external agents, including hands-free voice study. Aim for **intent parity**, not screen or button parity. Language Player remains the source of truth for learner data, entitlements and scheduling.

## Proposed first tools

| Tool | Purpose |
| --- | --- |
| `get_review_summary` | Due count, next review and progress for a language pair. |
| `start_review` | Begin a resumable review session using the existing deck rules. |
| `get_review_card` | Get the current card, context, choices and source; withhold the answer until requested. |
| `submit_review_answer` | Check recall and return feedback and available rating options. |
| `rate_review_card` | Apply Again/Hard/Good/Easy using existing FSRS; return next due date and prevent duplicate writes. |

The agent can read the target first, speak the context slowly, accept natural-language answers, explain the meaning, and rate recall based on actual understanding rather than conversation duration.

## Boundaries and rollout

- Prototype locally with synthetic cards and MCP Inspector. Later explore a remote HTTPS MCP endpoint with user-authorized access, narrow read/write scopes, server-side ownership checks and revocation; no raw database access or credentials exposed to agents.
- Reuse existing web/mobile review logic, limits and data; do not invent a second review scheduler. Support interruptions, retries, explicit rating and undo semantics consistently with SPEC-066.
- Verify the whole workflow in a real agent/voice client before pilot deployment. Later consider content search, saved vocabulary and study progress; defer broader feature parity, architecture and hosting decisions.
