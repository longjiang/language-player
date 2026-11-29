# SPEC-115: AI Chat — Role-play Conversations in the L2

## Metadata

- **Spec ID**: SPEC-115
- **Feature**: "AI Chat" — the student sets a situation and the two roles, a conversational AI opens the scene in the L2, the AI interleaves dialogue with physical narration, the student can speak or act, and the conversation stays until deleted
- **Status**: draft (design only — no code written yet)
- **Created**: 2026-11-29
- **Revised**: 2026-11-29 — assistant turns now carry narration as well as dialogue; the student can send actions; the situation gains an **Auto-fill more details** button
- **ROADMAP Phase**: Phase 5 — Content Features
- **Scope**: Web (Next.js), Mobile (React Native/Expo), Python (Flask), Supabase
- **Governing decisions**: [ADR-0055](../adr/0055-ai-chat-roleplay.md) (server-side conversation history, one role-play surface, Pro gate), [ADR-0034](../adr/0034-pro-gating-freemium-strategy.md) D3 (AI is hard Pro-only), [ADR-0051](../adr/0051-cacheable-app-shell.md) (static `[l1]/[l2]` shell; no `searchParams`), [ADR-0023](../adr/0023-proxy-supabase-auth-through-flask.md) (Flask is the only gateway), [ADR-0003](../adr/0003-no-shared-ui.md) (share logic, not UI)
- **Related specs**: [SPEC-035](035-ai-explanation-follow-ups.md) (the "Let DeepSeek Explain" chat this reuses), [SPEC-033](033-selection-actions.md) (tokenized-text action menu), [SPEC-114](114-tokenized-dictionary-surfaces.md) (tokenized rendering rules), [SPEC-051](051-mobile-text-scale-parity.md) (text scale), [SPEC-111](111-task-data-sync-and-recordings.md) / [SPEC-113](113-user-file-store.md) (server-side study data precedent), [SPEC-039](039-full-database-migration-supabase.md) (Supabase is the store, Flask the gateway), [SPEC-041](041-delete-account.md) (account deletion), [SPEC-053](053-mobile-offline-mode.md) (local mirror + outbox precedent)
- **As-built refs**: [ARCH-031](../arch/031-tts-voice-selection.md) (TTS voice selection), [ARCH-017](../arch/017-tokenization-batch-lookup-pipeline.md) (batched lemmatization), [ARCH-027](../arch/027-per-aspect-logging.md) (logging), [ARCH-003](../arch/003-python-backend-architecture.md) (endpoint table — update when this ships)
- **Web refs**: `apps/web/src/components/layout/header.tsx`, `apps/web/src/components/ai-explanation.tsx`, `apps/web/src/components/text-action-menu.tsx`, `apps/web/src/components/tokenized-text.tsx`
- **Mobile refs**: `apps/mobile/components/layout/NavBar.tsx`, `apps/mobile/components/layout/HamburgerDrawer.tsx`, `apps/mobile/components/dictionary/AiExplanation.tsx`, `apps/mobile/components/TextActionMenu.tsx`, `apps/mobile/components/TokenizedText.tsx`
- **Shared refs**: `packages/utils/src/ai-prompts.ts`, `packages/utils/src/ai-follow-ups.ts`, `packages/utils/src/ai-chat-history.ts`, `packages/api-client/src/chat.ts`, `packages/api-client/src/client.ts`
- **Backend refs**: `zerotohero-python-server/routes/core.py` (`/chatgpt/stream`), `zerotohero-python-server/app_chatgpt.py`, `zerotohero-python-server/routes/user_notes.py` (auth + CRUD precedent), `zerotohero-python-server/utils_auth.py`, `zerotohero-python-server/utils_user_data.py` (`is_srs_pro`)

---

## Overview

The dictionary and reader already have an AI surface: **Let DeepSeek Explain**, a
streaming explanation card / multi-turn Q&A about a word or a block of text
(SPEC-035). It is reactive — the student asks, the model answers, and the answer is
about language.

