# ADR-0072 — Separate delegated study from live page control

## Metadata

- **Date** 2027-01-02
- **Status** Proposed for isolated implementation under SPEC-165

## Decision

The public Review bearer remains short-lived and tied to one live page.
Its heartbeat is a safety condition. Extending it or handing out a login
JWT would give the wrong lifetime or authority for tab-free study.

Use a separate protected MCP resource with discoverable authorization
metadata and pre-registered clients. Follow [MCP HTTP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)
and [OAuth security best practice](https://www.rfc-editor.org/rfc/rfc9700).
Require HTTPS outside loopback, exact registered redirect, explicit browser
consent under the existing account, state binding and authorization code
with S256 PKCE. Bind one-use short-lived code to client, redirect, challenge,
resource, owner, L1/L2 and approved scopes. Reject unknown or expanded
scopes and enforce the audience at exchange and use. Start with expiring
opaque access and reauthorization. No refresh, user password flow, open
registration, URL bearer, third-party callback fetch or token passthrough.

Flask owns grant transactions and denial by default. Persist only digests
of random secrets. Check expiry, revocation, account eligibility, current
entitlement and scope for every operation. Use the existing transaction-local
non-bypass role and owner RLS. No arbitrary authenticated proxy or new client
database access. No auth data in logs, analytics or shared caches. Show
connected clients and revoke independently of any page heartbeat.

A page can expose only the explicitly paired resource through a typed
receiver. Switching requires fresh state and permission. Preserve one
existing SRS store, one player, one reader and the study interval union.
No new paid service. Until isolated authorization, RLS, revocation and
client interoperability tests pass, keep detached access off and label
the released connector as requiring the open Review page.

## Follow-up: durable, tab-independent review

The learner's January 1 request supersedes the initial short-lived read-only
pilot as the target: renewable, individually revocable grants should support
server-backed review without an open tab. A temporary browser capability
continues to authorize only that browser, not account-wide access. A new
write scope requires distinct informed consent, resource/client/language
binding, exact receipt semantics and isolated account-boundary tests before
rollout. Access expiry should not force another interactive sign-in while
a valid refresh grant exists.
