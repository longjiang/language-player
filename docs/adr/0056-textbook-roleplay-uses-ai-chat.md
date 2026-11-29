# ADR-0056 — A textbook role-play task runs AI Chat's own conversation surface, and the conversation id is a task response

**Status:** Accepted (2026-11-29)
**See also:**
- [SPEC-095: Interactive Textbook](../specs/095-interactive-textbook.md) — the task model this extends (C ➎–➐)
- [SPEC-115: AI Chat](../specs/115-ai-chat-roleplay.md) — the chat surface, its API and its Pro gate, which this reuses unchanged
- [ADR-0055: AI Chat](0055-ai-chat-roleplay.md) — server-side conversations, the shared chat core, Pro-only
- [ADR-0053: Task state syncs through Flask](0053-task-data-sync-and-user-files.md) and [SPEC-111: Task data sync](../specs/111-task-data-sync-and-recordings.md) — where a task's responses live
- [ADR-0044: Textbook exercise state](0044-textbook-exercise-state-local-only.md) — the content-version rule the stored id inherits
- [ADR-0003: Do not share UI components](0003-no-shared-ui.md) — the surface is reused per platform, not by sharing views
- [ADR-0034: Pro gating](0034-pro-gating-freemium-strategy.md) — AI features are hard Pro-only

---

## Context

The workbook's lesson 六C ends with three tasks the pilot corpus did not author:

- **➎** a *Focus on Form* page: three usage notes (那/就/那就……吧, 要不, and the
  waiting phrases 等一下 / 我看看 / 我看一下), each followed by printed example
  exchanges.
- **➏** a dialogue-analysis task: the student marks the ➍ dialogue with the six
  parts of a ticket purchase (① request, ② options, ③ decision, ④ confirmation,
  ⑤ identity document, ⑥ payment).
- **➐** a role-play: the student decides where they are, where they are going and
  what seat they want, then acts out buying a ticket — first as the passenger,
  then as the ticket seller.

➐ is a **conversation-production** task, and AI Chat (SPEC-115) already is a
conversation-production product: a scene, two roles, an AI that opens in the L2,
streamed segmented turns, tokenized text with a per-segment action menu, server-persisted
history, a local mirror and a Pro gate. The workbook's original instruction pairs
two students; the product wants the AI in the partner's seat.

Three questions had to be answered, and each of them has a cheap wrong answer that
looks local:

1. **Do we build the role-play into the task, or open the chat?** A task-local chat
   would need a second streaming client, a second transcript store, a second action
   menu and its own Pro enforcement — the duplication ADR-0055 D3 exists to prevent.
   But opening the chat as a **route** (`/ai-chat/<id>`) leaves the task: the three
   requirement fields are in the task's store, the "which chat am I in" state is in
   the URL, and coming back has to be threaded through navigation on two platforms,
   one of which is not URL-addressable for a task.
2. **Where does the conversation id live?** It is the one piece of state that makes
   "Resume Chat 1" possible. A device-local key is two lines of code and breaks the
   moment the student opens the same task on their phone — and it reintroduces the
   cross-account leak SPEC-111 had to fix, because the device copy would be read
   without an owner.
3. **Does a role-play task complete like a written task?** It has text fields
   (the requirements) and nothing to score, which is exactly the shape SPEC-095
   gives **Save**. But there is no verdict and no submission: the practice is the
   chat, and only the student knows when they are done.

## Decision

1. **The chat is opened as an embedded surface, not a route.** A role-play task
   renders a full-screen panel over the task and mounts the platform's existing
   conversation view inside it — web's `ChatConversation` (already a component) and
   a mobile conversation view extracted from the `[conversationId]` screen for the
   purpose. The panel has one close control; closing returns to the task with the
   task's state untouched, which is what makes the button read **Resume Chat 1**.
   The AI Chat history pane is never rendered inside a task, and the new-chat form
   is never shown: the scene and both roles are prefilled, so a form would be a
   screen the student cannot usefully edit.