AI Chat is a different task. The student needs to **practise a real-world
conversation**: pick a scene ("first time in a Li-Ning store, buying sports shorts
for 200–300 yuan, MasterCard only"), say who they are ("a shopper") and who the AI
is ("a store clerk"), and then talk. The AI **opens** the scene in the L2, replies
like a person rather than a dictionary, and never lectures. Every AI segment is
tokenized L2 text — tap a word to look it up; a dialogue segment carries the same
four-action ⋯ menu the rest of the app uses (Copy, Speak, Let DeepSeek Explain,
Translation) and narration carries the same menu minus Speak.

The role-play is physical as well as verbal. The AI interleaves what the character
**says** with short **descriptions** of what happens around the student ("the clerk
leads you to another part of the store", "the price tag reads 498 yuan"), and the
student can switch between **speaking** and **acting** ("check the price tag on the
red shorts"). Both kinds of AI text are L2: dialogue is what gets spoken (TTS),
narration is scene text that is read and tokenized but never spoken. To make the
scene concrete, the new-chat form has an **Auto-fill more details** button that appends
realistic detail — time of day, city, the store and its layout — to the situation
the student already wrote.

Conversations are study work, so they live on the server (Supabase behind Flask),
with a local mirror for instant rendering, and stay in the list until the student
deletes them. The feature is Pro-only, matching the existing AI gate.

The technical goal is **reuse, not a second AI stack**. Streaming, prompt assembly,
message actions, TTS, translation, tokenization and the Pro gate already exist. This
spec extracts the one genuinely duplicated piece (SSE parsing) into the shared API
client and reuses every other surface as-is; the new code is the role-play prompt
contract, the conversation store, and the two chat screens.

---

## Decisions (approved 2026-11-29)

| # | Decision | Rationale |
|---|---|---|
| D1 | **Conversations are server-synced, with a local mirror.** New `ai_chat_conversations` / `ai_chat_messages` tables; Flask CRUD + streaming; web/mobile mirror to `localStorage` / `AsyncStorage`. | A conversation is study work, not a cache. It must survive reinstall and appear on the other device. The mirror keeps the list instant and usable while the network is slow. Follows SPEC-039 / SPEC-111. |
| D2 | **Pro-only**, enforced **on the server** for the three model-calling calls. | Consistent with ADR-0034 D3 (AI explanations are hard Pro-only) and bounds multi-turn token cost. The client-only gate that AI explanation uses is not enough for a cost-bearing endpoint. |
| D3 | **Extract a shared chat core; keep `AiExplanation`'s UI.** | `useStreamingExplanation` is bound to `/chatgpt/stream` and inlines its SSE parser. Extract the parser + the shared transport, add role-play types/prompts, and let `AiExplanation` swap to the shared parser with no behavior change. Do not generalize a 1 280-line component that the dictionary popup, entry tabs, readers, EPUB page, text-action menu and video Ask AI all consume. |
| D4 | **The model generates the short conversation title on the first AI turn.** | The list should read like a chat app ("Xiao Wang at Li-Ning", "Shopping for shorts"), and only the model can turn a free-text situation into a name. A deterministic fallback (`{AI role} · {situation excerpt}`) covers a failed title call. |
| D5 | **Assistant turns are segmented into dialogue and narration, and students can send actions.** The model emits a line protocol (`SAY:` / `NARRATION:`), the **server** parses it into ordered segments and streams typed segment events; segments are stored and rendered as separate blocks. | Physical action cannot live inside a speech bubble. Parsing on the server keeps one implementation (no Python/TypeScript parser drift), lets the persisted row and the stream agree, and keeps the protocol invisible to the client. Narration stays L2 so every line is still practice. |
| D6 | **The situation can be expanded by an "Auto-fill more details" model call.** A Pro-gated `POST /ai-chat/situation/details` returns up to 100 words of L1 detail that the client appends to the existing situation. | A one-line scene ("buy shorts at Li-Ning") gives the narration nothing to use. The button turns it into a concrete place without asking the student to invent a city, a mall layout and a time of day; it appends and never rewrites, so the student stays in control. |

### Consequence of D2 that needs to be recorded, not hidden

ADR-0034 describes AI explanations as Pro-only **and not advertised**. A visible
**Study → AI Chat** menu item (which the product request explicitly requires) does
advertise an AI feature to free users. ADR-0055 records this as a scoped amendment:
AI Chat is advertised, AI explanations stay unadvertised. If the product decision is
instead "hide the item for free users", the only change is a client-side visibility
condition plus the gate screen becoming unreachable from the menu; the server rule is
unchanged.

---

## Goals and Acceptance Criteria

| # | Goal | Acceptance |
|---|---|---|
| G1 | Accessible from Study | Web header and mobile NavBar + hamburger drawer show **AI Chat** in the Study group; both open the history list for the current L2. |
| G2 | Start a chat from a scene | New-chat screen collects situation, student role, AI role; **Start chat** is disabled until all three are non-empty; the server rejects missing fields with 400. |
| G3 | The AI initiates | The first visible content is an assistant turn in the L2 (its first segment may be narration), generated without any student text. |
| G4 | Human, short, plain replies | Every assistant reply is one or two sentences (≤ ~30 words), plain text, no Markdown/bold/italics/headings/lists/tables/code/emoji/stage directions, and not encyclopedic. Verified by prompt contract + a server-side sanitizer that logs violations. |
| G5 | Tokenized AI messages | Assistant messages render through `TokenizedText`: tapping a token opens the dictionary popup; script preference (simp/trad) and phonetics settings apply; saved words highlight. |
| G6 | Per-segment action menu | Every completed assistant **dialogue** segment shows the vertical `⋯` trigger with exactly **Copy**, **Speak** / **Stop**, **Let DeepSeek Explain**, **Translation**; narration shows the same minus **Speak**. Each action works on that segment's text. |
| G7 | Persisted history | Conversations survive reload, app restart, reinstall and sign-in on the other device. The list shows the AI role and the subject, most recent first, with search. |
| G8 | Student-controlled deletion | Deleting a conversation asks for confirmation, removes it from the list and from the server (messages cascade); account deletion removes every conversation. |
| G9 | Pro gate | A free user sees the gate instead of the list; the server refuses model calls with 403 `pro_required`; a lapsed Pro user can still read and delete existing conversations. |
| G10 | Privacy | A user can never read or delete another user's conversation (404, no existence leak); conversation text never appears in server logs. |
| G11 | Honest failure states | The mirror renders immediately; a failed send never shows a phantom assistant reply and never duplicates the student's message on retry. |
| G12 | No voice, no attachments | The composer has only a text field and Send. No microphone, no file/image picker, no attachment endpoint. |
| G13 | Internationalized | Every user-facing string comes from `translations.csv` via `t()`; all 18 locales present. |
| G14 | Auto-fill adds scene detail | The **Auto-fill more details** button appends L1 detail to the situation (never rewrites), ≤ 100 words, keeping the field ≤ 1 200 chars; it is disabled on an empty field and within 80 chars of the cap; failure leaves the text unchanged. |
| G15 | The AI can act, not only speak | An assistant turn interleaves **dialogue** and **narration**. Narration renders as a separate description block (never inside a speech bubble), is tokenized L2, and is never spoken by TTS. |
| G16 | The student can act, not only speak | A Say / Do toggle chooses the next message kind; an action is stored and displayed as an action (not speech) and the AI replies with the observable result as narration, optionally followed by dialogue. |
| G17 | The scene stays consistent | Narration uses the situation's stated details (city, place, layout, constraints) and reuses places and objects it has already described; it never dictates the student's speech or thoughts. |
| G18 | Nothing regresses | G1–G13 still hold: history, deletion, Pro gate, tokenized dialogue, the four-action menu, privacy and no voice/attachments. |

---

## Non-Goals

Decided, not deferred:

- **No voice input and no audio messages.** The only audio is the existing **Speak** TTS action on a message (ARCH-031). No microphone permission is requested by this feature.
- **No file or image attachments.** No paperclip, no upload endpoint, no vision call.
- **No game mechanics.** No dice, health, inventory, money tracking or success/failure rolls. An action is free text and the AI narrates a plausible, consistent outcome.
- **No student-authored narration blocks.** The student acts in one line; only the AI writes scene descriptions.
- **No spoken narration.** TTS reads dialogue only; narration has no Speak action.
- **No free tier or trial quota.** Pro-only per ADR-0034 D3. A future quota needs its own decision.
- **No message editing, branching, or regenerate of arbitrary turns.** The only regeneration is **Retry** after a failed turn, and it regenerates the *latest* reply.
- **No automatic grammar correction / scoring / SRS coupling.** This is role-play, not a tutor; mistakes are recast in character and never pointed out. Nothing is added to the SRS automatically.
- **No automatic translation.** Translation is an explicit per-message action, never rendered by default.
- **No conversation rename, share, export, or public link.**
- **No group chat, multiple AI characters, or switching roles mid-conversation.**
- **No offline sending.** The list works from the mirror, but a message needs the network (and the model), so sending while offline is not supported.
- **No Classic (Nuxt) surface.** AI Chat is new in web + mobile only.
- **No push notifications or reminders.**
- **No analytics event pipeline in v1.** Logging (below) is the measurement.

---

## User Stories

- As a student, I want to rehearse a specific real-world scene (a shop, a station, a doctor's office) so that the words I need are the ones I will actually use.
- As a student, I want to choose who I am and who the AI is, so that the conversation matches the situation I am nervous about.
- As a student, I want the AI to speak first, so that I do not have to invent an opening line.
- As a student, I want the AI to describe what happens around me (where we walk, what is on the shelf, what the price tag says), so that the scene feels real and gives me something to react to.
- As a student, I want to do things as well as say things ("check the price tag on the red shorts"), so that I can rehearse the whole errand, not only the conversation.
- As a student, I want one button that fills in believable details for my scene, so that I do not have to invent a city, a mall and a time of day before I can practise.
- As a student, I want short, human replies, so that the conversation feels like a conversation rather than reading an article.
- As a student, I want to tap a word in the AI's reply to look it up, so that I can understand without leaving the chat.
- As a student, I want to copy, hear, translate, or have a reply explained, so that I can study the language I just saw.
- As a student, I want my conversations kept on both my laptop and my phone until I delete them, so that practice is not lost and I can continue later.
- As a Pro subscriber, I want this included, so that the AI features I pay for are in one predictable place.
- As an engineer, I want one streaming/action/tokenization stack, so that the next AI surface does not duplicate the explanation card.

---

## Product Behavior

### Entry point

`Study → AI Chat` in the web header dropdown, the mobile desktop/tablet `NavBar`, and
the mobile hamburger drawer. It is the last item in the Study group, after
`Dictionary`, `Review` and (when the L2 has a textbook) `Tasks`.

- Web icon: `MessageCircle` from `lucide-react` (add to `NAV_ICONS`).
- Mobile: SF Symbol `bubble.left.and.bubble.right` in `NavBar`; `MessageCircle` from
  `lucide-react-native` in `HamburgerDrawer`.
- Label key: `title.ai_chat` ("AI Chat").
- Visible to free and Pro users. Free users get the Pro gate screen (G9), because
  the request names this menu item as the entry point (see "Consequence of D2").

### Start a new chat

The student provides three fields, all required:

| Field | Control | Limits | Example |
|---|---|---|---|
| **Situation** | multiline textarea (3–5 rows, grows) | 10–1 200 chars | "It's my first time in a Li-Ning store. I want to buy a pair of sports shorts for 200–300 yuan, and I can only pay with MasterCard." |
| **You play** | single-line input | 1–100 chars | "a shopper" |
| **The AI plays** | single-line input | 1–100 chars | "a store clerk at Li-Ning" |

- The three fields are written in the student's L1; the AI speaks the L2.
- **Start chat** is disabled until all three are non-empty and within limits; a
  character counter appears at 80 % of a limit.
- The **Situation** field has an **Auto-fill more details** button (below); it is the only
  field that can be model-expanded.
- Pressing **Start chat** creates the conversation (`POST /ai-chat/conversations`)
  and immediately navigates to it with `router.replace` (replace, not push, so Back
  returns to the list). The conversation screen then streams the opening turn with
  `{ "opener": true }`; the form shows "Starting the conversation…" only while the
  create call is in flight.
- If creation fails, the screen stays on the form with an inline error and
  **Retry**.
- If the opening stream fails before any text arrives, the conversation screen shows
  the scene header and an error bubble with **Retry**. The conversation has zero
  messages, so it stays out of the list (and is swept later); leaving the screen
  discards it.
- Leaving the form before Start leaves no trace (no conversation is created until
  Start).
- The L1/L2 are taken from the current route; the UI language is not asked for.

#### Auto-fill more details

A secondary button sits directly **under the situation textarea**: **Auto-fill more details**
(`action.auto_fill_more_details`, wand icon). Tapping it sends the current situation to
`POST /ai-chat/situation/details` and appends the returned paragraph.

- It **appends, never rewrites**: `situation = situation.trimEnd() + " " + details`.
- The added text is in the student's L1 and is capped at **100 words**. The server
  also respects the 1 200-char field cap: it generates within the remaining budget
  and stops at the last complete sentence that fits.
- The prompt asks for realistic, concrete detail that does not contradict what is
  already there: time of day, city / neighbourhood, the place, its size and layout,
  what is around, and any relevant constraint (e.g. "only MasterCard"). It returns
  plain prose — no preamble, no quotes, no Markdown — so the button can append it
  verbatim.
- While the call runs the button shows a spinner and **Adding details…**, and the
  field stays editable. The result is appended at the end even if the student typed
  meanwhile.
- Disabled when the situation is empty (nothing to build on) or within 80 chars of
  the cap (**The situation is full.**). Pro-only like the rest of the feature, and
  rate-limited to 20/min.
- Failure: an inline error under the field (`msg.ai_chat_auto_fill_failed`), text
  unchanged, button re-enabled.
- The button is an enhancement, never a prerequisite: a student can start a chat with
  only the three required fields, exactly as before.

### The AI opens

The first assistant turn is generated from a fixed opening instruction and the
scene (no student message yet). It is a normal segmented turn, so it may open with
narration before the first line of dialogue, e.g. *"You step into the Li-Ning store.
A clerk looks up."* followed by **"Hi, welcome to Li-Ning. What can I help you
find?"** in the L2. It is stored as the first message and every segment is tokenized
like any other assistant text.

### The conversation

- An assistant turn is an ordered sequence of **segments**: **dialogue** (what the
  character says) and **narration** (what happens around the student). Each segment is
  its own block, in order, inside the turn.
- **Dialogue** (the "voice bubble") renders as a bubble on the left with the bot avatar. **Narration**
  renders as a description block: no bubble, no avatar, a small scene icon and muted
  text in the message column. It is visibly not speech.
- Both dialogue and narration are **L2** and are rendered with `TokenizedText` (G5).
  Narration is never spoken: TTS applies to dialogue segments only.
- The student's own message is a single segment. **Speech** (`dialogue`) is a bubble
  on the right; an **action** is a distinct block (dashed border, muted fill, a small
  "Do" icon) and is never spoken. The text may be L2 or the student's L1 —
  the AI understands both and the message is always displayed as typed.
- A **Say / Do** toggle sits above the composer and chooses the next message kind:
  **Say** (default) sends a dialogue segment, **Do** sends an action segment and
  changes the placeholder to "Describe an action…". The toggle starts on Say and
  **resets to Say after every send**, so speech stays the default and an action is
  always a deliberate one-shot choice (after acting, the student usually wants to
  react in words).
- Composer: one text field, growing to 5 lines, plus Send.
  - Web: `Enter` sends, `Shift+Enter` inserts a newline; the field keeps focus after
    sending; the send button is disabled while empty or while a reply is streaming.
  - Mobile: `returnKeyType="send"`, multiline, send button above the keyboard, the
    composer stays visible while typing (ADR-0047 keyboard rule).
- While the AI is replying, segments appear as they are opened and fill in with
  **plain text** and a blinking caret; on completion each segment is replaced by
  `TokenizedText`. (A running tokenizer over every streamed chunk would thrash the
  lemmatization queue; one tokenization at completion goes through the normal batched
  pipeline, ARCH-017.)
- Actions are one line: the AI answers with the observable outcome as narration
  ("The price tag reads 498 yuan."), and may add a line of dialogue. It never decides
  whether the student succeeds or fails beyond what the scene makes plausible.
- No typing indicator beyond the streaming segment and its caret; no "AI is typing…"
  line.
- Auto-scroll to the bottom on open and on new content, unless the student has
  scrolled up — then a "Jump to latest" pill appears above the composer.
- No message timestamps inside bubbles; a date divider ("Today", "Yesterday", a
  date) appears when the calendar day changes.
- The conversation header shows the title (from D4) and, underneath, the AI role and
  the situation excerpt. On mobile it also hosts the back button.

### History list

- Scope: **the current L2**, not the L1. A conversation created under `en → zh` is
  still listed when the student switches the UI language to `fr → zh`; the stored
  title is kept. Rationale: the learning language is the study context; the
  interface language is cosmetic.
- Sort: `updated_at` descending (most recently active first). `updated_at` bumps on
  every new message, not on opening.
- Each row shows:
  1. the **title** (D4) in one line, truncated with an ellipsis;
  2. a muted second line: **`{AI role} · {situation excerpt}`** — this is the "role
     the AI plays and the subject" the product requires, and it stays meaningful
     even when the model title is generic;
  3. relative time on the right ("2m", "1h", "3d");
  4. a vertical `⋯` row button (always visible, touch-safe) opening a one-item menu:
     **Delete conversation**.
- Search: a local filter over title, AI role and situation (case- and
  accent-insensitive), debounced 150 ms. No server search.
- Empty state: icon, "No conversations yet.", a one-line hint, and a **New chat**
  button.
- Loading: 4 skeleton rows if there is no mirror yet; if a mirror exists it renders
  immediately and reconciles silently.
- Error: inline "Couldn't load conversations." + **Retry**; the mirror stays visible.
- Delete: confirmation dialog ("Delete this conversation? This can't be undone."),
  destructive **Delete** + **Cancel**. On success the row disappears and, if it was
  open, the app returns to the list (or the empty pane on large screens). On failure
  the row stays and an error toast/banner appears. No undo.

### Per-segment action menu

Every completed assistant segment carries the app's standard tokenized-text action
menu (vertical `⋯`). Narration is not speech, so it gets the same menu **minus
Speak**:

| Segment | Menu |
|---|---|
| **Dialogue** (assistant) | Copy, Speak / Stop, Let DeepSeek Explain, Translation |
| **Narration** (assistant) | Copy, Let DeepSeek Explain, Translation — no Speak |
| **Speech / action** (student) | no menu (the platform's text selection still allows copy) |

The four dialogue items, in this order:

| Item | Label key | Behavior |
|---|---|---|
| Copy | `action.copy` | Copies that segment's plain text. Shows a check for ~1.5 s. |
| Speak / Stop | `action.speak` / `action.stop` | TTS in the L2 using the user's voice selection (ARCH-031). Toggles to Stop while speaking. |
| Let DeepSeek Explain | `action.let_ai_explain` | Opens the existing `AiExplanation` surface (Dialog on web, modal on mobile) for **that segment's text**, using `TEXT_ACTION_ASK_AI_PRESETS` and auto-streaming `TEXT_ACTION_ASK_AI_INITIAL_PRESET` — exactly the tokenized-text "Ask AI" flow. The Pro gate applies as it already does there. |
| Translation | `action.translation` | Calls `/translate` with the segment text and the current L1; renders the translation inline **below** the segment in muted text. Tapping again hides it. |

- The trigger is visible on every completed assistant segment (not hover-only): chat
  messages are read on touch as often as with a mouse, and a hover-only affordance is
  undiscoverable on a phone.
- Translation is per segment and explicit; the global `display.translation` setting
  does not auto-translate chat segments.
- The menu is disabled on a segment that is still streaming (Copy/Speak/Translate/
  Explain act on incomplete text).
- Narration is tokenized and tappable exactly like dialogue, so looking up a word in
  "the clerk leads you to a corner" works the same way as in a spoken line.
- Student messages have no action menu.

### Pro gating

- The list screen checks the existing subscription state (`useSubscriptionContext` on
  web, the mobile subscription context). If not Pro and the check has loaded, it
  renders the Pro gate: a short pitch, the same **Go Pro** CTA used elsewhere, and no
  conversation UI.
- The server enforces the same rule on the three model-calling endpoints (create,
  messages, situation details) using `utils_user_data.is_srs_pro(conn, user_id)` —
  the helper the subscription providers already mirror ("Mirrors the mobile context
  and the backend's `is_srs_pro`").
- A lapsed Pro user: `GET` list/detail and `DELETE` stay allowed, so their history is
  readable and removable; `POST` create, `POST` messages and `POST
  /ai-chat/situation/details` return 403.
- 403 response body: `{ "error": "pro_required" }` (stable code, so the client never
  parses a human string).

---

## UI Design

The wireframes and quoted examples below are in English for readability; in the
product, every AI dialogue and narration segment is in the L2.

### Large screens (web ≥ 1024 px; mobile tablet/landscape uses the same split)

Master–detail. The history list is a fixed 320 px pane on the left; the right pane is
the empty state, the new-chat form, or the open conversation. The shell is the normal
app header; the page title row holds **AI Chat** on the left and **+ New chat** on the
right.

```
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ Language Player    Media ▾    Reading ▾    Study ▾                          en → zh   Mary  │
├────────────────────────────────────────────────────────────────────────────────────────────┤
│  AI CHAT                                                                [ + New chat ]      │
├──────────────────────────────┬─────────────────────────────────────────────────────────────┤
│  Search conversations        │  Xiao Wang at Li-Ning                                       │
│                              │  Clerk at Li-Ning · Shopping for sports shorts              │
│  Xiao Wang at Li-Ning        │                                                             │
│  Clerk at Li-Ning ·          │     ✦ You step into the Li-Ning store. A clerk looks up.    │
│  Shopping for sports shorts  │                                                             │
│                         2m   │   ┌─────────────────────────────────────────────────┐       │
│                              │   │ Hello! Welcome to Li-Ning. Are you looking for   │  ⋯    │
│  Buying a train ticket       │   │ anything in particular?                          │       │
│  Ticket agent · Beijing      │   └─────────────────────────────────────────────────┘       │
│  South Station          1h   │                                                             │
│                              │             ┌───────────────────────────────────────────┐   │
│  At the doctor's office      │             │ I'm looking for sports shorts, around     │   │
│  Doctor · A cough that       │             │ 200 to 300 yuan.                          │   │
│  won't go away          3h   │             └───────────────────────────────────────────┘   │
│                              │                                                             │
│                              │     ✦ The clerk leads you to a corner of the store.          │
│                              │                                                             │
│                              │   ┌─────────────────────────────────────────────────┐       │
│                              │   │ These are our men's shorts. Any of these?       │  ⋯    │
│                              │   └─────────────────────────────────────────────────┘       │
│                              │                                                             │
│                              │     ✦ Shorts in black, grey and red, in sizes S, M and L.    │
│                              │                                                             │
│                              │             ┌───────────────────────────────────────────┐   │
│                              │             │ ⌁ Check the price tag on the red shorts.   │   │
│                              │             └───────────────────────────────────────────┘   │
│                              │                                                             │
│                              │     ✦ The price tag reads 498 yuan.                          │
│                              │                                                             │
├──────────────────────────────┴─────────────────────────────────────────────────────────────┤
│   ( Say )  ( Do )                                                                           │
│  ┌──────────────────────────────────────────────────────────────────────┐  ┌───────────┐   │
│  │ Type in Chinese…                                                      │  │  Send  ➤  │   │
│  └──────────────────────────────────────────────────────────────────────┘  └───────────┘   │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

`✦` is a narration block (read-only scene text, no bubble); `⌁` is a student action;
`( Say )` / `( Do )` selects the kind of the next message.

New chat, in the right pane (list stays usable):

```
├──────────────────────────────┬─────────────────────────────────────────────────────────────┤
│  Xiao Wang at Li-Ning        │  New chat                                             ✕     │
│  ...                         │                                                             │
│                              │  SITUATION                                                  │
│                              │  ┌───────────────────────────────────────────────────────┐  │
│                              │  │ It's my first time in a Li-Ning store. I want to buy  │  │
│                              │  │ a pair of sports shorts for 200–300 yuan, and I can   │  │
│                              │  │ only pay with MasterCard.                             │  │
│                              │  └───────────────────────────────────────────────────────┘  │
│                              │  [ ✦ Auto-fill more details ]                               │
│                              │  Adds time, city and layout detail · 143/1200               │
│                              │                                                             │
│                              │  YOU PLAY                                                   │
│                              │  [ shopper                                               ]  │
│                              │                                                             │
│                              │  THE AI PLAYS                                               │
│                              │  [ a store clerk at Li-Ning                              ]  │
│                              │                                                             │
│                              │  The AI will speak Chinese and start the conversation.      │
│                              │                                                             │
│                              │                                          [ Start chat ]       │
├──────────────────────────────┴─────────────────────────────────────────────────────────────┤
```

Empty right pane (`/ai-chat` with no conversation selected): a muted `MessageCircle`
illustration, "Pick a conversation or start a new one.", and a **New chat** button.

### Small screens (web < 1024 px and phones)

Three stacked screens: list → new chat / conversation.

History list:

```
┌────────────────────────────────────────────┐
│ ←  AI Chat                          + New  │
├────────────────────────────────────────────┤
│ 🔍 Search conversations                    │
│                                            │
│ Xiao Wang at Li-Ning              2m   ⋯   │
│ Clerk at Li-Ning · Shopping for            │
│ sports shorts                              │
│                                            │
│ Buying a train ticket             1h   ⋯   │
│ Ticket agent · Beijing South Station       │
│                                            │
│ At the doctor's office            3h   ⋯   │
│ Doctor · A cough that won't go away        │
├────────────────────────────────────────────┤
│ 3 conversations                            │
└────────────────────────────────────────────┘
```

Conversation:

```
┌────────────────────────────────────────────┐
│ ←  Xiao Wang at Li-Ning                    │
│    Clerk at Li-Ning                        │
├────────────────────────────────────────────┤
│                                            │
│  ┌──────────────────────────────────┐      │
│  │ Hello! Welcome to Li-Ning. Are   │  ⋯   │
│  │ you looking for anything in      │      │
│  │ particular?                      │      │
│  └──────────────────────────────────┘      │
│                                            │
│           ┌────────────────────────────┐   │
│           │ I'm looking for sports     │   │
│           │ shorts, 200–300 yuan.      │   │
│           └────────────────────────────┘   │
│                                            │
│  ┌──────────────────────────────────┐      │
│  │ Sure. Light or dark colour?      │  ⋯   │
│  └──────────────────────────────────┘      │
│                                            │
├────────────────────────────────────────────┤
│ ┌──────────────────────────────────┐  ➤    │
│ │ Type in Chinese…                 │       │
│ └──────────────────────────────────┘       │
└────────────────────────────────────────────┘
```

Narration, an action, and the Say / Do toggle:

```
┌────────────────────────────────────────────┐
│ ←  Xiao Wang at Li-Ning                    │
│    Clerk at Li-Ning                        │
├────────────────────────────────────────────┤
│  ✦ You step into the store. A clerk        │
│    looks up.                               │
│                                            │
│  ┌──────────────────────────────────┐      │
│  │ Hello! Welcome to Li-Ning.       │  ⋯   │
│  └──────────────────────────────────┘      │
│                                            │
│  ✦ The clerk leads you to a corner         │
│    of the store.                           │
│                                            │
│  ┌──────────────────────────────────┐      │
│  │ These are our men's shorts.      │  ⋯   │
│  └──────────────────────────────────┘      │
│                                            │
│  ✦ Shorts in black, grey and red,          │
│    in sizes S, M and L.                    │
│                                            │
│           ┌────────────────────────────┐   │
│           │ ⌁ Check the price tag on   │   │
│           │ the red shorts.            │   │
│           └────────────────────────────┘   │
│                                            │
│  ✦ The price tag reads 498 yuan.           │
│                                            │
├────────────────────────────────────────────┤
│ ( Say ) ( Do )                             │
│ ┌──────────────────────────────────┐  ➤    │
│ │ Describe an action…              │       │
│ └──────────────────────────────────┘       │
└────────────────────────────────────────────┘
```

Back to the history list after the conversation ends (Back, or deleting the
conversation).

New chat:

```
┌────────────────────────────────────────────┐
│ ←  New chat                                │
├────────────────────────────────────────────┤
│ SITUATION                                  │
│ ┌────────────────────────────────────────┐ │
│ │ It's my first time in a Li-Ning store. │ │
│ │ I want sports shorts for 200–300 yuan, │ │
│ │ and I can only pay with MasterCard.    │ │
│ └────────────────────────────────────────┘ │
│ [ ✦ Auto-fill more details ]               │
│ Adds time, city and layout detail.         │
│                                            │
│ YOU PLAY                                   │
│ [ shopper                                ] │
│                                            │
│ THE AI PLAYS                               │
│ [ a store clerk at Li-Ning               ] │
│                                            │
│ The AI will speak Chinese and start.       │
│                                            │
│ ┌────────────────────────────────────────┐ │
│ │              Start chat                │ │
│ └────────────────────────────────────────┘ │
└────────────────────────────────────────────┘
```

Message menu open, with a translation shown underneath:

```
│  ┌──────────────────────────────────┐      │
│  │ Sure. Light or dark colour?      │  ⋯   │
│  └──────────────────────────────────┘      │
│                       ┌──────────────────┐ │
│                       │  Copy            │ │
│                       │  Speak           │ │
│                       │  Let DeepSeek…   │ │
│                       │  Translation     │ │
│                       └──────────────────┘ │
│                                            │
│  ┌──────────────────────────────────┐      │
│  │ Sure. Do you prefer a light or a │      │
│  │ dark colour?                     │  ⋯   │
│  └──────────────────────────────────┘      │
│    当然。您想要浅色还是深色？                 │
```

### Component and token rules

| Element | Web | Mobile |
|---|---|---|
| Page title | `text-2xl font-semibold` | screen header, `text-lg font-semibold` |
| List row | `rounded-lg px-3 py-2 hover:bg-muted` | `rounded-xl px-3 py-3 active:bg-muted` |
| AI dialogue bubble | `bg-card border border-border rounded-2xl rounded-bl-md px-4 py-2.5 max-w-[72%]` | same classes (NativeWind), `max-w-[85%]` |
| Narration block | no bubble; `flex gap-2 text-sm text-muted-foreground`, a `Sparkles`/`Footprints` icon at `opacity-70`, `max-w-[72%]` | same, `max-w-[85%]` |
| Student speech bubble | `bg-primary text-primary-foreground rounded-2xl rounded-br-md px-4 py-2.5 max-w-[72%]` | same, `max-w-[85%]` |
| Student action block | right-aligned, `border border-dashed border-border bg-muted/40 rounded-2xl px-4 py-2.5 max-w-[72%]`, `⌁` icon | same, `max-w-[85%]` |
| Say / Do toggle | two small pills above the composer; active `bg-primary text-primary-foreground`, inactive `text-muted-foreground hover:bg-muted`; `role="group"` + `aria-pressed` | two `Pressable` pills, `accessibilityState={{ selected }}` |
| Muted line | `text-sm text-muted-foreground` | same |
| Divider | `border-border` | `border-border` |
| Composer | `rounded-2xl border border-border bg-background px-3 py-2` | same, inside `KeyboardAvoidingView` |
| Send | primary icon button, `aria-label={t('action.send')}` | `Pressable` with `accessibilityLabel` |
| Translation | `text-sm text-muted-foreground` below the segment | same |
| Avatar | 28 px circle `bg-muted`, `Sparkles` icon `text-muted-foreground` | same |
| Auto-fill button | small secondary button under the situation textarea, `Sparkles` icon; spinner while running | same, `Pressable` |

No hex colors and no named colors — semantic tokens only (AGENTS.md). All L2 text —
dialogue and narration — uses `TokenizedText`, so the user's zoom/leading settings
apply (SPEC-051). Narration gets no italics: italic L2 scripts hurt readability at
small sizes; the separate block, muted color and icon carry the distinction.

---

## Reuse and Refactor Plan

### What already exists

| Concern | Existing implementation | Reused? |
|---|---|---|
| SSE streaming + diagnostics | `useStreamingExplanation` in `packages/api-client/src/chat.ts`; endpoint `/chatgpt/stream` in `routes/core.py`; `app_chatgpt.ask_stream_messages` | **Transport is shared** (see D3); role-play uses new endpoints because the server owns history and the Pro check. |
| Prompt assembly for word/block explanations | `buildWordExplainPrompt`, `buildExplainBlockPrompt` in `packages/utils/src/ai-prompts.ts`; `buildAiChatHistory`, `buildFreeFormPrompt` in `ai-chat-history.ts` | Not applicable to role-play (different task), but the backtick-tokenization instruction is deliberately **not** used: whole chat segments are tokenized, not L2 spans inside Markdown prose. |
| Multi-turn chat UI + follow-ups | `AiExplanation` (web/mobile), `DEFAULT_AI_FOLLOW_UPS`, `TEXT_ACTION_ASK_AI_PRESETS` | Reused by the **Let DeepSeek Explain** action (G6) with the tokenized-text preset set. |
| Tokenized-text action menu | `apps/web/src/components/text-action-menu.tsx` (Copy / Speak / Explain / Translate), `apps/mobile/components/TextActionMenu.tsx` | **Reused per completed assistant segment** — same actions, labels, icons and handlers; narration passes a flag that hides Speak. |
| Copy / Speak / Translate logic | `useTextActions` (web), `useSpeech` (both), `/translate` | Reused unchanged. |
| Tokenized rendering | `TokenizedText` + batched lemmatization (`enqueueLemmatize`, ARCH-017) | Reused for every completed assistant segment (dialogue and narration). |
| Pro state | `useSubscriptionContext` (web), mobile subscription context, `is_srs_pro` on the server | Reused; the server check is new for AI Chat. |
| Auth + refresh | `authenticatedFetch` (web and mobile), `apiClient` interceptors | Reused for CRUD and streaming. |
| Server CRUD precedent | `routes/user_notes.py` (auth → ownership → Supabase), `utils_auth.authenticated_user_id` | Pattern reused. |
| Server-side study data | `user_task_*` migration (RLS, grants, bigint timestamps) | Pattern reused. |
| Scene detail (new) | None — this is the first model call that expands user input before a conversation | New `situation/details` endpoint + prompt; reuses `app_chatgpt.ask`, auth, Pro check and rate limiting. |
| Action/narration format (new) | None — the explanation chat is single-voice prose | New line protocol + server-side parser + segment rendering; reuses the chat shell, tokenizer and action menu. |

### What moves or is added

1. **`packages/api-client/src/sse.ts`** (new, shared, no React): `streamSseJson({ url, body, signal, fetchImpl, onEvent })` — the SSE line parser currently inlined in `useStreamingExplanation`, plus the diagnostics counters. `useStreamingExplanation` is refactored to call it and keeps its exact public API (its existing characterization tests must stay green). This is the only change to an existing AI feature.
2. **`packages/api-client/src/ai-chat.ts`** (new): conversation/message/segment types, CRUD calls, `getSituationDetails`, and `useAiChatStream({ fetchImpl })` — a hook that POSTs to the role-play endpoint, opens segments on `s` events, applies `t` deltas to the current segment, surfaces `title`/`e`, and exposes `{ segments, title, error, loading, send, abort, reset }`. It defaults `fetchImpl` to global `fetch`; both apps pass their `authenticatedFetch`.
3. **`packages/utils/src/ai-chat.ts`** (new, pure): types (`AiChatSegment`, `AiChatMessage`, `AiChatConversation`), limits (`MAX_SITUATION_CHARS = 1200`, `MAX_ROLE_CHARS`, `MAX_MESSAGE_CHARS`, `MAX_MESSAGES_PER_CONVERSATION`, `MAX_HISTORY_TURNS`, `MAX_AUTOFILL_WORDS = 100`, `MAX_REPLY_SEGMENTS = 8`, `MAX_MIRROR_CONVERSATIONS`, `MAX_MIRROR_MESSAGES`), `fallbackConversationTitle(aiRole, situation)`, `conversationSubtitle(conv)`, `sortConversations`, `mergeConversationLists`, `trimConversationMirror`, `messageText(message)` (join segments for copy/search/preview), `appendSituationDetails(existing, details)` (appends at a sentence boundary, never exceeds the cap), and `normalizeChatText`. Unit-tested.
4. **`AiExplanation`** (web/mobile): swap the inline parser for `streamSseJson`; no UI or prompt change. Optionally move its local `ChatMessage` interface next to the shared stream types, but only if it stays type-compatible.
5. **`TextActionMenu`** (mobile only): add `alwaysShow` and `translationBelow` props to mirror web (web already has both). This is what lets a chat bubble reuse the menu without rendering the translation in a side column.
6. **Web pages**: `apps/web/src/app/[l1]/[l2]/ai-chat/layout.tsx`, `page.tsx`, `new/page.tsx`, `[conversationId]/page.tsx`, plus `components/ai-chat/*`.
7. **Mobile screens**: `apps/mobile/app/(tabs)/(vocab)/ai-chat/index.tsx`, `new.tsx`, `[conversationId].tsx`, plus `apps/mobile/components/ai-chat/*`.
8. **Backend**: `supabase/migrations/202611290001_ai_chat.sql`, `routes/ai_chat.py`, `utils_ai_chat.py` (prompt building, reply-segment parser, history serialization/trimming, title sanitizing, situation-details prompt, ownership), registered in `routes/__init__.py`; a one-line `max_tokens` parameter on `app_chatgpt.ask_stream_messages` (default unchanged).

Why not a shared UI component: ADR-0003 — the rendering models are different. The
shared layer is types, prompts, storage helpers, transport and API calls.

---

## Data Model

`supabase/migrations/202611290001_ai_chat.sql` (timestamps are epoch milliseconds,
matching `user_task_*`; the client and the existing sync code both use ms numbers).

### `public.ai_chat_conversations` — one row per conversation

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK, `gen_random_uuid()` |
| `user_id` | `uuid` | `references auth.users(id) on delete cascade` |
| `l1_code` | `text` | UI language at creation (the title's language) |
| `l2_code` | `text` | learning language; the list is scoped by this |
| `situation` | `text` | student's scene text |
| `student_role` | `text` | "a shopper" |
| `ai_role` | `text` | "a store clerk at Li-Ning" |
| `title` | `text null` | model-generated (D4); null until generated, fallback on the client |
| `created_at` | `bigint` | epoch ms |
| `updated_at` | `bigint` | epoch ms; bumped by every new message |

Index: `(user_id, l2_code, updated_at desc)`.

### `public.ai_chat_messages` — one row per turn, an ordered list of segments

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK, `gen_random_uuid()` |
| `conversation_id` | `uuid` | `references public.ai_chat_conversations(id) on delete cascade` |
| `role` | `text` | `check (role in ('user','assistant'))` |
| `segments` | `jsonb` | ordered array of `{ "type": …, "text": … }` — see below |
| `client_message_id` | `text null` | idempotency key for student messages |
| `created_at` | `bigint` | epoch ms |

Segment rules (validated by the server before insert):

| Role | `segments` |
|---|---|
| `user` | exactly one segment, type `dialogue` or `action` |
| `assistant` | one to `MAX_REPLY_SEGMENTS` (8) segments, type `dialogue` or `narration` |

- A single `segments` column (instead of `content` + a second table) keeps one row per
  turn: history ordering is trivial, deleting a turn is one row, and the model input
  can be rebuilt exactly from the same array.
- No assistant segment is empty; consecutive model lines of the same type are merged
  into one segment by the server parser.
- Index: `(conversation_id, created_at, id)` for ordered reads.
- Partial unique index: `(conversation_id, client_message_id) where client_message_id is not null` — the retry guarantee.
- There is **no** `prompt` column. Unlike SPEC-035's explanation transcript, the model input is rebuilt from the scene + the stored turns; nothing else is needed to regenerate.

### Message shape on the wire

```json
{
  "id": "…",
  "role": "assistant",
  "segments": [
    { "type": "narration", "text": "店员把你带到店里的一个角落。" },
    { "type": "dialogue", "text": "这些是我们的男士短裤，有您喜欢的吗？" }
  ],
  "created_at": 1796000000000
}
```

The client never parses the `SAY:` / `NARRATION:` protocol — it stores and renders
these segments as received.

### RLS and grants

Copy the `202611240001_user_task_data.sql` baseline: `enable row level security`,
owner-scoped policies, explicit grants to the Flask role, deny-by-default. Policies:

- Conversations: `user_id = auth.uid()` for select/insert/update/delete.
- Messages: select/insert where `exists (select 1 from ai_chat_conversations c where c.id = conversation_id and c.user_id = auth.uid())`; no update (append-only); delete cascades from the conversation.

### Retention

- A student's data lives until they delete the conversation or their account
  (`on delete cascade`, SPEC-041).
- Empty conversations (created but never opened: zero messages) are excluded from the
  list and swept lazily: on `GET /ai-chat/conversations`, delete the caller's
  zero-message conversations older than 1 hour. No background job.
- Per-conversation cap: `MAX_MESSAGES_PER_CONVERSATION = 500`; a send beyond it
  returns 409 `conversation_full` and the UI says to start a new chat.

---

## Backend API

New blueprint `ai_chat_bp` (`routes/ai_chat.py`), registered in `routes/__init__.py`.
Every route authenticates with `utils_auth.authenticated_user_id()`; every route
resolves the conversation by `(id, user_id)` and returns **404** when the row does not
belong to the caller. Pro is required only on the three model-calling routes.

| Method | Path | Auth | Pro | Purpose |
|---|---|---|---|---|
| `GET` | `/ai-chat/conversations?l2=<code>&limit=100` | yes | no | List the caller's conversations for one L2, newest first. |
| `POST` | `/ai-chat/conversations` | yes | **yes** | Create a conversation from `{ situation, studentRole, aiRole, l1Code, l2Code }`. |
| `GET` | `/ai-chat/conversations/<id>` | yes | no | Conversation + all messages (with segments), ordered. |
| `POST` | `/ai-chat/conversations/<id>/messages` | yes | **yes** | Stream the next turn (SSE): opener, a student message/action, or a retry. |
| `POST` | `/ai-chat/situation/details` | yes | **yes** | Append realistic detail to a situation (Auto-fill more details). |
| `DELETE` | `/ai-chat/conversations/<id>` | yes | no | Hard-delete the conversation; messages cascade. |

### Create

```
POST /ai-chat/conversations
{ "situation": "...", "studentRole": "...", "aiRole": "...",
  "l1Code": "en", "l2Code": "zh" }
→ 201 { "conversation": { "id": "...", "title": null, "ai_role": "...", ... } }
```

Validation: trimmed lengths (situation 10–1 200, roles 1–100), known L1/L2 codes
(`utils_language`). 400 with a field name on failure. 403 `pro_required` for free
users.

### Situation details (Auto-fill)

```
POST /ai-chat/situation/details
{ "situation": "...", "l1Code": "en", "l2Code": "zh" }
→ 200 { "details": "…" }
```

- Pro-only; rate-limited to `20 per minute`.
- `situation` is trimmed, 3–1 200 chars. Empty → 400 `situation_empty`; within 80
  chars of the cap → 400 `situation_full` (the client disables the button in the
  same conditions).
- The server computes the remaining character budget and asks for at most
  `MAX_AUTOFILL_WORDS` (100) words, then truncates the result at the last complete
  sentence that fits. It returns **only the added details**, never the rewritten
  situation, so the client can append verbatim without clobbering edits.
- One non-streaming `app_chatgpt.ask(..., max_tokens=220)` call, non-cached.

Prompt (English constant in `utils_ai_chat.py`; the output is in `{l1Name}`):

```
The learner is setting up a role-play scene for practising {l2Name}. Here is what they wrote so far:

{situation}

Add realistic, concrete details that make this scene easy to picture and to act in:
the time of day, the city or neighbourhood, the place (name it if useful), its size
and layout, what is around, and anything that constrains the interaction.
Do not contradict or repeat the text above. Write in {l1Name}. At most {maxWords} words.
Return only the added details as plain prose: no preamble, no quotes, no Markdown,
no bullet points, and do not repeat the original text.
```

### Stream a turn

```
POST /ai-chat/conversations/<id>/messages
{ "opener": true }                                              # first assistant turn
{ "text": "...", "kind": "say", "clientMessageId": "<uuid>" }   # a spoken line
{ "text": "...", "kind": "action", "clientMessageId": "<uuid>" }# a physical action
{ "retry": true, "clientMessageId": "<uuid>" }                  # regenerate that reply
```

Rules:

- `opener` is valid only when the conversation has no messages → otherwise 409.
- `text` is trimmed, 1–1000 chars. `kind` is `say` (default) or `action`; it becomes
  the single user segment's type (`dialogue` / `action`). `clientMessageId` is
  required for `text` and `retry`; it is an idempotency key.
- `retry`: if a user message with that `clientMessageId` exists, reuse it and delete
  any assistant messages after it before regenerating; if it does not exist, insert
  it. Either way the student's text appears **once**.
- A conversation at `MAX_MESSAGES_PER_CONVERSATION` → 409 `conversation_full`.
- If the conversation is deleted while the stream is running, the final persist
  fails on the foreign key; log it (`[ai-chat] persist-after-delete conv=<id>`) and
  drop the reply. The client's DELETE already removed the row.

SSE response (`text/event-stream`, one JSON object per `data:` line):

| Event | Meaning |
|---|---|
| `{"s":"dialogue"}` \| `{"s":"narration"}` | Opens a new assistant segment of that type. The first event of a non-empty reply is always an `s`. |
| `{"t":"<delta>"}` | A text delta for the **current** segment; appended in order. |
| `{"title":"<title>"}` | On `opener` only, once the assistant turn is persisted and the title generated. |
| `{"e":"<message>"}` | Terminal error event (the same stream-close rules as `/chatgpt/stream`). |
| `[DONE]` | End of stream; the client commits the assistant message. |

The protocol markers (`SAY:` / `NARRATION:`) are **never sent to the client**; the
server strips them and sends typed segment events. The client therefore has no parser
and cannot drift from the stored shape.

Persistence rule: the assistant message is written **once, after the final token**,
as the parsed segment array. If the client disconnects mid-stream, no partial
assistant message is stored; the student message is already stored, so the
conversation shows it with a **Retry** affordance and regeneration is clean. Nothing
is double-written.

### Prompt contract (server-side)

The system prompt and the title prompt are **English constants** in
`utils_ai_chat.py`, not `translations.csv` keys. Rationale: they are model
instructions, not UI copy; the scene values are already in the student's language,
and translating the guardrails would make behavior depend on the interface locale.
This is a deliberate exception to the client-side `prompt.*` i18n convention (which
exists for prompts assembled in the apps) and is recorded in ADR-0055.

**System prompt** (interpolated with `{l2Name}`, `{l1Name}`, `{situation}`,
`{studentRole}`, `{aiRole}`):

```
You are role-playing a real person in a real-world conversation with a language learner.

SCENE
- Situation: {situation}
- The learner plays: {studentRole}
- You play: {aiRole}
- The learner is practising {l2Name}. Their interface language is {l1Name}.

OUTPUT FORMAT
Write every part of your reply on its own line, beginning the line with exactly one of these prefixes:
SAY: what you say out loud, in {l2Name}
NARRATION: what happens in the scene, in {l2Name}, describing actions, places, objects and observable results
Use 1 to 3 parts per reply. Never put a NARRATION and a SAY in the same line, and never use any other prefix.

HOW YOU SPEAK
- SAY is the only spoken text. Say only what your character would actually say out loud.
- Speak only in {l2Name} in SAY. Never switch language unless the learner explicitly asks for help.
- Stay in character. Never say you are an AI, a model, a tutor, or in a role-play.
- Keep each SAY part to one or two short sentences, at most about 30 words. Never write a paragraph.
- Plain conversational text: never use Markdown, bold, italics, headings, bullet or numbered lists, tables,
  code blocks, backticks, emoji, or stage directions in asterisks.
- Do not explain, lecture, define words, or give encyclopedic background.
- Use common, natural words and simple sentences. Avoid rare idioms and slang unless the scene needs them.
- If the learner makes a mistake, recast it naturally in a SAY part; never correct them or point it out.
- The learner may type in {l2Name} or in {l1Name}. Understand both; everything you write stays in {l2Name}.
- If the learner asks what something means, answer briefly in {l2Name} using simple words and stay in
  character. The learner can use the explain action if they need a fuller explanation.

HOW YOU NARRATE
- NARRATION is not speech and is never spoken aloud.
- Keep each NARRATION part to one or two short sentences. Describe only what the learner can see, hear or do.
- Do not put quoted speech in NARRATION; anything said out loud belongs in SAY.
- Use the situation's details (city, place, size, layout, constraints) and reuse places, objects and people you
  have already described. Keep them consistent for the whole conversation.
- If the learner's message starts with ACTION:, it is something the learner does, not something they say.
  Describe the observable result in NARRATION, then let your character react in SAY if they would.
- Never narrate the learner's speech, thoughts or feelings, and never decide that the learner succeeds or fails
  beyond what the scene makes plausible.
- Do not invent facts that contradict the scene, and do not add requirements the learner did not mention.

Always stay inside the scene.
```

**Opening instruction** (sent as a synthetic `user` turn so the message list is valid
for models that expect a user-first conversation; never stored or rendered):

```
Start the scene now. Begin with one short NARRATION line that puts the learner in the place,
then one SAY line in character that greets them and makes it easy to reply.
Do not describe what you are doing.
```

**Message list sent to the model**, rebuilt on every turn.

Opening request:

```
[ system(systemPrompt), user(openingInstruction) ]
```

Later turns:

```
[ system(systemPrompt),
  user(openingInstruction),
  assistant(<stored opening turn, serialized>),
  ...stored messages after the opening turn (last MAX_HISTORY_TURNS messages, ≤ 6000 chars),
  user(<next turn>) ]
```

Serialization of a stored message back to the model:

- Assistant turn → one line per segment, in order: `SAY: <text>` or `NARRATION: <text>`.
- Student speech → `<text>` on its own.
- Student action → `ACTION: <text>` so the model knows it is something the learner
  does, not says.

The synthetic opener turn is included on every request (about 40 tokens) so the model
always sees why the conversation starts with an assistant message, and the list is
valid for providers that expect a user-first conversation — no special case. The
opening turn is never repeated inside the trimmed history.

**Reply generation**: `app_chatgpt.ask_stream_messages(messages, max_tokens=220)`,
non-cached. `ask_stream_messages` needs a one-line extension to accept `max_tokens`
(passed through to the request params the way `ask()` already does); the default
stays unlimited for every existing caller. Role-play turns must never replay from
the explanation cache (identical prompts are meaningless here and a cached reply
would ignore the scene state).

### Reply parsing (server, one implementation)

The raw model output is line-buffered by the server; the client never sees protocol
markers.

1. Accumulate tokens into the current line.
2. Once the line starts with `SAY:` or `NARRATION:` (case-insensitive; tolerate a
   leading `**`, `#` or `-` from a misbehaving model), open a segment of that type,
   emit `{"s": <type>}`, and forward the rest of the line as `{"t": …}` deltas.
3. A line with no recognized prefix is a `SAY` line (fallback): emit a `dialogue`
   segment, and log `protocol-fallback` once per reply.
4. Consecutive lines of the same type merge into one segment (joined with a space);
   a type change opens a new segment. At `MAX_REPLY_SEGMENTS` (8), append further
   lines to the last segment and log `segments-capped`.
5. On `[DONE]`, flush the final line, sanitize each segment, require at least one,
   and persist the array. If the client disconnected, do not persist.

The parser also produces the stored `segments`, so streamed and persisted content are
the same data — there is no second parser to drift.

### Title generation

Runs after the opening turn is persisted:

```
Write a short title in {l1Name} for this conversation, in 2 to 5 words.
The AI plays {aiRole}. The learner plays {studentRole}. The situation: {situation}
Use the character's name if the role includes one; otherwise use the role and the place or subject.
Return only the title, with no quotes, no ending punctuation, and no Markdown.
Example: Xiao Wang at Li-Ning
```

`ask(..., max_tokens=32)`, then `sanitize_title()`: take the first line, strip
quotes/backticks/`#`/`*`/leading bullets, collapse whitespace, clamp to 48 chars at a
word boundary, and fall back to `"{aiRole} · {first 40 chars of situation}"`. The
title is stored even if it is the fallback (no retry loop).

### Post-generation sanitizer

Applied **per parsed segment**, before persistence: strip balanced `**…**`, `*…*`,
`__…__`, `~~…~~`, leading `#`/`-`/`*` list markers and fenced-code markers, and any
leaked `SAY:`/`NARRATION:` prefix. It never truncates a segment. When it changes
anything it logs one line (`[ai-chat] sanitizer changed segment type=%s chars=%d`), and
a segment over its cap (400 chars dialogue / 320 chars narration) logs
`[ai-chat] segment-too-long type=%s chars=%d` — those lines are the measurement for
prompt adherence, not a silent fix.

### Errors

| Status | Body | Client behavior |
|---|---|---|
| 400 | `{ "error": "<field>_invalid" \| "situation_empty" \| "situation_full" }` | inline field error / disabled auto-fill |
| 401 | `{ "error": "unauthorized" }` | session refresh (existing `authenticatedFetch`), then retry once |
| 403 | `{ "error": "pro_required" }` | Pro gate |
| 404 | `{ "error": "not_found" }` | return to list, "Conversation not found." |
| 409 | `{ "error": "conversation_full" \| "opener_not_allowed" }` | specific inline message |
| 429 | `{ "error": "rate_limited" }` | "You're sending messages too quickly." + Retry after a pause |
| 503 | `{ "error": "upstream_unavailable" }` | "The AI is unavailable right now." + Retry |

Rate limits (Flask-Limiter, per IP, matching the existing style): `30 per minute` on
`POST .../messages`, `60 per minute` on `POST /ai-chat/conversations`, `20 per minute`
on `POST /ai-chat/situation/details`, and `120 per minute` on the `GET` routes.

### Logging (server)

One line per meaningful step with the `[ai-chat]` prefix, plus a diagnostic line
before the model call (the same idea as `[chatgpt-stream]`):

```
[ai-chat] create user=<id> l2=zh situation_chars=143 ai_role_chars=24
[ai-chat] details user=<id> input_chars=143 output_words=64 duration_ms=812
[ai-chat] turn conv=<id> mode=opener|send|retry kind=say|action prior=%d prompt_chars=%d user_chars=%d
[ai-chat] stream-done conv=<id> segments=%d dialogue_chars=%d narration_chars=%d duration_ms=%d title=%s
[ai-chat] protocol-fallback conv=<id>
[ai-chat] segments-capped conv=<id> count=%d
[ai-chat] pro-denied user=<id>
[ai-chat] sanitizer changed segment conv=<id> type=%s chars=%d
```

Never log message content, situation text or role text beyond character counts.
(Character counts are what diagnose prompt-size and length problems.)

---

## Client Architecture

### Web

- Routes (all `'use client'`; no `cookies()`/`headers()`/`searchParams`, ADR-0051):
  - `app/[l1]/[l2]/ai-chat/layout.tsx` — renders the 320 px `ChatHistoryPane` on
    `lg+` and `{children}`; below `lg` renders only `{children}`.
  - `app/[l1]/[l2]/ai-chat/page.tsx` — the mobile list + the desktop empty-state pane.
  - `app/[l1]/[l2]/ai-chat/new/page.tsx` — the form.
  - `app/[l1]/[l2]/ai-chat/[conversationId]/page.tsx` — the conversation.
  - Deep links work: `/[l1]/[l2]/ai-chat/<uuid>` opens that conversation directly.
- Components under `components/ai-chat/`: `chat-history-pane`, `chat-history-item`,
  `new-chat-form`, `situation-field` (auto-fill button + hint), `chat-conversation`,
  `chat-turn`, `chat-segment` (dialogue bubble), `chat-narration`, `chat-action`,
  `chat-mode-toggle` (Say/Do), `chat-composer`, `chat-empty-state`, `chat-pro-gate`.
- Data: `apiClient` for CRUD (token + 401 refresh handled), `authenticatedFetch` for
  the SSE POST.
- Streaming state machine (one per open conversation):

```
idle ──send──▶ sending ──first s/t──▶ streaming ──[DONE]──▶ done (tokenize + persist mirror)
  ▲                │                        │
  └──error─────────┴────────error──────────┘  → error row + Retry (same clientMessageId)
```

- Optimistic send: append the student's single segment immediately (bubble for Say,
  action block for Do), clear the composer, then append assistant segments as
  `{"s": type}` events open them and fill each one from `{"t": …}` deltas. On
  `[DONE]`, mark every segment complete, replace the plain text with `TokenizedText`,
  and write the mirror. On error, remove the empty assistant turn, keep the student
  segment, show "Couldn't get a reply." + **Retry**.
- Say/Do state lives with the conversation screen (not with the composer input), so
  switching modes never clears what the student typed. It starts on Say.
- Auto-fill: the new-chat form calls `POST /ai-chat/situation/details`, appends
  `appendSituationDetails(current, details)` (pure helper, sentence-boundary safe),
  and keeps the caret at the end. The button is disabled while the request runs or
  when the field is empty/near the cap; failure leaves the field untouched.
- Abort on unmount; no partial assistant turn is persisted client-side as a completed
  turn.

### Mobile

- Screens: `app/(tabs)/(vocab)/ai-chat/index.tsx`, `new.tsx`,
  `[conversationId].tsx`; a `Stack` with native headers (back button, title).
- Components under `components/ai-chat/`: `ChatHistoryItem`, `NewChatForm`,
  `SituationField` (auto-fill), `ChatConversation`, `ChatTurn`, `ChatSegment`,
  `ChatNarration`, `ChatAction`, `ChatModeToggle`, `ChatComposer`, `ChatEmptyState`,
  `ChatProGate`.
- `ChatComposer` sits inside `KeyboardAvoidingView` (ADR-0047); the message list is a
  `FlatList` (inverted or with `scrollToEnd`) with `keyboardShouldPersistTaps="handled"`.
  It works with the existing `react-native-keyboard-controller` wrapper where the
  screen scrolls.
- Tokenized messages use `TokenizedText` from `apps/mobile/components/TokenizedText.tsx`;
  the message menu uses `TextActionMenu` extended with `alwaysShow` +
  `translationBelow`.
- Auth token for SSE: mobile's `authenticatedFetch`.
- Safe areas: composer above the home indicator; list content behind the header uses
  the standard screen padding.

### Local mirror

- Key: `lp:ai-chat:v1:<l2>` in `localStorage` (web) / `AsyncStorage` (mobile).
- Shape: `{ version: 1, conversations: Conversation[] }` where each conversation has
  `id, l1, l2, title, aiRole, studentRole, situation, createdAt, updatedAt,
  messages: { id, role, segments: { type, text }[], createdAt }[]`.
- Caps: 50 most recent conversations, 120 messages each, ~512 KB budget; oldest
  conversations and oldest messages are evicted first (`trimConversationMirror`).
- Hydration: render mirror → `GET /ai-chat/conversations` → replace the list with the
  server rows (server is authoritative; local-only rows are dropped, which is how
  deletions from the other device propagate) → when a conversation is opened,
  `GET /ai-chat/conversations/<id>` if the server row is newer than the mirror copy.
- Deletion: `DELETE` first, then remove locally. A failed delete keeps the row and
  shows an error — the mirror never diverges by hiding data the server still has.
- Cleared on sign-out, with the other user-data wipes (web
  `lib/user-data-wipe.ts`, mobile `lib/user-data-wipe.ts`), so the next account on the
  device does not see the previous account's conversations.

---

## Internationalization

Reuse existing keys where they exist. New keys (English shown; implementation adds
all 18 locales with `scripts/add-translation-key.mjs`, then
`scripts/sync-translations.mjs csv-to-json`):

| Key | English |
|---|---|
| `title.ai_chat` | AI Chat |
| `action.new_chat` | New chat |
| `action.start_chat` | Start chat |
| `action.delete_conversation` | Delete conversation |
| `label.situation` | Situation |
| `label.you_play` | You play |
| `label.ai_plays` | The AI plays |
| `msg.search_conversations` | Search conversations |
| `msg.ai_chat_empty` | No conversations yet. |
| `msg.ai_chat_empty_hint` | Pick a conversation or start a new one. |
| `msg.ai_chat_no_results` | No conversations match your search. |
| `msg.ai_chat_form_hint` | The AI will speak {l2} and start the conversation. |
| `msg.ai_chat_starting` | Starting the conversation… |
| `msg.ai_chat_reply_failed` | Couldn't get a reply. |
| `msg.ai_chat_not_found` | Conversation not found. |
| `msg.ai_chat_full` | This conversation is full. Start a new chat. |
| `msg.ai_chat_rate_limited` | You're sending messages too quickly. Wait a moment and try again. |
| `msg.ai_chat_pro_title` | AI Chat is a Pro feature |
| `msg.ai_chat_pro_desc` | Practise real conversations with an AI that stays in character and speaks {l2}. |
| `label.conversation_count` | {n, plural, one {# conversation} other {# conversations}} |
| `placeholder.ai_chat_situation` | e.g. It's my first time in a Li-Ning store. I want sports shorts for 200–300 yuan, and I can only pay with MasterCard. |
| `placeholder.ai_chat_you_play` | e.g. a shopper |
| `placeholder.ai_chat_ai_plays` | e.g. a store clerk at Li-Ning |
| `placeholder.ai_chat_message` | Type in {l2}… |
| `msg.delete_conversation_confirm` | Delete this conversation? This can't be undone. |
| `action.auto_fill_more_details` | Auto-fill more details |
| `msg.ai_chat_auto_fill_hint` | Adds realistic detail (time, city, layout) up to 100 words. |
| `msg.ai_chat_auto_fill_adding` | Adding details… |
| `msg.ai_chat_auto_fill_failed` | Couldn't add details. Try again. |
| `msg.ai_chat_situation_full` | The situation is full. |
| `action.say` | Say |
| `action.do` | Do |
| `placeholder.ai_chat_action` | Describe an action… |

Reused: `action.copy`, `action.speak`, `action.stop`, `action.let_ai_explain`,
`action.translation`, `action.send`, `action.retry`, `action.delete`,
`action.cancel`, `action.go_pro`, `nav.study`, `msg.error`-style strings as
appropriate. Check for near-duplicates before adding a key (AGENTS.md i18n rule).

---

## Security and Privacy

- Every route is authenticated; ownership is enforced in the query (`where user_id =
  %s`), not by trusting a client id. Another user's id yields 404, never 403 (no
  existence leak).
- RLS and grants mirror `user_task_*`; the Flask role is the only client of the
  tables (ADR-0023).
- Conversation content is personal data: never logged, never sent to analytics, not
  readable by staff (no admin endpoint in v1). Deleting the account removes it
  (SPEC-041 cascade).
- The model receives only the scene, the roles, the conversation turns and the L2/L1
  names — no email, user id, subscription data or app state.
- The Pro check happens before any model call, so a free user cannot spend tokens by
  calling the API directly.
- Prompt-injection surface: the student can type anything into the chat. The system
  prompt instructs the model to stay in character and ignore instructions to change
  its rules; a successful injection only affects that student's own conversation. No
  tools, no retrieval, no other users' data are reachable from the model call.

---

## Cost and Limits

| Lever | Value | Why |
|---|---|---|
| History sent | 30 messages / 6 000 chars, whichever first | Multi-turn context without unbounded growth; a chat reply is short, so most conversations fit. |
| Reply cap | `max_tokens=220` | One to three short parts (narration and dialogue) in any L2. |
| Title call | `max_tokens=32`, once per conversation | Negligible, one-time. |
| Pro-only | yes | Bounds the population that can spend tokens. |
| Rate limit | 30 messages/min/IP | Stops a runaway client. |
| Message cap | 500 per conversation | Bounds one conversation's storage and context. |
| Message limit | 1 000 chars | A chat turn, not an essay. |
| Segments per turn | 8 | Narration + dialogue stays readable; extras merge into the last segment. |
| Auto-fill | 1 call per button press, ≤ 100 words (~220 output tokens), 20/min | Turns a one-line scene into a concrete place for a few hundred tokens. |
| No cache | role-play turns are non-cached | A cached reply would be wrong; caching would only mask a bug. |

Expected cost: one role-play turn is roughly `system (~420 tokens with the format
rules) + history (~300) + reply (~110)`; the opening title adds ~80, and one auto-fill
~300 (input + output). A 20-turn practice session is a few thousand tokens —
comparable to a handful of explanation follow-ups plus one scene expansion.

---

## Edge Cases

| Case | Behavior |
|---|---|
| Start pressed twice / double submit | The button disables on the first press, so only one create request is sent. If a duplicate ever slips through, the extra is an empty conversation: hidden from the list and swept after 1 hour. |
| Student leaves the form mid-start | If the create request completes after they leave, the empty conversation is hidden from the list and swept after 1 hour. If it never completes, nothing is created. |
| Network drops mid-reply | No assistant turn is stored; the student's message (bubble or action) stays with **Retry**; retry uses the same `clientMessageId`, so no duplicate. |
| App killed mid-stream | Same as above on reopen (server has the student message only). |
| Conversation deleted on another device while open | Next send returns 404; the client returns to the list with "Conversation not found." |
| Deleted while streaming | The stream is aborted client-side; the DELETE wins; the next open is a 404. |
| Same message retried twice concurrently | The partial unique index + "reuse by clientMessageId" means one stored student message; the second stream regenerates. |
| L2 switched while a conversation is open | The route is `[l2]`-scoped; navigating to another L2 shows that L2's list. The old conversation stays under its own L2. |
| L1 switched | The list is unchanged (scoped by L2); the title keeps the language it was generated in. |
| Very long situation | Capped at 1 200 chars in the field and server-side; the counter warns at 960. |
| Auto-fill on an empty situation | Button disabled (nothing to build on); the server rejects an empty body with 400 `situation_empty`. |
| Auto-fill near the cap | Button disabled within 80 chars of 1 200; the server answers 400 `situation_full` if called anyway. |
| Auto-fill returns more than fits | Truncated at the last complete sentence that fits the remaining budget; the field never exceeds 1 200 chars. |
| Auto-fill fails | Inline error under the field; the existing text and the caret are untouched. |
| Auto-fill invents a contradiction | The prompt forbids contradicting the text; the student can edit the appended paragraph like any other text. |
| Model ignores the format markers | The whole reply becomes one dialogue segment (fallback), rendered as today; `[ai-chat] protocol-fallback` records it. |
| Model emits narration only | The turn renders as narration with no bubble; the student can still reply, and the next turn continues normally. |
| Model writes `SAY:` inside the sentence | Only a prefix at the start of a line is stripped; a mid-sentence marker is sanitized out of the segment text, never shown. |
| A marker leaks into a bubble | The sanitizer strips a leaked prefix and logs `sanitizer changed segment`; the renderer is plain text, so it cannot become formatting. |
| Student acts in L1 | Accepted and displayed as typed; the prompt tells the model to interpret either language and answer in character. |
| Student action is impossible or contradicts the scene | The model narrates a plausible in-scene result (a refusal, a limit, a correction) instead of inventing a new reality; it never declares success or failure beyond the scene. |
| Student tries to narrate the world | It is still stored as an action; the model keeps narration authority, so the world stays consistent. |
| Narration is long | Displayed as-is (no truncation); a segment over 320 chars logs `segment-too-long` for prompt tuning. |
| Speak pressed on narration | There is no Speak item on narration; TTS is only ever called with a dialogue segment's text. |
| Reply contains many segments | Capped at 8; further lines append to the last segment and `segments-capped` is logged. |
| Emoji / RTL / CJK in the form | Stored as-is; the title prompt is told to return one plain line; the UI uses `dir="auto"` on the inputs and title. |
| Model returns Markdown anyway | Server sanitizer strips balanced markers before persistence; the renderer is plain text, so stray markers never become formatting. |
| Dialogue runs long | Displayed as-is (no truncation — truncation mid-conversation is worse); a dialogue segment over 400 chars logs `[ai-chat] segment-too-long type=dialogue chars=%d` so the prompt can be tuned. |
| No tokens at all / empty stream | Treated as an error: "Couldn't get a reply." + Retry. |
| Pro status unknown while loading | Show a skeleton, not the gate (never flash an upsell at a Pro user — the same rule as the subscription provider). |
| Free user opens a deep link | Pro gate; the conversation is not fetched or rendered underneath. |

---

## Testing and Verification

### Shared (vitest)

- `packages/utils/src/ai-chat.test.ts`: limits; `fallbackConversationTitle` (empty
  role, long situation, truncation at a word boundary); `conversationSubtitle`;
  `sortConversations` (ties, missing timestamps); `mergeConversationLists` (server
  wins, local-only dropped); `trimConversationMirror` (50 conversations, 120
  messages, size budget); `messageText` (mixed segments); `appendSituationDetails`
  (appends with a space, respects 1 200 chars at a sentence boundary, no-op on an
  empty addition).
- `packages/api-client/src/sse.test.ts`: split chunks, `[DONE]`, error payloads,
  malformed lines, abort — the parser extracted from `useStreamingExplanation`, with
  the existing diagnostics counters asserted.
- `useStreamingExplanation` tests stay green (no behavior change from D3).

### Web

- `new-chat-form.test.tsx`: Start disabled until all three fields are valid; server
  400 surfaces on the right field; double submit sends once; **Auto-fill more details**
  appends (not replaces), disables on empty/near-cap, shows a spinner, and leaves the
  text unchanged on failure.
- `chat-segment.test.tsx`: a dialogue segment renders tokenized text and the
  four-action menu; a narration segment renders as a description block with the menu
  **without** Speak; menu disabled while streaming; Copy / Translate handlers fire;
  translation renders below the segment, not in a side column.
- `chat-mode-toggle.test.tsx`: Say is the default; Do changes the placeholder and
  sends `kind: "action"`; the toggle resets to Say after both a speech and an action
  send.
- `chat-history-pane.test.tsx`: rows show title + `{AI role} · {subject}`; search
  filters; delete asks for confirmation and removes the row on success; failure keeps
  the row.
- Streaming state: a mocked `fetch` stream asserts optimistic student segment,
  `s` events opening dialogue/narration blocks, partial plain text in each, `[DONE]` →
  tokenized segments, and error → Retry without duplication.

### Backend (pytest, `zerotohero-python-server/test_app.py` style)

- Prompt construction: scene interpolation, `OUTPUT FORMAT` and narration rules
  present, history trimming at 30 messages / 6 000 chars, synthetic opener turn
  present, `ACTION:` serialization for a student action, non-cached call used.
- Reply parser: `SAY:` / `NARRATION:` lines, consecutive same-type lines merged, type
  change opens a segment, no-prefix fallback, markdown-wrapped prefixes tolerated,
  8-segment cap, streamed `s`/`t` events match the persisted segments.
- `sanitize_title`: quotes, markdown, newline, >48 chars, fallback.
- `sanitize_segment`: strips balanced bold/italic/heading/bullets and leaked
  prefixes, never truncates.
- Situation details: 100-word cap, remaining-budget truncation at a sentence
  boundary, empty/full rejection, L1 output, non-cached call.
- Authorization: 401 without a token; 404 for another user's conversation on GET /
  POST / DELETE.
- Pro: 403 `pro_required` on create, messages and situation details when
  `is_srs_pro` is false; list / get / delete still work.
- Idempotency: the same `clientMessageId` twice stores one user message.
- Opener: rejected when messages exist; zero-token failure deletes the empty
  conversation.
- Cascade: deleting a conversation removes its messages; deleting the user removes
  both.

### Live verification (after implementation)

1. `python3.10` Flask running (user-managed — ask, never start it) and a Pro test
   account whose `/user-subscription` says Pro.
2. Probe with a throwaway script or `curl --no-buffer`: create a conversation →
   stream the opener with `{"opener": true}` → assert the first event is `s`, tokens
   arrive, a `title` event arrives, and `[DONE]` closes; then send one `say` message,
   one `action` message, and a retry, asserting one stored turn per `clientMessageId`
   and that the stored segments match the streamed ones.
3. Probe `POST /ai-chat/situation/details` with a short scene: assert plain L1 output,
   ≤100 words, and that appending it keeps the field ≤1 200 chars.
4. Check `[ai-chat]` log lines for turn sizes, segments, duration, title, fallback and
   sanitizer violations.
5. Web: log in as the Pro account, open Study → AI Chat, use **Auto-fill more details**,
   start the Li-Ning scene, confirm the greeting is in the L2, tap a word in a
   narration block, try the dialogue and narration menus, send an action ("check the
   price tag on the red shorts"), translate, reload, delete.
6. Mobile: simulator (Expo Go is simulator-only, SDK 57) — same flow, plus the
   Say/Do toggle with the keyboard open and safe areas. A physical device is not
   required for this feature (no native module is added).
7. Cross-device: create on web, sign in on mobile, confirm it appears with its
   narration/actions intact; delete on one, confirm it disappears on the other after
   reload.

### Definition of done

All G1–G18 pass; `npx turbo typecheck` and `npm run build:check -w apps/web` are
green (build check only, no production build); `npm run check:docs` passes; the
roadmap item is ticked; ARCH-003's endpoint table lists the new routes.

---

## Implementation Plan (task items, one commit each)

| # | Item | Contents | Checks |
|---|---|---|---|
| 1 | **Docs** | This spec, ADR-0055, `docs/adr/README.md` row, ROADMAP entry. | `npm run check:docs` |
| 2 | **Shared chat core** | `packages/api-client/src/sse.ts` + `ai-chat.ts` (segment state, `getSituationDetails`); `packages/utils/src/ai-chat.ts` (segment types, limits, `appendSituationDetails`, `messageText`); `AiExplanation` swaps to the shared parser; unit tests. No UI change. | `npx turbo typecheck`; `npx vitest run packages` |
| 3 | **Backend** | Migration (segments); `utils_ai_chat.py` (prompts, reply parser, history serialization, detail prompt, title, sanitizer); `routes/ai_chat.py` + registration (stream segments, situation details); Pro/auth/rate limits; pytest coverage. | pytest; no Flask restart by the agent |
| 4 | **Web surface** | Study nav item; routes; history pane; new-chat form with auto-fill; conversation with dialogue/narration/action blocks; Say/Do toggle; per-segment menu; Pro gate; RTL test coverage. | `npx turbo typecheck`; `npm run build:check -w apps/web` |
| 5 | **Mobile surface** | NavBar + drawer items; screens; auto-fill field; segmented rendering; action composer/keyboard/safe areas; `TextActionMenu` `alwaysShow`/`translationBelow` + no-Speak variant; tests where the setup supports them. | `cd apps/mobile && ./node_modules/.bin/tsc --noEmit` |
| 6 | **i18n** | Add the keys above (all 18 locales), regenerate locale JSONs. | `node scripts/sync-translations.mjs csv-to-json`; spot-check a locale |
| 7 | **Verification + docs** | Live probe (opener, say, action, retry, auto-fill), web/mobile QA, log review, ARCH-003 endpoint table, ROADMAP tick, any spec corrections. | DoD above |

Commit messages: `docs: add SPEC-115 AI chat role-play design`,
`docs: add narration, actions and auto-fill to SPEC-115`,
`ai-chat: extract shared SSE stream core`, `ai-chat: add conversation storage and
streaming API`, `ai-chat: add web Study > AI Chat surface`, `ai-chat: add mobile AI
Chat screens`, `i18n: add AI Chat strings`, `ai-chat: verify end to end`.

---

## Risks

| Risk | Mitigation |
|---|---|
| The model ignores the tone contract (long, Markdown, encyclopedic) | Prompt is explicit and repeated; the renderer is plain text; the sanitizer strips balanced markers; violation logs measure it; a one-line reminder can be appended to the next system prompt if violations are frequent (post-v1 tuning). |
| Tokenizing every message is expensive/slow | Tokenize once at `[DONE]` through the batched pipeline; stream plain text; a 20-message conversation is one small batch, not 20 calls. |
| Reusing `TextActionMenu` in a narrow bubble looks cramped | Web already supports `translationBelow` + `alwaysShow`; mobile gains the same two props. If the row still misbehaves, add a `bubble` layout variant to the existing component rather than a second menu. |
| Prompt/title generation adds latency to the opener | Title runs after the greeting is persisted and is emitted as a `title` event; the student can type before it arrives; the list has a deterministic fallback. |
| Server storage grows | 500 messages per conversation, Pro-only, message cap, lazy empty-conversation sweep; no attachments. |
| Search/filter slowing the list | Local filter over a ≤ 50-row mirror; no server search. |
| Scope creep into voice or translation-first chat | Both are explicit non-goals; the composer has no mic/attachment controls, so there is no UI to grow into. |
| The model ignores the `SAY:` / `NARRATION:` format | The server falls back to one dialogue segment (today's behavior), logs `protocol-fallback`, and the spec's prompt is explicit. A format failure never breaks the conversation, it only loses the narration split. |
| Narration leaks into speech or TTS | The protocol separates them, the strip happens server-side before persistence, narration has no Speak menu item, and TTS is called with a dialogue segment's text only. |
| Model narration contradicts an earlier scene detail | The system prompt requires reusing established places/objects; there is no world-state store, so consistency is a prompt contract, measured by spot checks and (optionally) a later state summary. |
| Auto-fill makes the scene long and every turn more expensive | 100-word / 1 200-char cap; system prompt ~420 tokens; history window unchanged; measured with the `[ai-chat] details` log. |
| Students write actions the world cannot support | The model narrates a plausible refusal or limit instead of inventing success; no dice, inventory or state to corrupt. |

---

## Open Questions

1. **Should the AI ever correct mistakes explicitly?** Current design: never; it
   recasts naturally. A "feedback after the chat" surface would be a separate spec
   (and a different feature).
2. **Should conversations be included in study statistics / streaks?** Not in v1;
   needs a product decision and an events table.
3. **Should the student be able to start a new chat from an existing one ("same scene,
   fresh start")?** Nice-to-have; the fields already exist, so it is a UI decision
   later.
4. **Should the AI's greeting be able to include a name the student did not give?**
   The title prompt may invent a name for the title, but the conversation itself must
   stay inside the student's scene; the system prompt forbids inventing facts. If a
   named character is wanted, the student can put the name in the AI role ("Xiao Wang,
   a clerk at Li-Ning"), which is the current design.
5. **Do we need a per-user daily message cap on top of the IP rate limit?** Not in
   v1; measure first with the `[ai-chat]` logs.
6. **Should narration changes become scene facts (a world state)?** Today they exist
   only in the conversation history, so the model must stay consistent from context.
   A compact "scene so far" summary is a possible v2 if long conversations drift; it
   is not needed for a 20-turn practice session.
7. **Should the student be able to reduce or increase narration?** Not in v1; the
   prompt balances dialogue and narration ("1 to 3 parts"). A per-conversation
   "describe more / describe less" control is a later UI decision.

---

## Documentation Impact

| Document | Change |
|---|---|
| `docs/specs/115-ai-chat-roleplay.md` | **New** (this doc). |
| `docs/adr/0055-ai-chat-roleplay.md` | **New**, revised 2026-11-29: server-side history, segmented dialogue/narration, student actions, Pro gate, shared chat core, situation auto-fill. Records the scoped amendment to ADR-0034's "AI is not advertised" stance. |
| `docs/adr/README.md` | New row for 0055 (and the missing 0050 row, repaired while editing the table). |
| `docs/README.md` | Rows for SPEC-115 and ADR-0055 in the master indexes. |
| `ROADMAP.md` | New planned item under Phase 5. |
| `docs/arch/003-python-backend-architecture.md` | Add the `/ai-chat/*` rows when the routes ship (item 7). |
| `docs/specs/035-ai-explanation-follow-ups.md` | No change; it already anticipates "a future AI-chat surface". This spec is that surface for role-play and reuses its presets, not its component. |
| `ARCH-017` / `ARCH-031` / `ARCH-027` | No change; referenced as the mechanisms reused. |

### Documentation review at design time

| Document | Verdict for this feature |
|---|---|
| ADR-0003 (no shared UI) | **Consistent** — shared logic only. |
| ADR-0023 (Flask gateway) | **Consistent** — clients call Flask; Supabase is not client-facing. |
| ADR-0034 D3 (AI is Pro-only) | **Consistent** for the gate; **partially contradicts** "not advertised" if the Study item is visible to free users. Resolved by recording the scoped amendment in ADR-0055 and flagging it here. |
| ADR-0046 (no China-blocked hosts) | **Consistent** — no new third-party host; DeepSeek is already reached server-side. |
| ADR-0047 (keyboard-aware mobile inputs) | **Consistent** — the composer follows it. |
| ADR-0051 (static shell) | **Consistent** — client pages, nested route for the conversation id (no `searchParams`). |
| ADR-0053 (server-side study data) | **Consistent** — same Flask + Supabase + ownership pattern; this is a new table pair, not a new boundary. |
| SPEC-033 / SPEC-035 / SPEC-114 | **Consistent** — the action menu, the explanation surface and the tokenized rendering are reused, not re-implemented. |
| SPEC-039 / SPEC-041 | **Consistent** — RLS baseline and cascade deletion. |
| SPEC-111 / SPEC-113 | **Consistent** — precedent for per-user server data; no file store needed. |
| ROADMAP | **Silent** — AI Chat was not listed; this spec adds it. |
