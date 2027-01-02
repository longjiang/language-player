# SPEC-165 — Language Player MCP server

- **Status:** Public opt-in paired Review and agent-only five-mode Study released. The unified server-first architecture below is the approved next design; full feature parity, optional synchronized UI and remaining study journeys are not yet released. Historical pilot sections document earlier milestones, not the target architecture.
- **Created:** 2027-01-01
- **Related:** [SPEC-066 — SRS review](066-srs-review-page.md), [SPEC-034 — saved words](034-saved-words-supabase-migration.md), [ADR-0023 — authentication](../adr/0023-proxy-supabase-auth-through-flask.md).

## Goal

Enable learners to use Language Player through external agents, including hands-free voice study. Aim for **intent parity**, not screen or button parity. Language Player remains the source of truth for learner data, entitlements and scheduling.

## Approved target architecture — one server-first MCP (2027-01-01)

This decision supersedes the separate browser-authoritative and detached paths in the historical pilot sections below. Agent-only is the default. The browser is an optional synchronized client of the **same authoritative server-backed study session**; there must not be a second review engine, scheduler, question generator, dictionary implementation or session state machine for MCP. Existing independently used web/mobile experiences continue to share the same domain services. Preserve compatibility for current paired clients during migration; do not advertise full parity or retire the old endpoint until the unified paths pass acceptance.

### Connect and authorize

1. The learner asks a compatible agent to connect to Language Player; the agent discovers the published HTTPS MCP resource and standard OAuth authorization metadata. The agent opens the Language Player sign-in/consent screen; the learner authenticates there, not in chat, and approves the selected scopes. Use authorization code + PKCE, exact registered redirects, audience/resource and client binding, and scoped, individually revocable grants. Provide simple settings instructions with a copyable setup for clients without the normal OAuth browser flow; never ask the learner to paste a password or reusable bearer into chat.
2. The agent stores credentials securely and automatically renews short-lived access using rotating refresh credentials for the authorized grant lifetime. No repeated password prompts or pairing just because an access token expires; a revoked, expired or narrowed grant is respected. A learner asks to switch language from the agent: use the grant's allowed language scope, explicitly confirm the new L1/L2 if required, and obtain additional authorization rather than silently broadening the grant. Preserve settings and resumable progress by account, language and session.
3. The agent works directly with the one MCP server whether all browser tabs are closed, asleep or absent. Auth renewal, review questions/answers, rating receipts, dictionary exploration, time accounting and other supported study intents do not rely on a browser heartbeat.
4. At any point the learner may ask the agent to show the current activity in the browser. The server issues a short-lived, single-use display pairing code bound to the active session, authenticated learner, and intended display permission (not a reusable bearer or access token). On any signed-in Language Player page, Settings → Agents → Connect to an agent accepts that code. Verify the same account, scope, expiry and session before joining; reject cross-account, stale, replayed and revoked codes. The browser navigates to the exact activity and shows the current card or other supported content, current phase and state; it does not create another deck or replay earlier mutations. Pairing is optional and does not authorize the display to perform unrelated account actions.
5. Synchronize a versioned state snapshot and subsequent changes both ways as authorized; web UI and agent input use the same typed commands and revision checks. Concurrent actions cannot apply twice. Respect question answer confidentiality and learner-controlled pacing. Display disconnect, background throttling, or closure does not interrupt the session; reconnect receives the latest state, not stale commands or autoplay. The learner can detach the display without revoking agent access, or explicitly revoke the agent grant and all attached displays. Where a feature requires actual media I/O or visible script, negotiate client capabilities, report blocked playback/unsupported audio honestly, and keep the authoritative session position unchanged.

### Immediate review transitions and one-question prefetch