2. **The conversation id is a task response, held by a new `chat` blank kind.** A
   role-play task declares one `chat` blank per chat; pressing Start creates the
   conversation (SPEC-115 `POST /ai-chat/conversations`) and writes its id into that
   blank through the task store. Everything SPEC-111 already does then applies
   unchanged: the id persists on the device, syncs per blank through Flask, is
   gated by the book's `contentVersion` (ADR-0044), and resolves last-write-wins
   across devices. **Resume therefore works on the student's other device**, which
   the device-local alternative could not do.

3. **The three requirement answers are `free` blanks, and the situation is assembled
   from them.** Where the student is, where they are going and which seat they want
   are recorded and never scored; the situation handed to the model is built from
   each requirement's printed prompt and the student's answer. No `situation`
   template is authored, so the scene cannot drift from the questions the student
   actually answered.

4. **A role-play task is completed explicitly.** It gets **Mark as complete**, not
   **Save**: the requirements are already persisted as they are typed (the store
   writes on a pause), and there is nothing to submit or check. The completion is
   the same `recordChecked()` attempt a self-check or read-only task writes, so the
   TOC tick, the picker count and Next read it like any other task's.

5. **Conversations created from a task are ordinary AI Chat conversations.** They
   appear in `Study → AI Chat` and are deleted from there; they are subject to the
   same Pro gate (the model-calling endpoints return 403 `pro_required` for a free
   user, and the panel shows the same gate), the same message cap and the same
   retention. The task adds an entry point, not a second kind of conversation.

6. **Nothing about a role-play task is graded.** The chat is practice: no score, no
   transcript analysis, no SRS coupling — consistent with SPEC-095's rule that
   textbook performance never feeds the review deck.

## Alternatives rejected

| Alternative | Why not |
|---|---|
| A task-local chat implementation (own streaming, own store) | It is the second AI stack ADR-0055 D3 exists to prevent: SSE parsing, prompt assembly, segment parsing, TTS/translate/explain actions and server Pro enforcement would all have to be rebuilt or bypassed. |
| Open the chat at `/ai-chat/<conversationId>` and navigate back | Leaving the task unmounts it, so the requirement fields must survive a round trip; the return path differs per platform (mobile's task route has no URL the chat screen can link back to), and the "start vs resume" state would live in navigation history instead of in the task. |
| Store the conversation id in a device-local key (`lp:textbook-chat:<taskId>`) | Resume breaks across devices and after a reinstall, and the key would be read without the owner check SPEC-111's per-blank responses inherit — the exact cross-account leak that spec fixed. |
| Store the id in a new server table | A second storage path for one string per chat, with its own RLS, sync and deletion story, duplicating what task responses already provide. |
| Author a `situation` string per chat in the content | The scene must contain what the student typed; an authored sentence would either ignore their answers or need placeholder interpolation, which is the assembly done badly. |
| Render the six parts as a word bank under the dialogue | The workbook asks the student to *tag* each run of the dialogue, which is a per-section choice; a pool at the foot of the page is a screen away from the run being tagged and does not say which run an answer belongs to. |
| Grade the role-play (score, transcript analysis, corrections) | Out of scope by product decision, and it would need a scoring contract the workbook does not define. |
| Translate the printed example exchanges in ➎ | The examples *are* the language being taught; translating them would put the answer under the model. Only the explanatory prose is translated. |

## Consequences

- **A task now depends on the AI Chat API and its Pro gate.** The dependency is
  one-directional and already documented (SPEC-115): a task calls `POST
  /ai-chat/conversations`, reads a conversation and renders it. If AI Chat is ever
  removed, C ➐ loses its two buttons and nothing else changes.
- **A `chat` blank is not an answer.** It is excluded from scoring like `free` and
  `given`, carries `answer: ''`, and is validated to belong to a role-play chat, so
  the "every scored blank has a resolution" rule is untouched.
- **The id is a response, so it is visible to the same readers as any response.**
  That is intended: `RecallCard` and the sync bridge already read responses, and the
  id is not sensitive (a per-user conversation, authorised on every read).
- **Resume is honest about a deleted conversation.** If the stored conversation no
  longer exists (`404`), the panel says so and offers to start over, which clears
  the blank and turns the button back into Start.
- **Mobile needed one extraction.** The conversation screen was a route file; it is
  now a component the route and the task panel both render, so a change to the chat
  UI lands in both places by construction.
