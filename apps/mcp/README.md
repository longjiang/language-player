# Language Player MCP pilot (SPEC-165)

A separate Netlify project using a stateless HTTP MCP transport, strong-consistency compare-and-set synthetic state, and the existing shared FSRS scheduler. Only the bearer-protected synthetic review tools run. `demo` and `qa` decks are separate. No real learner data, OAuth, production API, or public connector. The test secret lives outside source control. A successful tool response must not be cached. This is not a production deployment.

The Netlify function imports the transport-independent tool implementation in `src/review.ts`. For a local dev/deploy, install declared dependencies in the workspace; manual staging uses the preinstalled SDK and Netlify CLI caches in the isolated development worktree. Deploy only to the separate pilot project after authorization.

### Local paired display

The local synthetic host exposes `/mcp` and an opt-in `/display` over loopback only. The display receives versioned answer-safe review snapshots on saved changes and reconnect. It accepts only the separate pairing secret and cannot execute arbitrary code or navigate other tabs. Fixed media events demonstrate the player control contract; actual embedded playback requires a learner click and browser compatibility. Never deploy this loopback demo as a public relay.

### Local account check

Run `python3.10 apps/mcp/scripts/owner-login.py YOUR_ACCOUNT_EMAIL` privately from this checkout. The named LanguagePlayer-MCP client posts directly to the supported login path and refuses redirects. The password is prompted locally. Only the short-lived access session is retained outside the checkout. Never paste it into an MCP client. Use `node apps/mcp/scripts/local.mjs owner-read YOUR_ACCOUNT_EMAIL` for Spanish counts only.
