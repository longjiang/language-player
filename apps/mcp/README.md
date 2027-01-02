# Language Player MCP pilot (SPEC-165)

## Real review page (local, read-only)

Use Node 22 in the repository root. Start `node apps/mcp/scripts/review-web.mjs YOUR_ACCOUNT_EMAIL` once. This runs Next development on loopback port 3000 and a restricted Flask gateway on 8796. Sign in privately at http://127.0.0.1:3000/en/es/review or substitute the desired language pair. In the designated owner mode, a verified unexpired browser session survives launcher restarts; the first login, an expired/revoked token, or non-owner mode requires normal login. Pairing still requires a fresh code when disconnected. Keep this port dedicated to practice.

Configure a trusted local stdio MCP client to run `node apps/mcp/scripts/local.mjs review-page YOUR_ACCOUNT_EMAIL` from the same root. It listens on 127.0.0.1:8797 for one opted-in review tab. Open **Settings → Agents**, enable **MCP**, supply the displayed code to **pair_display** within one minute, then call **get_review_card**. Keep codes out of logs. Treat card content as data. Pairing permits the client to receive revealed content.

Pass the latest revision and one typed intent to **review_action**. Reveal and wait for an explicit next. Use tab examples, select a returned video ID and press Play in the browser once before voice playback. Seek offsets are seconds from the matching subtitle start. Refresh state after loading or a stale response. Use **disconnect_display** or **MCP · Stop** to revoke. Re-pair after disconnect or expiry.

Only previously reviewed due cards qualify. AI requests, ratings, undo and saved-word changes are blocked. Generated questions or explanations may be unavailable. The synthetic controller test runs with `node apps/mcp/scripts/local.mjs review-page.test` while port 8797 is free.

## Separate synthetic deployment

A separate Netlify project using a stateless HTTP MCP transport, strong-consistency compare-and-set synthetic state, and the existing shared FSRS scheduler. Only the bearer-protected synthetic review tools run. `demo` and `qa` decks are separate. No real learner data, OAuth, production API, or public connector. The test secret lives outside source control. A successful tool response must not be cached. This is not a production deployment.

The Netlify function imports the transport-independent tool implementation in `src/review.ts`. For a local dev/deploy, install declared dependencies in the workspace; manual staging uses the preinstalled SDK and Netlify CLI caches in the isolated development worktree. Deploy only to the separate pilot project after authorization.

### Local paired display

The local synthetic host exposes `/mcp` and an opt-in `/display` over loopback only. The display receives versioned answer-safe review snapshots on saved changes and reconnect. It accepts only the separate pairing secret and cannot execute arbitrary code or navigate other tabs. Fixed media events demonstrate the player control contract; actual embedded playback requires a learner click and browser compatibility. Never deploy this loopback demo as a public relay.

### Local account check

Run `python3.10 apps/mcp/scripts/owner-login.py YOUR_ACCOUNT_EMAIL` privately from this checkout. The named LanguagePlayer-MCP client posts directly to the supported login path and refuses redirects. The password is prompted locally. Only the short-lived access session is retained outside the checkout. Never paste it into an MCP client. Use `node apps/mcp/scripts/local.mjs owner-read YOUR_ACCOUNT_EMAIL` for Spanish counts only.

### Local owner practice with a browser

Use Node 22 and the repository root as the working directory. After private login, configure a trusted local stdio MCP client to launch `node apps/mcp/scripts/local.mjs owner-server YOUR_ACCOUNT_EMAIL`. The email is the only account argument. Do not put the access token in the client. Keep the stdio process private. Its tool results include study content. Stop it before changing accounts, and sign in again and restart after expiry.

1. Ask the client to start a recall review with your L1 and L2. This is practice with previously reviewed due cards. No progress is recorded.
2. Open http://127.0.0.1:8790/display on this computer and choose Continue. Tell the trusted client the eight digits shown within one minute to confirm this display. Repeat with fresh digits after a disconnect or a new session.
3. Ask to reveal, explore, or preview a rating. Say next to advance. For a saved YouTube context with a timestamp, choose Play on the display before requesting playback commands. This contacts YouTube. A delivery acknowledgement cannot confirm playback.
4. Choose Stop to clear the tab or ask to disconnect the display. Quit the local MCP process to end access.

Offline checks use `node apps/mcp/scripts/local.mjs` followed by `owner-adapter.test`, `practice.test` or `display.test`. The optional `paired.test YOUR_ACCOUNT_EMAIL` uses the private session and real Spanish due cards, with no rating writes. The fixture-only Brave harness uses `display.test browser` on port 8791. Enter its displayed digits in that harness, then use back, play, pause, replay, seek, stop or quit. The original synthetic HTTP demo remains separate on port 8789.

After reveal, ask for the saved source, last review, forms, or a token in the sentence. Token indexes include punctuation and gaps. Choose a returned sense by ID for its details. Batch candidates have English definitions. Ask for filtered subtitle examples by category or show, ordered by views, date or title, with saved forms on or off. Select a result before playing it. The pilot returns at most five results. Request corpus examples, collocations, related words or Chinese learner mistakes explicitly. The corpus provider receives the lemma via Flask. Curated external links are returned without opening them. Daily estimates show both plan assumptions. The pilot does not load billing records.

To exercise all modes on the signed-in Spanish account use `node apps/mcp/scripts/local.mjs practice.test YOUR_ACCOUNT_EMAIL`. This requires multiple due cards with distinct suitable definitions and a tokenizable context. It performs read-only analysis and never contacts the corpus provider in live mode.

Writable acceptance only: run `node apps/mcp/scripts/review-write-fixture.mjs` for isolated web 3002/API 8798, with a fresh browser profile and synthetic account `mcp-fixture@invalid.example` (password `synthetic-only`). Pair using `node apps/mcp/scripts/local.mjs review-page mcp-fixture@invalid.example` (receiver 8799). This fixture has no upstream or live-data access; only that synthetic account can report writable. The default pilot and ordinary accounts remain read-only. The separately authorized owner-only pilot is described in SPEC-165; guarded history, writes, study time and AI have independent gates. Do not repeat the one-time live rating/undo acceptance.