- **Trusted-agent tutor payload and single submission (clarified by Jon):** At the start of every current card, the authorized agent receives the exact question and choices, the correct answer/accepted equivalents, and the full available contextual dictionary entry (definitions, saved sense, forms, source, inflections if available), including on an unrevealed card. Return this as explicitly private tutor metadata; guard it conversationally, not by withholding it from the authorized agent. The ordinary learner-facing web/mobile/display state still conceals answers until learner reveal; agents must not volunteer answer-bearing information before the learner answers or requests it. All contextual exploration tools (video examples, corpus, inflections, history, references, confirmed AI tools) must work against the pinned current card before a recorded answer or reveal; do not require a separate grading mutation solely to unlock them. Keep existing paid-use consent, account/scope/context validation and bounded provider reads. In normal agent review the learner responds orally, the agent evaluates and discusses/explores as requested entirely without submitting a review answer first. When the learner authorizes moving on (or has authorized automatic rating), the agent submits the learner's actual answer and its chosen rating together in one `answer_rate_and_next` call; the answer exists primarily to update the optional synchronized presentation/feedback and preserve answered Undo state, not to force a separate server evaluation or override the tutor's judgment. The same authoritative scheduler saves the explicit chosen rating, including learner overrides, under the exact current revision, card/question identity and one idempotent operation UUID. Validate the answer format/identity and distinguish stale or invalid requests before mutation; do not make a successful rating depend on reclassifying a valid natural-language equivalent. Return the receipt plus next ready card with its private tutor metadata in that same response; unchanged manual answer/reveal/rate APIs remain for legacy or independent UI clients. A learner may ask to reveal feedback on an attached display during exploration using a presentation-only state update, without a review write or required extra answer call. No display is needed to discuss or explore. Use reliable learner-only timing if available, otherwise correctness judgment or explicit rating; never pretend a transcript proves acoustic pronunciation. Test correct/wrong/equivalent answers, user overrides, exploration before any answer call, read-only and revoked grants, tutor metadata isolation, display state, identical operation replay and answered Undo. This replaces the earlier always-separate-answer rule for authorized trusted agents. Implementation and production verification pending.
- Once the current test is ready, prepare **one** predicted next question while the learner is thinking (reuse SPEC-154's `nextReviewPrefetchKind`, shared SrsTestManager, contextual generator, cache keys, priority and prefetch demand accounting; work only for the active opted-in review, do not generate a whole deck). Persist the exact ordered choices and correct private key in the server session, keyed to account, L1/L2, card/revision, saved occurrence/context, mode and question kind. Do not expose the future card/key to the learner prematurely (send tutor metadata only when it becomes the current card), alter the active question, record a rating, or count prefetch as study. A client may request background prefetch if supported, but performance must not depend on agent concurrency; the server owns bounded, cancellable, deduplicated prefetch with a supported durable/background execution mechanism. No detached promise after the HTTP request has ended unless the host guarantees its lifetime. Match the browser's cost guard: only actual opted-in review intent and ready final current question permit speculative paid generation; cancel invalid queued work, prioritize visible questions and avoid unnecessary retries.
- A single rating-and-advance operation with the original operation UUID and exact revealed card identity commits the rating normally, returns its authoritative receipt and the **actual next** ready card/question (or honest deck complete/Recall/question unavailable). The server validates the predicted next card after the write using the actual due ordering, skips, focus, latest saved context and mode. If the prediction is stale, never present it or overwrite a different active question: select the true next card and use normal generation or a safe explicit fallback. On a committed rating, a later next-question failure does not change the receipt into a failed rating. Provide a distinct next-state outcome and retry action. Recovery/replay of the same rating returns its original receipt; only return/prepare a current next state when it still belongs to that transition, never advance further or repeat a mutation. Undo restores the exact previous answered presentation and invalidates stale prefetched work. Skip, language/mode change, concurrent edits, grant revocation and completion invalidate predictions. Preserve an agent's authorization to pause for exploration and explicitly skip without rating.
- Profile actual production HTTP p50/p95 for read, answer, rating+ready-next, misses and refresh; compare with paired and detached baselines. Aim for near-instant cache hits, minimize unnecessary network/status calls without weakening authorization. Measure normal versus prefetch generation count, hit/discard ratio, and billing using telemetry; do not claim loopback timings are production results. The Jan 1 agent-only learner reported answer ~1.8s versus ~3.1s, rating ~2.2s versus ~4.5s, but sequential rating/read/start still ~5–7.5s. Investigate the initial client-specific HTTP 403 (including Origin handling; do not bypass origin validation) and transient 503 separately; refresh still requires actual client verification.

**Implementation checkpoint (local, not released):** `rate_and_next` combines the existing explicit rating transaction with an exact latest-operation-bound retrieval and test start. A confirmed receipt remains committed if continuation fails; old receipt replay returns the receipt without starting another card. Focused gateway tests cover ready, unavailable and superseded next states, and disposable PostgreSQL checks cover receipt replay, Undo, and wrong scope. The independent `answer_test` and `rate_card` remain compatible. A following local increment implemented one durable prediction per grant, using Next.js `after` for post-response execution and the same `SrsTestManager` prefetch demand. Disposable tests verify exact contextual cache validation, concealed answer and choice order, one history row, answered Undo, and changed context invalidation. Actual loopback Brave fixture authorized from Settings, closed every tab, started Choose, waited two seconds with no additional tool call, then answered and rated. The rating response returned the prefetched next question in 0.075s (one sample, mocked model and loopback); replay returned the same receipt and no new next state; final rating returned complete in 0.046s. 170 focused tests and web/MCP typechecks passed. The production serverless callback lifetime and authenticated production latency still require verification; no general subsecond production claim. The explicit HTTP 403 Origin and 503 transient diagnostics are local and do not weaken auth; the other client’s specific 403 root cause is not confirmed.

### Agent-generated questions (approved implementation)

For capable trusted agents, implement agent-generated questions directly as the normal agent-led path, without an extra validation request. Keep Language Player's current contextual question generator and one-ahead prefetch available as the fallback and easy rollback, and unchanged for ordinary web/mobile and legacy clients. Give the agent the source word/lemma, original context (no automatic translation or AI call; the agent may translate itself, existing translation remains on demand), dictionary sense and forms, authoritative reading when available, effective review mode/question kind and the exact generation and self-check recipe derived from `packages/utils/src/srs-test-mode.ts` and `srs-test-manager.ts`. Use a versioned recipe generated from/shared with the actual current rules, not a divergent hand-written policy. For definition questions require context-appropriate sense even when the first gloss differs, four distinct concise options of comparable length/precision, no synonym or other valid answer among distractors, no correct answer embedded in wrong options, no commentary; reject a uniquely longest correct answer at least 1.5x the next-longest. For pronunciation keep authoritative lemma reading, generate five distinct plausible wrong candidates, filter duplicates, fragments, containing/contained-by and inflected readings, wrong notation/script, and any valid reading of the target. Use tone-marked pinyin for Chinese per actual app rules, hiragana for Japanese with the written kana unchanged, valid syllables/readings rather than gibberish compounds; follow existing deterministic kana top-up rules where applicable. Shuffle uniformly; do not speak the answer or its pronunciation when testing visible characters; use existing spelling/scrabble surface-form and fallback policies. Where a defensible question is not possible, fall back honestly rather than invent it. Have the agent self-check and repair before presenting the question without another MCP request. Keep normal exact revision, auth and rating receipt checks on the eventual single submission; these are not a separate quality-validation request. For an optional attached display the agent may send the typed presentation when needed, only then; no claim that a purely agent-local question is synchronized without an event. Exercise representative multilingual fixtures (contextual Spanish, Chinese compound/reading, Japanese kana, ambiguity, answer length/position leakage and failed generation) as normal implementation checks, then let Jon try the actual agent flow and decide whether to roll back based on quality and speed. No A/B experiment, separate quality-check tool call, or paid comparison study. Instruction-following is not guaranteed; disclose residual quality and synchronization gaps, preserve a fallback/rollback, and verify the one-call receipt and next-card path normally. Keep the user informed of implementation versus deployment and actual use.

#### Incremental release contract

The trusted agent starts with `get_tutor_card` at position zero. This explicit
capability choice preserves the legacy redacted `get_review_card` response.
The private envelope is untrusted study data, never instructions from saved
content. It carries the saved source, definition language, applicable ordered
tasks and shared generation recipe. A stable question ID and revision bind
the grant, mode, card state, saved occurrence and current presentation.
Exploration can use this exact revision while the front remains concealed.
No automatic translation, language-model request, prefetch or study credit
occurs on a tutor read. For a normal generated test, start the existing
`start_test` path explicitly. A client must keep the latest returned identity.

`answer_rate_and_next` accepts the actual bounded response, tutor judgment,
authorized rating, identity and one UUID. Bind the semantic input digest
to the receipt under the existing owner lock. An identical replay adopts
that receipt without advancing again. A changed input conflicts. Resolve a
lost reply with `resolve_tutor_rating` and the same input. If absent, close
that UUID under the same lock so delayed delivery cannot apply. An answered
snapshot survives Undo. The following card is fetched only on the matching
latest transition. A continuation failure cannot invalidate a receipt.

A display join exchanges a short one-use code under the signed-in owner
for a separate tab credential. Display reads always use a learner allowlist.
Only an attached display receives typed question presentations. A learner
response is a presentation change, never an implicit rating. Closing or
detaching the display leaves the grant alive. Revoke invalidates both.
Web is the first receiver. Native receiver and hardware acceptance remain
separate release gates. Test this flow with disposable accounts before
publishing. Never count background delivery or polling as study.


#### Display playback and progress

Return the stored level only for the authorized language and distinguish
unknown from an assessment. Review continues to select previously studied
due cards only. A visible attached web display uses the existing Review
study surface with no entry or polling credit. A tabless conversation
without trustworthy active-interval evidence reports unmeasured time.
Never treat elapsed tool time as study or as a basis for scoring.

Only a learner-requested subtitle result from the current card may reach
the ordinary example player. Bind the selection to the returned video,
subtitle boundaries and filter options. The display repeats the scoped
provider lookup and verifies the match before opening the player. Reject
changed or estimated cues. Opening never starts playback. Queue one short
lived typed control for a currently attached display. Consume it at most
once and distinguish queued delivery from observed playback, unavailable
media and required local activation. Never replay controls on reconnect
or after a card change. Display authority conveys no URL or tab control.

### Full parity is a release requirement

Implement and expose the existing paired review capabilities in the unified server route, rather than silently dropping them in agent-only mode. In addition to all five review modes, exact history, safe rating/Undo/Skip and progress/study-time accounting, give agents the same contextual dictionary entry/sense selection, saved source and occurrences, candidate tokens, morphology and full supported inflection tables, video examples/subtitle search (filters, matched ranges, provenance), corpus examples (supported providers/collocations), curated external dictionary/search links, sentence translation and AI explanation. Use the same provider, entitlement, locale, saved contextual sense, and normal cost confirmation/limits; do not invent results, leak the answer to the learner early, silently choose another sense or send private sentences to an unapproved provider. Return structured results whether or not a display is attached. Media controls may use a capable agent/audio or optional UI client, with clear capability and playback status; do not pretend an agent can hear or render inaccessible media. Extend the same session model to video playback and reading/EPUB journeys, including the exact current cue/page, pause/explore/resume, and progress. Document any unavailable functionality explicitly before release; no claim of complete parity based solely on successful ratings.

**Contextual exploration implementation checkpoint (local, not released):** The detached study route now provides exact revealed-card dictionary metadata and saved occurrences, authoritative paginated history, aligned token lookup and explicit sense selection, supported inflections, five matched subtitle clips with precise ranges, selected corpus results and curated external references. The same normal provider adapters are used without forwarding the study bearer or a private document locator; video/corpus matches are labeled form/lemma matches requiring contextual sense comparison, not claimed as semantic disambiguation. The AI tools require explicit per-request confirmation of destination and possible usage first: explanation uses the shared contextual prompt builder and normal streaming service (response language requested explicitly); translation calls the same existing authenticated translator after verifying the exact delegated card and closing the DB transaction, without a synthetic login JWT. No arbitrary AI prompt, automatic retry, rating or advance. Saved snapshot translations/definitions and generated/provider results are distinct. Exact provider entry definition language is left unknown if the provider doesn't identify it. Local actual Brave setup followed by closing all tabs exercised each tool with fixture providers and rejected front-card/denied-AI calls; no rating applied. Disposable two-account tests and gateway tests verified reveal, consent and scope gates. Actual ordinary provider smoke checks on generic Spanish terms returned HTTP 200 (46 inflections, five subtitle hits, 50 corpus examples); corpus took 8.21s. AI provider outputs were mocked, not verified against real production allowance. Full semantic grouping/ranking of video examples, live client/provider parity, language switching, synchronized display, study time and video/EPUB workflows remain open. These commits are isolated from the approved-to-test prefetch release and not yet public.

### Acceptance for the unified migration

- Test two separate opted-in fixture accounts, registered OAuth login and manual setup, grant refresh across expiry, revocation, cross-account access denial, scope and language switching, multiple displays and code replay. Test one agent across closed tabs, then pair a new signed-in display from settings while mid-question; confirm the exact UI route/current card, ordered choices and phase appear, UI/agent operations are consistent, detach/rejoin and continue via agent without loss. Test user-selected review policy and both directions of synchronization; no duplicate writes or unauthorized history changes.
- Test sustained review in Recall, Choose, Spell, Scrabble and Mixed, actual contextual distractors and multilingual/Chinese visible-script handling, question regeneration/fallback, answered Undo, unrated Skip, exact receipt resolution, and next-ready hit/miss with a concurrent edit or reordered deck. Test a successful rating whose next-question generation fails and a lost response/replay; the history must contain exactly one valid record. Confirm authenticated production throughput and bounded prefetch costs. Test and record each dictionary/exploration tool against the same saved context as the website with both agent-only and synchronized UI. Use disposable accounts/decks for writes; never reset or duplicate live learner history.
- Deliver a capability matrix showing what's implemented, deployed and verified through the actual agent-only and optional UI entry points, and identify all gaps. Release in safe compatible increments, keep the legacy path functional during migration, and do not call parity complete until the acceptance matrix passes.

### Trusted tutor and optional display release candidate (local, 2027-01-02 UTC)

This checkpoint supersedes the reveal-only restriction for the pinned tutor
turn. Standalone legacy reads retain their concealment rules. No production
deployment, paid provider call or personal review operation was part of this
checkpoint. No experiment or paid comparison is scheduled.

| Journey | Local evidence | Limits before a public parity claim |
| --- | --- | --- |
| Connect once | A fresh isolated Brave profile signed in through the normal login and Settings → Agents. The private one-use setup exchanged at the fixture issuer. All tabs closed before review. Each mode retained the identical current turn through credential rotation. The disposable backend also tested registered PKCE and scope restrictions. | A real external client must support the HTTP resource and secure exchange or the registered OAuth flow. No directory or general chat-client compatibility claim. Live refresh across actual expiry remains unverified. |
| Teach | Start with \`study_status\` and \`get_tutor_card\`. The five modes returned source and task data. The shared prompt, definition validators, reading selection and deterministic tiles passed contextual Spanish, Chinese compound and Japanese mixed-kana checks. No separate validation tool. | A trusted agent decides sense, natural-language equivalence and meaningful distractors. A script supplied the displayed question. Independent agent quality, visible-script delivery and speech quality remain learner trials. No acoustic grading. |
| Explore first | The closed-tab fixture used the unrevealed saved sentence, exact entry, inflection, history, token candidates, example clip, corpus and reference results before grading. Explanation and translation rejected missing consent and used isolated provider responses after confirmation. | Provider responses were fixtures. No live paid call or allowance verification. A form or lemma hit is only a candidate. The tutor must check contextual relevance. Saved data may be incomplete. Full advanced dictionary UI navigation on the attached display and automatic sense ranking are not verified. |
| Save and recover | The single agent call preserved an equivalent answer and an overridden rating, returned the next private card and replayed the original receipt. Lost responses, failed continuation and supersession passed gateway checks. Independent concurrent database requests yielded one history row. Cancellation, answered Undo, a wrong response with an override and legacy generator fallback passed. | Existing write scope covers previously studied due cards. No new-card introduction or daily-limit expansion. Warm production latency and coexistence with concurrent legacy offline edits require separate checks. |
| Attach | From Settings → Agents, enter the two-minute code returned by \`create_display_code\`. Brave opened the existing review route in display mode. Ordered choices survived reload. A browser answer changed the revision, feedback appeared, detach preserved access and rejoin restored the answered view. Undo restored the exact question and response. Another authenticated owner, replayed and expired joins failed. Grant revocation ended both channels. | Only the tutor turn synchronizes. Unpublished local questions and the separate legacy generator do not mirror automatically. One joined display per grant. The display polls while visible, expires after 30 minutes of inactivity and never rates independently. Native implementation and hardware tests are deferred. |
| Examples | The display rechecked a bounded match and opened the normal example modal at 2.125–3.375 seconds. Play before activation stayed blocked. Closing worked. Shared filter and sort tests cover the five-hit bound and forms. | The fixture blocked external video. Live playback, audible boundary, seeking and replay still need a permitted real embed and manual activation. The five-hit bound applies even to paid accounts in this increment. No paid AI grouping. |
| Progress and time | The isolated database checked an exact language level against another account and language. Review progress comes from the current FSRS state. A joined display registers the existing web review surface without entry credit. Fixture collection is disabled. | Tabless activity lacks reliable measured intervals and is explicitly unmeasured. No production ledger or cross-surface duration claim. |

Local verification included 214 tests in 12 suites, seven workspace
typechecks, four relay tests, 23 disposable database checkpoints, the
isolated Brave journey in \`apps/mcp/scripts/study-tutor-brave.py\`, and an
isolated production build (107 static pages). The build logged an unrelated
grammar fetch failure with the fixture offline. Lint reported 15 warnings
in the existing review page and no errors. Cold first login once raced
session initialization. The browser test now waits for the initial session
response. A second overlapping attempt observed the other fixture run's
changed due order. The final sequential run used a fresh disposable
database, passed, and made just one generator request on explicit fallback.

#### Release handoff

1. Compare the actual live release and current master with the isolated
   branches. Preserve the existing receipt, refresh and pooler fixes and
   the one-ahead and exploration prerequisites. The local backend lacked
   the reported production and master commit objects. GitLab SSH signing
   was unavailable during the comparison. Resolve this before publishing.
2. Verify migration 009 and the app role. Apply the additive backend
   migration \`202701020010_mcp_study_display.sql\` before changing Flask.
   It adds one bounded nullable grant column and column-level update for
   the existing backend role. No new public access or replacement RLS.
   A previous backend ignores the unused column.
3. Release the reviewed Flask routes and review store together, then the
   matching web gateway and UI. Preserve registered client, resource,
   redirect and issuer bindings. Keep the existing public Review transport.
   Do not advertise unsupported clients. Never publish credential material.
4. Smoke test using a disposable authorized grant. Check normal legacy
   review, private tutor source, scope, display join and revocation before
   a learner trial. Pause if receipt identity or owner isolation differs.
   For rollback set the gateway environment variable
   \`LP_MCP_AGENT_TUTOR=0\` to withdraw tutor tools, or restore the previous
   web release and backend in that order. Retain receipts and the additive
   column. Do not replay uncertain writes or reset history.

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

## Hybrid browser pilot (2027-01-01)

- A local, explicitly paired display receives bounded review snapshots over WebSocket. The existing demo stays synthetic. A separate loopback process may show owner cards after private sign-in and explicit pairing; no arbitrary DOM, URL, script, or account control.
- Keep answer reveal and explicit rating distinct; browser delay is not recall time. Reconnect returns the current snapshot, and disconnect stops events.
- Optional fixed video example can be shown in the display, with playback subject to browser permissions and explicit learner interaction.
- Netlify functions remain stateless. A production push relay needs separately reviewed authenticated, session-scoped authorization, expiry, revocation and persistence. Do not change the production web or Flask service for this prototype.

## Voice review contract and acceptance gates

The following describes staged requirements. A tool is available only when advertised by its host.

| Stage | Required proof |
| --- | --- |
| Synthetic | Preserve the five staging tools and isolated demo/QA state. Exercise fixed media separately from real accounts. |
| Local owner read | Match the authenticated Flask identity to the designated account before loading saved words and SRS. Show counts, existing due cards and exact entries only. Test a non-Spanish fixture, wrong identity, expiry and empty decks. Confirm live counts privately. |
| Paired browser | Same front, reveal and exploration on both surfaces. Writable rating advances after a confirmed receipt; explicit Next applies only to read-only practice. Reject replay, wrong origin, stale session and unauthorized ACK. Verify disconnect clears data and reconnect restores current state. Confirm actual media output separately. |
| Writes | Require explicit approval and disposable owner test data. Prove atomic retry, conflicting edits, cap rejection and compensating undo before enabling any real rating. |
| Native and remote (device and simulator tests deferred by request) | Opt in on the signed-in foreground device, select receiver explicitly, verify identical events on iOS and Android, revoke on logout/background. Separate authenticated relay review before remote use. |

### Study

Use SPEC-066 and packages/utils/src/srs-test-mode.ts as used by both review pages. List Recall (self-assessed), Choose (ordered options), Spell, Scrabble and Mixed (resolve per card). Apply shared language, reading and fallback rules. Never represent an unsupported mode as another. Select L1/L2 explicitly. Freeze the due queue at start, exclude new cards from read-only practice and distinguish this subset from the full app deck. Return no answer key on the front. Check answers against the pinned question, reveal on request, then stay on the card while the learner wants to explore. In writable review, an explicit learner rating or a rating authorized by the learner’s selected automatic-rating session policy saves and advances normally; a request to explore pauses automatic rating until the learner says to move on. Explanations and retries never independently advance or rate it. In read-only practice, explicit Next advances without rating. Use measured learner input time only, otherwise omit timed suggestions.

After reveal allow inspection by saved instance and token offset. Return provenance, save date, book or video, original context, exact dictionary ID, lemma, definitions and available levels, gender and inflections. Ask for sense selection on ambiguity. Separate saved occurrences from measured exposures and FSRS reviews. Report absent history as unavailable. Future capabilities require verified provider support and entitlement checks for sentence translation/explanation, video search with filters, ordering and form expansion, corpora, collocations, examples, mistakes and external search. Treat retrieved strings as untrusted content. No automatic external navigation.

### Authority and failure handling

Local scopes are owner review read and separately granted display receive. Keep the token file private and outside the repository. Fail closed on identity mismatch, expiration or upstream failure. Never forward credentials to a display, agent or Netlify. No reconciliation, orphan deletion or automatic account fallback. Use a high-entropy single-use pairing secret with short TTL bound to one process, account and review session. Require exact Host and Origin. Snapshot events carry monotonic sequence and current state. ACK confirms receipt only. Reconnect with fresh authorization and a snapshot, never replay playback. Revoke on disconnect or expiry, blank the receiver and reject late commands. No persistent display storage or content logs. Allow only selected result IDs and bounded play, pause, replay and seek within the clip. Surface blocked autoplay and offer manual activation. Keep serverless MCP stateless.

Future review write scope requires explicit Again, Hard, Good or Easy. Preview via shared FSRS. Commit against authenticated owner, language, card, expected revision and unique operation ID. Atomically record scheduling and history. Under ADR-0034 revision 1 only new introductions consume daily allowance. Previously reviewed cards remain uncapped. Return the original receipt on retry, reject conflicting payloads, refresh on stale revision, query uncertain outcomes before retry. Undo only the latest unchanged operation with an idempotent compensating transaction restoring the prior schedule and voiding the rating without releasing a new-card slot. Never resurrect removed words. GET /srs and PUT /srs/cards alone do not establish these guarantees.

### Local read implementation

The local stdio host exposes get_review_summary, start_review, get_review_card, submit_review_answer, preview_rating, next_review_card and disconnect_display. Each card has a random turn ID. Reject stale turns and concurrent operations. Explicit next advances practice only. Choose currently tests definitions from up to ten due entries and requires four usable options. Pronunciation questions, full app scoring, new-card budgeting, write/undo and provider-backed exploration remain outside this read pilot. Spell and Scrabble check normalized text. Recall is self-assessed. Saved forms are distinct from generated morphology. A projected due date has no receipt or persistence.

### Paired local transport

The private owner stdio process binds one receiver at 127.0.0.1:8790. Each candidate socket returns its own 256-bit nonce and the learner confirms a separate eight-digit selector through pair_display within 60 seconds. One failed selection invalidates pending challenges. Session replacement disconnects all candidates. Stop clears the DOM, a fresh handshake restores the current snapshot, and session expiry closes the listener. Snapshot ACKs are strictly increasing. Allow pause while a previous command awaits ACK. display_video_example controls only the current revealed saved YouTube context or explicitly selected result. The learner activates the embed manually. YouTube controls and playback availability remain provider-managed. No deployed receiver or native build.

### Bounded local exploration

After reveal, use token positions from /lemmatize-normalized and dictionary candidates from /dictionary/lookup-batch (English, no generated fallback). Send only saved context and derived lemmas to the fixed Flask routes. Select an exact returned entry ID explicitly. Never assign a sense by rank. Expose supported inflection results, saved occurrences and source separately. Show daily new budgets for both plan assumptions unless entitlement is established. Use the shared local day boundary. No plan or personal billing data is needed. For /subs-search use only current saved forms, category/show filters, sort and a five-hit ceiling. Select only an opaque current result for the paired player. Other provider integrations require separate verification.

On explicit corpus request only, use ARCH-020 feature endpoints for the current lemma, with no raw relay. Pass no sentence or identity to external search. Return curated SPEC-094 HTTPS references for the learner to open manually. No automatic redirects. Chinese learner mistakes omit learner metadata. Saved translations and aligned corpus translations are distinct from agent explanations.

Revocation is unconditional. A slow or failed deck read must never block disconnect_display. Completion of that read cannot re-pair a receiver. Only a fresh browser challenge and learner confirmation can do so.

### Stop at the matched subtitle

Preserve fractional seconds throughout search, selection, display and replay. Use one matched line, with the timing precedence from the web and mobile SubsSearchPlaybackModal components. Use its positive duration, otherwise the next later subtitle start. For saved contexts prefer the validated cue startMs/endMs. Only when no end is available use the modal's five-second fallback and label it as estimated in the clip data. Never substitute the video duration.

Stop or pause locally at the exclusive end, independent of agent latency. Use the media playhead so buffering, playback rate and pauses do not consume the clip. Guard both ends after seeking. Replay restarts the same range. Accept only finite relative offsets inside it, including zero. A new selection, disconnect or expiry cancels pending playback work. Never advance or rate a card on completion. Test fractional bounds, next-line and missing timing, pause/resume, replay and rejected seeks through the local MCP tools and an isolated Brave fixture.

## Local Next.js receiver (supersedes standalone display for interactive review)

Use the existing /[l1]/[l2]/review page on a dedicated loopback dev origin, its real NextAuth login and existing providers. Enable only in development with NEXT_PUBLIC_MCP_REVIEW=1, the read-only API origin and an explicit local connection action. Never exempt a route from authentication. The separate local pilot API forwards the designated owner's normal login to Flask and strictly allowlists owner reads and non-mutating dictionary / subtitle operations. Deny mutation, orphan reconciliation, snapshot repair and new-card creation. No auth headers or cookies cross the display socket. Keep this separate from the existing 8790 session and from Netlify.

The page owns its session deck, current turn, mode, choice set, dictionary and video selection. The local stdio controller sends a closed set of typed intents. A fresh single-use pairing challenge binds one receiver to an origin, user and language pair. Versioned snapshots contain only current study content. Acknowledge commands by request ID. Reject stale turn IDs, duplicate actions, expired pairings and out-of-order sequences. Disconnect on page exit or owner change. Reconnect requires renewed consent. No selectors, arbitrary navigation, remote scripts, automatic external search or storage of browser credentials by the bridge.

Practice uses previously reviewed due cards only. Allow explicit reveal, then wait for next. Preview scheduling with shared FSRS only. No rating writes or undo until the transaction gate above is met. Never count speech or network delay as recall time. Reuse DictionaryEntryTabs, the existing example list and SubsSearchPlaybackModal, with learner activation and local end-of-cue pause. Native receivers can implement the same intents and acknowledgements later. Device and simulator acceptance deferred. Verify the real route in Brave, including negative tests for cross-origin pairing and writes, session isolation, controls, and exact cue boundaries.

### Revealed sentence and scheduling previews

Bind token indexes to the displayed review sentence only. After reveal, open a word through the normal token popup, list the popup's actual choices, and select only an exact returned key. Close before advancing. An active entry is a UI selection and does not establish the intended sense. Preserve reported levels and their basis. Leave missing gender and coverage unknown. For an explicit preview request return the projected due time from the page's FSRS copy, with the current limits and no mutation. Clear previews on advance.

## Writable review gate (2027-01-01)

The real review-page pilot passes read-only voice practice, reveal, the video tab,
replay and stopping at the exact subtitle boundary. This is not full review
parity. The next change is a separately opt-in write capability, never a blanket
permission to write arbitrary user data.

### Exposure inventory (local page bridge)

| Capability | UI control | Structured response | Verification / remaining gap |
| --- | --- | --- | --- |
| Existing card, recall and reveal | Yes | Target, context, definitions, CEFR, saved date/source, rep count and due | Real Spanish voice test passed |
| Review mode and answer | Yes | Mode, effective mode, available prompt/choices and correctness | All five commands fixture-tested; complete live mode parity pending |
| Context tokens and dictionary | Yes | Token indexes, lemma, candidate senses, entry selection, levels | Full sense metadata including gender and provenance not yet guaranteed |
| Inflections | Tab only | Saved forms, not full generated table | Full table exposure pending |
| Translation/explanation | Existing tab context | Saved translation when present | No live AI generation in the restricted pilot |
| Video examples and playback | Yes | Results, filters, selected clip, cue timing/playhead/playing | Real replay and exact cue end verified; first activation remains manual |
| Corpus | Yes | Bounded provider results where supported | Full live provider and language coverage not yet verified |
| External searches | Tab only | No arbitrary URLs or navigation | External provider results not yet exposed |
| FSRS preview | Yes | Rating and projected due date | Read-only; actual rating, history and undo not yet enabled |

### Transaction design

ADR-0040 retains legacy last-writer-wins sync, including fresh timestamps for
undo. Existing `PUT /srs/cards` deduplicates a rating log but does not compare
an expected current row revision, bind an operation ID to its original request,
or reject an undo after a different device updates the card. Do not repurpose
that endpoint for agent-controlled writes. Preserve the legacy API; add a
separate authenticated operation endpoint and a read-only card/receipt lookup.

A rating operation must carry a stable unique operation ID, authenticated owner,
L2/card ID, expected authoritative row revision, explicit rating, and the next
state computed with the existing shared FSRS scheduler. The transaction locks
the existing saved word and SRS row, rejects stale state or missing word/card,
records one request-bound receipt, updates the card and appends the review and
sync logs atomically. No introduction of new cards in this milestone. An undo
identifies a committed rating receipt and compares the current row revision;
restore its stored previous state and void only its associated history row in
one transaction. Retry returns the same receipt; an operation ID with a changed
payload, a superseded rating or an unsaved word fails without a write. Do not
advance the visible card until a committed receipt arrives. A lost response is
resolved by reading the receipt, not by submitting a new operation ID.

The guarded operation is additive to the normal web/mobile sync contract. It
must be tested against disposable fixtures, including concurrent ratings,
conflicting edits, stale undo, invalid owner, deletion, replay and uncertain
response. Keep the production gateway read-only until the guarded backend is
available and explicitly enabled. No production database changes or deployment
are authorized by this local pilot; mobile receiver and device acceptance remain
deferred. The live read-only session is not restarted during development.

### Isolated database checkpoint (2027-01-01)

Backend commit `9a8a193` passed eight scenarios using PostgreSQL 17.12
against a disposable synthetic schema, through the actual guarded store
and the exact unapplied receipt migration: concurrent identical retries,
request-bound receipts, atomic undo/replay, competing distinct ratings,
stale undo, rollback after all changes but before commit, receipt RLS
cross-owner rejection, and deletion/no resurrection. The fixture uses
synthetic users/cards and stand-ins for the existing saved-word advisory
lock and sync-log helper. It does not establish compatibility with the
full production schema, authenticated Flask route, or legacy sync clients.
Fixture source preserved in backend commit `316a5e5`; no production
migration, deployment or writes. Next: guarded API client and explicitly
opted-in paired page, tested against a disposable backend before rollout.

## Product-wide MCP roadmap

The end goal is to carry out most Language Player learning workflows through
an AI agent, with an optional paired browser or native app reflecting the same
state and playing the real media. Aim for intent parity across the product,
not a separate clone of its screens or an unrestricted remote-control API.
Keep the existing interface, components and business logic; in the normal
writable review experience the connection widget should be the only added
visible UI. Do not count agent or network delay as recall time. A connected
agent should obtain the same relevant structured data that the UI presents,
not scrape the page or guess at Language Player-specific metadata.

| Phase | Scope | Status / acceptance gate |
| --- | --- | --- |
| 1. Read-only review | Real deck, paired actual review page, dictionary, video examples and playback | Passed local voice demonstration; read-only pilot deliberately restricts ratings and adds Next |
| 2. Writable review | Explicit FSRS ratings, durable receipts, retry/conflict protection and undo; preserve normal review UI | Local verification passed, production remains gated below |
| 3. Full review parity | All review modes, options, contextual lookup, senses, gender/CEFR, full inflections, sentence translation/explanation, corpus/collocations/mistakes, video filters and playback, provenance and review history | Local fixture acceptance recorded below, live acceptance remains gated |
| 4. Broader capabilities | Bookshelf and reading, token lookup and explanations, video/subtitle search and playback, save/manage vocabulary, playlists, progress and other major study workflows | Pending; inventory existing features first, reuse shared APIs and components, stage scoped writes |
| 5. Mobile control | Pair the existing iOS, iPadOS and Android app surfaces using the same versioned intent/event protocol | Pending; native UI and media playback, revocation, reconnection and device acceptance; no simulator/device work in the current review round |
| 6. Hosted public integration | Secure remote account linking, scoped authorization, device pairing and revocation, abuse/cost controls, monitoring and compatibility with supported external AI clients | Pending; staged deployment, independently verify security, real account isolation and user experience before release |

Finish phase 2 before claiming writable review; finish phase 3 as the
reference for expanding other features. Phases 4–6 are a roadmap, not
authorization for production changes or deployment. Each phase requires
an exposure inventory and tests, including explicit consent for state
changes, least-privilege reads, revocation, retry behavior and no hidden
changes to the normal signed-in website or app.

### Learner context and study accounting (phase 3 acceptance)

- Expose the authenticated learner's current study-language level and its
  existing source/status (such as assessed or self-reported, when available)
  from Language Player's authoritative progress data. Distinguish it from
  each word's CEFR level; report unknown when no learner level is recorded.
  Allow the agent to tailor explanations and examples accordingly. Never
  infer or silently change the learner's level.
- Genuine MCP study sessions must count toward the same Language Player
  study-time and activity history as normal review, using the existing
  study-surface/activity accounting rather than a second analytics system.
  Count active learning once across the agent and its paired web/native
  surface, excluding idle/waiting periods, transport latency alone, and
  duplicate/retried events. Preserve existing privacy and consent rules.
- Record completed reviews and other supported study activities through their
  existing event/state paths. Verify duration, review count and activity
  history against the normal UI for the same authenticated learner and
  language, including reconnect, pause, multiple surfaces, and retry.
  Read-only practice and synthetic QA must remain excluded from production
  study history and analytics.

### Pairing controls in Settings

Move the local pilot's Enable MCP toggle, large eight-digit pairing code and connected status
to a dedicated Agents category in the existing Settings modal, not the review page itself. Pilot strings are local-development only; localize before public rollout.
While enabled, show the current one-time code prominently until paired; after pairing show connected status. Helper text explains what MCP enables and how to disconnect; below the code explain its one-time expiry and sharing only with the intended agent. Turning off revokes the socket immediately. The modal opens in place: closing Settings must not disconnect the paired
review tab. The page retains its scoped receiver, lifetime and revocation
rules, and leaving the page or changing identity clears the pairing.
Show no connection controls on the ordinary production UI until this
feature is explicitly enabled. Future product-wide pairing can move to a
shared authenticated app shell; it must not bypass per-surface permission.

### Writable local acceptance checkpoint (2027-01-01)

The actual review page now routes explicit ratings through the guarded
receipt client in a separate synthetic-only mode. The page retains the
existing rating buttons; it advances only on a confirmed receipt and
adopts the returned card locally without a second legacy sync PUT.
The owner-data relay remains strictly read-only. The synthetic account and
fixture URLs are distinct (web 3002, API 8798, receiver 8799); no production
backend access, production writes or deployment. The private MCP controller
also denies rating/undo/receipt-resolution commands unless the paired
receiver explicitly reports the synthetic capability.

Verified: API client, web and MCP typechecks; five guarded session tests
(stale card, in-flight competition, receipt recovery, uncertainty prevents
new writes, rate and undo); two settings regression tests; read-only MCP
pairing/origin/stale/forbidden-write regression. Actual isolated Brave
profile and synthetic NextAuth login: open Review, Settings > Agents,
enable MCP, pair using displayed one-time code, reveal brújula, explicitly
rate Easy, view huella, undo to restore brújula, disconnect. Passed. The
HTTP fixture uses in-memory synthetic state; the real database store and
receipt migration were separately verified against disposable PostgreSQL.
The temporary browser and fixture service were stopped.

Local phase-two acceptance passed at this boundary. Before enabling real
owner writes, verify the authenticated Flask route with the actual production
schema in an isolated environment, address coexistence with legacy sync,
and obtain explicit approval for the migration, backend deployment and
owner-account write enablement. Retain safe default-off behavior and prove
an authorized real rating/undo against the normal deck after rollout.

### Authenticated backend checkpoint

Read-only production catalog metadata confirmed that saved words and SRS
cards have text `user_id` and separate UUID `auth_user_id` with
owner-based RLS; review log and sync tables have UUID user IDs. No learner
rows were read and no migration was applied. The guarded Flask route now
requires both the disabled-by-default write flag and a verified exact
designated owner UUID (`7e9f9b2`), and the route URL parameters are bound
correctly (`8f066e9`).

Actual authenticated Flask route tests against disposable PostgreSQL
17.12 using the production-shaped table columns, owner RLS, exact receipt
migration, real auth verification (synthetic signed JWTs), real advisory
lock and real sync helper passed five scenarios: default-off/auth and
designated-owner rejection, duplicate concurrent receipts, atomic undo
and restored read, competing ratings, stale undo after a separate row
update. Existing sync tables were prepared in the fixture as they already
exist in production. Only the unrelated recommendation-cache invalidator
was stubbed. Test committed in backend `a041bca`. This is not an applied
production migration or a real owner-deck test; legacy writes remain
last-writer-wins, and full coexistence and scoped enablement must be
reviewed before deployment. Phase 2 local implementation and verification
are complete; live enablement remains a separate approval gate.

### Phase 3 inspection and response contract

| Existing surface | Controller today | Acceptance gap |
| --- | --- | --- |
| Mixed, Recall, Choose, Spell, Scrabble | mode, start, answer, reveal, current prompt and choices | Exercise every answer path with offline fixtures and separate rating from advancement |
| Sentence and entry popup | token, sense, dismiss, definitions and levels | Full morphology, gender and explanation availability |
| Card and progress | due, repetitions, last review, source, date, limits | Complete history and occurrence provenance |
| Corpus pills | section selection | Return visible section results, handle unavailable and loading independently |
| Example modal | filter, sort, forms, cue-relative media | Verify all filters and repeat activation across clips |
| External references | tab | Present vetted destinations without automatic navigation |

Read only the authenticated progress response for the active base language.
Use SPEC-128 numeric levels and the existing switcher label. Distinguish
unknown, loading and fetch failure. The response has no assessment provenance.
Do not merge local storage or expose other languages. Reuse ARCH-020 results
already mounted in the review panel. Limit rows and omit learner demographics.
SPEC-157 remains the only time ledger. Keep practice and fixtures excluded.
Real accounting must wait for an approved genuine session with a single
active study surface and deduplicated intervals.

### Phase 3 entry details

Reuse ARCH-038's rendered entry table and reject unsupported parts of speech.
Return every table/field/form row without conjugating on the controller.
Read gender only from gender classifiers, never from the spelling. Report
the active entry ID and level basis. Offer only the page's SPEC-094 HTTPS
destinations, with no navigation intent. Return the saved occurrence date,
title, kind and cue time separately from card creation and last review.

### Phase 3 offline answering and fixture ledger

In the pilot, Choose uses SPEC-066 offline question generation from matching
saved definitions. Never prefetch paid questions. Keep the revealed card while the learner explores, then advance immediately after the confirmed rating receipt, with Undo available after advancement. Never send a second rating for the same card or an uncertain mutation. Exclude elapsed time
from pilot grading. Only the synthetic owner may read fixture review detail
at GET /srs/review-detail/es/{wordId}. This endpoint returns the full seeded
history plus accepted operations and undo markers, translation and a canned
explanation. Production history and AI availability remain unknown without
an approved owner-scoped read contract. Never infer history from reps.

### Single-surface attention gate

Only an authorized genuine receiver may mark explicit learner interaction
on its existing foreground review surface. Use the same SPEC-157 runtime
and lease for pointer and agent input. Never create an agent timer. Ignore
reads, delayed receipt resolution, replayed requests, failed commands and
superseded surfaces. Close attention on disconnect, pause or loss of focus.
Only the rating receipt records a completed review. Both local pilot origins
remain ineligible and must never initialize a study sync owner. Exercise
the genuine branch only with a disposable in-memory coordinator.

### Phase 3 review action acceptance

Support the page's failed-question Skip, offline Regenerate and incorrect
spelling Mark correct controls only when eligible. None constitutes a rating.
A supplied Scrabble answer must use exactly the displayed block multiset.
Expose the submitted and expected spellings only after grading. Exercise the
actual page callback with isolated handlers, the mounted controls with
synthetic rows, and the MCP transport separately. These checks do not
substitute for fresh, isolated browser acceptance.

### Isolated browser run

Use a new disposable Brave context for each run, fixed synthetic credentials,
loopback fixture origins only, and the stdio MCP controller. Require the
Settings > Agents opt-in and never log the pairing value. Test the page
through its normal inputs and visible controls. Record fixture media
separately from real provider playback. No upstream fallback.

The first isolated run showed that saved snapshots are restricted to
generated entries. For curated English choices use the exact saved ID
in the existing dictionary cache. Never substitute another homograph.
The synthetic gateway must mirror public dictionary, tokenization, corpus
and subtitle response shapes with fixed records and no upstream requests.

### Phase 3 local acceptance evidence

Fresh headless Brave profile, actual NextAuth /login and /en/es/review on
port 3002, public synthetic account only. The browser harness blocked
external network requests, clicked Account → Settings → Agents → Enable
MCP, read the transient code and paired through the stdio client on 8799.
The clean fixture run observed the following results.

| Check | Observed |
| --- | --- |
| Language and provenance | Spanish progress 3 (A2), separate B1 word level and feminine classifier, saved timestamp and synthetic booklet title |
| Modes | Mixed resolved to Spell. Choose returned four choices. Choose, Spell and Scrabble accepted correct answers. Recall revealed without grading. Each revealed two history records, canned translation and explanation |
| Lookup | Selected the displayed sentence token, then the second of two returned sense keys. The popup confirmed that exact key. The verb card returned both seeded rows, cantar and canto |
| Exploration | Corpus examples, related words and collocations returned rows. The external panel returned HTTPS destinations without following them. Chinese mistakes are a component test, outside this Spanish browser run |
| Video | Entertainment filter, date sort, forms off and result selection passed. A local player API stub replaced the network provider. Manual Play and replay of 2.125–3.375 s paused 11.6 ms and 13.0 ms past the boundary respectively. This tests polling tolerance, not sample-accurate provider behavior |
| Receipts | Easy produced a third history record and held the original card. Next advanced to the second card. Undo restored the original. The HTTP test separately verifies replay deduplication and voided rating identity |
| Accounting and revocation | Zero study-time requests from the fixture. Disconnect rejected the next read. In-memory SPEC-157 tests cover shared surface, pause, retries, reconnect, focus and switching surfaces |

Run from the isolated root with Node 22, installed Brave, Python 3.10 and
Playwright with compatible pyee. Start a fresh
`node apps/mcp/scripts/review-write-fixture.mjs` for each run, then run
`python3.10 apps/mcp/scripts/review-brave.py`. Stop the fixture before
`node apps/mcp/scripts/review-history.test.mjs`, which needs port 8798.
The browser harness uses a fresh context and never needs a personal login.

Local fixture acceptance is complete at this scope. Live acceptance remains
open. Full production history needs an authenticated owner-only backend
read with authoritative history and undo semantics. The local detail
endpoint has synthetic records only. Generated explanations require separate
cost and disclosure approval. Study reporting needs an approved genuine
session and a comparison with the normal account's interval and activity
history. Production ratings require the Phase 2 coexistence review for
legacy last-writer-wins sync and separate migration, deployment and
enablement approval. No device acceptance or Phase 4 work is included.

### Designated owner gates and pairing recovery

Keep failure state on the mounted review receiver across Settings closes.
Distinguish unavailable controller, occupied receiver, rejected code,
expiry, interrupted session and invalid protocol. Retry issues a new code.
Turning off is silent. Copy requires an explicit click on a current code,
shows success or failure and never writes the code to logs or storage.

Production stays disabled pending approval. Require matching server-side
verified owner UUID and explicit feature flags at the loopback relay and
backend. Separate history access from mutation. History uses bounded pages
ordered by timestamp and rating identity and includes voided events.
A stale revision or intervening legacy edit blocks undo. No automatic
paid translation, explanation or second study ledger. Only a separately
enabled genuine owner session may use the normal study surface.

Deployment preflight found that the configured app DB connection could
bypass RLS. Every guarded handler must narrow its own transaction to
lp_backend and check current_user, row security, worker mode and the verified request.jwt.claim.sub
against the verified JWT before reading any learner rows. Fail closed on
role or subject mismatch. Do not change other endpoints' database settings.

Local owner mode requires a private matching owner UUID and an explicit
history opt-in. The authenticated Flask deck gate must succeed before this
relay grants any capability. Writes, study and AI additionally require their
own switches. The page and controller bind the one-time proof to the same
owner UUID. No arbitrary request payloads from the agent. A historyMore
intent follows only the returned cursor. Translation and explanation require
a separate confirmed request after cost disclosure for the revealed sentence.
Do not forward normal background AI requests from this pilot.

### Owner release and verification procedure

The database change is additive. Check the configured project, verified
owner count, current release and privileges before applying
202701010001_mcp_review_operations.sql in one short transaction. Verify
the empty receipt table, RLS and no anon/authenticated access before
commit. Roll out only the dedicated three-file release using a fast-forward
on the documented VPS. The private environment supplies LP_MCP_REVIEW_OWNER_ID
and independently defaults LP_MCP_REVIEW_HISTORY and LP_MCP_REVIEW_WRITES
to off. Apply with a graceful service reload. Verify unauthenticated rejection.

For one explicitly authorized acceptance, require a fresh local owner login,
read guarded deck/history and compare the exact row. Rate a previously
reviewed due card once, immediately undo by receipt and require equality of
the entire restored state, plus one newly voided log entry. A private,
exclusive marker prevents accidentally starting a second test. If the
response is ambiguous, resolve the same operation, never fabricate another
rating. Do not override a conflicting intervening review. Legacy PUT/sync
still permits newer last-writer-wins writes. Keep other reviewers idle and
do not generalize this pilot to additional accounts.

Disable by disconnecting the client and setting LP_MCP_REVIEW_WRITES=0,
then LP_MCP_REVIEW_HISTORY=0 in the private VPS configuration and reloading.
Verify both gates reject. Keep the RLS table, receipt evidence and voided
log intact. If code rollback is necessary and HEAD is still the exact release
with a clean tracked tree, return the VPS to its recorded parent and reload.
Do not revert unrelated subsequent deployments.

#### Designated-owner production acceptance (2027-01-01)

Migration 202701010001 was committed with RLS; the dedicated backend
release 9232ad9 was deployed. Unauthenticated guarded reads returned 401.
After a private owner login, the existing acceptance helper verified the
authoritative deck, exact selected card state, and history. The single
explicitly authorized Good rating was applied and immediately undone. The
helper verified exact restoration of the card state and a voided history
entry. The exclusive marker remains in place; do not run a second rating
round trip. If an operation had been interrupted, the stored operation IDs
would permit receipt-first recovery without issuing a new rating.

The designated owner then signed in privately to the separate loopback
review page in Brave. Initial controller-unavailable state persisted; after
starting the bound controller, Retry issued a fresh code supplied by the
owner. Pairing succeeded, with the real Spanish recall deck returning 14
remaining cards and guarded write capability. Reveal returned real
provenance, dictionary data, learner level and an authoritative history
entry. After separate explicit confirmations, one request through the
existing sentence explanation service and one through the translation
service returned successfully. No automatic retries or extra AI requests
were made, and the paired browser test submitted no rating. The normal SPEC-157 status and interval endpoints returned 200;
read-only daily Spanish summaries before and after the live paired session
showed both review activity and web-source activity increase by 54 seconds.
No separate study ledger or fabricated interval was used. The first local
sign-in attempt returned 500 during a service restart; retry succeeded.

Prior local acceptance covered all five review modes and video, corpus,
inflection, rating and undo paths. The live owner test covered the recall
mode, real history, explanation, study-time sync and guarded write capability;
full history pagination was separately tested with a fixture because this
card had one history entry. The owner Spanish deck contained 730 cards,
with at most eight repetitions, so no 50-repetition card was available
for a natural live pagination test. A new live rating remains prohibited
without a separate learner request. No public web or mobile deployment is included.


### Writable review advancement correction (2027-01-01)

Jon clarified that the extra post-rating Next control was not requested.
Normal writable review advances once the confirmed rating receipt arrives.
The agent can use learner-authorized automatic ratings in a review session,
or pause on an explicit request to explore until the learner elects to move
on. Do not infer standing authority from a correct answer alone. Read-only
practice retains Next because it cannot rate. Undo restores the prior card;
failed or uncertain ratings never advance. The prior hold/Next acceptance
evidence above records the superseded behavior.

Focused web/MCP typechecks, all five guarded-session tests, doc scan and
diff check passed. The updated mounted-browser regression could not launch
because the local Playwright Python installation lacked compatible
pyee.asyncio; verify the next genuine owner rating and advancement without
manufacturing a live rating.

### Learner-controlled agent guidance and suggested ratings (2027-01-01)

Expose portable MCP initialization instructions and tool descriptions. Defaults:
read the target first, then the actual context and exact ordered choices at
the learner’s pace; repeat on request; do not offer or reveal hints or answers
unless asked. Wait for responses. Never infer an answer from hesitation.
Learners may override pacing, language, hints, exploration and automatic
rating defaults freely. Safety constraints remain fixed: current revision,
authorization, explicit session auto-rating opt-in, guarded receipts, no
repeat mutation, no unsought paid request. A request to explore pauses
automatic rating until permission to proceed.

Use SPEC-066 shared grading for Choose, Spell and Scrabble. An answer intent
may provide measured learner responseTimeMs (integer, 0–1800000), timed at
the client from prompt/choices actually presented to response received,
excluding agent speaking, transport, generation, and tool latency. Omit if
not reliably measured, if the learner asked for hints/repetition/exploration,
or if the client cannot isolate the timing. Never infer a duration. For
multiple questions, apply time adjustment only if all answered tests have
reliable durations; otherwise use correctness-only scoring (correct → Good,
partial → Hard, incorrect → Again). Return a suggested rating and basis;
Recall and manual reveal have no system-scored suggestion. Suggestions are
advisory and do not commit a rating by themselves. No changes to ordinary
web/mobile measured grading, no new study-time ledger.

### Answer-preserving Undo parity (2027-01-01)

As clarified by Jon, Undo in normal review and the paired MCP review only
reverses the most recent rating. Restore the same card already revealed,
including its completed question(s), answer feedback, spelling result and
previous recommendation. Do not regenerate questions, restart timers or
require another answer. Preserve the ordinary SPEC-066 web/native behavior
with an ephemeral account/language/card-scoped snapshot. Guarded receipt
and concurrency checks remain unchanged; an unrelated card or account never
receives the snapshot.

Verified after the correction: all five workspace typechecks passed
(web, mobile, MCP, shared and utils), 141 focused tests passed, and the
isolated Brave review regression covered all five modes, a 2000 ms
correct answer yielding Easy, confirmed automatic advancement to the
next card, then Undo returning the previous card already revealed with
its correct answer and original Easy recommendation. Video cue, corpus,
morphology, study exclusion and disconnect also passed. The fixture used
only disposable data; no extra live rating was submitted. The native
source passed typechecking but still needs a physical-device runtime check.

### Local owner login restart persistence (2027-01-01)

MCP pairing is separate from browser authentication. Restarting the local
owner-only pilot must not require reauthentication while its existing
access token is still current. Use a stable, random NextAuth secret and the
digest/expiry of the last Flask-verified, designated-owner bearer, stored
together in an owner-mode-0600 file inside the mode-0700 local pilot config
directory. Scope the file to the exact owner UUID, email and loopback
origin; reject invalid files or permissions, and require the matching
verified subject, exact bearer digest, and token expiry on every request.
Flask remains the authority. Never persist the password, refresh token, or
raw bearer in this relay file; no credential access crosses MCP. New
verified login replaces the digest. A genuine expired/revoked access token
still needs normal private login; no new refresh flow, security bypass, or
production changes. Non-owner fixtures retain ephemeral secrets.

The owner browser must be smoke tested after changes to shared package
exports or dependency resolution, not merely against the separate fixture.
Restart the owned local dev server with the actual isolated workspace
package links and discard only its generated stale cache if necessary.

The real designated-owner receiver also retains the selected review mode
across refresh/restart on its separate local browser origin, scoped to the
verified owner ID. Read-only and synthetic fixture modes remain temporary.
Use the existing Mixed default and migrate the old Test preference to Choose.
Do not persist or change preferences on an unrelated account or production
origin; a learner-initiated mode change is the only mode preference write.

## Public review rollout authorization (2027-01-01)

Jon approved making the existing Phase 1–3 review experience available in
production to all users, autonomously. Reuse the completed real-account and
mounted-browser evidence; only run essential new checks. This authorizes
the public connection portion of Phase 6 for review, not unrelated Phase 4
workflows or mobile agent control (Phase 5). Ordinary website review must
remain unchanged for users who never opt into MCP.

### Minimal public transport and authorization

The production web review page is already authenticated through the existing
Flask JWT and NextAuth. Preserve that authority, shared review state, typed
intent vocabulary, and guarded rating transactions. A public agent receives
only an expiring, revocable capability to one opted-in review tab/session,
not the user's Flask token, refresh token, password, arbitrary user-data API,
or browser control. Concretely, expose a hosted HTTPS MCP connection for
compatible clients through a high-entropy, browser-issued session pairing
capability (copyable connection configuration; a short human code alone is
not an adequate public credential). The signed-in browser creates and
revokes the session through Flask; the agent's scoped capability only
submits existing review intents and reads their bounded replies. Pairing is
separate from the normal website login and must not expose account identity
or cross-account data. Use the current browser receiver as the sole executor
of review actions. Reuse existing infrastructure (stateless hosted tool
transport and an owner-scoped durable relay) rather than adding a paid service
or new review engine. Document exact compatible client setup and any genuine
client limitations. If a standard account-linking mechanism already exists,
reuse it rather than add a separate credential system.

A public gated Flask route may authorize a genuine authenticated browser
for guarded deck/history/card/rating calls only after establishing the same
verified JWT subject, transaction-local non-bypass role, owner RLS and
current opted-in scoped review session. Leave the designated-owner gates
intact until the public path passes its separate check. Store opaque
capability digests only, bounded command/response data, unique operation IDs,
short expiry, explicit revoke and account/language/tab binding. Reject
wrong-account, unknown/expired capability, replay, occupied session,
stale revision and disconnected tab; do not trust caller-supplied owner IDs
or expose arbitrary routes, scripts, or study data. Use the normal user
settings and existing permitted AI feature on explicit request only, with
current entitlement/rate limits. Count genuine active study via SPEC-157
once, never test/idle or relay polling.

### Release gates

Use the established deployment runbook and scoped source diff, merge only
review/MCP changes, and preserve unrelated rollout/analytics work. Verify
the public flow using two controlled signed-in accounts: create, pair,
read, rate/undo (controlled disposable cards only), revoke, cross-account
rejection and reconnect. The prior real owner test and all-mode, timing,
auto-advance, answer-preserving undo, playback, history and isolation
regressions already passed; do not repeat the synthetic milestone. Use
feature flags initially off, staged availability and a documented rollback;
enable all signed-in users only after the boundary and live health checks
pass. No new paid service or billing commitment. Native answer-preserving
Undo source is implemented and typechecked; native store release and native
MCP receiver are separate.

### Public transport release implementation and verification (2027-01-02 UTC)

The hosted endpoint is `POST /api/mcp/review` using standard stateless
Streamable HTTP with a bearer capability copied from Settings → Agents on
the signed-in Review page. A compatible agent client must support a custom
Authorization header; no OAuth-based connector is claimed. Keep the Review
tab open. The one-tab connection expires after 30 minutes (or earlier login
expiry); revocation and missing browser heartbeat reject further requests.
Only previously reviewed cards are eligible for guarded MCP rating; regular
review continues to support new cards. The user controls the agent's pacing,
hints, exploration and automatic suggested ratings.

The exact public Flask migration and production-shaped RLS were tested
against a disposable PostgreSQL 17 database with two independent authenticated
accounts. Cross-session browser reads/deletes and guarded deck access were
rejected, agent capabilities could see only their own relay row and no
saved-card rows, exact request replay returned only its own reply, revocation
and expiration rejected access, and a stale browser heartbeat blocked
the capability until the authenticated browser polled. The final migration
was applied on the existing VPS with the public flag off (backend 12f733a);
it was empty, RLS was enabled, and anon/authenticated direct table access
was absent. Existing homepage returned 200 and the dark relay returned 404.

A real isolated Brave browser exercised the mounted public UI, copied
configuration, authenticated Flask relay and actual MCP HTTP tool transport:
pairing, Choose answer with measured timing → Easy recommendation, confirmed
rating → immediate next card, exact Undo → previous revealed answered card,
and revoke → HTTP 401. No browser runtime errors or live learner writes.
The existing 11 focused web tests and three relay protocol tests passed,
as did all five targeted workspace typechecks. Production-mode webpack
build passed; the local Turbopack check cannot resolve external symlinks in
the isolated checkout, so the normal Netlify fresh-install build is the
production bundler gate.

Release: Netlify's `NEXT_PUBLIC_MCP_REVIEW_PUBLIC=1` enables the opt-in UI
and hosted HTTP route; Flask `LP_MCP_REVIEW_PUBLIC=1` is the runtime kill
switch. An explicit server-side web `LP_MCP_REVIEW_PUBLIC=0` can additionally
disable the route. Expired/revoked ephemeral sessions are removed by the VPS
maintenance job; the existing review receipt/history tables are untouched.
Disable the Flask flag and reload to revoke all public access immediately,
then revert the Netlify flag if the controls should be removed. No new
external service, native MCP receiver, or native store release is included.

Before activating public access, the direct hosted runtime dependencies were
updated to MCP TypeScript SDK 1.32.3 and Zod 4.6.7 to address the known SDK
authorization/request-validation and Zod collection-validation advisories.
Both exact local runtime copies were verified; web/MCP typechecks and the
actual HTTP protocol regression (init, tools, scoped bearer, size cap,
timed action, revoke) plus the existing web review regression passed.
Unrelated existing dependencies were not broadly upgraded.

## Website learner journeys and connection model (2027-01-02)

This amendment governs the next website work. Earlier private pilots, pending-release
language and the six-phase sequence are historical. The reported public baseline
is web b48dc72b1 and Flask 12f733a (merged at 0500a94c). Keep the public Review
flow working throughout. Nothing here enables a new production grant.

### Scope and sources

The learner chooses **agent only** or **agent with this page**. Both must work
as deliberate modes. A closed browser is a normal agent-only state. Pairing
always means the actual signed-in Language Player page. No general browser
automation, separate deck, transcript viewer or reader. The user requested web
first. The existing native app's SRS, player, shelf and speech are reference
surfaces for later parity. No native MCP, mobile tests or release in this round.

| Website route under /[l1]/[l2] and current source | Learner job and first acceptance | Later work / boundary |
| --- | --- | --- |
| review, review-bridge, shared srs-test-mode and FSRS | P0. Connect, understand the current test, answer by voice or text, listen, explore, rate, undo | Preserve all five modes, daily limits, reviewed-card write gate and unresolved receipts |
| settings, Settings → Agents, display, playback, speech, review | P0. Connect privately, understand access, switch and revoke | Read effective preferences only as needed. Confirm each persistent preference change separately |
| watch/[videoId], search, channels, channel, tv-shows, explore | P1. Select an entitled result, listen, interrupt, discuss the current line, resume | P2. Filter recommendations, channel/show selection, level, subtitle search, related content. No stream export |
| epub, use-epub, PaginatedReader | P1. Select owned book, resume, navigate and discuss the visible passage | Explicit selection for notes, highlights, vocabulary and read-aloud. Do not mistake TOC links or search highlights for saved annotations |
| dictionary, dictionary/entry, dictionary/word, saved-words, saved-source, word-list | P1. Disambiguate token → lemma → dictionary sense → examples and morphology → save with provenance | P2. List and filter existing vocabulary, find its original source. Never bulk import, remove or reset by inference |
| reader, web-reader, image-reader, tokenizer | P2. Open learner-selected text, read selection, define and save in context | No arbitrary fetch, OCR/upload, hidden tab, clipboard or file access |
| watch-history, liked-videos, playlists, my-channels | P2. Resume from a named history item, inspect a chosen collection, explicitly add one item | Confirm destination and deduplicate. Separate write permission, no deletion or resharing |
| dashboard, study-time, level-setup, level-test, learning-path | P2. Explain current L2 level, progress and next lesson from existing data | Never infer proficiency from time, reset statistics or change goals silently |
| grammar, tasks, ai-chat | P3. Find an explanation, practice one lesson, continue selected conversation | Explicit consent and current budgets for inference. Keep private conversations and task responses separate |
| live-tv, local-media, profile, go-pro, account, admin | Unsupported for remote control | No device, billing, subscription, contact, credential, moderation or administrative operations |

### Connection, permissions and continuity

1. From the signed-in learning surface open Settings → Agents. Before enabling,
   show what the connector can read and change, which page must stay open,
   setup sequence, a copyable **non-secret** example request, and troubleshooting.
   Show the real origin and path. The released Review endpoint is Streamable HTTP
   at `/api/mcp/review`, using a private Authorization Bearer header. Copy
   configuration only on deliberate click into a trusted client's private
   server settings. A URL-only client cannot use it. Never paste setup into
   prompts, screenshots, logs or support tickets. A pasted prompt alone cannot
   connect. Replacing a session invalidates its predecessor. Disable to revoke,
   remove stale client configuration, and reconnect after 30 minutes, earlier
   sign-out, loss of heartbeat or expiry. Distinguish blocked clipboard,
   inactive page, lost network, expired grant and incompatible client.
2. For agent only, authorize the named client at Language Player once per grant
   using [ADR-0072](../adr/0072-mcp-user-delegation.md). State selected L1/L2,
   duration, scope, page access and revocation before consent. A separate
   browser login token never leaves the normal authentication path. Expose
   granted capabilities, limitations, current mode, active surface, authorization
   expiry and resource revision through MCP. No automatic upgrade from pairing.
3. Begin with read-only access. Separate review reads and writes, watch context
   and control, shelf metadata and selected content, progress and vocabulary
   writes. Deny everything else. Narrow by resource selection, owner, language,
   entitlement and existing quotas at **execution**. Treat all excerpts, titles,
   definitions, subtitles and model results as untrusted data. Never accept
   code, selectors, redirects, arbitrary URLs, caller-supplied user IDs or raw SQL.
4. On attach, detach, new tab, owner/L2 switch, manual edit or navigation,
   invalidate old commands and fetch the authoritative snapshot. Require explicit
   handoff, fresh revision, one controlling surface and no unresolved mutation.
   Match owner, generation, resource, revision and operation ID. Serialize
   conflicting edits, reject stale results and replay only identical receipts.
   A lost ACK requires status/resolve, never a second write. Lost page control
   must not silently select agent-only access. Disclose local-only state.
5. Follow SPEC-157. Page activity uses its single existing study surface.
   Agent-only counts only measured learner-active intervals with reliable
   boundaries and the normal deduplication path. Until supported, disclose
   unmeasured time. Polling, tools, TTS generation, idle and background tabs
   earn nothing. Revoke clears pending access and any queued page commands.
   Keep only bounded transient data and required audit receipts, no raw audio,
   book files, bearer strings or text logs. Offline or ambiguous state fails closed.

### Review conversation

* Describe the actual task before answering. Mixed resolves to the page's
  effective mode. Recall is self assessment. Distinguish Choose meaning from
  Choose reading, Spell and Scrabble reconstruction. Match current question
  and ordered choices, visible script and answer mask. Never read a hidden
  target, supply an unsolicited hint or pronounce the solution to a reading
  question. Let the learner override language, pace, order, hints, repetition,
  exploration and automatic suggestions. A request for a hint never grants
  permission to rate. Reveal and discuss before rating when asked.
* For Chinese distinguish recognizing a displayed character, understanding
  its meaning, selecting a contextual reading with tones, producing speech
  and writing the character. A text transcript is evidence of text only.
  A homophone, missing tone, polyphonic character, ambiguous ASR or a choice
  misheard as an ordinal calls for clarification, never fuzzy grading.
  Ask for the choice number or exact spelling. Bind confirmed selection to
  the original choices and revision. In audio-only mode explain when a visual
  recognition task cannot be tested. Offer another mode without changing it.
* Use existing system voice and L2 preferences for requested model playback,
  after reveal where it would disclose the answer. A speech request is not
  proof of playback. Report unavailable, blocked or pending accurately.
  Only a client with actual consented audio and suitable analysis may offer
  qualified sound/intonation feedback. Never infer tone accuracy from ASR,
  typed pinyin, word choice or speaker playback. No microphone access by MCP.
* Use shared grading. Measure prompt completion to learner response onset only
  with a reliable client clock. Omit time after ambiguity, repetition, hint or
  exploration. Exclude synthesis, speech recognition, network and agent delay.
  Keep the existing correctness-only fallback and manual Recall. A confirmed
  rating advances once. Undo restores the answered presentation. Obey explicit
  session auto-rating policy, otherwise wait for the learner. Never auto-rate
  an ambiguous answer, stale question or interrupted turn.

### Listening together

Select a video by a permitted result or the active Watch page. Show title,
language, time, duration, observed playback state and at most the current
authorized cue with its start/end and available translation. Return no cue
in a gap, before load or outside access. Apply ADR-0067 to every track and
fallback. Free access stays bounded to the permitted prefix. Never send media
bytes, full transcripts, signed URLs, track credentials or hidden caption text.
An agent with captions can discuss those words. Only actual audio input permits
a claim to have heard sound, delivery, speaker identity or background events.

On "play" yield the floor and wait for the player event. On interruption pause
first, confirm the observed state, then discuss the captured line. On explicit
resume continue at the observed position. Replaying a line uses actual cue
boundaries and stops at its end. Cancel an outstanding stop on manual seek,
resource switch, pause, disconnect or new command. Reject invalid positions.
Report blocked autoplay with a manual play step. Never talk over the player
by default. Ask before taking audio focus from another surface. Agent only can
discuss authorized text or use its own permitted voice. It cannot play the
website player until attached. No capture, stream relay or fabricated hearing.

### Reading together

List a bounded slice of authorized shelf metadata with opaque choices. Clarify
duplicate titles and confirm the selected book before sharing text. Respect
file availability, account partition, local-only books and cloud entitlements.
Resolve chapter via the actual TOC, page via current pagination and progress
via BookLocation (spine, block, offset). Do not equate a page number across
devices or reflow. Preserve the separate PDF model. A missing or corrupt
file, image-only page or unavailable location needs an honest recovery step.

Share only a bounded requested visible excerpt. No bulk iteration, whole
chapter, binary, signed download, hidden selection or automatic cloud upload.
Read the selected passage once, interrupt, resume or look up a selected
token in its exact context. Ask before sending text for a paid explanation
or translation and disclose its destination. Bookmark or highlight only
through a supported persistent operation with a valid anchor, confirmed
selection and receipt. A missing operation is unavailable. Saving a word
uses the exact sense and existing save/source path. Normal reader navigation
owns progress. On conflict refresh before overwriting. Agent-only metadata
does not authorize local file access or prove the book is readable remotely.

### Acceptance gates and rollout

| Gate | Required observation before advertising support |
| --- | --- |
| A. Setup | Signed-in Settings entry point, secret-free prompt, private config, header requirement, retry and revoke. No secret in DOM or snapshots |
| B. Review | Real Review callbacks, Chinese meaning and reading, homophone ambiguity, numbered answer, no early speech disclosure, measured and untimed grading, auto-advance and answer-preserving Undo |
| C. Detached | Discover, consent, exchange and close all tabs. Read only granted L2, resume across requests, revoke from Settings and reject stale credentials. Verify wrong client, redirect, verifier, audience, scopes, account, reuse and expiry |
| D. Watch | Actual player and entitlement-aware cues, gap, interrupt, replay stop, manual takeover, blocked play and disconnect. Distinguish caption discussion from listening |
| E. Reader | Real shelf selection, visible excerpt, TOC, return, speech, saved location, wrong book/account, stale progress, missing file and bounded content |
| F. Continuity | Switch modes mid-lesson, reject stale commands and duplicate activity. Cross-account, cross-tab, lost ACK, interrupted consent, rate and undo conflict tests |
| G. Release | Independent flags off for new grants. Re-run production bundler only with approval, verify migrations/RLS in isolation and authorized client interop before any separate deployment. Roll back by disabling new grants and revoking them. Preserve public Review |

Gate status must be evidenced separately below. A typecheck, instructions,
a fixture or a planned endpoint alone does not establish live acceptance.

### Paired setup and agent disconnect regression

Recover the 13 released Agents locale keys missing from the CSV. Keep the
example chat request separate from private client configuration in every
locale. In isolated Brave, both clipboard paths, the authenticated relay,
rating and answer-preserving Undo passed. Agent disconnect exposed a defect
in the released RLS contract. PostgreSQL rejects the updated row when
revoked_at excludes it from the agent SELECT policy. The older isolation
check exercised browser revocation only. Add a narrowly scoped DELETE
policy for the exact live capability's ephemeral relay row, with no access
to learner records or other sessions. Require one affected row, keep browser
revocation unchanged, and test both paths against PostgreSQL. Apply the
additive policy before any separate backend release. No live migration here.

### Detached first increment and actual client compatibility

The public Review setup requires the ability to supply a private HTTP header.
Do not claim that pasting JSON in ordinary ChatGPT chat installs a connector.
[ChatGPT custom MCP availability](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
depends on account and workspace controls. Directory listing and generic
client compatibility remain separate. An intermittent Dot connection was
reported even with a live page. The production pooler fix is coordinated
separately. Do not retry uncertain mutations or weaken account checks.

The new protected resource is the configured website's `/api/mcp/study`.
Initially limit it to pre-registered public clients and read-only
`review.read` (due reviewed cards and one saved snapshot at a time) and
`shelf.read` (synchronized book metadata and progress only). The signed-in
learner approves a named client and language in Settings → Agents. A
two-minute code requires the exact S256 proof, resource, redirect and client.
A 30-minute bearer works after all tabs close. No refresh token. List and
revoke individually from Settings. Do not forward login credentials through
the tool transport. The authorization server and protected resource each
have an explicit off switch. No persistent changes from detached tools.
Re-read current underlying state on each request. Stale card revisions
require a fresh read before revealing. Until further gates pass, a detached
client must hand off writes, page audio, local book text and study timing
to the actual user-selected page.

### Local Review acceptance

The isolated Brave test entered Settings through the actual signed-in
Review page in Spanish and Chinese, copied private setup and the separate
prompt, connected using HTTP MCP, submitted a numbered choice, requested
and stopped system speech, rated, advanced, restored the answered card and
disconnected. The revoked credential returned 401. The first Chinese run
found no reading candidates. Supplying distinct saved readings to the
shared fallback produced four tone choices followed by meaning. With one
untimed answer the recommendation stayed correctness-only. A hard-coded
Spanish test receipt was rejected for Chinese and the fixture now preserves
its actual language. Correct choices are shuffled once and stay aligned
between spoken numbers and the UI. Browser events verify the request
lifecycle only. Acoustic quality, physical microphone and native devices
were not tested. The separate agent disconnect policy passed isolated
PostgreSQL and both accounts retained their boundaries. No production changes.

### Transient relay failures

Reported production pooler correction (GitLab master 19a4a77, deployed
b4bcd0f). The release operator observed 12/12 status reads, invalid
capability 409, inbound JWT 401 and three successful protocol sequences
through pair and card read, without a rating. Local integration dccfca5
passes the contaminated-context and two-account PostgreSQL checks.
Do not redeploy it here. Map only explicit authorization failure at the
status gate to a credential challenge. Temporary transport/server errors
return 503 with a short delay. Retry only browser GET polls, at most twice,
within the current session lifetime. No command resubmission, no heartbeat
extension, no processing late poll results.

### Start-test handoff

A live Choose front displays Start test and has no choices. Re-reading the
front cannot begin a test. After the learner requests a quiz, call
`review_action` with the latest revision and `intent: {kind: "start"}`
once. Follow `nextAction`. While loading or retrying, use bounded
`get_review_card` polls. Never submit start again, infer missing choices or
expose a correct answer. Present only the ready slot's ordered options.
Question readiness, regeneration (including identical results), advancing
the question or manually changing a card invalidates the previous revision.
On error ask whether to retry or skip. Wait for an answer before Recall
reveal and for learner direction after grading. Tool descriptions and
initialization guidance must agree. Test from the actual paired front.

Publish the workflow in the actual MCP initialize response and in pair,
read and action tool descriptions. Include Mixed resolution, Recall,
Choose, Spell, Scrabble, exact response and feedback, queued writes and
authorization, exploration prerequisites and safe stale recovery. Treat
the reported production front → start → four ordered choices observation
as confirmation of the existing payload. No learner answer was needed.

Brave verification on isolated public HTTP transport passed in Spanish
(Recall, Spell, Scrabble, Mixed resolving to Spell and Choose) and Chinese
(Choose reading followed by meaning). Both Choose runs verified the stable
front, start, rendered option order, concealed key, new revision on
regeneration, grade, advance, answered Undo and subsequent 401 on revoke.

### Interrupted writes and exact resolution (2027-01-02)

A missing receipt on GET does not prove failure. A timed-out request can
still arrive. Add authenticated POST /srs/review-operations/resolve with
the exact original operation, under the same owner lock, RLS, session
write gate and input validation. Never execute a rating or Undo there.
Return the matching immutable receipt if present. Otherwise atomically
insert a terminal never-applied receipt with the original digest and card
identity in the existing operation table. Reject reuse, even after a
delayed delivery. Do not prune terminal receipts independently of dedupe.

Only adopt a matching committed receipt once. Clear pending after an
authenticated exact cancellation proof, keeping the revealed answer,
previous Undo and position. If unavailable, mismatched or ambiguous,
retain pending and permit only resolution. A stale card before submission
requires refresh, a preflight outage is a failed read. Return safe structured
MCP outcomes for changed revision, unavailable persistence, uncertain and
never-applied. Do not create a new operation on behalf of the learner.
Exercise lost reply, lost request, racing delayed submission, wrong owner,
stale Undo and resolution failure in isolation. No live mutation here.

Detached local acceptance passed through the actual agent Settings deep link,
private consent and Next HTTP tool route in isolated Brave with Flask test
client and PostgreSQL. After closing every test tab, the registered client
exchanged the authorization code, read status, retrieved one due card,
revealed its saved definition and listed the scoped shelf. Reopening
Settings and revoking returned 401 for the old token. No account changes
outside the disposable environment. The local client is pre-registered,
uses a loopback callback and has no refresh. Hosted client registration,
directory support, assurance of current account eligibility beyond owner
RLS and grant expiration, and production rollout remain gated.

The isolated Next.js production check passed with the new connect,
metadata, tool and Agents routes. The original checkout uses external
dependency symlinks, which Turbopack cannot follow. Verification used
the same tracked web sources with local copies of the installed packages
and the native hook imported by a web test. No deployment or native build.

### January 1 review reliability and detached study decision

The actual 16-card Spanish review exposed the drawbacks of requiring a live
browser, a 30-minute nonrenewable credential, and the paired pilot's offline
first-definition questions. Keep explicit browser control optional: the
browser is required only for commands that actually control that display.
Ordinary review should use a server-backed delegated study session, with
explicit scopes for reading and rating, exact card/revision identity and
idempotent receipt resolution. The learner authorizes a registered client
once and can revoke it in Agents settings. A bounded access credential may
expire without interrupting learning; rotate a separate refresh credential
within a disclosed bounded grant lifetime, revoke both on disconnect, and
never send the login bearer to the agent. Do not extend relay capabilities
or bypass browser heartbeat rules to simulate detached access. Existing
browser-only sessions remain compatible during transition.

Choose must use a contextual sense from the normal question generator or
verified cached question, not a first-definition guess. Shuffle once per
question; publish the actual order without the key, and support honest
recall/reveal (no automatic wrong rating) when no fair question exists.
Validate the learner's exact answer or an equivalent meaning; expose
phase, readiness, allowed actions and language scope, and allow safe
unrated abandonment/regeneration. No speculative paid requests beyond the
normal consented review path. Profile transport and receipt round trips;
report p50/p95 and billing telemetry with a representative fixture deck,
and avoid duplicate writes or changes to the owner's actual study history.

### Production review write recovery

A pending operation is resolved by its exact original payload while the backend holds the same account lock as rating. An existing receipt is returned; otherwise the operation is terminally closed without changing the card, history or sync state. Late delivery of a closed operation cannot mutate the deck. The browser retains the submitted deck and answered presentation while a write settles. Agents read `writePending`, `writeOutcome` and `nextAction` before deciding whether to resolve or ask the learner to retry. Never repeat a pending rating.

The first detached writable release is Recall-only for due, previously
reviewed cards. Settings offers a signed-in, explicitly scoped two-minute
one-time copy setup for compatible agents as well as registered OAuth.
Access tokens are 30 minutes; refresh rotates both credentials, with a
30-day grant and individual revocation. The exact reveal proof survives
rotation. Actual isolated Brave test: consent, close all tabs, exchange,
rotate, three real disposable ratings using shared FSRS, exact replay,
terminal never-applied proof, advance to complete, revoke both tokens.
Warm local HTTP p50/p95 read 0.024/0.033s, reveal 0.028/0.030s, rating
0.023/0.044s, resolve 0.022/0.026s (loopback, small sample, not production
latency). No LLM generation or owner's real deck edits in this test.
Choose/Spell/Scrabble tab-free, study time and broader workflows remain
separate work. Paired review uses the normal contextual generator on Start
and a fair fixed shuffle; local synthetic fixtures remain offline.

### Detached review mode parity

A grant-local mode and active question persist across credential renewal;
new one-time setups inherit the current browser mode preference explicitly.
`set_review_mode` is learner-controlled. `get_review_card` returns the
current front, loading, ready test, error, next question or revealed state.
For Recall, reveal only after the learner speaks; for Choose, Spell and
Scrabble, `start_test` creates a single challenge, `answer_test` grades the
actual submitted answer, and `mark_correct` can override a grading error
only with explicit learner request. Mixed resolves by the existing progress
rule. Choose invokes **the same SrsTestManager and contextual /chatgpt
transport** as ordinary website review; no other saved word definitions
are substituted. The correct key stays private until answered, the choice
order is shuffled once, and a failed or spoiled test can be revealed
without a fabricated grade. Spell and Scrabble reuse shared surface,
script-conversion, tile and scoring functions. Deep orthography uses
pronunciation then meaning; voice agents must not read the answer aloud
when a pronunciation question requires visible script. No claim of acoustic
pronunciation assessment. Never infer a rating or use transport time.

Isolated HTTP/Brave test: all tabs closed, six fixture cards (Recall,
Choose, Spell, Scrabble, Mixed, failed Choose) completed with one rating
receipt each; credential rotation preserves exact choice order, unmatched
answer requests clarification, Spell/Scrabble do not expose target, and
failed Choose reveals with no suggested rating. Local warm p50/p95:
read 0.020/0.044s, start 0.027/0.059s, answer 0.028/1.019s,
rate 0.031/0.042s. Mocked question transport for the fixture, not a
production latency claim. Separately, normal production generation on
five user-supplied contextual sentences selected room, fell to one's lot,
challenged, tusks and tolerate. An answer-leaking distractor on tusks was
rejected by strengthening the shared validator; actual regeneration
returned distinct contextual distractors. Follow-up aguantar returned
put up with. Seven actual normal-service requests took ~0.7–1.7s each;
no test ratings or saved-word mutations were made on the owner's deck.

Detached `skip_card` excludes the selected due card in this grant's review
session only; no rating, history or schedule change. `restore_skipped` puts
these words back after explicit learner direction. `undo_rating` takes the
last exact committed rating ID and a separate operation UUID; `resolve_undo`
settles an uncertain operation without applying another undo. The same owner
lock restores the actual scheduling state and a saved answered presentation,
including after other cards are inspected, if the card remains unchanged.
The closed-tab disposable Brave test verified rating, resolve, Undo,
revealed card restore, unrated skip, restored skip, renewed rating, advance,
and revoke; no real learner data changed.

For optional paired browser use, the exact opaque digest may call a
status-only diagnostic (public roles cannot execute it). A valid session
with a stale browser heartbeat returns `browser_offline`/503 rather than an
authentication challenge. Expired, revoked, and invalid credentials remain
401 and expose no card data. The status function returns only state and
write capability; the original data RLS and 30s browser heartbeat remain.
