# ADR-0055 — AI Chat: server-side role-play conversations, one shared chat core, Pro-only

**Status:** Accepted (2026-11-29) — implemented in code; the Supabase migration was applied on 2026-11-29 and the avatar sheet was replaced with a grid-clean 20×10 sheet on 2026-11-29
**Revision 1 (2026-11-29):** replies are segmented into **dialogue** and **narration**, the student can send **actions** (Say/Do), and the situation can be expanded by a Pro-gated **Auto-fill more details** call. Decision 5 is amended (a turn is a segment array, not one plain string; narration is L2 and tokenized but never spoken), decisions 1–4 and 6 stand (decision 3's Pro gate now also covers the situation-details route), and decision 7 records the scene-expansion call. No new table or endpoint family beyond the situation-details route; the messages row now stores parsed segments instead of a single content string.
**Revision 2 (2026-11-29):** a student action is **absorbed into the AI's narration** instead of being rendered as its own block (decision 7 amended), and each conversation gets an **avatar cast from a 10×20 portrait sheet** by the metadata call (decision 8 added). The action row still exists in storage for history/retry; only its rendering changed. The avatar adds two nullable columns to the conversation row, no new table or endpoint.
**Revision 3 (2026-11-29):** decision 8 is amended so the model returns the **cast fields** `ROW`/`GENDER`/`AGE`, never a column; the server computes the cell from the fixed 10×20 grid, which keeps every cast on the correct male/female block and makes the seeded gender/age the source of variety for neutral scenes. Existing conversations keep their stored portrait. Decision 6's auto-fill call also returns role suggestions for empty fields (still only appended details for the situation). The conversation header, new-chat form and history menu gain the details, swap and duplicate affordances.
**See also:**
- [SPEC-115: AI Chat — role-play conversations in the L2](../specs/115-ai-chat-roleplay.md) — the design this record authorises
- [SPEC-035: AI Explanation follow-ups](../specs/035-ai-explanation-follow-ups.md) — the existing "Let DeepSeek Explain" chat whose transport and actions are reused
- [ADR-0034: Pro gating](0034-pro-gating-freemium-strategy.md) — decision 3 makes AI features hard Pro-only; this record amends its "not advertised" consequence for the AI Chat entry point only
- [ADR-0023: Proxy Supabase Auth through Flask](0023-proxy-supabase-auth-through-flask.md) and [SPEC-039: Full database migration](../specs/039-full-database-migration-supabase.md) — Flask is the only gateway, Supabase the row store
- [ADR-0053: Task state syncs through Flask](0053-task-data-sync-and-user-files.md) and [SPEC-111: Task data sync](../specs/111-task-data-sync-and-recordings.md) — the precedent for per-user study data on the server
- [ADR-0051: Static `[l1]/[l2]` shell](0051-cacheable-app-shell.md) — no `searchParams` under the language pair; the conversation id is a path segment
- [ADR-0003: Do not share UI components](0003-no-shared-ui.md) — share logic, not views
- [ADR-0047: Mobile keyboard-aware inputs](0047-mobile-keyboard-aware-inputs.md) — the composer rule

---

## Context

Three things exist today:

1. **Let DeepSeek Explain** (SPEC-035) — a streaming, multi-turn explanation chat,
   used by the dictionary popup and entry tabs, every reader, the EPUB page,
   text-block action menus and video Ask AI. It is Pro-only, its prompts are built client-side from
   `translations.csv` keys, its transcript is client-owned (optionally persisted in
   `localStorage` / `AsyncStorage`), and its streaming client
   (`useStreamingExplanation`) is hard-wired to `POST /chatgpt/stream`, whose body is
   `{ prompt, messages? }` and whose SSE payloads are `{"t": token}` and `[DONE]`.
2. **The tokenized-text action menu** — Copy, Speak, Let DeepSeek Explain,
   Translation. Every action already works on a block of L2 text.
3. **Per-user server storage** — Flask routes over Supabase with JWT ownership,
   established for notes (SPEC-039) and study data (SPEC-111), with an RLS/grants
   baseline and a server-side Pro helper (`utils_user_data.is_srs_pro`).

What does not exist is a **role-play** surface: an AI that opens a scene, stays in
character, speaks only the L2, and keeps replies short and conversational. Its needs
differ from the explanation chat in six ways that decide this record:

- The system instruction is behavioural (tone, length, no Markdown, stay in
  character) and must be authoritative for the whole conversation, not a prefix the
  user's next message can wash out.
- The transcript is **study work**: it must survive a reinstall and appear on the
  student's other device.
- The model must not be callable for free, because multi-turn role-play is the most
  expensive AI surface in the product.
- The opening turn is the AI's, so the stored transcript does not start with a user
  message.
- The scene must be able to **react physically**. A character walks to a corner, a
  shelf holds colours and sizes, an action has an observable outcome. A speech bubble
  cannot express any of that, and a plain transcript cannot distinguish "she says"
  from "she does".
- The character needs a **face** that fits the place and the role. A supplied
  200-portrait sheet can supply one if the model does the casting; a hard-coded
  Sparkles icon is the fallback, not the goal.

The temptation is to add a third AI stack (new prompt builder, new stream parser,
new action menu). That is the outcome this record exists to prevent.

## Decision

**1. Conversations are stored on the server, with a client mirror.**
Two Supabase tables (`ai_chat_conversations`, `ai_chat_messages`) behind Flask CRUD
and a streaming endpoint. The client keeps a capped mirror
(`localStorage` / `AsyncStorage`) for instant rendering and reconciliation, but the
server is authoritative: the list is replaced by the server's rows on every
successful load, and a delete is confirmed by the server before it is removed
locally. The message list sent to the model is rebuilt from the stored turns, never
trusted from the client, so a crafted request cannot inject a fake conversation.

**2. The model is called through a role-play endpoint, not `/chatgpt/stream`.**
The system prompt, the opening instruction, history trimming and serialization, the
reply parser, the situation-details prompt, the metadata prompt (title + avatar) and
the reply sanitizer live in `utils_ai_chat.py`. `/chatgpt/stream` stays exactly as it
is — it is the explanation chat's single-turn/multi-turn transport and is used by
surfaces that must keep working unchanged. The role-play endpoint additionally emits a
`title` event and is non-cached, because replaying a cached reply would ignore the
scene.

**3. AI Chat is Pro-only and enforced on the server.**
`utils_user_data.is_srs_pro` gates the create, message and situation-details
endpoints; list/detail/delete stay available to a lapsed subscriber so their own
history is readable and removable. The client shows the existing Pro gate, using the same subscription
context as the explanation surfaces.

**This amends ADR-0034's "AI explanation is Pro-only and not advertised" stance for
the AI Chat entry point only.** The product requires a visible **Study → AI Chat**
menu item; a visible item necessarily advertises an AI feature to free users. AI
explanations remain unadvertised. The alternative — hiding the item from free users
— is a one-line client change and does not affect this record's storage, endpoint or
gate decisions.

**4. One shared chat core; two UIs.**
The SSE parser is extracted from `useStreamingExplanation` into
`packages/api-client/src/sse.ts`; both the explanation hook and the new
`useAiChatStream` use it. Role-play types, limits, title fallback and mirror helpers
live in `packages/utils` (pure). The message action menu is the existing
`TextActionMenu`, extended on mobile with the `alwaysShow` / `translationBelow` props
web already has. `AiExplanation` keeps its UI and only swaps its parser. No new
markdown renderer, no second tokenizer, no second TTS/translation path.

**5. Replies are segmented into dialogue and narration; every segment is plain L2, tokenized and Markdown-free.**
The model writes line-prefixed `SAY:` / `NARRATION:` parts. The server parses them
into ordered segments, strips the markers, streams typed `s`/`t` events and stores
the same segments — so the client never parses the protocol and cannot drift from the
stored shape. Dialogue is spoken and gets the full four-action menu; narration is
scene text, tokenized and tappable but never spoken, and its menu omits Speak.
Streaming text is shown plain and tokenized once on completion, through the existing
batched lemmatization pipeline (ARCH-017). No Markdown is rendered in chat.

**6. The title is model-generated once, with a deterministic fallback.**
After the opening turn is persisted, one small non-streaming call produces a 2–5
word title in the student's L1, sanitized and stored. A failed or empty title falls
back to `"{AI role} · {situation excerpt}"`; the fallback is stored too, so there is
no retry loop and the list never shows a blank row.

**7. The scene can be expanded, and the student can act.**
The new-chat form has an **Auto-fill more details** button backed by
`POST /ai-chat/situation/details` — a Pro-gated, rate-limited, non-streaming call
that returns at most 100 words of L1 detail to **append** to the situation (it never
rewrites it). A **Say / Do** toggle chooses whether the next student message is
dialogue or an action. An action is stored as an `action` segment and serialized to
the model as `ACTION:`, but it is **not rendered as its own block**: the assistant's
first narration absorbs it in the second person and states the observable result
("You check the price tag on the red shorts, and the price tag reads 498 yuan."). The
stored action is rendered as narration with Retry only when no narration absorbed it
(failure, or a dialogue-first reply). There is no dice, inventory or world-state
store: the model narrates a plausible, consistent outcome from the scene and the
conversation so far.

**8. The AI character is cast from a portrait sheet by the metadata call.**
The title call becomes a metadata call that returns `ROW`, `GENDER` and `AGE` on a
supplied 10×20 sheet (rows = ethnic background; columns 1–10 men and 11–20 women,
aged 20–65). The server computes the column from the fixed grid — the model never
returns a column — so every cast lands on the correct block. The L2, the situation and
both roles are the casting brief; the server seeds a random gender and age band when
the scene leaves them open, and the prompt makes that seed authoritative for neutral
scenes so consecutive conversations do not all get the same portrait. The cell is
validated, stored on the conversation (`avatar_row`, `avatar_col`) and returned by
every conversation read. The L2 default row is the fallback; an absent/failed cell
shows the existing `Sparkles` icon. The sheet is a static asset (one derived
2000×1000 JPEG per app), not a per-avatar file or a runtime download.

## Consequences

**Positive**

- A conversation is study data: cross-device, reinstall-proof, deletable, and gone
  with the account (cascade).
- Cost is bounded by Pro enforcement, a 30-message / 6 000-char history window, a
  220-token reply cap, a 500-message conversation cap, a 30/min per-IP limit and an
  auto-fill call capped at 100 words / 20 per minute.
- The next AI surface reuses the parser, the action menu, the tokenizer and the
  explanation card instead of duplicating them.
- The explanation feature is untouched behaviourally: the only change is where its
  SSE lines are parsed, covered by its existing tests.
- The server owns the prompt, so the tone contract cannot be edited by the client or
  diluted by a crafted history.

**Negative / accepted**

- Two AI transport endpoints exist (`/chatgpt/stream` and the role-play stream). They
  serve different contracts — stateless prompt vs server-owned conversation — and
  merging them would force the explanation surfaces onto the Pro/auth path they do
  not need. Sharing happens at the parser, not the route.
- The mirror is a second copy of data and must be reconciled; the rule "server list
  replaces the mirror" is the invariant that keeps it honest.
- The Pro check adds a subscription query to each model turn. It is one indexed read
  per turn, and it is the price of server-side enforcement.
- The format adds a parser to trust. The server strips markers before anything is
  sent or stored; a model that ignores the format degrades to one segment (dialogue,
  or narration after an action), logged as `protocol-fallback`, never a broken chat.
- Auto-fill lengthens the scene, and every later turn carries it in the system prompt.
  The 100-word / 1 200-char cap is the bound; it is one extra short call per press,
  not per turn.
- Narration consistency is a prompt contract, not stored state. A very long
  conversation could drift; a compact "scene so far" summary is the v2 answer, not a
  v1 table.
- Hiding the student's action trades explicitness for immersion. The pending line and
  the AI's restatement keep it visible in the beat; the stored action backs Retry. A
  "show my action" toggle is the escape hatch if students miss their own input.
- The avatar sheet is a coarse, fixed category set and is only as good as its cells.
  The supplied file has two grid defects (row 3 col 1; row 9 cols 1–10), so asset QA
  is a release gate, not a polish item. Casting is scene plausibility, not a
  classification of the student, and the L2 map is only a fallback.
- One 2000×1000 JPEG (~450 KB) ships in both apps and is preloaded on web. That is
  the cost of a face on every character; a per-avatar file set would be 200 requests
  and a worse cache story.
- Role-play prompts are English constants, not `prompt.*` i18n keys. That is a
  deliberate exception to the client-prompt convention: model instructions are not UI
  copy, and translating guardrails would make behavior locale-dependent. The scene
  itself is in the student's words, and the title request explicitly names the L1.
- Metadata generation adds one small call and a little latency to the opening turn;
  the greeting is already on screen before the title and avatar arrive, so the student
  never waits for them to start typing.

## Alternatives considered

| Option | Why rejected |
|---|---|
| Store conversations only on the device (reader Ask-AI pattern) | Contradicts the requirement that history persists until the student deletes it; a chat started on web would be invisible on the phone, and clearing storage would lose study work. |
| Store conversations in `user_files` (SPEC-113) | The store is for bytes; a conversation is structured, queryable, per-turn data with ordering, idempotency and a message cap. A JSON blob would lose all of that and complicate deletion per turn. |
| Generalize `AiExplanation` into a shared chat component | It is a 1 280-line component consumed by the dictionary popup and entry tabs, every reader, the EPUB page, the text-block action menu and video Ask AI. Role-play has a different header, composer, transcript rendering, persistence and title. Generalizing it would put all of those at regression risk for little reuse. |
| Send the system prompt as the first user message through `/chatgpt/stream` | The client would own the tone contract and the history, so a crafted request could drop or rewrite it; the server could not enforce Pro, persist turns, generate a title or bound cost. |
| Client-side Pro check only | The endpoint spends money; the client is not a trust boundary. |
| Reuse the explanation prompt builders (`buildWordExplainPrompt`, `buildExplainBlockPrompt`) | They are word/block explanation prompts with a backtick-tokenization instruction; the role-play prompt is behavioural and whole-segment tokenized. Sharing them would produce a muddled prompt on both sides. |
| Cache role-play replies with `ask_stream_messages_with_cache` | Identical prompts are meaningless in a conversation and a cached reply would ignore the scene state. |
| Write narration in the student's L1 | It breaks the single-language prompt contract and removes reading practice from the half of the turn that describes the world. The product chose L2 for both kinds of text; the dictionary and translation actions are the scaffolding. |
| Return the reply as one JSON object (`{"parts":[…]}`) | Not streamable line-by-line, and every token goes through escaping, which makes partial output ugly and parse errors fatal. A line protocol streams and degrades gracefully. |
| Parse the protocol on the client | Two parsers (Python for storage, TypeScript for display) inevitably drift; the server already owns the stream, so it can emit typed events. |
| A separate "Do" input instead of a toggle | More chrome on the chat screen for a one-bit choice; a two-pill toggle is one tap and stays discoverable. |
| Auto-fill rewrites the situation | It would clobber edits and make the student re-read their own scene; append-only keeps them in control. |
| Render the action as its own block or bubble | The product chose the text-adventure beat: one narration line that contains the action and its result. A separate block reads like a chat message the character ignored, and a bubble implies the student said it aloud. |
| Let the student pick or re-roll the avatar | The character is cast from the scene; a picker adds a decision the student did not ask for. A re-roll is a later UI change. |
| Cast the avatar with a deterministic L2 map only | It would give every Chinese conversation the same clerk and cannot honour "an elderly woman" or a Toronto Chinese shop. The model casts; the map is the fallback. |
| Ship 200 individual avatar files | 200 requests, 200 cache entries and a manifest that must stay in sync; one sprite sheet is one request and one cache entry. |
| Have the client crop by pixel math on a 2912-wide source | The cells are 145.6 px wide; fractional offsets and DPR scaling produce seams. A derived 2000×1000 sheet gives integer 100 px cells and clean crops. |

## Follow-up

- When the endpoints ship, add the `/ai-chat/*` rows (including
  `POST /ai-chat/situation/details`) to
  [ARCH-003](../arch/003-python-backend-architecture.md).
- If prompt-adherence violations (long replies, Markdown leakage) show up in the
  `[ai-chat]` logs, the tuning is a prompt change plus (optionally) a one-line
  reminder on the next turn — not a schema or API change.
- If a free trial is ever wanted, it needs a quota decision and a revision of this
  record; it is not a client flag.
- Before the avatar asset is committed, repair row 3 col 1 and row 9 cols 1–10 (or
  regenerate the sheet) and run the row/column checklist; the casting prompt assumes
  a clean grid.
