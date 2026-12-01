# SPEC-122: Corrective feedback in the notes reader

## Metadata

- **Spec ID**: SPEC-122
- **Feature**: A **Corrective feedback** button in the notes reader's toolbar that
  analyses the open text and shows an LLM-written report — overall feedback,
  each ungrammatical span with its rule and a matched HSK 2025 grammar point
  (Focus on Form chip), and a grid of misused words with better suggestions
- **Status**: implemented (web + mobile prototype; notes reader + textbook tasks)
- **Created**: 2026-11-30
- **ROADMAP Phase**: Phase 5: Content Features
- **Depends on**: [SPEC-087](087-paginated-reader.md) — the reader chrome the button
  joins; [SPEC-117](117-hsk-2025-grammar-items.md) — the 1,144-item catalog the
  matcher searches; [SPEC-119](119-grammar-browser.md) — the detail view a chip
  opens; [SPEC-121](121-focus-on-form-chips.md) — the chip → dialog interaction
- **See also**: [SPEC-118](118-hsk-2025-grammar-item-matching.md) — the
  pattern-to-pattern scorer whose gates this does **not** reuse (see
  [§ Grammar matching](#grammar-matching-feasibility-and-choice)); ADR-0052 —
  the reader's data boundary

## Why

A learner can paste their own writing into the notes reader, read it with the
dictionary, and ask the AI to summarize or explain it — but nothing tells them
what is **wrong** with it. The reader is the one surface where student-produced
text already lives, so the correction belongs there rather than in a separate
"writing" product.

Generic LLM proofreading already exists on the open web. What this feature adds
is the link back into the syllabus: an ungrammatical span is not just rewritten,
it is attached to the HSK 2025 grammar point that teaches the rule, opening the
same detail view a textbook task's Focus on Form chip opens.

## Scope

- **Notes reader and textbook tasks, on both clients.** In the readers the
  button is wired in the notes reader only, so the web/EPUB/image readers are
  unchanged. In the textbook the report is available for **composition** tasks
  (`freeWrite`, `noteCards`) and **role-play / AI Chat** tasks (`roleplay`).
  The pipeline is shared (`packages/utils`); web and mobile supply only the
  transport and the views.
- **Whole note.** The unit of feedback is the loaded text, not the visible page:
  page breaks are a rendering artefact, and an error at the top of page 2 is
  often *caused* by a sentence on page 1. Capped at `MAX_FEEDBACK_CHARS`
  (24 000) with a visible notice when the cap applies.
- **On demand**, once per click, with a Regenerate action. Nothing is analysed in
  the background.

## User experience

### Toolbar button

A new icon button in the reader's bottom bar, immediately **after** the Ask AI
sparkle, before the thumbnails button (when present). Icon:
`FilePenLine` — a document being edited, which reads as "feedback on this
text" rather than "spellcheck" or "summarize". `aria-label` and `title` are
`action.corrective_feedback`.

The button is shown whenever there is text to analyse. With fewer than 20
characters the dialog opens on its empty state instead of calling the model.

**Mobile.** The same button sits after Ask AI in the mobile reader bar
(`apps/mobile/components/reader/PaginatedReader.tsx`). The report is a centered
`Modal` read by a `ScrollView` (the reader's dialog shape), not a sheet: it is a
report to read top-to-bottom. The grammar detail is a **sibling** dialog rather
than a child of the report modal — on iOS, presenting a dialog inside a React
Native `Modal` is the nesting case that clips or fails, so tapping a chip hides
the report, opens SPEC-121's dialog, and the report returns on close. The
component stays mounted, so nothing is regenerated.

### Dialog

`DialogContent`, `sm:max-w-2xl`, height-capped and scrollable, in this order:

1. **Header** — `title.corrective_feedback`.
2. **Loading** — `Loader2` + a status line that advances:
   `msg.feedback_analyzing` → `msg.feedback_matching`. A second stage is real
   work, not decoration (see the pipeline), so the two lines report it.
3. **Overall feedback** — `label.overall_feedback` heading and the paragraph.
4. **Grammar** — `label.grammar_issues` heading + count badge. One row per
   issue:
   - the quoted span with a light destructive tint and the corrected span with a
     light success tint (side by side, wrapping);
   - the explanation, rendered as Markdown (see [Backticked L2](#backticked-l2));
   - a **Focus on Form chip**: a compact `BookOpen` pill carrying the matched
     item's id and title. Clicking it opens `GrammarPointDialog` (SPEC-121),
     with the issue's `quote` passed as `extraExamples` so the dialog shows the
     student's own sentence above the syllabus examples.
   - when the matcher returns no item, the chip slot is replaced by
     `msg.no_grammar_match` in muted text — never a wrong point.
5. **Word choice** — `label.word_choice` heading + count badge, in two parts:
   - a **bullet list** of the issues: the span as written, an arrow, the
     corrected span in primary, and the reason as Markdown;
   - a `label.vocabulary` sub-heading and the **saved-words grid**
     (`WordList layout="grid"`, `sm:grid-cols-2`) of `DictionaryEntryCard`s with
     a save context — the same card the saved-words page renders, so the
     suggestion can be added to the vocabulary list without leaving the report.
     The suggestion is looked up first, the student's own word second; an item
     with neither keeps a simple card in the grid (no save) rather than
     disappearing from the list.
6. **Footer** — `action.regenerate` (outline) and a muted
   `msg.feedback_disclaimer`.

### Backticked L2

The model is asked to wrap every L2 word, phrase or sentence it mentions in
backticks. The prose fields (`overall`, `explanation`, `reason`) render through
`MarkdownExplanation` — the component the Ask AI chat uses — which swaps inline
code for interactive `TokenizedText`, so the learner can tap a word for its
dictionary entry. This is the same rendering path as "Let DeepSeek Explain"; the
report does not invent a second one.

The data fields (`quote`, `correction`, `word`, `suggestion`, `grammar_hint`)
are plain strings: `quote` is a diff chip, `word`/`suggestion` are dictionary
queries and save keys, and `grammar_hint` is the matcher's input. The prompt
forbids markup there, and `parseFeedbackResponse` strips backticks as a
backstop — a stray one must never reach the dictionary lookup.

### States

| State | What the user sees |
|---|---|
| Text too short | `msg.feedback_too_short`, no call |
| Loading | skeleton rows + the advancing status line |
| Ready, all three sections | as above |
| Ready, no grammar issues | grammar heading + `msg.no_grammar_issues` |
| Ready, no vocabulary issues | word heading + `msg.no_word_issues` |
| Call failed / unparseable | `msg.feedback_failed` + Regenerate |
| Truncated | the `msg.feedback_truncated` notice under the header |

### Tasks (composition and AI chat)

The same report is available inside the interactive textbook, on web and mobile,
for the two task shapes that produce student language. Both are ungraded, which
is why the report matters: nothing else tells the student what to improve.

- **Composition** (`freeWrite`, `noteCards`) — a small **Corrective feedback**
  button sits **directly below each text area, right-aligned**. It reports on
  **that surface's text only**, which is what makes a multi-card task (D ➎/➏'s
  note cards) work: each card is reviewed on its own, not as one concatenated
  task. It is disabled until the surface has text. Being below the area (not
  overlaying it) keeps the text and the textarea's resize handle clear. Printed
  card titles and `roleplay` requirements are not writing surfaces and get no
  button.
- **Role play** (`roleplay`, the AI Chat tasks) — the button lives **in the chat
  itself**, in the composer row next to Say/Do: right-aligned, the same pill
  size, labelled *Corrective feedback*. It is shown only once the conversation exists, so
  the chat button on the task page stays Start/Resume only. Pressing it fetches
  the stored conversation (`GET /ai-chat/conversations/:id`, SPEC-115),
  flattens it into turns (the student's dialogue and actions, the AI's dialogue
  and narration) and opens the report over the chat; a load failure is reported
  in the composer row, where the button was pressed.

**Only the student's turns are corrected.** The AI's questions and the scene
narration are *context* — they are why the learner's utterances make sense — but
they are never marked, quoted or commented on. This is a prompt contract
(`buildChatFeedbackPrompt`), not a UI filter: the model is told to analyse only
`[Student]` turns, and every issue must quote an exact substring of one. A live
transcript check on 2026-11-30 returned 2 grammar + 1 vocabulary items, all
quoted from student turns and none from the AI.

Conversations are capped like notes (`MAX_FEEDBACK_CHARS` over the transcript),
keeping the **latest** turns when the cap applies: the end of a conversation is
where the learner's current language is. The report also treats a one-word
learner as too short even when the AI has written a lot — the "too short" test
counts only student characters (`feedbackSourceChars`).

## Grammar matching: feasibility and choice

The question this spec had to answer: **is it feasible to pass a trimmed 2025
catalog — ids, titles, example sentences — to the model and ask it to pick the
best item, without burning tokens?**

Short answer: it works technically, the *quality* is the problem, and the cost
is avoidable. The prototype therefore uses **local retrieval + LLM
adjudication**.

### Measured on 2026-11-30

Same essay (four paragraphs, ~1 100 characters), same model through
`POST /chatgpt`, `cache: false`. The catalog is
`hsk-2025-grammar-items-matched.csv` (1 144 rows).

| | Whole catalog in one prompt | Retrieval + adjudication |
|---|---|---|
| Catalog sent | 1 144 rows, `id \t title \t first example` = **42 808 chars** in the prompt | **0 rows** in stage 1; 10 candidates per issue (≤ 80) in stage 2 |
| Prompt size | 42 808 chars (~30–40k tokens) | 1 753 + 3 902 chars (~4k tokens total) |
| Model calls | 1 | 2 |
| Wall time | 5.6 s | 7.3 s + 1.4 s = 8.7 s cold |
| Grammar items returned | 7 | 8 |
| Items with a correct id | **1** (the model returned `null` for the other 6) | **7 of 8**; the 8th (介词 靠) was correctly `null` — no 2025 item exists |
| Output-language consistency | mixed (vocabulary reasons drifted into Chinese despite an English L1) | consistent |

Two conclusions, both load-bearing:

- **A 1 144-item menu is a needle-in-a-haystack task, not a lookup.** The model
  answered `null` most of the time rather than scan the list. This is the
  documented "long context degrades selection" failure, and it is not fixed by
  a better instruction — the winning move is to not send the haystack.
- **Cost is not the main argument.** At current pricing 40k input tokens per
  run is cents, and DeepSeek's automatic prefix cache would cut it further for
  repeated calls. The argument is accuracy and latency: prefill of a 40k-token
  prompt on every click, for a worse answer.

The two-stage run is ~4k tokens and, on this sample, single-sample evidence
only — it is enough to choose the architecture, not to certify precision.

### Options considered

| Approach | Cost / call | Quality signal | Verdict |
|---|---|---|---|
| **A. Whole trimmed catalog** | ~40k input tokens, 1 call | 1/7 ids on the sample | Rejected as the default; keep as a debug mode if the matcher ever needs re-calibration |
| **B. Surface retrieval + LLM adjudication** | ~4k tokens, 2 calls | 7/8 on the sample | **Chosen** |
| C. Embedding retrieval (precomputed item vectors, cosine top-k) | ~1 call, near-zero retrieval cost | Unknown; needs an embedding provider + a build artefact | Best production path once B's recall is measured; see follow-ups |
| D. Reuse the SPEC-118 scorer (normalize → leading-char gate → word subsequence) | Free | Tuned for *pattern ↔ pattern*, not *sentence ↔ pattern*; a sentence has many chars and the gates are meaningless | Rejected for v1; its normalize rules are worth borrowing |
| E. LLM names the point, lexical/fuzzy match on the name | ~1.5k tokens, 1 call | Depends entirely on the naming vocabulary matching CSV titles (`能愿动词` vs `助动词`) | Folded into B: the model's `grammar_hint` is exactly this name, and it is one of the retrieval signals |

### Why B works on Chinese

The HSK 2025 item's `grammar_point` is usually the literal morpheme or pattern
(`了`, `把`, `比`, `因为……，所以……`). A learner's error is usually *at* that
morpheme: a misplaced `了`, a missing `把`, a wrong `得`. So retrieval can be
lexical without being naive, and it stays explainable — every candidate is a
row with an id, not a vector.

The retrieval score (`packages/utils/src/corrective-feedback.ts`) combines:

1. **Hint containment** — the item's key (the normalized `grammar_point`, or the
   whole title) occurs in the model's `grammar_hint`. Strongest signal
   (30 + 3/char), because it carries the model's judgement of *what kind* of
   rule is involved. Both fields are indexed **whole**: splitting a pattern's
   `/` alternatives turned `动词+得/不得` into the fragment `动词得`, which is a
   substring of the hint `助动词 得` and ranked a potential-complement row above
   the modal verb the learner had actually misused.
2. **Span containment** — a key of ≥ 2 characters occurs in `quote + correction`
   (12 + 2/char). Catches the case where the hint is vague but the morpheme is
   literally in the error.
3. **Character overlap with the hint** — ≥ 80 % of a ≥ 2-char key's characters
   occur in the hint (8 + overlap). Recovers `好像……似的` when the hint spells it
   `好像似的`.
4. **Label overlap tie-break** — characters shared by the hint and the item's
   title (≤ 6). This is what puts `能愿动词 得` (`152.05`, the děi reading) above
   `可能补语 动词+得/不得` when the hint says `助动词 得`; without it, title-length
   ordering silently excluded the right row from the shortlist.

Single-character keys only ever match the **hint**, never the quote. Otherwise
every `我`, `一` and `个` in the essay pulls in pronoun and measure-word items
and drowns the real candidate. Top 10 by score are sent to stage 2.

Stage 2 sees, per issue, the quote, the correction and the shortlist with each
candidate's title and first two examples, and must return an `item_id` from that
list or `null`. It never invents an id; the client drops any id that is not in
the shortlist it built.

## Pipeline

```
text ──▶ 1. analyse (/chatgpt) ──▶ issues[] + hints
                                        │
                                        ▼
                              2. retrieve (local, sync) ──▶ 10 candidates/issue
                                        │
                                        ▼
                              3. adjudicate (/chatgpt) ──▶ item ids
                                        │
                                        ▼
                              4. merge + validate ──▶ dialog
```

### Stage 0 — catalog

`GET /api/grammar/catalog` (new Next route handler) fetches
`${PYTHON_API_URL}/grammar/items` once, projects `{ id, title, grammar_point,
examples, hsk_2025_level }`, and caches for an hour (`cachedJson`). The reader
downloads ~240 KB (~80 KB gzipped), not the 1.1 MB the grammar browser uses. The browser caches
the promise for the session, so the second feedback run fetches nothing.

The route is read-only and user-independent, so it is cacheable (SPEC-108
rules); it names no query parameter because its payload does not depend on one.

### Stage 1 — analysis

`buildFeedbackPrompt` (`packages/utils`) requests **JSON only**:

```json
{
  "overall": "3–4 sentences in the learner's L1",
  "grammar": [
    {
      "quote": "exact substring of the note",
      "correction": "corrected version of that substring",
      "explanation": "1–2 sentences in the learner's L1",
      "grammar_hint": "the rule, in Chinese, in HSK-syllabus style"
    }
  ],
  "vocabulary": [
    { "word": "…", "suggestion": "…", "reason": "1 sentence in the learner's L1" }
  ]
}
```

Constraints in the prompt: exact substrings only; group word order / particles
under grammar and wrong word choice under vocabulary; vocabulary `word` and
`suggestion` are **dictionary headwords**, not corrected phrases (`娇惯` /
`溺爱`, with the surrounding sentence in `quote` / `correction`); a suggestion
may not be a bare function word (`在`, `了`, `把`) — a structural change is a
grammar item; at most 8 of each; no padding. (The first live attempt returned a vocabulary item whose suggestion
was identical to the word with the note "this is correct" — the instruction
"only report genuine errors" and a client-side drop of
`suggestion === word` handle that.)

### Stage 2 — adjudication

`buildGrammarMatchPrompt` batches every issue into one call; the model returns
`{"matches":[{"issue":1,"item_id":"25","confidence":"high"}, …]}`. `null` or
`low` confidence means no chip.

### Stage 3 — merge and validate

`mergeGrammarMatches` attaches ids (and the row's title, for the chip label
before the row is fetched) to issues, dropping ids absent from that issue's
shortlist. Parsing strips a Markdown fence and extracts the first balanced JSON
object; a response that cannot be parsed is an error state, never a blank
dialog.

A **stage-2** failure is not a dialog failure: the report renders from stage 1
with every chip slot showing `msg.no_grammar_matches`, and the error is logged
with its stack. Losing the chips is a degradation; losing the report because the
second call failed would throw away work the user already waited for.

## Data model

Shared, platform-agnostic (`packages/utils/src/corrective-feedback.ts`):

```ts
export interface GrammarIssue {
  quote: string;
  correction: string;
  explanation: string;
  /** The model's name for the rule; retrieval input, never displayed. */
  grammarHint: string;
  /** Resolved HSK 2025 item id, or null when no candidate fitted. */
  itemId: string | null;
  /** The matched row's display title, so a chip can label itself before the
   *  full row is fetched; null when there is no match. */
  itemTitle: string | null;
}

/** One turn of a role-play conversation. Only `student` turns are corrected. */
export interface ChatFeedbackTurn {
  speaker: 'student' | 'ai';
  kind: 'dialogue' | 'action' | 'narration';
  text: string;
}

/** What the report analyses: a piece of writing, or a conversation. */
export type CorrectiveFeedbackSource =
  | { kind: 'text'; text: string }
  | {
      kind: 'chat';
      turns: ChatFeedbackTurn[];
      situation?: string;
      studentRole?: string;
      aiRole?: string;
    };

export interface VocabularyIssue {
  /** The span as written — display only (the diff in the list). */
  quote: string;
  /** The corrected span — display only. */
  correction: string;
  /** The misused item as a dictionary headword (`娇惯`, not `娇惯我`). */
  word: string;
  /** The better item as a dictionary headword (`溺爱`, `反省`, `本事`). */
  suggestion: string;
  reason: string;
}

export interface CorrectiveFeedback {
  overall: string;
  grammar: GrammarIssue[];
  vocabulary: VocabularyIssue[];
}

/** One row of the trimmed catalog, as the matcher sees it. */
export interface GrammarCatalogItem {
  id: string;
  title: string;
  grammarPoint: string;
  examples: string;
}
```

The id is a **SPEC-117 item id** (`25`, `152.05`) — the row the chip points at,
not the parent. The chip then resolves the full row through
`/grammar/items/<id>` (`useGrammarItem`), exactly as SPEC-121 does, so the
dialog is the same detail view and not a second rendering.

## Non-goals

- **No persistence.** Feedback is regenerated per open; nothing is stored on the
  note or the user. A saved report is a follow-up (it would need a row, a
  retention policy and a version stamp).
- **No applying corrections.** The report is reference, not an editor. Auto-fix
  would make the model the author.
- **No scoring, grading or progress.** No CEFR/HSK estimate, no "writing score".
- **No Pro gate.** Ask AI is Pro-only; this prototype is not, so it can be
  evaluated with the test accounts. Gating is a release decision.
- **No image/EPUB/web readers.** They share the chrome but not the use case.
- **No per-error caching.** The whole-report cache is `/chatgpt`'s existing
  `md5(prompt)` cache; it makes a re-run on unchanged text free.
- **No mobile grammar browser.** The report links to a point's detail view, as
  SPEC-121 does; the follow-up SPEC-119 records still stands.

## i18n

New keys (all 18 locales, `translations.csv` is the source of truth):

`action.corrective_feedback`, `title.corrective_feedback`,
`msg.feedback_description`, `label.overall_feedback`, `label.grammar_issues`,
`label.word_choice`, `label.vocabulary`, `msg.no_grammar_issues`,
`msg.no_word_issues`,
`msg.feedback_analyzing`, `msg.feedback_matching`, `msg.feedback_failed`,
`msg.feedback_too_short`, `msg.feedback_truncated`, `msg.no_grammar_match`,
`msg.feedback_disclaimer`, `label.suggested`. `action.regenerate` already
exists and is reused.

The prompt itself is not translated: it instructs the model to write prose in
`{l1Name}`, which is the same contract `prompt.summarize` uses.

## Files

| File | Role |
|---|---|
| `packages/utils/src/corrective-feedback.ts` | types, prompts, parser, retrieval, merge, the shared pipeline |
| `packages/utils/src/corrective-feedback.test.ts` | unit tests for the above |
| `apps/web/src/app/api/grammar/catalog/route.ts` | trimmed, cached catalog |
| `apps/web/src/lib/corrective-feedback.ts` | orchestration: catalog → stage 1 → retrieval → stage 2 → merge |
| `apps/web/src/components/reader/corrective-feedback-dialog.tsx` | the dialog (accepts a text or chat source) |
| `apps/web/src/components/reader/feedback-word-card.tsx` | one suggestion as a savable `DictionaryEntryCard` |
| `apps/mobile/lib/corrective-feedback.ts` | mobile transport: Flask `/chatgpt` + `/grammar/items` (trimmed on device) |
| `apps/mobile/components/reader/CorrectiveFeedbackDialog.tsx` | the mobile report |
| `apps/mobile/components/reader/FeedbackWordCard.tsx` | the mobile savable card |
| `apps/web/src/components/reader/reader-panel.tsx` | holds dialog state, passes the button to the reader |
| `apps/web/src/components/reader/paginated-reader.tsx` | new optional `onOpenFeedback` toolbar button |

## Acceptance criteria

1. The notes reader's bottom bar shows a third icon button after Ask AI, with an
   accessible label, and no other reader gains it.
2. Clicking it opens the dialog and produces all three sections for a
   multi-sentence student text.
3. Each grammar issue shows its quote, correction, explanation, and either a
   focus-on-form chip that opens the SPEC-119 detail view with the quote as a
   custom example, or `msg.no_grammar_match`.
4. No chip ever points at an id outside its issue's shortlist.
5. The vocabulary section lists every issue by its span, then renders the
   saved-words grid of `DictionaryEntryCard`s keyed by the correct **headword**
   (`溺爱`, not `溺爱我`), whose save button adds it to the vocabulary list.
6. Mobile renders the same sections from the same shared pipeline, and a chip
   opens the SPEC-121 dialog without losing the report.
7. Every writing surface (`freeWrite` and each `noteCards` card) carries its
   own Feedback button, disabled until that surface has text, and pressing it
   reports on that surface only.
8. The role-play chat shows Feedback in its composer row only after a
   conversation exists; the task row itself offers Start/Resume only, and no
   issue quotes an AI turn or the narration.
6. A note shorter than 20 characters shows the empty state without a network
   call; a failed call shows the error state with Regenerate.
7. All new strings resolve through `t()`; no hardcoded English in the UI.
8. Typecheck and the new unit tests pass.

## Implementation (as built)

| Piece | Where |
|---|---|
| Pipeline (analyse → retrieve → adjudicate, degradation, truncation) | `packages/utils/src/corrective-feedback.ts` (`runCorrectiveFeedback`) |
| Web transport | `apps/web/src/lib/corrective-feedback.ts` (`/api/grammar/catalog` + `/chatgpt`) |
| Mobile transport | `apps/mobile/lib/corrective-feedback.ts` (`/grammar/items` trimmed on device + `/chatgpt`) |
| Web views | `apps/web/src/components/reader/corrective-feedback-dialog.tsx`, `feedback-word-card.tsx` |
| Mobile views | `apps/mobile/components/reader/CorrectiveFeedbackDialog.tsx`, `FeedbackWordCard.tsx` |
| Task entry points | `FreeWrite` (per text area, via `task-feedback` context) and the chat composer in `ChatConversation` / `ChatConversationView` (per conversation) |
| Toolbar | `PaginatedReader` on each platform, `onOpenFeedback` prop, notes reader passes it |

Commits: `c138a794f` (spec), `05b0ed33b` (shared primitives), `aa0d74d6e` (web),
`066e8d4fa` (savable grid + tokenized prose), `f0089f758` (headwords),
`85b12e69f` (spec as-built), `6900f2fe3` (mobile), then the task integration.

## Follow-ups

- **Measure B against a gold set.** The 7/8 figure is one essay. Before release,
  run 20–30 learner texts and record id precision/recall; the SPEC-118 gold
  methodology applies.
- **Embedding retrieval** (option C) as a second signal, not a replacement:
  lexical retrieval is free and explainable, embeddings recover abstract
  errors (`了` vs "change of state") that no morpheme match finds.
- **Persist the report** on the note (with a content version), so re-opening
  does not re-bill.
- **Pro gating** and a per-user rate limit, decided with the pricing owner.
- **Lean mobile catalog**: mobile trims the 1.1 MB `/grammar/items` payload on
  device once per session. Add a `/grammar/catalog` endpoint (or reuse web's
  route through a server) if that download matters on cellular.
- **Dictionary lookups** use the single-word `/dictionary/lookup` endpoint,
  which may generate an LLM entry when no dictionary row matches (cached after
  the first hit). If a cold report feels slow, switch the grid to
  `/dictionary/lookup-batch` (SQL-only, no LLM) and accept English definitions,
  or pre-warm the entries with the report.
- **Long notes**: paginate the analysis or summarise per block instead of the
  24 000-char cap.
