# SPEC-095: Interactive Textbook

## Metadata

- **Spec ID**: SPEC-095
- **Feature**: Hierarchical interactive textbook (`book > unit > lesson > task`) — tokenized L2 text with inline interactive blanks, audio playback, and per-activity stimulus widgets
- **Status**: complete (phases 0–3), with every requirement in this spec built — see
  [Known Gaps Against This Spec](#known-gaps-against-this-spec), which is where anything
  outstanding would be listed. The mobile task body scrolls keyboard-aware since
  2026-09-17 (ADR-0047)
- **Created**: 2026-09-11
- **ROADMAP Phase**: Phase 5 (Content Features)
- **Web ref**: `apps/web/src/app/[l1]/[l2]/tasks/` (new), `apps/web/src/components/tokenized-text.tsx`, `apps/web/src/app/docs/doc-sidebar.tsx` (TOC pattern)
- **Mobile ref**: `apps/mobile/app/(tabs)/(vocab)/tasks.tsx` (new), `apps/mobile/components/TokenizedText.tsx`
- **Source content**: `tmp/interactive-text/` (workbook PDF, answer key PDF, audio transcript PDF, 47 mp3)
- **Related ADRs**: ADR-0043 (asset hosting), ADR-0044 (exercise state & attempt recording — decisions 2 and 3 superseded by ADR-0053), ADR-0045 (mock apps as sandboxed self-contained HTML behind a bridge), ADR-0047 (mobile keyboard-aware inputs), ADR-0003 (no shared UI components), ADR-0041 (inline content seam in `TokenizedText`), ADR-0034 (Pro gating)
- **Successor for state sync and recordings**: [SPEC-111](111-task-data-sync-and-recordings.md) adds the server copy of task state, and — with [SPEC-113](113-user-file-store.md) for the bytes — in-app audio capture. They supersede this spec's "local only" Non-Goal and the `record` capability D ➐ needs; nothing else in this spec changes.
- **Successor for corrective feedback**: [SPEC-122](122-reader-corrective-feedback.md) adds a **Corrective feedback** report to composition tasks (`freeWrite`, `noteCards`) and to role-play chats. It adds `compositionText`/`isCompositionTask` to this content model but no new task or blank shape.
- **Successor for grammar reference**: [SPEC-121](121-focus-on-form-chips.md) adds a **Focus on Form** section at the foot of a task — one chip per HSK 2025 grammar point, opening the SPEC-119 detail view in a dialog. It adds `Task.focusOnForm` to the content model and does not change any existing task shape.
- **Successor for the lesson CAN-DO statement**: [SPEC-123](123-can-do-section.md) adds a **Can-Do** section to the last task of every lesson, printing the lesson's `canDo` (and a new authored `canDoIntro`) in a card. It adds `LessonMeta.canDoIntro` and does not change any existing task shape.

> **Note on scope**: Classic/Nuxt (`zerotohero-nuxt/`) is treated as **out of scope** for this feature by explicit product decision. This spec is grounded in the source workbook and the active web/mobile codebase only.

## Overview

An interactive textbook turns a printed course workbook into a playable activity stream. Content is hierarchical — **book → unit → lesson → task** — and each task is a small interactive exercise the student picks, listens to, and completes in place.

The first book is the HSK 4 TBLT course *Tasks for Life in China* (the workbook in `tmp/interactive-text/`). One unit of it — 第六单元 交通出行, lessons 六A–六E, tasks ➊–➐ — is the pilot corpus: 25 workbook pages, 47 audio files, plus a machine-readable answer key and an audio transcript.

The three *Focus on Form* tasks of 六C (**➎** usage notes, **➏** dialogue analysis, **➐** the AI
role-play) were added on 2026-11-29 from the workbook's pages 16–17. ➐ is the one task that
produces **conversation** rather than an answer, which is why it runs in
[AI Chat](115-ai-chat-roleplay.md) and why [ADR-0056](../adr/0056-textbook-roleplay-uses-ai-chat.md)
records how the two features meet. See [Lesson C: patterns, dialogue analysis and role-play](#lesson-c-patterns-dialogue-analysis-and-role-play).

The defining property of this content, and therefore of this feature, is that **the primary interaction is a blank embedded inside running L2 text**. Across the pilot unit every activity resolves to that one pattern, parameterised by where its options come from:

| Task | Stimulus | Response | Answer source |
|---|---|---|---|
| **A ➊** | map of China (transparent, dots only) | 10 tokenized city labels, each with a blank, placed above/below/right of its dot; 1 given | picture set A–J |
| **A ➋** | 7 transport announcements | 7 numbered blanks, 1 given | picture set A–G |
| **A ➌** | two 5-row tables (how they went, where they went) | 2 picture-letter blanks per row | picture sets A–E and a–e |
| **A ➍** | ➌'s five recordings, one per sub-item | 17 word blanks, 4 given | one pool per summary, printed under it |
| **B ➊** | train comparison table | 4 letter blanks, 2 given | bank a–f with descriptions |
| **B ➋** | comparison table + passage | 3 word blanks, 1 given | bank of 4 words |
| **B ➌** | two price tables, their seat photographs as column headings, one intro line each | 4 questions, 1 given; ③ takes two picks | two seat-class banks, offered in the dialog at the blank |
| **B ➍** | the 12306 app as a mock app, opened from a launch button into a panel | 6 tasks asked one at a time, ① given and demonstrated | the app reports, the host grades |
| **B ➎** | 小红书 article | 6 illustration slots, 1 given | picture set A–F |
| **B ➏** | the same article | 6 text blanks, 1 given; plus ➎'s six pictures, carried read-only | statement bank A–G |
| **C ➊ / ➋** | 4 recordings + 4 photos | 3 numbered blanks each, 1 given | picture letters |
| **C ➌** | the booking recording | 3 comprehension questions, answered in the head | self-check: each question reveals the key's model sentence |
| **C ➍** | the same recording + its transcript | 4 word blanks, 1 given | bank A–E |
| **C ➎** | a usage note: three patterns, each explained then printed as example exchanges | read it — no response | — |
| **C ➏** | the ➍ dialogue cut into six consecutive runs, the workbook's six numbered parts, the 想一想 box | one dropdown per run, tagging it with a part; all six scored | the six parts, authored (the print has no key line) |
| **C ➐** | three booking-requirement fields, then two role-play chats (passenger, then ticket seller) | the requirement text (free, recorded) + one AI Chat conversation per chat | — (unscored practice) |
| **D ➊** | 6 recordings, one per paragraph | 8 word blanks, 1 given | one combined bank A–I |
| **D ➋** | the Vancouver recording | five topic rows dragged into the recording's order, each with its description | position blanks (written by the drag) + description bank |
| **D ➌** | the same recording, presented as two category headings with bulleted statements | 11 typed blanks, 1 given | typed |
| **D ➍** | the talk's second recording (六D ➍) + transcript | read along — no response | — |
| **D ➎** | the same recording | 5 note cards, 1 prefilled with the printed worked example | free text |
| **D ➏** | — | 5 note cards with student-written headings (a draft) | free text |
| **D ➐** | ➏'s draft, recalled as five read-only cards | the take is the response — no written note; the recorder's prompt is tokenized with its L1 translation underneath | — |
| **E ➊ / ➋** | recordings + picture sets | boxed per-character dictation | typed, one box per character |
| **E ➌** | a model social-media post | read it — no response | — |
| **E ➍** | — | free writing (the model post is ➌'s) | — |

Every answer above is cross-checked against the printed key, and 19 of the 28 tasks carry
that key in `answerKeyRaw` — the validator proves the two agree blank by blank. Two lines are
corrected rather than carried verbatim, and each correction is commented where it is made
(A ➍ (5) ① and E ➋ ②, below). C ➏ is graded from answers that follow from the ➍ dialogue
itself, so it has no key line to cross-check; C ➎ and C ➐ have nothing to grade at all.

**One key line is corrected rather than carried verbatim, and it is A ➍ (5) ①.** The booklet's
key prints 要, but the blank sits *before* the printed 要 — 路程①（　）要1个小时, with a drawn rule at x 171.0–236.9 and 要 beginning at 236.9 — so 要 is part of the sentence
and the word that goes in the blank is 差不多, which is also the only word of (5)'s pool that
fits: reading 要 as the answer gives 路程要要1个小时 and asks for a word the pool does not
print. It was invisible until a typed blank was checked against its pool (see [Banks](#banks)),
because only `choose` blanks were compared with theirs.

**The second correction is E ➋ ②, and it is the audio that is right.** The booklet's key line
prints 停车场还有车位了？, but the recording asks 停车场还有没有车位了？ — a slip in the key rather
than in what the student hears. The answer and the key line are both corrected, the comment in
`lesson-e.ts` records why, and `expectedLength` moves to the sentence's 10 characters (the boxes
count characters, not the final punctuation — the same convention as ① and ③).

The other six are the tasks the key has nothing to grade in: D ➍, D ➎, D ➏, D ➐, E ➌ and
E ➍ are read-along, note-taking, drafting, self-check, reading a model and free writing.
C ➌ is the interesting case — its key *does* print answers, as model sentences rather than fixed
strings — so its three questions are **self-check**: the student answers in their head and taps
*Check answer* to reveal the model sentence, because there is no wording they could be marked
against. Nothing is typed or graded, and there is no task-level check (see [Self-check](#self-check)).
The three *Focus on Form* tasks fall outside the key entirely (➎ is a reading page, ➐ is
practice), except ➏, whose six answers are the tags the dialogue itself gives.

Consequently the feature is **not** 60 bespoke activity components. It is **two primitives** — stimulus and response — composed per task, rendered inside a shared task shell so heterogeneous tasks feel like one product.

## User Stories

- As a Chinese learner, I want to open a unit, pick a task, and hear the audio while I answer, so I can practise listening comprehension the way the workbook intends.
- As a learner doing a cloze passage, I want to click the blank and choose from the given word bank, so I don't have to recall the exact spelling before I understand the grammar.
- As a learner doing a free-recall task, I want a blank that shows me how many characters are expected, so I know what shape of answer to produce.
- As a learner, I want to tap any word in the passage to see its definition mid-task, so I can unblock myself without losing my answers.
- As a learner, I want my answers to survive closing the app, so I can stop mid-unit and resume.
- As a learner, I want to see which blanks were right and wrong when I check my answers, so I can learn from the attempt.

## Non-Goals

Decided, not deferred — these are out of scope deliberately:

- **Textbook performance does not feed SRS.** Completing tasks does not create review cards, and incorrect blanks are not auto-saved as words. This is a product decision, not a phasing one. `scoreTestResult` is reused only for its scoring shape.
- **Exercise state is local only.** Answers, completion and the task's attempt live on the device (ADR-0044) and there is no server-side exercise table, no sync and no cross-device continuity. **Superseded 2026-11-24:** [SPEC-111](111-task-data-sync-and-recordings.md) / [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) add the server copy; the device store stays the working copy, so the local design described in this spec is unchanged.
- **No pagination.** Long reading passages (B ➎, E ➌) render as a single continuous scrolling block. The existing paginated reader (`apps/web/src/components/reader/paginated-reader.tsx`, SPEC-087) is **not** integrated, and its measuring-window contract is not a dependency of this feature.
- **No *scored* free-form conversation.** C ➐ produces conversation — two AI role-plays — but nothing reads, judges or grades it, and it is not coupled to the review deck ([ADR-0056](../adr/0056-textbook-roleplay-uses-ai-chat.md)). The task completes when the student says so, which is the same explicit completion a read-only task uses. Scoring a conversation (corrections, fluency, error analysis) remains out of scope, as does any transcript analysis of it.
- **No authoring UI.** Content is authored as files in the repository and validated in CI; there is no CMS screen for it.

## Content Hierarchy and Identifiers

Four levels, with stable, human-readable, sortable IDs:

```
book        tblt-hsk4                     Tasks for Life in China (HSK 4)
└─ unit     u06                           第六单元 交通出行
   └─ lesson   A                          六A 你是怎么去的
      └─ task    t4                      ➍ (listening, 12 blanks)
```

- **Book ID**: short slug, e.g. `tblt-hsk4`.
- **Unit**: zero-padded number, `u06`.
- **Lesson**: single letter `A`–`E` (the workbook's own 六A–六E scheme).
- **Task**: `t{n}` matching the workbook's task numeral ➊ = `t1`.
- **Question**: within a task, the workbook's circled numerals ①②③ are question indices used to look answers up in the answer key. They are not lengths and not ids of anything else — a blank's id (`b1`) mirrors its question index.
- **Blank**: `b{n}`, unique within a task; sub-items (e.g. `(2) ①`) are ordinary blanks.

Canonical task key: `tblt-hsk4.u06.A.t4`.

Each lesson carries a **CAN-DO statement** (the workbook prints one per lesson, e.g. *能听懂日常交谈中关于交通出行的问题和介绍*). It is content, not chrome. There is no lesson page, so it is displayed in two places: under the lesson in the book's table of contents, and — since [SPEC-123](123-can-do-section.md) — in a **Can-Do** section on the lesson's last task.

## Task Types

```ts
type TaskType = 'listening' | 'reading' | 'conversation' | 'writing';

interface TextbookTask {
  id: string;              // tblt-hsk4.u06.A.t4
  number: string;          // ➍  (display glyph)
  type?: TaskType;         // optional
  sourcePage?: number;     // workbook page, for human audit
  // ...
}
```

`type` is **optional** and affects presentation only (task icon and the lesson-grouping affordance in the task picker). It must not change the interaction mechanics — the same blank primitive serves all four types. The four values are a product decision; `listening` exists because a large share of the pilot unit's tasks are audio-primary.

## Content Model: Stimulus × Response

Every task is one or more **stimulus** blocks plus a **response** surface.

### Stimulus kinds

These are the members of the `Stimulus` union in `packages/textbooks/src/types.ts`. A task's `body` is an ordered list of them, rendered in that order by `TaskShell`.

| Kind | Used by | Notes |
|---|---|---|
| Kind | Used by | Notes |
|---|---|---|
| `passage` | A ➍, B ➋, B ➌, B ➎, B ➏, C ➌, D ➊, D ➍, E ➌ | running L2 text carrying inline `{{bN}}` blanks |
| `bulletNotes` | D ➌ | a category heading (primary, bold, tokenized, with its L1 translation beneath when translations are on) over one or more statements, each behind a speech-bubble bullet and carrying inline `{{bN}}` blanks like a passage |
| `dialogue` | C ➍ | speaker-labelled lines carrying inline blanks |
| `pictureSet` | A ➊, A ➋, A ➌, B ➎, C ➊, C ➋, E ➊, E ➋ | lettered image grid the blanks reference by letter. A set a blank answers from is offered in the dialog at the blank and **not printed**; a set no blank answers from (E ➊/➋'s vocabulary) prints as a reference grid |
| `imageMap` | A ➊ | image with positioned dots, each pin holding a tokenized label and its blank above, below or to the right of the dot |
| `dataTable` | A ➌, B ➊, B ➋, B ➌ | tabular data; cells **and headings** are L2 text and may carry blanks, a column may carry a picture above its name (`columnImages`), and a row may carry a decorative icon (`TableRow.icon`) drawn outside that text |
| `orderList` | D ➋ | rows the student drags into the recording's order; each row writes its 1-based position into its own blank, and may carry a description blank (see [Order by dragging](#order-by-dragging)) |
| `numberedBlanks` | A ➋, C ➊, C ➋ | a `① ___ ② ___` row, for tasks with no passage |
| `mockApp` | B ➍ | a self-contained HTML mock app, referenced by id; owns its own UI and goals (see below) |
| `dictation` | E ➊, E ➋ | numbered items typed into boxed per-character fields |
| `freeWrite` | E ➍ | an open writing surface |
| `noteCards` | D ➎, D ➏ | note cards. A card's heading is either a printed `title` (D ➎) or a `headingBlankId` free blank the student writes (D ➏, so they choose their own structure) |
| `audio` | — | ad-hoc placement of recordings; see [Audio](#audio). No task needs it yet: every recording so far belongs to a task, an item or a block |
| `recall` | D ➐ | shows what the student wrote in an earlier task, read from the local store under the store's own content-version rule; an item's heading can be a fixed `title` or the source task's `headingBlankId` |
| `patternNotes` | C ➎ | numbered usage notes: an L2 explanation with its key phrase in bold and its machine-translated L1 under it, over the printed example exchanges — tokenized, never translated (see [A usage note prints its examples untranslated](#a-usage-note-prints-its-examples-untranslated)) |
| `sectionMatch` | C ➏ | one transcript cut into consecutive runs, each tagged by the student with one of the exercise's numbered parts; plus the 想一想 box (see [The dialogue is analysed by tagging its runs](#the-dialogue-is-analysed-by-tagging-its-runs)) |
| `roleplay` | C ➐ | requirement fields that build a scene, then one or more AI Chat conversations opened from the task (see [The role-play runs in AI Chat](#the-role-play-runs-in-ai-chat)) |

Most stimulus kinds may also carry `audio` for their own recording — a `passage` block, a
`dialogue`, a `dataTable` row, a map pin. See [Audio](#audio) for which level to use.

There is **no** `inlineImageSlot` stimulus kind, and none is needed: a `choose` blank
answering from a `pictureSet` is *printed* in one of two shapes and *answered* the same
way in both. It is a rendering variant of `BlankField`, not a kind of its own.

**A worked example can be a picture.** When the workbook prints an illustration in the box and
gives its letter (B ➎'s 插图一 `A`), the blank is `given` **and** names the `pictureSet`. It then
prints as a slot whose starting value is that picture, not the letter — the finished article has
to read as the printed page. Because a slot is answered at the box, a given slot stays tappable
and its picture can be re-picked; it is still **never scored**, because `given` is what excludes
it, not the shape it prints in.

### Picture choices

**Tapping the blank opens a dialog of the set's pictures; tapping a picture fills the
blank with that picture's letter.** The student answers at the blank, and the blank is
the size the workbook prints for it — which is the whole point, because A ➊'s blanks sit
in the map's `( )` brackets, where a 128×96 illustration box covered the map it was drawn
on and left the printed bracket empty.

This replaced a two-step flow — tap the blank to select it, scroll down to the picture
bank, tap a picture — which asked the student to hold a blank in mind while travelling to
a different part of the page to answer it. The picture bank went with it: the dialog is
the only place a set the blanks answer from appears.

**A set a blank answers from is not printed on the page.** Its pictures are the options —
the student is choosing between them — so a grid of the same pictures above or below the
task is that option list a second time, in a second place, away from the blank being
answered. `TaskShell` therefore skips every `pictureSet` a blank names in `optionSet`
(`dialogPictureSetIds`), and tapping the blank is how the student sees them. Nothing is
lost by skipping it: the blank that opens the dialog is the control, and each printing (a
map bracket, a numbered row, a table cell, an illustration box) is already the size the
workbook gives it.

**A set no blank answers from prints as a reference grid.** E ➊/➋'s pictures are the
vocabulary the dictation asks the student to write, so hiding them would remove the words
being tested. They render as the same tiles with no pick control and no "select an option"
hint — there is nothing here to choose — and their captions stay tokenized, so a word can
still be tapped and looked up.

A blank is filled by the dialog (`useBlankPicker` through `BlankChoice`), never by a grid:
opening the dialog selects the blank, which is what arms the picker.

| Printing | Where | Renders as |
|---|---|---|
| `cell` | map pins (A ➊), numbered rows (A ➋, C ➊/➋), table cells (A ➌) | a compact rounded square in a faded primary tint, holding the letter — the shape the workbook prints (`( )`, `① ___`, an empty cell) |
| `slot` | inside a running passage (B ➎/➏) | the illustration box the article prints, holding the chosen **picture**, so the finished article reads as the finished page |

Which one applies is a property of *where the blank is printed*, not of the blank, so it
is the caller that decides: `BlankField`'s `variant` prop, and `TokenizedText`'s
`blankVariant` pass-through for blanks that live inside a cell or a passage. Both
variants open the same dialog.

**A picture is never cropped.** The sets mix aspect ratios — a wide 900×487 workbook
screenshot, a tall flashcard, a square seat photo — and `object-cover` silently turned one into
a different picture: the aeroplane in A ➌'s dialog lost its nose and tail, and B ➎'s inline box
cut about 40% off each screenshot. Every picture surface therefore uses `object-contain` in the
box the workbook prints for it (`PictureOptionTile`, `DataTable.columnImages`, an image option in
a bank, `InlineImageSlot`). A choice tile keeps its 4:3 box and the picture letterboxes inside
it, so the options stay the same size and remain comparable; the fixed column and slot sizes are
unchanged too. The bands are the trade — but a cropped option is not the picture the answer
names, which is worse than a picture that does not fill its box.

**A slot sits in the paragraph's margin on a wide screen.** The workbook prints each
tip's box at its right edge, so B ➎'s passages are authored with the tip's slot marker at
the end, and the task renderer lifts it out of the line: from `md` (768px) up the item is
a text column with the box in a 11rem gutter beside it, and below `md` the two stack,
which puts the box back where it was — after the paragraph. The split is shared logic
(`trailingIllustrationSlot` in `packages/textbooks`) so both clients lift the same marker,
and it applies **only** to a trailing picture-set blank: a bank blank's underline belongs
in its sentence. The gutter box fills its column — the illustrations are 900×487 workbook
screenshots — and **both** printings show the picture whole (`object-contain`): the inline box
keeps the workbook's printed size and letterboxes a wide screenshot instead of cropping it.

**B ➎ prints only its own exercise.** The workbook's article also carries B ➏'s ①–⑦ word
blanks, and those are rendered as an ellipsis (`……`) — not as empty brackets and not as the
worked answers the print shows. The student is being asked where six pictures go, and a
visible `① A` hands over a different task's worked answer while an empty `（② ）` invites
them to fill a blank this task cannot grade. The ellipsis says "text has been elided here"
without asking for anything; B ➏ is where those blanks live.

#### Carrying a pick into a later task

**B ➏ shows the pictures B ➎ placed.** ➏ is the same article, asking for the words; without
➎'s six pictures it reads as a page full of holes, and the two tasks stop looking like two
halves of one exercise. Each tip's box is therefore a `carried` blank — a slot whose value is
read from ➎ at render time, not copied into ➏:

```ts
b8: { id: 'b8', kind: 'carried', answer: '', carriedFrom: { taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' } },
```

- **The pick is read, not stored.** `loadPersistedTask` — ADR-0044 keeps exercise state
  device-local — is read after mount, so re-answering ➎ changes what ➏ shows and there is no
  copy here to go stale. Nothing about a carried slot is written to ➏'s own saved state,
  which is why `TaskResponseStore.setValue` refuses it, and why a persisted value for one is
  ignored on load.
- **It is display-only.** The box echoes `InlineImageSlot`'s filled printing but has no
  button, opens no dialog and cannot select a blank for the picker — tapping it in ➏ would
  be answering ➎ inside the wrong task.
- **The picture comes from the source task.** ➏ does not carry the picture set, so the image
  and its caption are resolved from the set the *source* blank answers from; `CarriedSlot`
  finds that blank in the already-loaded book.
- **An unanswered ➎ leaves an empty box**, not a "tap to choose" prompt: there is nothing to
  choose here, and a prompt would ask for something this task cannot accept.
- **Both ends are validated** (`validateBook`): the source task must exist in the book, the
  source blank must exist, and it must itself print as a picture slot. A carried slot
  carrying another carried slot is rejected, so the chain is always one hop.

**A tile's caption is tokenized; where it sits depends on what does the picking.** The
captions are the exercise's own vocabulary — `请到检票口检票`, `请在安全白线内通行`, `请紧握扶手` —
so a student has to be able to tap a word and read what it means, which is the same
tokenized path as any other L2 text (readings above the characters, the word tappable into
the dictionary).

- **A pictured tile.** The **whole card is the pick control** — the picture, the letter and
  the blank space around them — so a student does not have to hit the image itself. The
  caption sits inside that control, tokenized; a token's tap stops at the token, so a
  look-up never answers with that picture. The control carries the full caption as its
  accessible name, so nothing is lost to a screen reader. In a read-only (worked-example)
  dialog the card is `aria-disabled` rather than `disabled`, for the same reason: a
  disabled button would swallow the caption's look-ups.
- **A text option** (a bank with no pictures — B ➏'s seven statements, B ➋'s `快` /
  `免费Wi-Fi` / `充电口` / `新`). These are not tiles at all: the dialog lists them **one per
  row**, with a bordered **marker as the only pick control** and the statement tokenized
  beside it. A tap on a word opens the dictionary and cannot choose the option, so a student
  can read — and look up — all seven before answering. The marker is the option's letter
  when the bank names one (`[ A ] 还是很难让所有旅客满意`) and a check box when the item *is*
  the word and has no separate marker (`[✓] 免费Wi-Fi`); it is hover-highlighted (pressed-
  highlighted on mobile) and carries the full option as its accessible name. This replaces
  the one-border tile that made the whole statement the pick target.

The caption is tokenized with `inline`, so it inherits the tile's own type scale and
tokenizing it does not resize the grid.

Four details that are easy to get wrong:

- **One dialog per task, not per blank.** `BlankChoiceProvider` renders it beside the
  task; a task can carry thirty blanks, and thirty dialogs is thirty focus traps waiting
  to be open at once.
- **Opening the dialog also selects the blank.** That is what arms the picker its tiles
  fill, and it is why closing the dialog does *not* clear the selection.
- **Tapping the answer already given takes it back.** The dialog is now the only place a
  mis-pick can be undone, because tapping the blank itself opens the dialog rather than
  clearing it.
- **A `multiple` blank keeps the dialog open** so a student can pick several; a
  single-answer blank closes on the tap. **Every pick must be shown as chosen**, which means the
  blank's value has to be *split into its picks* (`pickValues`) rather than compared with an
  option: a `multiple` blank stores them in one string (`硬卧、软卧`), so `value === option` marks
  the first pick and then marks nothing at all once a second is added — the tiles all look
  unselected while the blank reads both. This bit exactly once, in B ➌'s dialog, and the shared
  helper is what stops the picker, the pool and the dialog from each splitting it their own way.

Two consequences worth stating because they are what made the change correct rather than
merely nicer:

- **A worked example *is* drawn on the image now.** The map is drawn without names or
  brackets, so 西安's A exists only in the blank: a pin for a `given` blank renders the same
  read-only cell as everywhere else (showing A, tappable to see the picture), and skipping
  it would leave 西安 with a name and no answer.
- **A map pin is a dot, and `placement` says which side the text goes on.** The drawing is
  the country with ten dots and nothing else — no leader lines, which did not read well on
  a narrow screen. A pin puts the tokenized label and its blank **above**, **below** or to
  the **right** of its dot, chosen per pin where there is room; the group is centred on the
  dot for above/below and starts to its right for right. The workbook's `（ ）` brackets are
  gone from both the image and the instruction (`在城市名称旁边写下对应的景点`).
  `validateTask` still rejects a pin outside 0–100 on both axes, because such a control is
  clipped by the frame's `overflow-hidden` and the blank silently becomes unanswerable.

### Response kinds

Two surfaces answer a task: inline **blanks**, and the free-text fields behind `freeWrite` / `noteCards`.

**Every reader of the device copy applies the store's content-version rule.** A task's store discards state saved against an incompatible content version (ADR-0044), because a re-authored task can leave answers pointing at the wrong blanks. The recall, the TOC and carried slots read the same storage directly, so they pass the book's `contentVersion` too — before `RecallCard` did, ➐ could show notes ➏ had already discarded.

**"Incompatible" is not "different".** A version that only added tasks keeps every existing task's blanks identical, so state saved under it still applies: `isCompatibleContentVersion` (`packages/textbooks/src/content-version.ts`) accepts any pair listed together in `COMPATIBLE_CONTENT_VERSIONS`, and both apps' readers and the server-row filter use it instead of equality (ADR-0057). See [Content version and compatibility](#content-version-and-compatibility) for the decision table, the logging and the recovery procedure.

**A free blank can start from `prefill`.** D ➎'s 路线 card is the workbook's worked example — two printed lines the student continues — so the field starts with them. The text is seeded only when nothing has been saved (an edit, including clearing the field, wins), it is edited like any other free response, and it never scores: `prefill` is starting text, not an answer. `validateTask` rejects `prefill` on any other blank kind, where it would be silently ignored.

| Kind | Notes |
|---|---|
| `given` | worked example; pre-filled, **not scored**. Never changeable to a score, and it never counts toward one. When it names a `pictureSet` it also says which pictures its answer came from: as an illustration slot (B ➎'s 插图一) the box starts on the worked-example *picture* and the student may re-pick it, while as a cell (C ➊'s ①) it opens the choices **read-only**, so the student can see what the printed letter stands for: that dialog marks the prefilled picture as **picked** (not eliminated) and prints the prefilled-example note (`msg.mock_app_example_prefilled`) under its title. When it names a dialog `bank`, its chip opens the choices read-only under the bank's normal heading, with the prefilled-example note below it, and its answer is eliminated there |
| `choose` | pick one option — from a `Bank`, or from a `pictureSet` via `optionSet` |
| `carried` | an **earlier task's pick**, shown read-only: B ➏ prints the pictures B ➎ placed. Never answered, edited or scored here; the value is read from the source task's saved state (see [Carrying a pick into a later task](#carrying-a-pick-into-a-later-task)) |
| `type` | typed entry, boxed by `expectedLength` where the workbook prints boxes |
| `goal` | answered **inside a mock app**, never by a blank widget; the app reports an answer the host grades |
| `free` | free prose (notes, free writing); **recorded but never scored**. Carries `answer: ''` — the field is required for every kind, and "nothing to grade" is expressed by the kind, not by absence. May carry `prefill`: editable starting text (D ➎'s 路线 card), seeded only when no response is saved and never scored |
| `selfCheck` | a question answered in the head: **no input**, a *Check answer / Hide answer* control reveals the model sentence in `answer`. Never scored, never submitted; checking all of a task's questions records its completion (see [Self-check](#self-check)) |
| `chat` | an **AI Chat conversation id**, written by a role-play chat's Start/Resume control (C ➐) and never typed into. Carries `answer: ''`, is never scored, and is validated to belong to a `roleplay` chat — its value is the id the task resumes, so it rides the same per-blank persistence and sync as any answer ([ADR-0056](../adr/0056-textbook-roleplay-uses-ai-chat.md)) |

### Self-check

C ➌'s three comprehension questions have printed answers that are model sentences, not strings
a student would reproduce — so a text field could only ever be "wrong". The blank renders no
input at all: the question ends and a **Check answer** control begins on the next line (a
block-level control, so a long question cannot push it to the edge of the column), tapping it
shows the model sentence to compare against what the student said to themselves, and the control
becomes **Hide answer** so the question can be covered and re-tested.

- **Nothing is graded.** `selfCheck` is excluded from `isBlankScoreable`, carries no bank or
  picture set (the validator rejects both), and is skipped by the answer-key comparison, which
  would otherwise try to match a model sentence against a key item.
- **The reveal is stored like a response.** It is written as `'1'` in the task's responses
  under the blank's id, so it survives a reload through the same local store every other
  answer uses (ADR-0044) — no second store, no server record.
- **No check.** A self-check task asks nothing that could be checked, so
  `TaskShell` hides its controls when no blank is answerable (`choose`/`type`/`free`). The
  result banner is never shown, because nothing is ever checked.
- **Completion is explicit.** A graded result is `complete` only when at least one blank is
  scoreable and all are right, so a check-only task would otherwise never tick. Its control
  group carries **Mark as complete** (`TaskResponseStore.recordChecked()`), which appends the
  usual attempt carrying `complete: true` and no blanks — without touching `submitted`/`result`,
  so no banner appears. Checking the last answer does **not** complete the task: the student
  decides when they are done. The button becomes *Completed* and disabled once recorded (the
  label is idempotent, and hiding an answer again does not un-complete the task), and the TOC
  tick and the picker's `complete/total` both read the attempt.
- **The answer is tokenized**, so the model sentence carries readings and its words can be
  looked up like any other L2 text.

## Task Schema

A lesson is one TypeScript module under
`packages/textbooks/src/content/<book>/<unit>/`; a book is one module per lesson
plus a manifest. Content is plain data, typed by `types.ts` and checked by
`schema.ts` in tests and CI.

A restricted inline marker `{{bN}}` places a blank at an exact character offset in
the text.

### Why TypeScript and not YAML

The original design called for content authored as YAML and compiled to typed JSON.
It was changed to TypeScript modules for four reasons, in order of weight:

1. **No build step, so no generated artefact.** YAML needs parse → validate →
   compile, and the output has to live somewhere. This repo already has the
   cautionary example: `packages/shared/src/docs.ts` is a 2.1 MB tracked generated
   file (see [Do not bundle content as a generated TS module](#do-not-bundle-content-as-a-generated-ts-module)).
   TS modules *are* the typed data.
2. **Errors surface earlier.** A missing `id` or a bad `kind` is an editor squiggle
   and a CI type error. With YAML the first line of defence is runtime validation,
   which only runs if something remembers to run it.
3. **It matches the house pattern.** `packages/shared/src/sample-content/` is
   exactly "one TS module per key behind a lazy loader map", which this imitates.
4. **Both apps consume it directly** through that loader. A YAML route needs either
   build-time generation or a YAML parser shipped to both bundles.

**What this costs:** prose legibility. A Chinese passage needs string concatenation
to wrap, which is noisier than a YAML block scalar, and an author without a
TypeScript editor would struggle — which is exactly the reader YAML was aiming at.

**When to revisit:** when either a second book lands or a non-engineer starts
authoring — not on principle. The migration is cheap because the model is
format-agnostic: `types.ts`, `schema.ts`, `grading.ts` and every widget are
unaffected, since only the *authoring surface* moves. It would need a
`content:build` script plus a CI check that regeneration is a no-op, so the
generated module cannot drift from its source.

### A lesson

```ts
// packages/textbooks/src/content/tblt-hsk4/u06/lesson-b.ts
export const lessonB: LessonMeta = {
  id: 'B',
  letter: 'B',
  title: '开票一秒就空了',
  canDo: '能看懂关于交通出行内容的一般性介绍或短文故事。',
  tasks: [
    {
      id: 'tblt-hsk4.u06.B.t2',
      number: '➋',
      type: 'reading',
      sourcePage: 7,
      instructions: '看看上面的信息，然后用给出的选项在（　）中填入合适的词。',
      body: [
        { kind: 'dataTable', id: 't2-compare', columns: ['', '和谐号', '复兴号'], rows: [/* … */] },
        {
          kind: 'passage',
          text: '和谐号和复兴号的主要区别是，复兴号比较{{b1}}，比较{{b2}}，而且比较舒适。',
        },
      ],
      blanks: {
        b1: { id: 'b1', kind: 'given', answer: '快' },
        b2: { id: 'b2', kind: 'choose', answer: '新', bank: 'w1' },
      },
      banks: [{ id: 'w1', items: ['快', '免费Wi-Fi', '充电口', '新'], allowReuse: false }],
      // Kept verbatim from the printed key so the validator can prove agreement.
      answerKeyRaw: '② 新; ③ 免费Wi-Fi; ④ 充电口。',
    },
  ],
};
```

### Banks

Banks are an **array** keyed by `id`, not a map. An option may carry a label the
blank does not record — B ➊ prints each letter with a description, and the answer is
the letter alone:

```ts
banks: [
  {
    id: 'w1',
    items: ['a', 'b', 'c', 'd', 'e', 'f'],
    optionLabels: { a: '高速动车组列车', b: '动车组列车', c: '直达特快列车' },
    allowReuse: false,
  },
],
```

**Where a pool is printed is a property of the exercise, not of the bank.** A bank a passage names
is printed **at the end of that passage** (`PassageStimulus.banks`), which is what A ➍ does: each
of its five summaries carries its own three-word pool, so the words sit under the blanks they fill
instead of in one list at the foot of the task. The words are read where they are used, and a
summary's pool is small enough to take in at a glance. A bank printed inline is not printed again
below the task — the same pool twice on one page reads as two different pools.

A bank **no** passage names is task-level, and a task-level bank drawn on by `choose` blanks is
**not printed at all** — it is offered in the dialog at the blank instead (`Bank.choicesInDialog`,
described above under this section's dialog-bank rules). The shipped book has no foot-of-task pool
left; the only pools it prints are A ➍'s inline ones.

A **picture set** follows the same placement rule: a set a blank answers from is offered at the
blank and not printed, and a set no blank answers from (E ➊/➋'s vocabulary) prints as a reference
grid — see [Picture choices](#picture-choices).

This is **placement only**: a blank still names its own bank (`BlankSpec.bank`), which is what
grading, the answer-key check and the pick behaviour read.

**A pool is picked or typed, and the blank decides which.** Derived by `bankIsPicked`, not
declared:

| Drawn on by | The pool is | Rendered |
|---|---|---|
| a `choose` blank | the answer mechanism — the letter or word *is* the answer | buttons that fill the selected blank |
| only `type` blanks | a reference list — the student writes the answer | plain options, not controls |

A ➍ is the second kind: the student types the words into the blanks, so a row of buttons
would invite picking, which is not the exercise — and a control wrapped around a word takes
that word's tap away from the dictionary, because a token's tap stops at the token. The words
are tokenized in both shapes; the pool is L2 the student may not know.

**A ➍'s summaries print no question numerals either.** The workbook numbers each summary's
blanks ①–④, but the answer key is addressed by `keyLabel` (`2.1`, `3.1`, …) *because* those
numerals restart in every item, so the numeral told the student nothing about which answer was
expected — and the blank itself already shows where the answer goes. They are dropped from the
text; the blanks are untouched.

`allowReuse` is a property of the pool, so it is set per pool and only where the key reuses a
word **within one pool** — 随处 twice in A ➍ (1), 摇 twice in (4). A word printed in two
summaries' pools (趟, in (2) and (4)) is the reason those pools are per summary at all: one
shared pool would have had to list it once and reuse it across items.

**A row's emoji is decoration and stays out of the cell's text.** B ➊ marks each train with the
emoji for the kind of train its letter stands for (高 🚄, 动/城 🚅, 直 🚈, 特/快 🚃), which is the
correspondence the instructions point at. It is `TableRow.icon`, rendered beside the cell, not
prefixed into it: a cell is L2 vocabulary where every token is a word the student can look up, and
an emoji inside that stream becomes a token of its own — the lemmatizer returns it with an empty
lemma list and its own glyph as the pronunciation, so it draws no reading, but tapping it opens
the dictionary on 🚄. Keeping it out also keeps the tokenizer from ever seeing it.

**A bank printed at the foot of a task is offered in the dialog at the blank.** The pool sat
below the task, so a student who did not scroll to it never learned there were choices — and in
B ➏, whose article runs a screen and a half, the statements were nowhere near the blanks they
fill. Every task-level bank a `choose` blank draws on therefore sets `Bank.choicesInDialog`
(B ➊, B ➋, B ➏, C ➍, D ➊, D ➋; B ➌'s seat classes were the first case). The pool is **not
rendered at all**, and tapping the blank opens the options. A bank a passage prints under itself
— A ➍'s five summary pools, whose blanks are `type` and whose words sit beside the blanks — is
already where it is needed and stays printed; the flag is for the foot-of-task pool only. A tile
reads as a picture set's does: the item in bold (无座) beside its label (（站着）) over its
photograph, because a bank's item *is* the answer, unlike a picture set's letter.

**A word option is one bordered tile, and the word inside it is tokenized.** B ➋'s bank has no
label and no picture: the item *is* the word, so there is nothing for a separate letter chip to
say. The chip used to be the pick button, which drew a second border around the option and left
the word itself un-tokenized — its tap picked instead of opening the dictionary. The tile is the
control now, the word is tokenized inside it, and a token's tap still stops at the token, so a
look-up never answers the question. A bank item that *does* carry a separate label (B ➊'s
`a–f` with their descriptions, B ➌'s `无座（站着）`) prints the letter as a bold marker in the
same line, not as a bordered chip.

The dialog's rules are the picture choices' rules, with these additions:

- **A single answer needs no button** — the tap commits it and closes the dialog, as it does for a
  picture set.
- **An answer that is a set takes several picks and a Confirm button.** Each tap writes its pick,
  the dialog stays open so more can be added, and Confirm closes it: for *K1275的哪两种座位可以
  睡觉？* two picks are the answer, and without a confirm there is no way to say "done". The
  button is rendered only for a `multiple` blank, so the other tasks keep their one-tap flow.
- **Blanks drawing on a dialog bank are `choose` blanks** — the validator says so, because a typed
  blank has nowhere to put a pick. A `given` blank is not picked, but it still names the bank its
  worked answer came from (B ➊'s ① a, B ➋'s ① 快, B ➌'s ① 二等座、无座, D ➋'s ① 1 / ［A］), which
  makes its chip a button: the tap opens the choices **read-only** — every tile inert (a word
  option is `aria-disabled` rather than `disabled`, so its own word stays lookable), the
  title naming the given answer — so the student can see what it was chosen from without being
  offered a change.
- **A spent option is dimmed.** With the pool gone the dialog inherits its `allowReuse` job:
  B ➏ asks for six statements out of seven, and an option another blank has taken is dimmed (and
  struck through on web) but stays tappable — a student may be moving an answer from one blank to
  another. **A `given` answer counts as spent** and shows eliminated everywhere in that bank,
  including in its own read-only dialog: it is already placed, so it cannot answer another blank.
- **An empty blank whose choices are in a dialog carries a caret (▾) at its right edge.** The pool
  was the only thing advertising the options, so the blank has to; right-aligned, it reads as an
  affordance at the end of the line rather than as part of the blank's content, and centred it sat
  dead in the middle of an empty underline. The caret disappears once the blank holds an answer,
  whose text is the affordance; a pool-backed blank (none ship) keeps no caret.
- **Choices in a row share one height.** The options are a grid (a wrapped row on mobile), and a
  tile fills its cell (`h-full`) with the writing at the top and the statement at the bottom, so a
  two-line statement beside one-line ones does not leave the short tiles visibly smaller.

**A table heading is content, and tokenized.** B ➌'s headings are the seat classes the questions
ask about (无座, 二等座, 商务座) and B ➊'s first column names the train, so a heading renders
through the same path as a cell: readable, tappable into the dictionary. A heading the student
cannot look up is a word they have to guess at from the table.

**A column may carry a picture above its name** (`DataTableStimulus.columnImages`, one entry per
column, `''` where a column has none). That is how the workbook prints B ➌'s seat photographs: a
photograph per class with the class captioned under it, and the price rows below. The pictures are
plain images — the table is a reference, and the dialog at the blank is where a class is chosen —
and they are positional, so the validator rejects a count that does not match the columns.

**Tapping a blank always selects it.** It never clears and never deselects — for a bank blank
that is the whole gesture, and a filled one is re-answered by picking another option rather than
by emptying it first. Both of the old behaviours were silent failures in practice: a tap that
cleared an answer threw away work the student had done, and a tap that toggled the selection off
disarmed the blank, so the *next* option tap went nowhere with nothing on screen to say why.
Re-tapping the same blank is therefore a no-op. Clearing happens at the blank itself: tapping
the chosen option in its dialog takes it back, and a typed answer is cleared by deleting its text.

**Filling a blank does not move the selection.** It used to advance to the next empty blank,
which answered a printed run of blanks with one tap each — but it also decided where the student
was working: an option tapped to *correct* an earlier answer carried them away from the blank
they were on, and left it as it was. The student picks the blank and stays on it.

**An empty bank blank is empty.** Its own bottom border is the line to write on, so the
placeholder underscore that used to sit inside it drew a second line just above the first — two
underlines in one blank. (A blank inside running text is the exception: on mobile there is no
interactive control there, so `InlineBlankText` still prints `＿` as the visible marker of a blank
the student cannot tap.)

**A used option is struck out, and `allowReuse` does not suppress it.** The strike means *you
have placed this word*, which is what a student working down a summary needs to see — and it
has to survive reuse, since (4) uses 摇 twice and its pool holds three words. `allowReuse`
describes the *key* (may this word answer twice?); it never meant the word had not been used. A
struck option is still tappable and still selectable. In the dialog the same rule holds for a `choose` blank, expressed as a dim and
strikethrough on the tile (`PictureOptionTile`'s `used`); a `given` answer is the one difference —
the pool leaves it unstruck, while the dialog eliminates it (see the dialog-bank rules above).

**`given` blanks do not count as used.** Their answers are pre-filled in the store, so counting
them would strike out A ➍ (1)'s whole pool — the printed worked example — before the student
had done anything. "Used" is what the student has put somewhere.

**An option's content is bottom-aligned within its chip.** A ruby reading enlarges the line box
and pushes the base glyph down, so without it a pool whose readings arrive at different times
shows characters at different heights — measured at 7px in A ➍, where a reading-less 快 sat
above 趟 and 摇. Pinning the content to the chip's inner bottom puts the shared baseline at a
fixed offset and lets the reading grow upward; because the row stretches every chip to its
tallest, each one also reserves the reading space for the others.

### Order by dragging

D ➋'s workbook page is a table: the first column is a blank for the position (1–5), the third a
blank for the row's description. The position is not really a number the student wants to type —
it is the order itself, and choosing "4" from a dropdown asks them to translate an ordering into
digits. The stimulus renders the rows as a **drag list** instead: no table, no header, a grip at
the start of each row, the topic, and the description picker at the end.

- **The position is still a stored blank.** A drop writes each row's 1-based index into its
  position blank (`choose`, answer = the position the recording gives it), so grading, the answer
  key, regrading and progress are untouched. The order blanks are never rendered as widgets.
- **The list starts as the workbook's arrangement, and that arrangement is recorded.** On a fresh
  task the component writes the authored positions, so checking without dragging grades the
  list the student can see rather than empty blanks. An existing set of positions wins (a reload
  restores the student's order); `orderFromPositions` falls back to the authored order whenever
  the stored positions are not a unique 1..n.
- **A locked row is a worked example.** D ➋ prints ① 路线 = 1, so that row is pinned, has an
  inert grip, and its blank is `given`: the validator rejects a locked row that is not given or
  whose answer is not its slot, and rejects a draggable row that is not `choose` (the drag writes
  its blank). It also requires the positions to be exactly 1..n and every row's blank and
  description blank to exist.
- **The drag is the handle, but the whole row moves.** The grip is the only draggable element
  (so the description picker still clicks), and the web drag image is the row itself
  (`dataTransfer.setDragImage`), not the grip. While dragging, hovering another row previews the
  landing slot live — the other rows move out of the way — and the dragged row is drawn as a
  **dashed, dimmed drop zone** at the slot it would land in. Positions are written only on drop;
  a cancelled drag restores the stored order. Keyboard: ArrowUp/ArrowDown on a focused grip.
  Mobile follows the finger with a `PanResponder` on the grip, translating the row by the travel
  left after the slot change, with the same dashed drop zone and live preview, plus
  `accessibilityActions` increment/decrement. Rows are reordered by `moveRow`, which keeps locked
  rows in their own slots.
- **After checking, each row is green or red by whether it sits in the right slot** — the position
  blank's own result, with the locked row always correct. The description picker keeps its own
  verdict (it is a normal blank), so a row can be correctly ordered and still have a wrong
  description; the two are shown separately.

### Audio

A recording can be declared at three levels, depending on what it belongs to. All three
render through the same control, so a task that needs audio in one place and not another
pays nothing for the others.

| Level | Declared as | Rendered |
|---|---|---|
| **Per task** | `task.audio[]` | the task's audio row, above the stimulus |
| **Per item** | `audio` on the item | with that item, wherever it appears |
| **Ad-hoc** | an `audio` stimulus in `body` | wherever it is placed in the reading order |

`task.audio[]` is sugar for an `audio` block placed first: one rendering path, two ways
to declare it. The field exists so the common case — a listening task whose recordings
are a numbered set — always appears in the same position without each author placing it.

**Only one track plays at a time.** Letting a student start item 4 while item 2 is still
playing produces answers to the wrong question, so playback is owned by one provider per
task and shared by every control on the page.

**A transport belongs to the recordings its own row offers.** One provider means the active
key, position and duration are task-wide, so each player scopes them to its own track keys:
the progress bar, elapsed time, seek and replay respond only while *its* recording is the one
playing. Without that scope A ➍ — five passages, five players — moved all five bars to the
same position and armed all five replays the moment one was started, which misreports the
other four and offers a control that would seek someone else's recording. A row that is not
playing keeps an empty, disabled bar so the layout does not jump when one starts.

**The provider resolves every level, not just `task.audio[]`.** Because a recording can be
declared anywhere, "the audio of this task" is the union of all four levels, and the
provider is given the task rather than a list so a control cannot offer it a key it has no
URL for. Both clients derive that set from `audioTracksIn(task)` in `packages/textbooks`,
which is also what `assetKeysIn` walks — one definition of where a recording can live, so
the validator and the players cannot disagree about which ones exist. A ➋ is the case
that matters: it is typed `listening`, has **no** `task.audio[]` at all, and all seven of
its recordings hang off its blanks.

**Never autoplays.** A browser blocks it anyway, and a task that starts speaking the
moment it opens is hostile in a classroom.

#### Per item

| Item | Field | Example |
|---|---|---|
| A numbered slot, or a dictation item | `BlankSpec.audio` | A ➋, C ➊/➋, E ➊/➋ |
| A table row | `TableRow.audio` | A ➌ |
| A passage or dialogue block | `PassageStimulus.audio` / `DialogueStimulus.audio` | D ➊, A ➍ |
| A map pin | `ImageMapPin.audio` | not used — A ➊ is task-level |

`audio` is an array everywhere, so an item may carry more than one recording.

D ➊ is the case that shows why a block is an item: six paragraphs, six recordings, nine
blanks, unevenly distributed (one, one, one, three, two, one). Each paragraph is its own
`passage` block carrying its own recording, so no paragraph structure is needed inside a
passage and no recording has to reference a blank:

```ts
body: [
  {
    kind: 'passage',
    audio: [{ key: 'tblt-hsk4/u06/六D ➊ 1.mp3' }],
    text: '现在好多地方的公共交通都需要先办卡，然后给里面（{{b1}}）。但是充得太多，钱剩下来了也挺浪费。',
  },
  {
    kind: 'passage',
    audio: [{ key: 'tblt-hsk4/u06/六D ➊ 4.mp3' }],
    text: '我去过一次东京。那儿的地铁和电车，哎呀，太（{{b4}}）了！完全不明白，一不小心就坐错。不过，日本的列车确实很（{{b5}}），而且不需要（{{b6}}），可以直接上车。',
  },
  // … four more
]
```

A table row is an item in the same sense, so A ➌ puts the speaker's recording on their
row. `rows` is therefore `TableRow[]`, not `string[][]`:

```ts
rows: [
  { cells: ['李婷婷', '{{b1}}', '{{b2}}'], audio: [{ key: 'tblt-hsk4/u06/六A ➌（1）卢沟桥.mp3' }] },
  { cells: ['金敏俊', '{{b3}}', '{{b4}}'], audio: [{ key: 'tblt-hsk4/u06/六A ➌（2）日本.mp3' }] },
]
```

#### Per task

A run of recordings for the task as a whole. A ➊ has nine, one per city, played from the
row while the student works on the map — nine controls on the pins would crowd a map that
already carries ten blanks, and the recordings name their city aloud, so a button needs no
label to be unambiguous:

```ts
audio: [
  { key: 'tblt-hsk4/u06/六A ➊ 上海.mp3', label: '上海' },
  { key: 'tblt-hsk4/u06/六A ➊ 北京.mp3', label: '北京' },
  // … seven more
],
```

It is also the level for a single recording that covers a whole task: C ➍ replays C ➌'s
audio, and B ➎ has one recording of its article read aloud.

#### Ad-hoc

For audio that belongs to neither the task nor an item, declare an `audio` block where it
should appear:

```ts
{ kind: 'audio', label: '听录音，回答问题。', tracks: [{ key: 'tblt-hsk4/u06/…mp3' }] }
```

`label` is optional and renders as a heading above the controls — useful when a recording
covers a long text and needs naming.

#### A full bar stays in view

A **full** bar — `AudioPlayer`, as opposed to the per-item pill — is **sticky** below the
app header. B ➎'s article runs past a screen and a half, and without it pausing means
scrolling back to the top of the article and losing the place. The offset clears the header
(`h-14`, itself sticky at 0), and the bar stays on an opaque `bg-card` so the passage cannot
show through it.

Each bar pins **within its own block**, so A ➍'s five summary players cannot pile up on one
another — a block's bar is pushed out as that block leaves. On mobile the pin is
`stickyHeaderIndices` on the task's scroll view, which reaches direct children only: the
task's own row is pinned, while a bar nested in a passage block (A ➍, D ➊) stays with its
item, because hoisting it would detach the transport from the recording it plays.

#### `AudioTrack`

```ts
interface AudioTrack {
  key: string;      // asset key
  label?: string;   // authoring metadata; also the control's accessible name
}
```

**`label` is never displayed as button text.** It identifies a track in the content file
and becomes the accessible name; the audio row shows `① ② ③` from each track's position
(`indexToCircled(index + 1)`) and an item's control is an icon. This is deliberate: in the
dictation tasks the label *is* the answer (`转机`, `门票`, `选择`), so displaying it would
give the exercise away.

### Transcript

Every audio control is a **segmented pill**: play/pause on the left, and — when the
recording has one — a transcript segment on the right that opens what it says, as
speaker-labelled lines of tokenized L2 text, with an L1 translation under each line when
the per-L2 `display.translation` setting is on. It is the workbook's own Audio Transcript
booklet, made reachable from the recording it belongs to instead of from a separate page.

**One recording, one control, and the same one everywhere.** Play and transcript are two
segments of one pill rather than two controls standing side by side: they act on the same
recording, and in a numbered row (A ➋ prints `① [▶|▤] [ A ]`, with the numeral first so it
reads question → how to hear it → answer) loose icons crowd the blanks they sit between.

The **task's own audio row reads the same way** — `① [▶|▤] ② [▶|▤]` — with the number
printed *outside* the pill rather than inside the play segment. A ➊'s nine recordings are
nine questions, so the number is what the student matches to the one they are answering;
but a circled numeral does not read as "play", and a row whose number *was* the button
taught a different control from the one the numbered items use. The numeral is decoration
in both places — the pill's accessible name carries the track.

```ts
interface TranscriptLine {
  speaker?: string;   // 男 / 女, a name, or the setting (车站广播, 车内广播, 扶梯安全提示)
  text: string;       // what is said — plain L2, no blanks
}

interface AudioTrack {
  key: string;
  label?: string;
  transcript?: TranscriptLine[];
}
```

Line-shaped rather than one string, because that is how the booklet is laid out and how a
conversation reads: who is speaking is often the point (A ➋ turns on 车站广播 vs 车内广播
vs 地铁广播) and `DialoguePassage`'s speaker-when-it-changes rule applies unchanged. A line
with no `speaker` is a paragraph of continuous speech — an article read aloud, a monologue.

**Attached to the recording, not to the task.** Five tasks replay someone else's file —
A ➍ replays A ➌'s five recordings, D ➌ replays D ➋'s, D ➍ plays the talk's second recording
(六D ➍-v2, the one D ➎ also uses), B ➏ replays B ➎'s, C ➍ replays
C ➌'s — so `transcriptsIn(book)` indexes transcripts by asset key across the whole book:
declared once where the recording is first used, found by key from every control that
plays it. Per-task declarations would repeat the same text verbatim up to five times and
drift the moment one copy was edited, so a recording carrying two different transcripts is
a **validator error** rather than a silent winner.

**It carries no blanks.** A transcript is read-only text — what was said, with no holes in
it — so the validator rejects a `{{bN}}` marker in one. Where a task's own text *is* the
transcript (C ➍, D ➌), the recording's transcript is that text with the exercise's words
filled back in from their bank.

**Where a transcript is available, and where it is not.** The booklet covers lessons A and
C only, so the rest are derived from text the lesson JSONs already carry — the article of
B ➎/➏, ➍'s shadowing text for D ➋, D ➊'s six paragraphs, E ➌'s model post — with the cloze
blanks filled in. 六D ➍-v2.mp3 is a second recording of ➋'s talk and carries the same
transcript. Both D ➍ (its first use, where the transcript is declared) and D ➎ play it, and the
dialog resolves the text by recording key, so the four paragraphs are authored once.

One case deliberately has none, and the button is **absent** rather than disabled:

- **E ➊/➋ dictation.** The recording says the sentence the student is asked to write, so a
  transcript there is the answer key with a play button; the booklet has no entry for them
  either. **The absence is not a dead end:** once the task has been checked, each *wrong* item
  prints the sentence it was meant to be (`review.spell_correct_answer`), which is the same
  treatment a typed blank gets — so the student can compare what they heard and wrote without the
  answer being on offer before the attempt (2026-11-29).

**Always available, not gated on checking.** A student who did not catch a word can check
what was said, which is what the printed booklet is for. It is the student's choice to
look — and for a cloze task (A ➍, C ➍, D ➌, B ➏) the transcript does contain the words
being asked for, as any transcript would.

**One dialog per task**, opened by whichever control carries the recording, as with the
picture choices: A ➊ alone has nine recordings, and nine dialogs is nine focus traps
waiting to be open at once. The dialog's title is the feature's name and never the track's
`label` — in A ➊ that label is the city the recording names, which is exactly what the
student has to work out.

**Translation is generated, not authored.** There is no `transcriptL1` in the content
model, for the same reason there is no `instructionsL1`: it would have to be re-authored
for every locale and would drift from the L2 text. All of a transcript's lines go in **one**
`/translate_array` request when the dialog opens, cached per (l1, l2, text), so a second
open is instant; a line the backend echoes back is rendered untranslated rather than twice.

### Blank variants worth showing

A typed blank with a length hint and accepted alternates. `expectedLength` is set
**only** where the workbook prints one box per character (dictation, E ➊/➋);
elsewhere it defaults to `answer.length` (see Schema rules #4).

**That length is where the blank starts, not where it ends.** A `type` blank grows with what
has been typed, because a wrong answer is usually *longer* than the right one — A ➍'s blanks
are two or three characters — and a fixed width clipped it mid-word, so the student could not
read back what they had written. It never shrinks below the printed width, or the sentence
would reflow as they typed. (Dictation is unaffected: its boxes are fixed by definition.)

**Every blank is tappable over the same area, empty or not.** The cell blank a map pin, a numbered
row or a table cell prints is `h-6 min-w-9`; a bank blank is `min-h-6 min-w-[3em]`. The height was
missing at first, and an empty `inline-flex` box has no content height — so until it was answered,
the target was the 2px underline itself, measured at **48×2** in B ➌. A blank the student cannot
hit is a question they cannot answer, and it looked like nothing on the page.

**Sized in ems, not `ch`.** `1ch` is the advance width of the font's `0` — about **half an em**
— while a CJK glyph is a **full em**, so a blank printed for 一般 was given `3ch ≈ 1.5em` and
the input's own overflow cut the second character in half. `glyphEms` (`packages/utils`) is the
one measurement, shared by both clients: one em per full-width glyph (Han, kana, Hangul,
fullwidth forms), half an em for everything else, always an over-estimate rather than a
measurement, because a field that is slightly wide is harmless and one that is slightly narrow
hides text. Web expresses the result in `em` + padding; mobile in px at the field's own type
scale, since React Native takes numbers.

```ts
b2: { id: 'b2', kind: 'type', answer: '商务座', accept: ['商务座'], expectedLength: 3 },
```

Options that come from a `pictureSet` rather than a bank, and the answer-key item
the blank is checked against — needed because one key item can cover several
blanks, as in A ➌:

```ts
b3: { id: 'b3', kind: 'choose', answer: 'C', optionSet: 'sights', keyIndex: 3, keyLabel: '③' },
```

### A mock-app task

The app is referenced by id and the task declares no blank answers — the app owns
its goals, and each goal links to the `goal` blank it answers:

```ts
{
  id: 'tblt-hsk4.u06.B.t4',
  number: '➍',
  type: 'reading',
  sourcePage: 9,
  instructions: '这个周末，你想从北京坐高铁去杭州玩。参照下面"铁路12306"APP 的截图，回答问题。',
  body: [
    {
      kind: 'mockApp',
      app: 'railway-12306',                           // → /mock-apps/railway-12306/index.html
      fallbackImage: 'tblt-hsk4/u06/b4-fallback.jpg', // workbook screenshot, if the frame fails
      goals: [/* … */],
    },
  ],
  // no `data:` — the app is self-contained; the host grades from the goal answers
}
```

### Asset keys

Content stores **relative keys**, never URLs: `<book>/<unit>/<file>`. Audio keeps
the workbook's own filename (`tblt-hsk4/u06/六A ➊ 上海.mp3`) so publishing is an
upload with **no rename step**; images are `<lesson><task>-<letter>.<ext>`
(`tblt-hsk4/u06/a2-c.jpg`). See [Assets](#assets).

An image that has to be re-exported takes a **new key** (`…-b-v2.jpg`) rather than
overwriting the old one: the host serves media with a 30-day `max-age`, so replacing the
bytes under the same URL leaves every client that already loaded it on the old picture
until its cache expires. B ➎'s B illustration and C ➋'s four pictures carry a `-v2` for
that reason — their first uploads were cropped, and a re-export under the old key would have
stayed invisible to every client that had already loaded the crop.

### Schema rules

1. **Every *scored* blank has a resolution.** Either a non-empty `answer`, or `kind: given`. `free` blanks are the documented exception — recorded and never scored, so an empty `answer` is correct for them — and `given` blanks are excluded from scoring too. `goal` blanks are answered inside a mock app: they carry an answer for the host to grade, and the validator additionally requires each to be linked from a mock-app goal.
2. **`given` blanks are real.** The answer key deliberately omits blanks the workbook pre-fills (e.g. B ➊ prints `① a` and `② b` with no key entry). Modelled as `given` so the UI pre-fills them and the key parser does not report them missing.
3. **`allowReuse` is per bank and defaults to `false`.** It is a task-level fact, not a global rule. When false, the options already used elsewhere in the task are struck out in a pool and dimmed in the dialog, so a student can see what is left; when true, an option may be picked any number of times. Every bank in the pilot unit sets it to `false`, and B ➊ is the case that shows why the flag has to exist at all: its six options map to six distinct answers (`③ f; ④ c; ⑤ e; ⑥ d`, with ① and ② pre-filled as `given`), so a bank *could* legitimately need reuse in another task and the behaviour must not be hard-coded.
4. **`expectedLength` defaults to `answer.length`**, and is set explicitly only for the dictation tasks (E ➊ / ➋), where the workbook prints one box per expected character.
   Circled numerals (①②③) are **question indices** — the numbering the answer key uses, so a student can find the corresponding answer — and carry no length information. Blank ids mirror them (`b1` ↔ ①) because they share that indexing role.
5. **`accept[]`** lists additional correct surface forms (see Grading).
6. **`sourcePage`** is mandatory where the task was transcribed from the workbook, so a reviewer can audit any task against the print original.
7. **A `mockApp` stimulus carries no `data:` and no blank answers of its own.** Its dataset, goals and expected answers live inside the app's HTML (see [The Mock App Stimulus](#the-mock-app-stimulus)). The app derives its expected answers from its own dataset with the same predicates its goals use, and `mock-app-files.test.ts` compares them against the content's answer key — the frame cannot execute the app's JS, but a test can.

### Content version and compatibility

Each book carries one `contentVersion` (`BookMeta`, declared in
`packages/textbooks/src/content/tblt-hsk4/book.ts`), stamped onto every saved response and
attempt. Readers discard state whose version is **incompatible**, because a re-authored task can
leave an answer pointing at a blank that now means something else (ADR-0044). The gate is
book-wide, so the number is the most dangerous field in the content model: changing it wrongly
takes work away from students, for the whole unit at once.

| You changed | Bump `contentVersion`? | Add a compatibility group? |
|---|---|---|
| Added a task, a lesson or a unit | **No** — nothing a student answered moved | — |
| New media, wording, translation, instructions | **No** | — |
| A blank's `id`, `kind` or `answer` | **Yes** — it is how the **server copy** stops adopting rows for the changed blank | **No** |
| Bumped by mistake (users already saved under it) | Keep the number | **Yes**, the old and new versions together |

**A bump no longer discards the device copy.** Every save stamps each blank's **signature**
(its `kind`, `multiple` flag and `answer`) and a digest of those signatures
(`content-signature.ts`). State that describes itself is filtered **per blank**: a
changed question loses its answer and the task's verdict, unchanged answers survive whatever the
book version says. The version stays load-bearing for two narrower things:

- **Pre-signature state** — written before this mechanism existed — has no per-blank evidence, so
  the version gate is its only test (compatible versions load, others are discarded). Reading such
  state with the book at hand rewrites it stamped and filtered, so it becomes self-describing
  without an edit.
- **`accept[]` is deliberately not in the signature.** Both apps rewrite it for zh at load time
  (`expandAcceptedVariants` adds the traditional form) while the TOC's digest is computed on the
  server from the authored task, so including it made the two disagree for every Chinese task —
  and every saved attempt was reported as "content changed" and dropped (2026-11-29). It also only
  ever *widens* what counts as correct.
- **Server rows** name a blank but carry no signature, so they are still gated by version
  compatibility — a structural bump means a *second device* does not adopt the old rows for a
  changed task. The device copy is authoritative and re-syncs its surviving answers.
- **The TOC does not need the version to be truthful.** `TocTree` ships each task's
  `contentDigest` instead of its answers, and `statesForProgress` drops an attempt whose digest no
  longer matches — so a changed task loses its tick even if nobody remembered to bump.

- **A version that only added tasks keeps every existing task's blanks identical, so its state is
  still valid.** `COMPATIBLE_CONTENT_VERSIONS` (`content-version.ts`) lists such versions as a
  group and `isCompatibleContentVersion` is what every reader uses instead of `===` for the paths
  that cannot compare signatures — legacy state and the `/tasks/state` row filter
  ([ADR-0057](../adr/0057-content-version-gate-compatibility.md)).
- **Never revert a version to undo a bump.** The state saved under the newer number would be
  discarded — a second wipe in place of the first. Declaring the pair compatible is the repair.
- **A discard is logged**: the task, the version it was saved under and the book's version. It
  used to be silent, which is why a whole unit could disappear without a trace.
- **`content-version.test.ts` pins the book's version.** Changing it without recording the
  decision fails the suite, with a message naming the three cases above.
- **Recovery, if it happens anyway:** the `/tasks/state` rows are only *filtered* on read, never
  deleted, so a signed-in student's answers come back as soon as the versions are compatible; a
  signed-out student's device copy is intact for any task they did not edit in the bad window.
  The full procedure is ADR-0057 § *If it happens again*.
- The version and the compatibility groups are **authoring history, not configuration**: the
  groups record which past versions were interchangeable and why, and a structural bump must
  never be added to an existing group.

### Instructions

Task instructions are **L2 text, rendered as tokenized text** — not plain strings.
This is deliberate: instructions are the first thing a student reads, so they must
carry ruby and must be tappable for a definition like any other L2 text.

```ts
instructions: '看看上面的信息，然后用给出的选项在（　）中填入合适的词。',
```

The L1 rendering under them is **machine-translated on the spot**, not authored.

- There is deliberately **no `instructionsL1` field**. Authoring it would mean 17
  extra strings per task for a line the student reads once, and the translation
  would drift the moment the L2 instruction is edited.
- `translateTexts` in `@langplayer/utils` calls the existing `/translate_array`
  endpoint (the same one the readers use), caches per language pair in memory, and
  returns `null` on any failure rather than throwing. The L2 instructions are
  always shown and are the exercise; the translation is support beneath them, so a
  missing translation degrades to showing the L2 line alone.
- An echo of the source is treated as "could not translate" and hidden — showing
  the L2 line twice is worse than showing it once.
- It is gated by the per-L2 `display.translation` setting
  (`packages/shared/src/types.ts:1010`), not a textbook-specific toggle.
- Instructions live in the task, above the stimulus, in `TaskShell` — so every
  task type gets the same treatment.

## Inline Blanks Inside Tokenized Text

This is the core technical decision of the feature.

`TokenizedText` (`apps/web/src/components/tokenized-text.tsx`, `apps/mobile/components/TokenizedText.tsx`) has **no custom token-render prop**. Reading a file confirms there is no `renderToken`, `renderWord`, or children-override. There are exactly **two seams** that place arbitrary content *between* tokens:

1. **Note badges** (ADR-0041) — `extractNoteMarkers` strips `[n]` markers from the text *before* tokenization, then `renderItems` (`tokenized-text.tsx:548–569`) re-interleaves `{kind: 'note'}` items at the recorded character offsets.
2. **Inline images** — a `FormatRange` of `type: 'image'` replaces its alt-text tokens in the flow (`:1099–1112`).

### Decision

Extract both marker kinds in a **single pass** (`extractInlineMarkers`) and
render blanks through the same `renderItems` interleave as note badges.

> **As built.** The original plan here was to extend the `FormatRange` union with
> a `blank` type mirroring the inline-`image` mechanism. Implementation showed
> that is the wrong seam: `FormatRange` exists for *styling ranges computed by
> the markdown parser*, whereas `{{bN}}` is an inline marker whose position is
> only known by scanning the text. The notes mechanism (strip markers, record
> offsets, interleave) is the right shape and is what shipped.
>
> The one-pass detail matters: `extractNoteMarkers` and `extractBlankMarkers`
> each compute offsets in their own cleaned text, so running them in sequence
> leaves the first one's offsets stale as soon as a marker of the other kind
> precedes it. `extractInlineMarkers` scans once and records each offset against
> the output being built, so both sets are valid in the same final string.

- Marker syntax `{{bN}}` is stripped from the text before tokenization, exactly as `[n]` is today. The lemmatizer only ever sees clean text.
- Extraction is opt-in per kind: notes via the `notes` prop, blanks via a task context. Outside a textbook task, `TokenizedText` behaves exactly as before.
- The blank renders as a **sibling of** `TokenSpan`, never inside it. Adjacent tokens therefore remain dictionary-clickable — a student stuck on a blank can tap 舒适 for its definition without losing their answers.
- A char-offset reconstruction guard already exists: format mapping bails out (`return null`) when `Σ token.text.length !== text.length`, so formatting can never corrupt token alignment. The blank mechanism respects the same invariant.
- On mobile the native single-attributed-string paragraph path cannot host an interactive inline widget, so a passage containing blanks is forced onto the JS flex path — the same fallback note badges already trigger — and the plain `inline` path renders blanks read-only.

### Why not a wrapper component that splits the text

Splitting a passage into a `TokenizedText` per segment between blanks would:
- re-trigger lemmatization per fragment (each fragment is a distinct cache key `${l2Code}:${text}`);
- break sentence-level context for saved-word attribution and dictionary lookup, since each segment loses the surrounding sentence;
- defeat the mobile memoisation described below.

The offset-interleave keeps one tokenization call per passage and one continuous text for context.

## The Mobile Re-render Boundary (critical constraint)

`apps/mobile/components/TokenizedText.tsx` exports `memo(TokenizedTextImpl, tokenizedTextPropsEqual)`. The comparator (`:2022–2059`) is a **hand-written allow-list of ~30 props**. The documented reason (`:2014–2018`) is that re-rendering a block's full token tree — thousands of NativeWind Views — blocked the JS thread for **up to ~47 seconds**; `tokenized-text-spans.tsx` records 4.6s for a single ~300-token block.

Two consequences are mandatory for this feature:

1. **Blank state must not be a prop on `TokenizedText`.** If each keystroke changed a prop, the comparator would either re-render the whole token tree (unusable) or, if the prop were omitted from the comparator, silently render stale values — a student would type and see nothing, with no error.
2. **`renderItems` carries only a stable `blankId`.** The token tree is a pure function of the task schema, which never changes during an attempt. Each blank component subscribes to its own slice of a per-task store (`useSyncExternalStore` on web, equivalent on mobile) and re-renders alone.

**As built:** no new prop was added, so `tokenizedTextPropsEqual` was not touched. The task is read through a context whose value is created once per task, which is safe precisely because it never changes identity during an attempt — a context read bypasses the comparator, so an unstable value would re-render every token tree on every keystroke.

Any future prop added to `TokenizedText` for this feature **must** be added to `tokenizedTextPropsEqual`, and compared by stable reference only.

## Tokenization: Runtime, Per Surface

Both apps obtain tokens from Flask — `POST /lemmatize-normalized` (`zerotohero-python-server/routes/text_routes.py:184`) and `POST /lemmatize-normalized/batch` (`:219`), the latter reached on web via `enqueueLemmatize` (`apps/web/src/lib/lemmatize-queue.ts:36`, batch size 12 / 60 ms flush, cache key `${l2Code}:${text}`).

**Nothing is tokenized at authoring time.** Content files store text only — no token blobs, no build step, and nothing to keep in sync when a passage is edited or re-transcribed.

**Each text surface tokenizes itself.** `TokenizedText` requests its text through the batched queue and renders when it arrives; `TaskShell` takes no part. The queue's shared cache and 60 ms flush coalesce a task's texts into one round-trip anyway, so a task does not make one request per surface — and no component has to know what its siblings render.

`TaskShell` deliberately does **not** own lemmatization. A parent authority would have to enumerate every text in a task — passages, dialogue lines, every table cell, note-card titles — so adding a widget that renders text would mean changing the shell. The `tokens` prop and `deferTokenization` remain available for a parent that genuinely needs to own it, which is how the paginated readers work: there the page's lines must resolve together, whereas a task's surfaces are independent.

While tokens load, a surface renders its plain-text fallback: the text, with any `{{bN}}` markers stripped, so a passage carrying blanks shows as running text and the blanks appear when the tokens land. That is accepted rather than hidden behind a skeleton — the window is one batch flush, the text is real L2 the student can start reading, and a skeleton would trade a brief reflow for a delay before anything is readable.

Consequences to accept:

- **Web needs the server in order to tokenize.** Web has no client-side tokenizer at all — no kuromoji/jieba/snowball dependency exists in `apps/web`. Mobile degrades better: it has a Chinese offline path (`zh: { needsDictSegmentation: true }`, `packages/shared/src/constants.ts:337`, implemented as jieba-compatible max-matching over the downloaded dictionary's headword set in `apps/mobile/lib/tokenizer.ts:265`).
- This costs little in practice, because a task already needs the network for its audio and images (ADR-0043). The textbook is **online-first by construction** — tokenization is not the only thing that would fail offline.
- A task's passage is short (a few sentences), so it resolves in a single batch flush rather than a per-line storm.

## Grading

The answer key is machine-structured and already states which blanks exist in which task (e.g. `B课 ➊: ③ f; ④ c; ⑤ e; ⑥ d.`). It is ingested into the `answer` field of each blank, and its omissions are how `given` blanks are detected.

Grading runs **locally when the student checks their answers** (no server round-trip required to show correctness).

Normalization rules:

1. Trim whitespace; strip surrounding punctuation and full-width/half-width variants.
2. Accept listed alternates in `accept[]`.
3. Accept traditional/simplified equivalence — a student typing 車 for 车 must be correct. Each app expands `accept[]` with its lazy-loaded OpenCC converter when a task's L2 is `zh` (`expandAcceptedVariants`), so the comparison stays a pure string check. The srs-test-mode helpers originally named here, `scriptVariants` / `bestScriptSimilarity`, do not handle Chinese at all — `scriptVariants` returns `[text]` unchanged for `zh` — which is why this expands the answer instead.
4. Choice blanks compare option identity, not free text.

Reusable pure-TS helpers (platform-agnostic, already shared by both apps):

| Need | Helper | Lives in |
|---|---|---|
| Score correct/total/time → rating band | `scoreTestResult` (`:108`) | `packages/utils/src/srs-test-mode.ts` |
| Traditional/simplified acceptance | `expandAcceptedVariants` — pure, takes a converter; both apps pass OpenCC's `toTraditional` | `packages/textbooks/src/grading.ts` |
| Cloze text derivation | `spellBlankText`, `spellSurfaceInContext` | `packages/utils/src/srs-test-mode.ts` |
| Boxed per-character entry for dictation | spell-mode box sizing driven by `expectedLength` | `packages/utils/src/srs-test-mode.ts` |

`expandAcceptedVariants` had to be written rather than reused: the srs-test-mode pair it
replaces does not handle Chinese (see normalization rule 3). It is called once per task,
in each app's task provider, before the response store is built.

`scoreTestResult` is reused for its scoring shape, not to connect textbook results to the review deck — **textbook performance does not feed SRS** (see Non-Goals).

## Authoring-Time Validation

`validateBook` (`packages/textbooks/src/schema.ts`) runs over every content file in
tests and CI. It is pure TS, so it can check the content model exhaustively but
cannot read the filesystem or execute an app's JS — which is the line the two lists
below fall either side of.

**Enforced today:**

- a scored blank with neither `answer` nor `kind: given` (`free` blanks are exempt — they are never scored);
- a `choose` blank referencing a `bank` or `optionSet` that does not exist;
- a bank option never referenced, or a `choose` answer absent from its bank;
- `expectedLength` inconsistent with `answer.length` where both are set;
- any asset reference — text, picture, map image, or a recording declared at **any** level (task, item, row, block, or an `audio` block) — with no corresponding entry in the manifest;
- a blank carrying `audio` that lives in a `passage` or `dialogue`, where the block owns the recording rather than the blank;
- each pick of a `multiple` blank being an option of its bank, with the key compared as a set so `硬卧和软卧` and `硬卧、软卧` agree;
- a task missing `sourcePage` (transcription provenance);
- a `{{bN}}` marker in text with no matching entry in `blanks`, or vice versa;
- a `mockApp` goal referencing a missing blank, a duplicate goal id, or a `goal` blank no goal links to;
- a `recall` pointing at a task the book does not have — a wrong id renders nothing at all, silently;
- an `orderList` whose positions are not exactly 1..n, whose locked row is not a `given` blank in its printed slot or whose draggable row is not `choose`, or whose row/description blank is missing;
- a `carried` blank that does not name its source, that names a task or blank the book does not have, that carries from its own task, or whose source is not a picture-set slot (including carrying another `carried`) — each leaves a permanently empty box;
- an `imageMap` pin outside 0–100 on either axis — the control would be clipped by the frame's `overflow-hidden` and the blank would silently stop being answerable.

**Enforced by `mock-app-files.test.ts`** — these need to read
`apps/web/public/mock-apps/`, which the pure validator cannot, so they live in a test
with filesystem access:

- a `mockApp` stimulus whose `app` id has no HTML file at `/mock-apps/<id>/index.html`;
- a `mockApp` app that does not declare the id the content references;
- a `mockApp` app missing the goals the content links to, or declaring goals no blank can grade (both directions, with a positive control on the parse);
- a `mockApp` app loading a runtime whose major version the frame cannot speak, or a third-party library that is not on the pinned allowlist;
- a `mockApp` app whose declared expected answers disagree with the task's answers — the app derives them from its own dataset with the same predicates its goals use, so an edit that changes an answer without the content following fails here. It found two real defects on its first run (see below).

## Assets

Binary media does **not** go in the repository. The pilot unit alone is ~31 MB once extracted (25 MB of audio, 6 MB of images); a book is ~6 units, and this platform expects many books and levels.

- Media is served from the existing PHP shared host behind a single **`ASSET_BASE_URL`** constant — see ADR-0043. No CDN or object-storage service exists in this project today, and none is being introduced here.
- Content files store **relative asset keys** (`tblt-hsk4/u06/a1-map-v3.png`), never absolute URLs, so the base can change without touching content.
- The **vision** path already exists for pages whose content is embedded in images: `POST /vision` (`zerotohero-python-server/routes/core.py:124–150`), with `IMAGE_OCR_PROMPT` in `packages/shared/src/markdown/vision.ts` and a working caller for PDF pages (`apps/web/src/lib/pdf-book.ts:143 pdfPageToMarkdown`). Extraction reuses this rather than building new tooling.

### Where media lives, and the one step to publish it

```
local:   <Dropbox>/Work/Language Player/zerotohero-server-data/interactive-textbook/
server:  dh_5rvnrz@server.chinesezerotohero.com:/home/dh_5rvnrz/zerotohero-server-data/interactive-textbook
public:  https://server.chinesezerotohero.com/data/interactive-textbook/
```

That directory is the shared host's `data/` root — its siblings are served at `data/char-stroke-svgs/` and `data/word-images/` (`zerotohero-nuxt/lib/utils/servers.js:38-39`) — so its contents are public under `/data/` unchanged.

The layout mirrors the keys exactly: `<book>/<unit>/<file>`. Audio keys are the workbook's own filenames, so publishing is a straight upload with **no rename step**, and each key stays traceable to the file it came from.

```bash
rsync -avz --progress \
  "$HOME/Dropbox/Work/Language Player/zerotohero-server-data/interactive-textbook/" \
  dh_5rvnrz@server.chinesezerotohero.com:/home/dh_5rvnrz/zerotohero-server-data/interactive-textbook/
```

**Uploading is the only step.** `ASSET_BASE_URL` already points at the public URL, in **development and production alike** — there is no sync step, no symlink and no local copy to keep in step, so media goes live the moment the bytes land.

There is deliberately **no local-path default.** One was tried and removed: it pointed at a path nothing served, which is worse than no default, because the app then looks configured while silently degrading to the placeholder fallbacks. For offline work, or to check a re-extraction before uploading, override it:

```bash
NEXT_PUBLIC_ASSET_URL=http://localhost:8000 npm run dev -w apps/web
EXPO_PUBLIC_ASSET_URL=http://localhost:8000 npx expo start
# from the folder above: python3.10 -m http.server 8000   (serves the keys unchanged)
```

The URL is defined **once**, as `DEFAULT_TEXTBOOK_ASSET_BASE_URL` in `packages/textbooks/src/assets.ts`; each app's `lib/asset-url.ts` only adds its own env read. ADR-0043's "one constant per app" is about the per-app export, which is unchanged — the point of sharing the value is that the two apps **did** drift once (web defaulted to a local path, mobile to a folder that does not exist), and a shared literal plus a test makes that impossible again.

### Formats and manifest validation

The extension follows whichever encoding is actually smaller for that image, measured rather than assumed: **JPEG for pictures** (PNG came out 5–7× larger for all 45 picture assets, including the cartoon sets that look flat) and **PNG only for the flat vector map**.

`assets.ts` in the book's content directory is the **authored** manifest of every key a task needs, and it is authored rather than derived precisely so that it *can* disagree with the content: a test asserts agreement **in both directions** — no content reference to an unpublished asset, and no declared asset that nothing references. Every key a task references is declared, and the test also proves the reverse — that nothing is declared without a task using it.

### Do not bundle content as a generated TS module

`packages/shared/src/docs.ts` is a **2.1 MB / 28,481-line tracked generated file** reachable from the shared barrel that both apps import. Textbook content must not repeat that mistake.

The pattern to imitate is `packages/shared/src/sample-content/loaders.ts`, which keeps one module per language behind a `Record<ContentL2, () => Promise<{ default: SampleContent }>>` lazy loader map with a runtime completeness guard, so each entry is a separate chunk fetched on demand on web. Applied to textbooks the axis is the unit rather than the language: one module per unit, behind a loader map keyed by book and unit, so opening one unit does not download the whole book.

## Task controls and moving on

The control group at the foot of a task is the same on both platforms, and its contents depend
on what the task asks for:

| Task | Controls |
|---|---|
| graded (`choose` / `type` blanks) | **Check answers** · **Next** |
| written (`free` blanks only — D ➎ ➏, E ➍) | **Mark as complete** (→ *Completed*) · **Save** (→ *Saving…* → *Saved* ✓) · **Next** — the secondary Save carries the outline style of Next |
| self-check (C ➌) | **Mark as complete** (→ *Completed*) · **Next** |
| mock app (B ➍) | **Next** only — the panel owns Check answer, one task at a time |
| read-only (D ➍, E ➌, C ➎ — nothing to answer) | **Mark as complete** (→ *Completed*) · **Next** |
| role-play (C ➐ — conversation practice) | **Mark as complete** (→ *Completed*) · **Next** — the chats are practice, not a submission (see [The role-play runs in AI Chat](#the-role-play-runs-in-ai-chat)) |

The result banner (correct/incorrect with the score) sits **above** the control group: the
outcome is read before the buttons that act on it, and a green *Correct 8 / 8* is not below the
thing that produced it. A written task has no verdict, so it has no banner: its completion is the
student's statement, and its **Save** button reports only the save.

These rules live in one place, `taskControlMode` in `packages/textbooks`, which both shells read
instead of each deriving them: `mockApp` → Next only, `graded` → Check answers, `written` →
Mark as complete + Save, `complete` → Mark as complete. The role-play case is a rule, not a
special case in a component: a task whose `free` blanks are consumed by a `roleplay`'s
requirements is practice, so it **completes explicitly** and offers no Save at all.

**Next is disabled until the task is resolved** — that is, until the store holds an attempt,
which a graded **Check answers**, a written task's **Mark as complete**, a self-check's Mark as
complete, a read-only task's Mark as complete and a mock app's All Done! all write. A written
task's **Save** deliberately does *not*: it resolves nothing. (A required recording
gates **completion**, not Next: a student may move on while a take uploads.) Checking (or saving)
again replaces that attempt rather than adding one (ADR-0053 rev. 2). Next is **hidden on the
last task** in reading order (the student uses the TOC), and it moves to the next task via
`adjacentTasks` and the platform's href helper (`taskHref` on web, `mobileTaskHref` in
expo-router). Checking again after an answer changed does not disable Next: an attempt has still
been recorded.

**Check answers is the graded task's control, and the verdict is the cue.** The first press grades
locally (`gradeTask`) and shows the banner; the button then **disables**, because the answers it
graded are the ones on screen. Any answer edit clears the stored verdict
(`TaskResponseStore.setValue` resets `submitted` and `result`), which hides the banner and
re-enables the button — so checking is always an explicit action on changed answers, never a
no-op re-grade. There is **no Try again**: retrying belongs at the blank, not in a control that
can discard every other answer at once.

**A written task is completed by the student, like a read-only one.** Free writing, note cards and
a recall draft carry `free` blanks, which are recorded but never scored, so there is no verdict to
check — and the student is the only one who knows when their notes are done. The group is
therefore **Mark as complete** (primary) · **Save** (secondary, outline) · **Next**, and it reads
left to right as "I am done" then "keep this".

- **Mark as complete** records a `complete: true` attempt with no blanks
  (`TaskResponseStore.recordChecked()`). That is what the TOC's tick, the picker's
  `complete/total` and Next all read; the button then reads *Completed* and disables itself, and
  saving again does not take it back.
- **Save** is a convenience, not a resolution: the answers are already persisted as they are
  typed, so it drains the task's sync outbox and reports **Saved** with a check mark until the
  next edit brings **Save** back. It writes no attempt, so it neither ticks the task nor enables
  Next — and pressing it after completing cannot remove the tick. While it works the button is
  disabled and reads *Saving…* with a spinner; the transition keeps a **400 ms floor**, because a
  signed-out save settles in the same tick and a spinner that lasts one frame is not feedback. A
  failed flush keeps its ops in the durable outbox, so *Saved* means "written on this device and
  queued for the server", not "the server acknowledged it".

**Before 2026-11-29 Save was the written task's only control**, and it recorded an attempt with
nothing scored in it — so D ➎/➏ showed an *attempted dot* and could never tick. That is the wrong
meaning for a note-taking exercise: the tick should mean "I finished these notes", not "I pressed
the save button" (product decision, 2026-11-29).

**A text field writes on a pause, not on every keystroke — and never mid-IME.** Each store write
persists the task and enqueues a sync op, so a 100-character note used to mean a hundred writes
for one answer. Text fields keep a local draft and write it **500 ms after the last change**, at
once on blur, and on unmount (navigating away must not drop the last word). A Chinese/Japanese/
Korean input method updates the field with pinyin or kana that is not the student's answer yet:
those updates are shown but not written, and `compositionend` is the first moment the composed
text is committed. The Save and Check answers controls follow the store, so they enable on the
same pause — clicking either blurs the field, which writes at once.

**A checked task keeps no task-level reset.** Re-answering is done at the blank: a filled
`choose` blank is cleared by tapping its chosen option in the dialog, a typed one by deleting its
text, and any edit clears the store's verdict — so the banner disappears and **Check answers**
comes back. A task-level reset was the one gesture that could throw away answers the student had
not finished with. The result banner still reports the attempt that was submitted; it is not
re-shown after a reload, because it belongs to the session that submitted rather than to the
stored attempt, which is what the TOC reads for completion.

**A read-only task is completed by the student, not by an answer.** D ➍ is a read-along
shadowing exercise and E ➌ is a model post — a recording and its text, with no blanks at all —
so there is nothing to submit, check or score, and yet a student who has listened and read has
done the task. It carries the same **Mark as complete** control as a self-check task
(`TaskResponseStore.recordChecked()`), which records a `complete: true` attempt with no blanks,
and its Next waits for that attempt like every other task's. The alternative — an ungated Next —
advanced the student for free and left both tasks permanently unticked in the TOC, because a
completion is only ever read from an attempt. The button reads *Completed* and disables itself
once recorded, and the TOC tick and the picker's `complete/total` read the attempt like any
other.

## Lesson C: patterns, dialogue analysis and role-play

Lesson 六C ends with a *Focus on Form* spread (workbook pages 16–17) that is not more
of the same exercise. Its three tasks ask the student to read a usage note, to
analyse a dialogue they have already heard, and then to **have the conversation
themselves**. They are the only tasks in the pilot that do not resolve to a bank or a
picture set, so each one names its own shape:

| Task | Stimulus | Response | Control |
|---|---|---|---|
| ➎ | `patternNotes` | none — it is read | Mark as complete · Next |
| ➏ | `sectionMatch` | six `choose` blanks, one per dialogue section | Check answers · Next |
| ➐ | `roleplay` | three `free` blanks + one `chat` blank per chat | Mark as complete · Next |

### A usage note prints its examples untranslated

➎ prints three patterns — 那/就/那就……吧, 要不, and the waiting phrases 等一下 /
我看看 / 我看一下 — each as a one-line explanation followed by the printed example
exchanges:

```
(1) 在根据新的情况做出判断的时候，可以用那/就/那就……吧：
    售票员：这班车没有商务座了，下班车有。
    乘客：那就下班车吧。
```

- **The explanation is instructional prose**, so it follows the instructions' rule
  (see [Instructions](#instructions)): L2, tokenized, with a machine translation
  underneath when `display.translation` is on. There is no authored L1 for it.
- **The examples are not translated.** They *are* the language being taught — a
  translation under 那就下班车吧 hands over the pattern the student is meant to
  infer — so they render as speaker-labelled tokenized lines and nothing else. The
  same reason the dictation tasks print a recording instead of its transcript.
- **The key phrase is bold.** The workbook sets it a size up (`那/就/那就……吧`), so the
  authored explanation marks it with `**…**`; the renderer strips the markers before
  tokenization and passes the resulting ranges to `TokenizedText`'s existing `formats`
  prop, which styles tokens without breaking their interactivity. Emphasis spans are
  computed once per item (`emphasisRanges` in `packages/textbooks`) and memoised,
  because the mobile comparator compares `formats` by reference.
- **Nothing is answered.** There is no blank, so the task is a read-only task and gets
  Mark as complete, like D ➍ and E ➌.

### The dialogue is analysed by tagging its runs

➏ asks the student to mark the ➍ dialogue with the six parts of buying a ticket. The
exercise is the *tagging*, so it is neither a pool at the foot of the page nor six
blanks inside the transcript:

1. **The six parts are printed first**, with translations, as the reference the student
   works from: ① 向售票员提出要求, ② 售票员给出不同车次的选项, ③ 乘客根据情况做出决定
   (with its two branches and the 想一想 callout), ④ 售票员跟乘客确认车次、座位和价格,
   ⑤ 乘客提交证件（身份证或护照）, ⑥ 确认支付方式，完成支付.
2. **The dialogue follows, cut into six consecutive runs.** Each run is preceded by a
   **dropdown select** of the six parts, so the student tags the text they are reading
   instead of scrolling to a numbered item somewhere else. The select is native
   `<select>` on web and a modal picker on mobile, where a six-option segmented row
   does not fit a phone.
3. **The 想一想 box comes last**: the workbook's reflection question ("在对话的 ①～⑥
   这几个部分，乘客和工作人员是怎么表达自己的意思的？"), in a bordered callout, tokenized
   with its machine translation. It takes no input: it is a question to think about,
   and the workbook prints no space to answer it.
4. **The six tags are scored.** Each run's tag is a `choose` blank whose answer is the
   part's circled numeral, so Check answers grades all six and the result banner
   reports it. The run is ➏'s own division of ➍'s transcript — the same words, with
   ➍'s four cloze blanks filled in — so the correct tag follows from the dialogue and
   needs no printed key. The six parts are not a `Bank`: they are the stimulus's own
   `parts`, and each section blank answers with a part's numeral.
5. **The transcript is display-only.** Its lines carry no `{{bN}}` markers; ➍ is where
   the blanks are. Filling ➏ from ➍'s saved answers would let a stored cloze answer
   overwrite the exercise or leave it stale, and this task asks about the sections,
   not their words.

### The role-play runs in AI Chat

➐ is the one task whose product is **conversation**, so it runs in
[AI Chat](115-ai-chat-roleplay.md) rather than in a textbook widget. How the two
features meet is recorded in [ADR-0056](../adr/0056-textbook-roleplay-uses-ai-chat.md);
what a student sees is:

1. **Three requirement fields**, in L2 with their printed hints and machine
   translations: 你现在在哪里, 你想去哪里, 你希望怎样的座位. They are `free` blanks —
   recorded, never scored, written on a pause like any text field — because they are
   the student's own scene, not an answer.
2. **The task's prose**, then two chat buttons: 你是乘客，AI是售票员 [ Start Chat 1 ] and
   你是售票员，AI是乘客 [ Start Chat 2 ], with the 12306 reminder under them. The prose
   and the reminder are instructional, so they are tokenized L2 with a machine
   translation below, exactly as the task's instructions are.
3. **Start Chat / Resume Chat.** Pressing Start builds the scene from the three
   requirements and creates a normal AI Chat conversation
   (`POST /ai-chat/conversations`) with the two roles filled in, then opens the
   conversation in a full-screen panel over the task. **There is no new-chat form
   and no history list** — the scene and both roles are already decided, and the
   student asked for the conversation in front of them. Closing the panel returns to
   the task, where the button now reads **Resume Chat 1** because the conversation's
   id is stored.
4. **The id is a response.** Each chat declares a `chat` blank; Start writes the new
   conversation's id into it through the task store, so Resume survives closing the
   task, reloading, and opening the same task on another device (SPEC-111). A stored
   id whose conversation has since been deleted reads as not found, and the panel
   offers to start over, which clears the blank.
5. **Start is disabled until all three requirements are answered**, the same rule
   AI Chat's own form applies (SPEC-115 G2). A short line under the fields says so.
6. **AI Chat is Pro-only, and the panel says so.** Creating a conversation is a
   model-calling endpoint, so a free user sees the Pro gate inside the panel instead
   of a conversation; the task itself stays usable and completable.
7. **Nothing is graded, and the chat is not the completion.** No transcript, score or
   correction is read from the conversation: the task's control is **Mark as
   complete**, which records the same `complete: true` attempt a read-only task
   writes. The conversations themselves are ordinary AI Chat history — they appear
   under `Study → AI Chat` and are deleted from there.

## Navigation and Information Architecture

The feature is reached from **`Study` > `Tasks`**, where `Study` is the existing top-level nav group **renamed** from `Vocab`, and `Tasks` is added **below `Review`**.

So the nav change is two edits to an existing group, not a new group:

| Group | Before | After |
|---|---|---|
| Media | explore, live-tv, tv-shows, channels, local-media | unchanged |
| Reading | reader, web-reader, epub, image-reader | unchanged |
| **Study** (was `Vocab`) | dictionary, review | dictionary, review, **tasks**\* |

\* `tasks` is **conditional on the L2**: it appears only when the current L2 has a textbook. See [Initial L2 scope](#initial-l2-scope).

| Platform | Where the groups are declared |
|---|---|
| Web | `apps/web/src/components/layout/header.tsx` (`NAV_GROUPS`, both the md+ dropdowns and the sub-md drawer) |
| Mobile | `apps/mobile/components/layout/NavBar.tsx` (`NAV_GROUPS`, MD/tablet dropdown) and `apps/mobile/components/layout/HamburgerDrawer.tsx` (phones) |

Both mobile surfaces need the change — they are two presentations of the same list, and a link added to only one would be unreachable on the other form factor. `Tasks` also needs an icon entry in each (`sf` SF Symbol in `NavBar.tsx`, `NAV_ICONS` in both files).

Each platform filters that list through its own `navGroupsFor(l2)`, which drops links marked `requiresTextbook` when the L2 has no corpus — the reason the item is invisible rather than broken for `l2 = ja`.

### Translation keys

The group label is **not** just a display string — it is used as a translation
key suffix:

```tsx
t(`nav.${group.label.toLowerCase()}` as any)   // header.tsx, NavBar.tsx, HamburgerDrawer.tsx
```

So renaming the group to `Study` requires a `nav.study` key to exist, or the nav
renders an unresolved key. This is what actually had to change:

- **`nav.vocab` → `nav.study`** (English value `Study`, all 18 locales), because
  the derived lookup is `nav.<label>`. `nav.vocab` was **not** a dead key: it is
  listed in `scripts/find-dead-keys.mjs`'s `MUST_BE_ALIVE` set for exactly this
  reason, and that list was updated with the rename.
- **`title.tasks` is genuinely new** — nothing in the CSV has the English value
  `Tasks` and there is no near-miss `Practice`/`Exercises`/`Activities` key to
  reuse — so it was added with all 18 locales.
- Two other `Vocab` keys (`title.vocab`, `label.vocab`) remain genuinely unused;
  they were left alone rather than folded into this change.

**Do not assume a nav label change is cosmetic.** The label, the key, and the
`MUST_BE_ALIVE` list must move together.

### Task labels and type icons

A task row in the TOC is `Task ➊` plus an icon, and neither string is assembled
from English parts:

- **The task label is one ICU message**, `label.task_number` = `Task {number}`,
  because word order differs by language (`任务 {number}`, `タスク {number}`,
  `المهمة {number}`) and gluing a translated noun to a numeral would fix English
  order for all 18 locales.
- **The type is an icon, not text.** The workbook's type used to be printed as
  its own value — `listening`, `reading` — so a Chinese TOC carried a column of
  stray English. It renders as `Headphones` / `BookOpen` / `MessagesSquare` /
  `PenLine` (lucide on web, lucide-native on mobile) with the type's name as the
  accessible label: `title` + `sr-only` on web, `accessibilityLabel` on mobile.
- The icon's name comes from `taskTypeKey(type)` in `packages/textbooks`, which
  is literally `label.<type>` — so a fifth task type needs a CSV row and nothing
  else. `label.reading` already existed and is reused; its `zh-Hans` and
  `zh-Hant` cells were empty, so the icon would have had no name in the app's own
  locale, and both were filled (阅读 / 閱讀).
- `task-types.test.ts` reads `translations.csv` and fails when any type's key is
  missing or empty in any locale — an unlabelled icon is invisible in a
  screenshot, so it is a test failure instead.

### Mobile route group: keep `(vocab)`

`Tasks` lives in the existing `(vocab)` route group rather than a new one, so **no new `Stack.Screen` is needed** in `apps/mobile/app/(tabs)/_layout.tsx`.

The directory is **not** renamed to `(study)`: parenthesised route groups do not appear in URLs, so renaming it would be invisible to users while touching 22 references — including `apps/mobile/lib/web-url-mapper.ts`, which maps web path segments (`saved-words`, `review`, `dictionary`) onto this group and is the deep-link path (SPEC-069). Renaming the user-facing label without renaming the internal directory is the intended outcome, and any future `(study)` rename should be a separate, deliberate change.

Screens:

1. **Textbook picker** — the entry screen. Only one textbook exists today, so this is a single-item list rather than a real choice; it exists now so a second book is a content change, not a navigation change.
2. **Task TOC** — units → lessons → tasks, and on web it is the page you land on when you open a book: **every level visible at once**, each lesson with its CAN-DO statement, each task a link labelled `Task ➊` with its type icon and its tick or dot. This mirrors the **docs index** (`apps/web/src/app/docs/page.tsx`), where `/docs` is the list and `/docs/<slug>` is the article with a sidebar. Units and lessons stay collapsible *in the sidebar* (below), where the tree is navigation rather than content.
3. **Task view** — the TOC sits in a **sidebar on the right**, with the **current lesson expanded**; the selected task renders in the main pane. This is the docs layout, not a separate reading mode, and it mirrors `apps/web/src/app/docs/doc-sidebar.tsx` exactly: an off-canvas drawer opened by a toggle button below `xl`, dismissed by its backdrop or by choosing a task, and a sticky `w-56` column from `xl` up. On mobile the TOC is its own screen instead — a phone has no room for a persistent panel (see Mobile).

So units and lessons are the two collapsible levels, and the task list is the leaf.

**The sidebar is not rendered on the book's own list.** A list of units → lessons →
tasks with the same tree in a second column beside it is the same information twice;
the docs UI draws the line in the same place. The decision is derived from the URL
(`useCurrentTaskId`), not passed down, because the sidebar lives in the `[bookId]`
layout and a layout never receives the child route's params.

**The sidebar repaints when a task is written, not only when the route changes.** It is a
*sibling* of the task page, so checking answers or marking a task complete never re-rendered
it; the tick appeared only after the student navigated somewhere else, which reads as "my
completion was not recorded" (reported 2026-11-29 against E ➊/➋). `savePersistedTask` now
notifies `subscribeToTaskStateWrites`, and `useBookProgress` re-reads the device copy for the
written task (coalesced over 60 ms), keeping the last `/tasks/state` recording sweep in a ref so
the server side is not re-fetched. The same repaint logs when an attempt is not counted because
the task's content changed (ADR-0057), so a silently untickable task leaves a trace. Mobile's
TOC is a separate screen and remounts on navigation, so it never had this staleness.

## Routes

### Web

```
apps/web/src/app/[l1]/[l2]/tasks/
├── layout.tsx                                                       # page padding only
├── page.tsx                                                         # textbook picker
└── [bookId]/
    ├── layout.tsx                                                   # task in the main pane + TOC sidebar on the right
    ├── page.tsx                                                     # the book's full TOC list (units → lessons → tasks)
    └── [unitId]/[lessonId]/[taskId]/page.tsx                        # the task
```

The TOC lives on the `[bookId]` layout rather than the top `tasks` layout, because it
needs the book to build the tree — and the picker at `tasks/page.tsx` must render
**without** a sidebar. Putting it on the `tasks` layout would have shown the picker
inside a TOC it has not chosen yet. The same layout serves the book's own list, whose
sidebar is suppressed (see Screens).

The route is `tasks` to match the menu item. It is a deliberate, small naming choice — if the menu item is renamed, the path should be renamed with it.

- `[l1]`/`[l2]` are validated by `apps/web/src/app/[l1]/[l2]/layout.tsx:24–29`.
- The `Vocab` group label is `Study`, with `{ key: 'title.tasks', href: 'tasks', requiresTextbook: true }` below `review` in `apps/web/src/components/layout/header.tsx` — shown only when `hasTextbookForL2(l2)`.
- **L2 gate.** `tasks/page.tsx` returns `notFound()` when the L2 has no textbook, and `[bookId]/layout.tsx`, `[bookId]/page.tsx` and the task page return `notFound()` when `book.l2 !== l2`. Without it the Chinese pilot was served in full under any L2 — `/en/ja/tasks/tblt-hsk4/u06/B/t2` rendered the Chinese task (see [Initial L2 scope](#initial-l2-scope)).
- Auth gating: add `tasks` to `AUTH_REQUIRED_SEGMENTS` in `apps/web/src/proxy.ts` if the pilot is Pro-only (ADR-0034); otherwise add it to `GUEST_NAV_FREE_SEGMENTS`. **Not decided yet** — `tasks` is currently in neither list.
- Note: the `/learn/:rest*` and `/learning-path` patterns are currently redirect targets away from the web app (`apps/web/src/lib/classic-route-redirect.ts:296,356–357`), so this feature introduces its own `tasks` path and leaves those redirects untouched.

#### The task page sends ids, not the book

`[unitId]/[lessonId]/[taskId]/page.tsx` resolves and validates the task server-side (its `notFound()`
checks are authoritative), then renders `TaskView` with the **route ids only**. `TaskView` loads the
book on the client through `loadBook(bookId)` and shows the loading state until it arrives — the
same shape `apps/mobile/components/textbook/TaskView.tsx` has always had.

**Why it changed (2026-11-29).** The page used to render `<TaskView book={book} task={task} />`,
which serialised the whole book — every task's body, every blank's answer, every transcript — into
the client payload of *every* task page. Measured: **277 KB per page**, and a task page contained
another lesson's text (`无锡站`, the C ➐ role-play labels), which only whole-book serialisation
explains. Two costs:

- **The per-unit lazy loader was defeated on this route.** `loaders.ts` is built so "opening one
  unit does not download the whole book"; handing the client the book anyway undid it. It is the
  same mistake `buildTocTree` exists to avoid — a serialised answer is an answer the browser has.
- **In local dev the payload made the server render fail.** Next's dev RSC revival recursed over it
  and threw `Maximum call stack size exceeded`, so the page fell back to client rendering. Production
  was unaffected, but the fallback is loud, hides other render errors in the same console, and on
  2026-11-29 it made a task look like it had lost its recording.

After the change every task route renders server-side again and the page is **~180 KB**, with no
other lesson's text in it. The cost is the loading state on a cold navigation, which mobile has
always had; a client-side navigation from the TOC reuses the already-loaded content module.

**A stripped "navigation book" was the tempting shortcut, and it does not work.** A carried slot
resolves its source task's picture set from `ctx.book` (`CarriedSlot` → `findTask` →
`pictureSetsIn`), and a recall reads the source task by id, so the client genuinely needs the full
book — it just does not need it *serialised by the server*.

### Mobile

```
apps/mobile/app/(tabs)/(vocab)/_layout.tsx
apps/mobile/app/(tabs)/(vocab)/tasks/index.tsx                                  # textbook picker
apps/mobile/app/(tabs)/(vocab)/tasks/[bookId]/index.tsx                         # TOC (units → lessons → tasks)
apps/mobile/app/(tabs)/(vocab)/tasks/[bookId]/[unitId]/[lessonId]/[taskId].tsx  # the task
```

Mobile carries `bookId` in the path, matching web, so a shared URL maps to the same
screen on both. The TOC is a screen of its own rather than a sidebar, because a phone
has no room for a persistent sidebar beside the task.

- `Tasks` extends the existing `(vocab)` route group — **no new `Stack.Screen`** is required in `apps/mobile/app/(tabs)/_layout.tsx`, and the directory is **not** renamed (see "Mobile route group" above).
- Screens are registered as-is by the existing `(vocab)` stack; there is no per-screen config to add.
- Rename the group label to `Study` and add the `Tasks` link below `review` in **both** `apps/mobile/components/layout/NavBar.tsx` (`NAV_GROUPS`, tablets/MD) and `HamburgerDrawer.tsx` (phones), with an `sf` symbol and a `NAV_ICONS` entry in each.
- **L2 gate.** Routes here carry no language segment, so the book is checked against `useLanguage().l2Lang.code` instead of a URL param: `useBookTree` and `TaskView` in `apps/mobile/components/textbook/TaskView.tsx` yield `null` for a book that does not teach the current L2, which the screens already render as `msg.no_results`, and the picker lists `booksForL2(l2Lang.code)` only. Mobile keeps the empty state rather than gaining a redirect — the app has no `<Redirect>` precedent, and Tasks is not reachable by URL (`web-url-mapper.ts` has no `tasks` entry).
- **Not a bottom tab.** The mobile app has no bottom tab bar: `apps/mobile/app/(tabs)/_layout.tsx` renders a `Stack` despite the directory name, and navigation is the top `Header` plus those two menus. `Tasks` follows the existing pattern rather than introducing a new navigation shell.
- **The task body scrolls keyboard-aware (2026-09-17, ADR-0047).** A task puts text fields inline — fill-in blanks inside a passage, dictation boxes, free-write areas — and a task is routinely taller than the screen, so the focused field has to be kept visible: `TaskShell` uses `KeyboardAwareScrollView` (react-native-keyboard-controller, reached through `apps/mobile/components/ui/keyboard-aware-scroll-view.tsx`) with `keyboardShouldPersistTaps="handled"`. Pinning is deliberately **not** used here: a blank belongs where it is in the passage, so unlike the SRS answer row (SPEC-066) it cannot be lifted out of the flow — the scroll view insets itself and scrolls the focused field into view instead.

### Initial L2 scope

Chinese only (`l2 = zh`). The model is language-agnostic, but the pilot corpus, the answer key, and the ruby/pinyin rendering are all Chinese. Non-Chinese books must not be advertised until a second corpus exists.

**"Not advertised" is enforced, not just intended.** A textbook exists only for the L2s that have a corpus, and three things follow from that in both apps:

- **The nav item is hidden.** `Study > Tasks` is dropped for an L2 with no textbook, so `l2 = ja` shows `Study > Dictionary, Review` and nothing else. In code the item carries `requiresTextbook: true` and the group list is filtered by `hasTextbookForL2(l2)`:
  - web — `navGroupsFor()` in `apps/web/src/components/layout/header.tsx`, used by both the md+ dropdowns and the sub-md drawer;
  - mobile — `navGroupsFor()` in `apps/mobile/components/layout/NavBar.tsx` (tablets) and `HamburgerDrawer.tsx` (phones).
  The `Study` group keeps dictionary and review, so hiding the item never leaves an empty group.
- **Direct URLs are refused.** The menu is not the only entry point — the URL is bookmarkable and deep-linkable. Web returns `notFound()` when the L2 has no textbook (`tasks/page.tsx`) and when a book does not teach the route's L2 (`book.l2 !== l2`, checked in `[bookId]/layout.tsx`, `[bookId]/page.tsx` and the task page), so `/en/ja/tasks/tblt-hsk4/...` is a 404 rather than the Chinese book under a Japanese L2. Mobile routes carry no language segment, so the same rule is applied against `useLanguage().l2Lang.code` in `useBookTree` and `TaskView` (`apps/mobile/components/textbook/TaskView.tsx`), which yield the existing `msg.no_results` empty state — mobile has no `<Redirect>` precedent and does not gain one.
- **The picker lists only the current L2's books.** `booksForL2(l2)` filters `TEXTBOOK_CATALOGUE` in `apps/web/src/components/textbook/textbook-picker.tsx` and `apps/mobile/app/(tabs)/(vocab)/tasks/index.tsx`.

`hasTextbookForL2` / `booksForL2` in `packages/textbooks/src/loaders.ts` are the single source of truth for "does this L2 have a textbook?" — they read `TEXTBOOK_CATALOGUE`, whose entries already carry `l2`. Adding a second book is therefore **one catalogue entry**: no nav, route, or picker change is needed, and the nav item appears for that L2 automatically. `loaders.test.ts` asserts the pilot stays `zh`-only, so adding a non-Chinese book is a deliberate change (delete that test) rather than an accident.

## Components

Per ADR-0003, UI components are **not shared** between web and mobile; logic and types are. Each component below exists twice (web + mobile), backed by pure-TS logic in `packages/textbooks`.

### Shared logic (`packages/textbooks`, pure TS)

- **Schema + types** — task/blank/bank/stimulus types, plus the validator (`validateBook`) and the loader map. **Not** a YAML→JSON compiler: see [Task Schema](#task-schema) for why content is TypeScript.
- **`gradeTask(task, responses)`** — normalisation and alternate acceptance. Script-variant matching is *not* in here: `expandAcceptedVariants` runs first, in the app, and adds the converted form to each blank's `accept[]` so grading itself stays a pure string comparison (and works offline, which matters on mobile).
- **Task store** — per-task, per-blank response state with subscribe/select, so blank components re-render independently of the token tree.
- **Attempt persistence** — one attempt per task in local storage (ADR-0044; ADR-0053 rev. 2 replaces the append-only log).
- **Progress** — `bookProgress` / `summarizeProgress` roll the saved per-task attempts up through the book's own hierarchy, without a second store: the picker shows `complete/total`, each lesson a count, and each task a tick or a dot. The task's attempt is the one that counts; a re-check replaces it, so a student who got it wrong and then right has completed it. A task that requires a recording (SPEC-111) is complete only once that take is stored, so its tick may lag its result.
- **Asset resolver** — relative key → absolute URL via `ASSET_BASE_URL`, plus the shared default base URL constant.
- **`assetKeysIn(task)`** — every asset key a task references, wherever it is declared (task, blank, table row, block, map pin, bank option, mock-app fallback), each with the location that declared it. The validator and the manifest test both call it, so a new declaration point cannot make the two disagree.
- **Grading helpers** — `normalizeAnswer`, `acceptedAnswers`, `isBlankCorrect` (set comparison for `multiple`), `isBlankScoreable`, `expandAcceptedVariants`.
- **Answer-key parsing** — `parseAnswerKey` for the three flat shapes, `parseGroupedAnswerKey` for A ➍'s nested one (its sub-items each restart at ①), and `parseLabelledAnswerKey` for A ➊'s label-keyed map.
- **Control mode** — `taskControlMode(task)` → `mockApp` / `graded` / `save` / `complete`. The
  single rule both shells read instead of deriving the shell's booleans separately, so a new
  task shape is decided once (see [Task controls and moving on](#task-controls-and-moving-on)).
- **Emphasis** — `emphasisRanges(text)` turns the authored `**…**` into the clean text plus
  `FormatRange`s against it, so a key phrase can be bold without splitting the tokenized text.
  `stripEmphasis` is the text-only form (used to build a role-play's scene from its prompts).
- **Role-play scene** — `roleplaySituation` assembles AI Chat's `situation` from a role-play's
  printed prompts and the student's answers (capped at the endpoint's 1 200 characters), and
  `roleplayRequirementsReady` is the rule that disables **Start Chat**.

### Views (paired)

| Component | Responsibility |
|---|---|
| `TextbookPicker` | Entry screen: choose a textbook (single item today) |
| `TextbookTocList` | The book's own page: the whole tree at once — units → lessons → tasks, each lesson's CAN-DO statement, each task's label, icon and progress mark. The docs-index pattern (`DocList`) |
| `TextbookTocSidebar` | The docs-sidebar wrapper: sticky `w-56` column from `xl` up, off-canvas drawer with a toggle below it, rendered only on a task route |
| `TextbookToc` | The tree itself: collapsible units → lessons → tasks, current lesson expanded |
| `TaskTypeIcon` | A task's `type` as an icon (`Headphones`/`BookOpen`/`MessagesSquare`/`PenLine`) with the localized type name as its accessible label |
| `TaskStimulus` | Renders `task.body` in authored order. **Every kind in the `Stimulus` union has a case here, on both platforms.** An unrendered kind is not a cosmetic gap: A ➊ shipped on web with only its instruction line and audio row, because web's `TaskStimulus` handled `passage`/`recall`/`audio` and returned `null` for the other nine — no map, no picture set, nothing to answer with. The two implementations are kept case-for-case (`switch` on `stimulus.kind`) so a missing case is visible |
| `TaskShell` | Task number, type icon, audio, L2 tokenized instructions (+ machine-translated L1 when enabled), the task controls, result banner — the consistency anchor. Its control group is **Check answers** (graded) / **Mark as complete** + **Save** (written, nothing to score) / **Mark as complete** (self-check and read-only) / **Next**, each rendered only for the tasks it applies to, with Next disabled until the task is resolved and hidden on the last task (see [Task controls and moving on](#task-controls-and-moving-on)). **Also the task context provider**: `TaskProvider` wraps it so blanks read state without a prop (see the mobile re-render boundary) |
| `TaskAudioProvider` | Owns the task's single player and active track, so every control shares it and only one track plays at a time. Given the **task**, not `task.audio[]`: it resolves a URL for every recording declared at any level (`audioTracksIn`), so an item's control cannot name a track the player cannot play |
| `AudioPlayer` | A set of recordings as a row: play/pause, per-track selection, and a transport — scrub bar with elapsed time and replay on web, ±10 s steppers and replay on mobile (React Native has no range input). The transport is **scoped to this row's track keys**, so a page with several players shows progress only in the one playing. **Sticky** below the app header while its block is on screen (web), and pinned for the task's own row on mobile — see [A full bar stays in view](#a-full-bar-stays-in-view) |
| `TrackControls` | A recording's controls as **one segmented pill**: play/pause, then the transcript when that recording has one, separated by a hairline divider inside one rounded border. The same pill in every place a recording is offered — beside a numbered slot and in the task's audio row, both read `① [▶|▤]`, the numeral printed by the caller as decoration. A recording with no transcript gets a one-segment pill — no disabled button, so the affordance never promises text that is not there |
| `InlineTrackButton` | The seam a widget places for an item's own recording: `TrackControls`, or nothing at all when the item has no recording |
| `TranscriptDialogProvider` / `useTranscriptDialog` | The task's transcript dialog and its opener. One dialog per task; a play control calls `open(key)`. Resolves transcripts through `transcriptsIn(book)`, so a task that replays another task's recording still offers its text |
| `useTranscriptTranslation` | Machine-translates a transcript's lines into L1 in one request, gated by the per-L2 `display.translation` setting. Mirrors `useInstructionTranslation`, one line→one line |
| `RecallCard` | Renders another task's saved answers as the same note-card grid its source used (read-only), with the student's `【…】` headings tokenized and blank headings kept as `【_______】`. Reads the local store with the source task's content version (ADR-0044), so it cannot show state the task store would discard; its own title is tokenized with an L1 translation underneath when translations are on |
| `BlankField` | The inline blank: `given` / `choose` / `type` / `free` / `carried`, sized by `expectedLength`. A `goal` blank never renders a widget — it is filled by a mock app. A `choose` blank whose bank is offered in the dialog carries a ▾ caret while empty, so the blank advertises its choices with no pool on the page; a `given` blank on such a bank is a button that opens the same choices read-only, caret included |
| `SelfCheck` | A self-check question: a block-level **Check answer / Hide answer** button (it starts on its own line) and, when checked, the model sentence tokenized under it. No input, no scoring; the reveal is a stored response and the task's completion is the explicit **Mark as complete** control, not the last check |
| `PatternNotes` | C ➎'s usage notes: each numbered explanation tokenized with its `**…**` key phrase in bold and its machine-translated L1 under it, over the printed example exchanges — tokenized, in a speaker-labelled dialogue layout, and **never translated** |
| `SectionMatch` | C ➏: the numbered parts as a translated reference list, the transcript cut into runs each headed by a `<select>` (native `<select>` on web, a modal picker on mobile) that tags the run with a part, the 想一想 callout last, and the graded verdict tint per select |
| `RoleplayChat` | C ➐: the requirement fields (free blanks) with their hints, the task prose, **Start Chat** / **Resume Chat** per chat with the start disabled until the requirements are answered, and the embedded AI Chat conversation in a full-screen panel (SPEC-115, ADR-0056). Renders the Pro gate for a free user and offers a start-over when a stored conversation no longer exists |
| `WordBank` | An option pool, in one of two shapes decided by the blanks that draw on it: buttons that fill the selected blank (`choose`), or a plain reference list to type from (`type`), with the words tokenized either way. Struck out once the student has placed a word, and bottom-aligned so a reading never moves a glyph. An option's photograph, when it has one, is shown whole (`object-contain`). With every foot-of-task bank now in the dialog, the shipped book's only pools are A ➍'s typed ones |
| `PictureSet` | The workbook's printed vocabulary grid (E ➊/➋): the pictures and their tokenized captions, no pick control and no selection hint. A set a blank answers from is not a grid at all — the dialog offers it at the blank (SPEC-095 § Picture choices) |
| `PictureOptionTile` | One pictured option as a tile. The whole card picks — picture, letter and the blank space around them — with its tokenized caption inside it; a token's tap stops at the token, so a look-up cannot answer, and the control is `aria-disabled` (not natively disabled) in a read-only dialog so its words stay lookable. A failed image degrades to a labelled tile with an inline retry. Shared by the printed reference grid and the dialog's pictured sets and banks so the fallback cannot drift between them; `interactive={false}` is the reference tile, which has no pick control. `used` dims (and strikes, on web) an option another blank has spent, without disabling it. Fills its row's height (`h-full`, writing top, statement bottom). Shows the picture whole (`object-contain`) inside its 4:3 box, letterboxed when the set's ratios differ. A text-only item in a *mixed* bank still falls back to this component's word tile; a bank with no pictures at all is `TextOptionRow` |
| `TextOptionRow` | One text option as a dialog row: a bordered marker is the only pick control and the statement is tokenized beside it, so a look-up cannot choose it. The marker is the option's letter when the bank names one, or a check box when the item *is* the word. Hover-highlighted on web and pressed-highlighted on mobile; `used` dims (and strikes, on web) a spent option while keeping it pickable. The dialog lists these rows in a single column |
| `BlankChoiceProvider` / `useBlankChoice` | The task's choice dialog and its opener: a `pictureSet`'s pictures and pictured banks as a tile grid, text-only banks as a single column of `TextOptionRow`s, or a bank offered in the dialog (`Bank.choicesInDialog`). Every dialog keeps its type's heading (`label.pick_illustration` for a set, `msg.please_select_option` for a bank); a given answer adds the prefilled-example note under it and opens read-only. A given **picture** is marked picked (not eliminated); a given **bank** option stays eliminated. One dialog per task; a blank calls `open(blankId)` |
| `PictureBlankCell` | A picture-set blank printed as a small tappable cell (map pin, numbered row, table cell), showing the letter and opening the dialog. A **`given`** cell (C ➊'s ① A) is still tappable: it keeps the dashed worked-example border, and opens the choices read-only so the student can see which picture the prefilled letter stands for — marked as picked, with the prefilled-example note under the dialog's title |
| `ImageMap` | Image with positioned dots, each pin holding a tokenized L2 label and its blank **above**, **below** or to the **right** of its dot (`ImageMapPin.placement`, default above). The map itself prints no names or leader lines; A ➊'s labels are content (`ImageMapPin.label`). A `given` pin renders the read-only cell rather than being skipped |
| `DataTable` | Tabular stimulus with optionally blank cells. A `columnImages` photo is shown whole (`object-contain`) in its fixed-height cell |
| `OrderList` | D ➋'s drag list: a grip per draggable row (native drag-and-drop on web, `PanResponder` on mobile, arrow keys on web, accessibility actions on mobile), the topic tokenized, the description blank at the end, and rows tinted green/red by their slot once the answers are checked. Writes positions through `orderFromPositions` / `moveRow` / `moveRowBy` in `packages/textbooks` |
| `MockAppFrame` | The page's **launch button** plus the panel the app opens in — the close, the sandboxed app, then the `‹ Task 1/6 ✔ ›` paginator left-aligned above the prompt (with its translation and the worked example's note), and the controls (help mode, hint, Check answer, Next / All Done!) under it (see below) |
| `InlineImageSlot` | In-passage illustration slot: a `choose` blank answering from a `pictureSet` renders here, showing the chosen picture, and tapping it opens the picture-choice dialog. A `given` blank that names a set renders here too, starting on its worked-example picture and re-pickable, never scored. Its `layout` is `inline` in running text or `gutter` in the column a passage puts beside itself from `md` up (B ➎), where it fills the column and shows the picture uncropped. Both printings use `object-contain`: the inline box keeps its printed size and letterboxes rather than cropping. The picture prints alone — its caption belongs to the picker, where it names the choice, and the box's accessible name still carries it, so the article is not captioned with a label the student has not been asked for yet. Read-only when `readOnly` is set (a carried slot): the same box, no button. Rendered by `BlankField` rather than by `TaskStimulus`, since it sits inside running text |
| `CarriedSlot` | Another task's pick, shown read-only: resolves `BlankSpec.carriedFrom` against the loaded book, reads the earlier task's saved responses after mount, and hands `InlineImageSlot` the picture (its label still gives the box its accessible name). An unanswered source leaves the box empty |
| `BulletNotes` | A category heading in primary/bold with its L1 translation underneath (gated by `display.translation`, via `useInstructionTranslation`), over statements each led by a primary speech-bubble icon; the statements are tokenized passage text, so inline blanks and look-ups behave as they do in a passage |
| `DialoguePassage` | Speaker-labelled L2 lines carrying inline blanks |
| `NumberedBlanks` | A `① ___ ② ___` row for tasks whose answers have no surrounding passage (A ➋, C ➊/➋) |
| `DictationField` | Boxed per-character entry for dictation tasks. After the task is checked, a **wrong** item prints the sentence it was meant to be (`review.spell_correct_answer`), the same reveal a typed blank gets — E ➊/➋ offer no transcript, because the recording *is* the sentence being asked for (see [Transcript](#transcript)) |
| `FreeWrite` | Ungraded writing surface |
| `NoteCards` | Note cards (D ➎/➏). A printed title is a tokenized, primary/bold `【…】` heading (D ➎); a `headingBlankId` renders an editable `【_______】` heading the student names (D ➏), stored as a free blank so ➐ reads it back. D ➎'s 路线 card also starts from the workbook's printed lines (`BlankSpec.prefill`). Lives in `free-write.tsx` and is exported from it |
| `useInstructionTranslation` (hook, not a component) | Machine-translates the L2 instructions for the L1 line under them; gated by `display.translation` |

`MockAppFrame` is the one component whose payload is **not** authored in the task schema — a mock app is its own HTML file behind a frozen bridge contract (see "The Mock App Stimulus").

### Reuse

- **`SpellCharInput`** already exists on **both** platforms (`apps/web/src/components/review/spell-char-input.tsx`, `apps/mobile/components/review/SpellCharInput.tsx`) and is exactly the boxed per-character control the dictation tasks need. Its props include `expectedLength` (drives box count), `firstCharPlaceholder` (type-over hint for the first box), `value`/`onChange`/`onSubmit`, and `disabled`. It is deliberately IME-safe: one real text field whose value is distributed one character per box, so pinyin composition is never broken. `DictationField` wraps it.
- **`scoreTestResult`** and the other pure helpers in `packages/utils/src/srs-test-mode.ts` (see Grading).
- **`TokenizedText`** itself, for all L2 text, carrying the inline blank seam (marker + offset, not a `FormatRange` — see Inline Blanks).
- **`blank-picker`** — the shareable core of "which blank is the student editing, and what did they pick from the popover". It is a hook plus helpers with no view in it, so web and mobile each render their own popover over it (`apps/web/src/components/textbook/blank-picker.ts`, `apps/mobile/components/textbook/blank-picker.ts`). This is the ADR-0003 split applied inside the feature.

## The Mock App Stimulus

B ➍ shows two screenshots of the Railway 12306 app and asks six questions derived entirely from the data visible in them (fastest train, cheapest, which are 复兴号, which are sold out, which have 商务座, which have sleepers). The natural interactive form of that task is not a screenshot at all: it is a **working mock of the 12306 app** the student filters, scrolls and taps.

**The screen imitates the real app's result row, because the tasks are answered *from* the screen.** Departure and arrival times with their 始/终/过 station badges, the train number with its 静 or 铺 tick, the 复兴号 and 智能动车 tags, the **duration of the journey** under the number, the price with 起, and a row of seat classes each carrying its own status — 有票, a count of 张, 候补 or 无. A student who cannot see the duration cannot answer "which is fastest" except by guessing, and one who cannot see 候补 cannot tell why a train is excluded from a question that says so.

The same applies to future books — a hotel booking flow, or an ATM task that has to mock up a physical cash dispenser. These UIs have almost nothing in common.

A host-side declarative renderer is the wrong shape for that: its schema would accumulate a union of every app's UI and still need a bespoke escape hatch for the cash dispenser. Instead, **each mock app is a self-contained HTML file** (the "one-page app" model, authorable by an LLM), and the host provides only a frame and a bridge.

Per ADR-0045, mock apps are sandboxed and hosted same-origin.

### How the app is served

The HTML is a file in the web app's own `public/` — `public/mock-apps/<id>/index.html`,
addressed by `mockAppHref` — so it is served by the origin that hosts the task and not by the
asset host (ADR-0045: this is code, not media). Mobile's `MOCK_APP_BASE_URL` is that same
origin, so both clients load one copy of the app and neither bundles it.

**That origin routes through `apps/web/src/proxy.ts`, which has to pass a public file through
before it decides anything about `[l1]/[l2]` — and it did not.** The pass-through test was a
list of six extensions, `.html` was not one of them, and the file a task's frame requests ended
in `.html`. So `/mock-apps/railway-12306/index.html` reached the invalid-pair rewrite at the foot
of the proxy, where `mock-apps` is read as an L1 and `railway-12306` as an L2, and became
`/_not-found`: B ➍ rendered the web 404 page inside its own frame. `runtime.v1.js` next to it
loaded perfectly the whole time — `.js` *was* on the list — which is what made a misrouted
request look like an app that was broken.

A static file is now recognised by the `public/` directory it lives under as well as by its
extension (`isStaticFileRequest`, `apps/web/src/lib/static-file-path.ts`), which is also the only
test that recognises `/.well-known/apple-app-site-association` — a public file with no extension
at all. `static-file-path.test.ts` walks `public/` and fails on any file the predicate does not
recognise, so a new mock app, or a new directory beside it, cannot go unserved in silence.

### The frame is rendered after mount, never in the server HTML

A frame in the server HTML starts loading while the client bundle is still arriving, and a mock
app announces itself the moment it has run — so its entire handshake can be over before the host
exists to hear it. **Measured on B ➍'s own page:** the app posted `ready`, its first `progress`
and its first `resize` at **1161 ms**; the host's first `message` listener was attached at
**1272 ms**. All three went to nobody. `ready` is never re-sent, so `status` stayed `'loading'`
for good — and because the `load` handler was attached during hydration, after a `load` that had
already fired, the four-second grace timer never started either, so a frame that never said
`ready` did not degrade to its fallback as designed.

The symptom was not a missing app but a **half-alive** one: the screen rendered, the `Help` and
`Hint` buttons did nothing useful, and the student could not tell what was being asked.

The panel is now the structural fix as well as the design: the frame exists **only while the
panel is open**, which is after mount by construction, so the listener and the `load` handler
always exist before the app can speak. `init` follows from the frame's `load` rather than from
the host's mount, since it cannot be delivered to a frame that is not there yet; on mobile, where
`init` is an injected script that needs a live document, it goes out on `onLoadEnd` for the same
reason. Verified in the page after the change: listener at **545 ms**, all three messages at
**957 ms**.

Two consequences of the frame's being unmounted while the panel is closed:

- **The app restarts on every open**, so its own picks start empty again. Anything the app has
  already reported is held by the host, which is why `progress` is only ever *added to*: a fresh
  app reports `done: []`, and replacing the set with that would take the student back to task ①
  on a task they had finished. A set task that was half-picked when the panel closed is picked
  again from the start.
- **A failure is discovered inside the panel**, because that is the first moment the app loads.
  The panel shows the failure where the app was, and closing it reveals the workbook fallback.

`mock-app-frame.test.tsx` asserts the frame is absent from the server HTML, which is the
invariant that keeps this from coming back.

### Three layers, and which one grows

| Layer | Lives in | Grows per new app? |
|---|---|---|
| `MockAppFrame` — frame, bridge, TaskShell integration, host chrome | `apps/web` (iframe), `apps/mobile` (WebView) | **No** |
| `mock-app-runtime.js` — help mode, token rendering, hint, progress, completion | repo, same-origin, version-pinned | **No** |
| The app itself — HTML/CSS, dataset, goals | one file per app | Yes — and it is irreducible |

Adding an app therefore costs **zero host code, zero content-schema fields, and zero translation keys**. That is the whole point of the design: the shared behaviour lives in the runtime and the contract, never in a per-app host component.

### The bridge contract

Versioned and transport-agnostic, so the same protocol rides web `postMessage` and RN WebView:

```js
// host → app
{ v:1, type:'init',      payload:{ l2:'zh', l1:'en', helpMode:false } }
{ v:1, type:'focus',     payload:{ goalId:'fuxing', picks:[ 'G875' ] } }
{ v:1, type:'help-mode', payload:{ on:true } }
{ v:1, type:'hint' } | { v:1, type:'reset' }
{ v:1, type:'tokens',    payload:{ map:{ '北京南':[ LemmatizedToken, … ] } } }   // reply to 'tokenize'

// app → host
{ v:1, type:'ready',     payload:{ app:'railway-12306', version:'1.0.0', goals:[ { id, prompt } ] } }
{ v:1, type:'selection', payload:{ goalId:'fuxing', picks:[ 'G875', 'G49' ] } }
{ v:1, type:'tokenize',  payload:{ texts:[ '北京南', '二等座' ] } }
{ v:1, type:'lookup',    payload:{ text, lemma, rect, sentence } }
{ v:1, type:'progress',  payload:{ done:[ 'cheapest' ], total: 6 } }
{ v:1, type:'complete',  payload:{ goalId:'fastest', answer:'G49' } }
{ v:1, type:'resize',    payload:{ height: 640 } }
```

**`focus` and `selection` are what make selecting an interaction.** `focus` tells the app which
task is being asked and what is already selected for it; `selection` reports a toggle. Neither
carries a verdict: the app cannot know what the content expects, and the host is the one that
grades. Both are additive to v1 — no existing message changed shape, and each side already
ignores a message it does not know.

`MockAppFrame` refuses a mismatched major version. This message set is the entire host surface.

**`ready` is sent once, by the app, when it has mounted** — so the host has to exist first, which
is why the frame is mounted only inside the panel and why `init` is sent on the frame's `load`
rather than on the host's mount
(see [The frame is rendered after mount](#the-frame-is-rendered-after-mount-never-in-the-server-html)).
`init` is idempotent: it may be sent more than once, and an app re-entering help mode because of
it is harmless. Nothing in this set relies on the app re-announcing itself, so there is no
version bump here.

### Goals: one artifact for hint, evaluation and progress

Each app declares its **goals**, and a goal is an acceptance predicate over its own dataset rather than a hardcoded correct answer:

```js
MockApp.define({
  id: 'railway-12306',
  data: { services: [ /* … */ ] },
  goals: [
    { id:'fastest', prompt:'选择最快的车次。', accept:(el, d) => el.dataset.no === fastest(d) },
    { id:'fuxing',  prompt:'选择所有“复兴号”车次。', all:true,
      candidates:(d) => matching(d, (s) => s.fuxing), accept:(el) => el.dataset.fuxing === 'true' },
  ],
  mount(root, data) { /* render the app's own UI from data */ },
});
```

From that single declaration the runtime derives all three shared behaviours:

- **Evaluation** — the task is complete when every goal is satisfied. Evaluation must run app-side, because only the app has the data.
- **Progress** — `done / total`, reported to the host.
- **Hint** — highlight the candidate elements of the **first unmet goal**. This is why a completion path must exist for each answer: the hint is not a separate authored asset, it is the goal list read in order.

**`all: true` makes a goal a set, and three of B ➍'s six tasks need it.** 选择所有"复兴号"车次 asks for four
trains, and the blank behind it is a `multiple` one, which grading compares as an exact set. A goal
that completes on the first accepted tap cannot express that: the student taps one 复兴号, the goal
is done, the host is handed one train, and the answer is marked wrong with no way to add the rest —
the goal is already satisfied, so the other three taps go nowhere. With `all`, picks accumulate, the
goal completes only once every element `candidates` names has been picked, and the answer is those
picks joined by `、` — the separator a `multiple` blank stores with (`PICK_SEPARATOR`),
overridable per goal with `join`. Picked rows take the app's own `.done` class, the hint for a set
goal points only at what is still missing, and `reset` clears the picks with the goals.

**One tap credits every goal it satisfies, not just the first unmet one.** G49 is both the fastest
train and a 复兴号, so crediting only the first stole the tap: the set goal still listed G49 as
missing and could never be completed however many of the others were tapped.

This covers both shapes uniformly. A single-goal sequenced app (the ATM: card → PIN → amount → take cash) is an ordered goal list whose acceptance conditions encode the sequencing. And B ➍'s six tasks become six goals — a better design than modelling them as blanks in `TaskShell`, because the student answers them *against the app* rather than transcribing from a screenshot.

A mock app may also be a **pure stimulus with no goals** (a reference screen with nothing to do). `complete` is therefore optional, and such an app reports only tokens and lookups.

### The task is the host's, the screen is the app's

**A mock app renders its own screen and no questions at all.** B ➍'s HTML is a 12306 result list
and nothing else: no task text, no progress, no chrome. The tasks are the host's, and it asks them
**one at a time above the panel's controls**, from `stimulus.goals[].prompt` — the content's copy,
in the app's own goal order, rendered through `TokenizedText` like every other piece of L2
exercise text, so a word in a task is as look-up-able as a word in an instruction.

The content is the source rather than the `ready` payload that also carries the prompts, and for
the same reason grading reads it: the asked task and the graded answer cannot drift. The prompt is
the panel's title, so the accessible name of the panel is the task being asked.

| Where | Control | When | What it does |
|---|---|---|---|
| Top bar | `{x}` close | always | Dismisses the panel (ADR-0042: the close affordance is always visible). It is the only thing up there, and the bar has no rule under it |
| Bottom bar | `‹ Task 3/6 ✔ ›` | always | The paginator, left-aligned directly above the prompt: which task, how many, and a tick when this task is done. The worked example's label reads `‹ Task 1/6 (Example) ✔ ›`, because it is demonstrated rather than asked. Back always works; forward waits for the current task to be done |
| Bottom bar | The task's prompt | always | The task the student is on, as the panel's title, through `TokenizedText`. The machine translation of it sits under the L2 line when the L2's `display.translation` setting is on, exactly as under a task's instructions |
| Bottom bar | The worked example's note | the `given` example | Two sentences: UI copy saying the answer is prefilled (`msg.mock_app_example_prefilled`), then the goal's `note` saying why it is the only right one. The note is **content** (ADR-0045 §10), because it names this app's own facts. The prompt carries no 例 prefix — being prefilled is what identifies the example, and the note says so |
| Bottom bar | `{dictionary}` toggle | always | Help mode. Icon-only; while it is on, a primary banner heads the app frame — see [Help mode](#help-mode) |
| Bottom bar | `{bulb} Hint` | every task but the example | Highlights what the current task still wants. Withheld on the worked example, where the answer is already selected and a hint would point at it |
| Bottom bar | `Check answer` | until this task is checked | Grades **the selection** against the content: correct raises the correct toast and ticks the task; otherwise the incorrect toast is raised. It **disables** once pressed and re-arms when the selection changes — the shell's Check answers contract — and it never turns into Next |
| Bottom bar | `Next` | before the last task | The shell's bordered control, enabled once this task is done. Moves one task forward |
| Bottom bar | `All Done!` | the last task | The same bordered control in place of Next, enabled once the last task is done. Grades the whole task, records the attempt, and closes the panel |

The bottom bar reads top to bottom as *where the student is among the six*, *the task*, and *what
can be done to it*; the close control stays at the top, where a dismissal belongs and cannot be
confused with progress.

**The selection is the answer.** A tap on a train selects it, a second tap unselects it, and the
selected row is highlighted; every toggle is written into the linked blank as it happens. Check
answer grades that selection with the same `isBlankCorrect` the final grade uses, so a task can be
checked wrong — an empty selection, one train where the task asks for all of them, or a train
the task does not name. The app never reports a verdict, so a wrong pick is a real, checkable
wrong answer rather than something the app silently ignores.

**Selection is per task.** `focus` carries the picks, so moving on starts empty and coming back
restores what was answered. The `given` worked example is **included** rather than excluded: its
answer is pre-filled in the store, so the app opens ① with that answer already selected and the
paginator ticked — it is demonstrated, not performed. Its hint is withheld, and `goal.note` says
why the answer is the only one. Coming back to a finished task restores its selection and re-arms
Check answer, because the checked state belongs to the visit.

`given` is the one case where the stored blank cannot answer "did the student do anything": it is
*always* correct by definition, being pre-filled and unscored. So the per-task check grades the
selection against the blank's answer with the kind relabelled, while the final grade leaves `given`
alone as before.

**Both verdicts are toasts, and the button holds the state.** A correct check raises the correct
toast; a wrong one raises the incorrect toast instead of leaving muted text beside the button, so
the press is acknowledged the same way whichever way it went. Check answer disables either way,
so a wrong answer cannot be re-pressed without editing the selection; editing re-arms it. Mobile
has no toast stack, so there the toast is a pill over the panel — primary for correct, destructive
for incorrect — the same shape `SettingsDialog` uses.

Selecting a train the task does not name is a wrong answer, and so is checking with nothing
selected; both raise the incorrect toast and a disabled button. Before the selection model this
could not happen — the app only spoke when its own goal was satisfied, so every answer the host
ever saw was a correct one and the wrong path existed only as an early press.

Auto-advancing was the alternative and was rejected: advancing is the student's own signal that
they have finished with this task, and a header that moves while they are still reading the screen
takes the task away mid-read.

**Checking and moving on are separate controls, and each one is the state it reports.** Check
answer says whether the selection is right, and disables until the selection changes; Next — or
All Done! on the last task — is gated on the task being done, not on the press. A task is done
when its answer was checked correct, or, for the worked example, from the moment the panel opens;
editing the selection un-ticks it. The earlier design folded all three states into one button
(`Submit` → `Next ›` → `All Done!`), which meant a check could never be repeated without also
advancing, and a revisited task had no check control at all. The paginator's gated forward arrow
and its tick carry the same information, which is why the prompt is unmarked.

**This was missing, and it broke the task without breaking anything visibly.** `goal.prompt` was
rendered only inside the `status === 'failed'` branch — the fallback that turns the goals into
typed inputs — so a *working* mock app showed the student a 12306 screen and no tasks whatsoever.
The feature looked alive and asked nothing. The first fix printed all six as a list beside the
app; **that list is what the panel's one-at-a-time header replaced**, because six tasks and one
screen on a phone is a scrolling problem, and because a task that is not *being asked* is not
being done.

A goal is marked done by **either** message that reports it. The app posts `complete` and then
`progress`, and the host used to learn "this goal is done" only from the second — the same
message the handshake race described above could eat.

### Help mode

Help mode renders the app's words as tokenized text — **with lemmas but without ruby** — and tapping a token opens the same dictionary popup as everywhere else in the app.

**The host states the mode with a banner, and the app keeps its colours.** While lookups are
armed, a primary-coloured banner heads the app frame — inside it, so the app's content is pushed
down rather than covered — reading *Popup dictionary enabled*, the height of the Check answer
control, with a close control that turns the mode off again. Earlier the runtime put a
`mock-lookup` class on the app's root and each app repainted itself near-black with white text;
that is removed. The banner does the job the repaint was introduced for — "tap a word to look it
up" is visibly a different mode from "tap a train to select it" — without making every app style a
class the bridge never promised, and without a mock app losing the branding that makes it read as
the real product. The host owns the banner because it is host chrome: translated, and closer to the
control that toggles the mode.

The host remains the tokenization authority, consistent with the runtime-tokenization decision above. On entering help mode the app sends its tokenizable strings in one `tokenize` message; the host resolves them through the existing `/lemmatize-normalized/batch` pipeline plus `lemmatizeCache`, and returns a token map the runtime uses to wrap text nodes in spans.

Tapping a token sends `lookup` with the token text, its lemma, its rect and its sentence; the host renders **the existing `DictionaryPopup`** — not a lookalike. Its props are already exactly what the bridge carries (`token`, `l1Code`, `l2Code`, `position`, `context`, `onClose`, `apps/web/src/components/dictionary-popup.tsx:32`), so the work is a small popup-host provider, since the anchoring logic currently lives inside `TokenizedText` rather than in a provider. The token rect must be mapped from iframe coordinates to host viewport coordinates (frame offset + token rect).

Two details worth getting right:

- **Not every string is vocabulary.** Prices, times, train numbers and seat counts should not become tokens. The runtime auto-detects CJK text nodes and honours a `data-no-tokenize` opt-out.
- **Ruby is deliberately suppressed** in help mode; the token map carries `pronunciation`, the runtime simply does not render `<rt>`.

### The floor

The proof that this does not bloat is how little an app must write:

```html
<script src="/mock-apps/runtime.v1.js"></script>
<script>
MockApp.define({
  id: 'railway-12306',
  data: { services: [ /* … */ ] },
  goals: [ /* … */ ],
  mount(root, data) { /* render rows from data */ },
});
</script>
```

Beyond its own HTML and CSS, an app writes a dataset, a few predicates and a mount function. **Phase 0 should ship a "hello world" mock app** specifically to prove this floor before a real one is authored.

### Keeping the screen and the answer key from drifting

The host cannot verify a goal it cannot evaluate, so the cross-check happens at **authoring** time instead: each app declares its derived expected answers, and the validator compares them against the content answer key (see Authoring-Time Validation). A build cannot execute the app's JS, but it can compare two declared values.

### Authoring and supply-chain rules

- **A screen has to show the fact its task turns on, and it must not print the opposite.** ⑤ asks
  for 商务座 *without* 候补 and ⑥ for 卧铺 the same way, so a train whose berths are waitlisted has
  to print 候补 — and the one train the printed key excludes from ⑥ is excluded for exactly that
  reason. This screen printed `有票` next to K1275's 硬卧/软卧, which left the task unanswerable from
  the screen while the key still required the student to exclude it. The dataset now gives every
  seat class its own status and **derives** the goal flags from those statuses, so what the student
  reads and what the answer key holds cannot disagree.
- Mock apps are **code, not media**, so ADR-0043 does not apply to the HTML itself: it is committed, reviewed and served same-origin. This matters because these files will largely be LLM-generated — executable code shipping inside the app must be reviewed source in git, never fetched from a mutable URL at runtime.
- Media *inside* a mock app (photographs) still uses the asset host via `ASSET_BASE_URL`, but mock chrome and branding should prefer inline SVG/CSS so most apps remain genuinely one file.
- Third-party libraries loaded via `<script>`/`<link>` tags are permitted but must be **allowlisted and pinned**, or vendored. Each remote tag is a supply-chain surface, a runtime dependency, and an origin the sandbox CSP must explicitly permit.
- Mock-app text is **diegetic content** (a Chinese railway app is in Chinese) and does **not** belong in `translations.csv`. Host chrome — the help-mode and hint controls — does.

This is the highest-effort, lowest-reuse stimulus in the pilot and is scheduled last.

## Data Flow

1. Student opens **Study → Tasks** (`/[l1]/[l2]/tasks`), picks the textbook, and the unit → lesson → task TOC loads.
2. Student picks a task → task data loads and asset URLs resolve. Each text surface requests its own tokens through the batched queue and renders its plain-text fallback until they arrive.
3. `TaskShell` renders the stimulus (audio, printed vocabulary picture set, table, map, mock app) and the passage/dialogue via `TokenizedText`'s inline blank seam. A `pictureSet` a blank answers from draws no grid here — its pictures are opened at the blank — so the only picture set this step renders is one no blank answers from (E ➊/➋). A `mockApp` renders **only a launch button** here; the app itself mounts when the panel opens, and the host waits for its `ready` handshake there.
4. Student responds. Two shapes, one store:
   - **Blank tasks** — each `BlankField` writes to its slice of the task store. The token tree never re-renders.
   - **Mock-app tasks** — the app owns its own screen and reports the student's **selection**, which the host writes into the blank as it is toggled. The panel's bottom bar owns checking and moving on: **Check answer** grades that selection and disables until it changes, **Next** carries the student one task forward once the current one is done, and **All Done!** on the last grades the whole task. Help mode, hint and the task's own `focus` forward over the bridge from the same bar; the worked example arrives prefilled and done, with its hint withheld.
5. The attempt resolves — by the shell's **Check answers** for a graded task, **Mark as complete** for a written, self-check or read-only task, or the panel's **All Done!** for a mock-app task. The graded and mock-app paths call `store.submit()`; an explicit completion calls `store.recordChecked()`, because there is no verdict to grade. `gradeTask` runs locally for a graded task, and the attempt is recorded locally (ADR-0044). Correct/incorrect is shown — a toast per task, and the result banner for a graded or mock-app task; a written task has no verdict, so its completion is its own state and its **Save** button reports only the save.
6. **Self-check tasks have no step 5.** C ➌'s questions are answered in the head and revealed one at a time; there is no task-level check and nothing is graded. Checking the last one calls `store.recordChecked()`, which records a completion attempt so the TOC and picker can show the task as done (see [Self-check](#self-check)).

## States

- **Loading**: each text surface shows its plain-text fallback until its own tokens resolve, then re-renders with readings and blanks — see [Tokenization](#tokenization-runtime-per-surface).
- **Empty**: a unit with no tasks renders the lesson list only; a lesson with no tasks is not reachable.
- **Error**: a task whose audio or image fails to load still renders the text and blanks — a broken asset must never block the exercise. Pictures degrade to a labelled placeholder and a broken mock app falls back to the workbook screenshot. An **inline retry** on the failing stimulus clears the failure and re-requests it: pictures by bumping a cache-busting query, a mock app by remounting its frame, a recording by re-selecting the track. A `mockApp` fails in the **panel**, because that is where it loads: the panel shows the notice and Retry where the app was, and closing it leaves the launch button replaced by its fallback image (the original workbook screenshot) and typed answers, so the task stays answerable without the app.
- **A mock app's panel**: rendered only while open, so the app restarts on every open — and what it comes back holding is the task's stored selection, which is what `focus` carries. Its container is a bottom sheet below 768 and a centered dialog at or above, per SPEC-052 and ADR-0042. The shell shows **no Check answer** for these tasks, because the panel resolves them one task at a time; going back is the panel's paginator, and re-checking is what regrades. Which tasks are done lives in the panel's own memory, so it survives closing and reopening the panel but not leaving the task; the selections themselves survive everywhere, because they are in the store.
- **Offline**: **a task cannot be tokenized on web without the server** — there is no client-side tokenizer in `apps/web` — and its audio and images are remote in any case (ADR-0043). The textbook is therefore online-first, and offline is a **degradation, not a mode**: a previously-loaded task's saved answers remain readable and resumable from the local store (ADR-0044), and mobile renders tokenized text offline for Chinese via its dict-segmentation fallback. Media that fails to load degrades with an explicit notice rather than blocking the exercise.
- **Already attempted**: the previous answers are restored from the attempt; the verdict is not re-shown after a reload (it belongs to the session that submitted). Editing any blank clears the in-session verdict; **Check answers** regrades a graded task, and **Mark as complete** (idempotently) records a written one.
- **Saving a written task**: **Save** disables itself, shows a spinner and *Saving…*, flushes the sync outbox, then reads *Saved* with a check mark until the next edit. It records no attempt, so the task stays unresolved (no tick, Next still disabled) until **Mark as complete**.
- **Transcript**: available on every control whose recording has one, at any time — before, during and after answering. The dialog shows the lines tokenized and translated per the student's own settings, and scrolls; a recording with no transcript shows no button at all, so the affordance never promises text that is not there.
- **Resuming vs. first paint**: on web the task page is server-rendered, and ADR-0044's saved attempt exists only in the browser. So the HTML always shows an **unanswered** task, and the store adopts the saved attempt immediately after hydration — reading device storage while rendering made the first client render disagree with the server's HTML, which React answers by discarding the whole tree (the mismatch A ➋ shipped with: the server's `?` re-rendered as the saved `E`). Nothing is persisted before the attempt is adopted, so an empty store can never overwrite a saved one. A client-side navigation has no server HTML to disagree with and restores the saved answers on the first render.
- **Checked but incomplete**: checking is allowed; unanswered blanks are marked as such rather than silently graded wrong. A checked dictation item shows the sentence it was meant to be, which is the only place E ➊/➋ expose it (see [Transcript](#transcript)).
- **Self-check**: each question shows *Check answer*; revealing shows the model sentence and turns the control into *Hide answer*, and the reveal survives a reload as a stored response. Checking the last question marks the task complete; there is no task-level check or result banner.
- **Autoplay blocked**: audio requires an explicit tap; never autoplay.
- **Edge cases**: audio-less task with `type: listening` (validator flag); a `choose` blank whose bank has one remaining option; `given` blanks excluded from scoring; a task with zero blanks (pure `freeWrite`); a `mockApp` with no goals (pure stimulus — showing a check/completion affordance would be wrong); a `mockApp` whose bridge major version the frame cannot speak (refuse, fall back to the image); a very long passage (continuous scroll — no pagination, see Non-Goals).

## Phasing

> **Implementation status.** Phases 0–3 are implemented, and **all 28 tasks of unit 6
> are authored** — A ➊–➍, B ➊–➏, C ➊–➐, D ➊–➐, E ➊–➍. Every answer with a printed
> key line is cross-checked against it, and `validateBook` reports no errors.
>
> **C ➎–➐ landed on 2026-11-29** with the three stimulus kinds they need
> (`patternNotes`, `sectionMatch`, `roleplay`) and the `chat` blank that stores a
> role-play conversation's id. They add no media: ➎ and ➐ are text, ➏ replays ➌'s
> recording through ➍, so the asset manifest is unchanged.
>
> **Media is published and live.** All 107 keys the content needs — 47 audio and
> 60 images, 31 MB — are staged in the server data folder and uploaded to the shared host;
> every one was verified returning HTTP 200, including the percent-encoded workbook
> audio filenames. `ASSET_BASE_URL` already points there, so no further step was
> needed once the bytes landed.
>
> **Verified in a browser (web), 2026-09-12.** Web has now been rendered in Chromium
> and measured, at 1024, 1280 and 1440px: A ➊ (dot map, 10 labelled pins, 10-picture set), A ➍
> (cloze), B ➌ (two price tables + two banks), B ➍ (mock app frame, `0 / 6` progress
> and its hint control), C ➍ (dialogue), D ➋ (table), D ➏ (five note cards) and E ➊
> (picture set + boxed per-character dictation) all render, with no element past its
> column and no horizontal scroll on any page. That pass is what found the three web
> defects this spec previously could not see: the stimulus renderer missing nine
> kinds (A ➊ had no map), the instructions overflowing their container, and a
> task page hard-loaded from a URL returning 500 because the speech hook touched the
> Web Speech API during server rendering.
>
> **Still not verified:** mobile has **not** been rendered in a simulator — its audio,
> its WebView mock app and its native ruby path need a device; and web's Ruby is
> measured but its typography is a matter of taste.
>
> **No behavioural gaps remain** — see [Known Gaps Against This Spec](#known-gaps-against-this-spec).

- **Phase 0 — the spine.** Content schema + validator; `packages/textbooks` (types, task store, grading, asset resolver); the inline blank seam in `TokenizedText` on web and mobile (`extractInlineMarkers`, which extracts blanks and notes in one pass; `extractBlankMarkers` is the blank-only helper); `BlankField` + `WordBank`; `TaskShell` with **L2 tokenized instructions** and machine-translated L1; the **`Vocab` → `Study` rename** plus the `Tasks` nav entry on both platforms, `TextbookPicker` and `TextbookToc`; answer-key ingestion; `ASSET_BASE_URL`. Ship **one task end-to-end** — B ➋ is the recommendation (self-contained, global bank, exercises the highest-leverage primitive with no stimulus widget).
  **Withdrawn from this phase:** parent-owned tokenization with hold-until-ready. Each surface tokenizes itself and renders its plain-text fallback while loading; the batching queue already coalesces a task's texts. See [Tokenization](#tokenization-runtime-per-surface).
- **Phase 1 — stimulus widgets.** `AudioPlayer`, `PictureSet`, `DataTable`, `DialoguePassage`. Unlocks A ➋/➌, B ➊, C, D ➊.
- **Phase 2 — bespoke stimuli.** `ImageMap` (A ➊), then `MockAppFrame` + `mock-app-runtime.js` + a "hello world" mock app to prove the per-app floor (B ➍).
- **Phase 3 — writing lesson.** `DictationField` (wrapping `SpellCharInput`), `FreeWrite`, note-capture.
- **Phase 4 — conversation practice (2026-11-29).** ➎'s `PatternNotes`, ➏'s `SectionMatch`
  and ➐'s `RoleplayChat`, built on the `patternNotes` / `sectionMatch` / `roleplay`
  stimuli and the `chat` blank. The role-play reuses [AI Chat](115-ai-chat-roleplay.md)
  rather than adding a chat of its own ([ADR-0056](../adr/0056-textbook-roleplay-uses-ai-chat.md)).
- **Deferred**: **scoring** free-form conversation (corrections, fluency, error analysis).
  Conversation *production* is no longer deferred — ➐ produces it, unscored — and dialogue
  *cloze* (lesson C) always was the same blank primitive over a `dialogue` stimulus.

Audio was a from-scratch build: there was no audio-file playback path on either platform (web's `playAudio` in `use-speech.ts` is dead code with no callsite, mobile had no `playAudio` at all, Flask has no audio route, and there were zero audio files in either app). The web player is new. **Mobile deliberately did not add a dependency**: it plays through `expo-video`, which was already a dependency and already linked natively, avoiding a new development build. `expo-audio` is the better long-term home for audio-only playback; switching to it is a small, contained change (see `AudioPlayer.tsx`).

## Dependencies

- **ADR-0043** — asset hosting (`ASSET_BASE_URL`). Must be settled before any content file references an asset key.
- **ADR-0044** — exercise state model and attempt recording. Its local-only scope is superseded in part by ADR-0053; the store shape, void semantics and content-version rule here still stand.
- **SPEC-111** — task data sync and student recordings; owns the `record` stimulus D ➐ needs and the server copy of the state this spec keeps on the device.
- **ADR-0041** — the `notes` inline seam this feature's `blank` seam mirrors.
- **ADR-0045** — mock apps as sandboxed, self-contained HTML behind a frozen bridge; supplies the bridge contract, the sandbox and hosting rules, and the design-token carve-out.
- **ADR-0003** — UI not shared between web and mobile.
- **SPEC-066** — SRS review; source of `scoreTestResult` and the spell-mode box-sizing helpers. Reuse is one-directional: textbook results do not feed the deck (see Non-Goals). Note the other helper it suggested for script-variant acceptance, `scriptVariants`, does not handle Chinese and was replaced — see Grading.
- **ADR-0034** — Pro gating, if the pilot textbook is Pro-only.

## Resolved Decisions

All six questions this spec opened with were settled on 2026-09-11. Recorded here so they are not re-litigated:

| Question | Decision | Specified in |
|---|---|---|
| Instructions language | L2, rendered as **tokenized text**; L1 translation below, gated by the per-L2 `display.translation` setting | Instructions |
| Does textbook performance feed SRS? | **No** — a product decision, not phasing | Non-Goals, Grading |
| Attempt recording scope | **Local only** for now; no server-side exercise table or sync. **Revised 2026-11-24:** server sync + recordings moved to [SPEC-111](111-task-data-sync-and-recordings.md) / [ADR-0053](../adr/0053-task-data-sync-and-user-files.md) | Non-Goals, ADR-0044, SPEC-111 |
| Multi-book catalogue | Reached from **`Study` > `Tasks`**: the existing `Vocab` nav group is **renamed to `Study`** and `Tasks` is added **below `Review`** — no new top-level group, and not a bottom tab. Then a textbook picker, then the book's own full TOC list; opening a task shows a docs-style collapsible TOC of units → lessons → tasks **on the right**, beside the task | Navigation and Information Architecture |
| `expectedLength` semantics | Circled numerals are **question indices** for answer-key lookup, **not** length hints. `expectedLength` defaults to `answer.length` and is set explicitly only for dictation (E ➊/➋), where the workbook prints one box per character | Schema rules #4 |
| Pagination | **Not needed** — long passages render as one scrolling block | Non-Goals |

## Open Questions

1. **Mock app accessibility.** ADR-0045 leaves keyboard and assistive-technology behaviour unspecified for a mock app rendered inside a frame. It will have to be specified per app rather than inherited from the host.
2. **Second-textbook picker behaviour.** The picker is currently a single-item screen. Its shape once a second book exists (level grouping via the existing `SCALES` registry, ordering, licensing) is unaddressed.

## Known Gaps Against This Spec

**None**, apart from the live-render check noted below. Every requirement this spec states
is implemented, and the two pieces of behaviour it previously listed as outstanding have
been either built or removed by decision rather than left ambiguous: `InlineImageSlot` is
rendered, the mock app's dataset agrees with the printed key, and the hold-until-ready
requirement was withdrawn in favour of the plain-text fallback described under Tokenization.

What is deliberately not built is in [Non-Goals](#non-goals) — *scored* conversation,
SRS integration, pagination, an authoring UI — and what is unsettled is in
[Open Questions](#open-questions).

The three tasks added on 2026-11-29 carry one honest caveat rather than a gap: ➎, ➏ and
➐ pass `validateBook`, both shells render them, and the shared logic is unit-tested, but
they have **not** been rendered in a browser or a simulator against a live Flask server
(➐ needs one, and a Pro account). That check is listed under
[Live verification](#verified-not-assumed) as outstanding work, not as built behaviour.

### Verified, not assumed

Stated so the gaps are not read as a general disclaimer: the answer key is
machine-checked against every authored answer in the 19 tasks that have one;
`validateBook` reports no errors over the whole unit; every asset key the content
references is declared in the manifest and present on disk; the test suite passes and
`tsc` is clean for web, mobile, textbooks and utils. The 85 keys published during the
pilot were each verified returning HTTP 200 from the shared host, including
percent-encoded workbook audio filenames.

**That claim was never re-checked as the unit grew, and for a while it did not hold.** A HEAD
request over all 107 declared keys found **14 missing** — B ➌'s eight seat photographs
(`b3-g41-*`, `b3-k1275-*`) and B ➎'s six illustrations (`b5-illustration-*`). All 14 existed in
the local `zerotohero-server-data/interactive-textbook/` folder and had never been uploaded: an
author added the images and the content that references them, and the publish step under
[Where media lives](#where-media-lives-and-the-one-step-to-publish-it) was simply not run.

**Published 2026-09-12.** The documented `rsync` was run — its dry run listed exactly those 14
files and *no* `>f` lines, so nothing already live was touched — and the sweep now returns
**107 / 107 HTTP 200**, with sampled `GET`s returning `image/jpeg` at byte counts matching the
local files.

The lesson is not the upload but the silence. Nothing broke loudly, because a missing picture
degrades to a labelled tile with an inline retry — the designed behaviour, and the reason this
survived a spec section that said the opposite, a measured web pass, and the user report that
finally surfaced it (*"all images in B ➌ are broken"*). The manifest test proves content and
manifest agree, but nothing checks the **host**, so a declared-but-unpublished key stays
invisible until someone looks at the page. A checker (`HEAD` every declared key, non-zero exit
on a miss) would have caught it in the publish step itself; it is not built, so treating the
sweep as part of publishing remains a manual habit.

The task type labels are verified the same way: `task-types.test.ts` reads
`translations.csv` and fails if any type's `label.<type>` row is absent or empty in any
of the 18 locales, so an icon without an accessible name cannot ship quietly.

**B ➊'s emoji are verified by test** (`data-table.test.tsx`): the six glyphs render beside the
cells, none of them inside a tokenized element, and the row's own text is still letter-first.

**Blank tap targets are measured in a browser**: B ➌'s unanswered blanks are **48×24**, and a
filled one grows with its answer (60×28 for `商务座`), where before the fix every empty blank was
48×2. `blank-field.test.tsx` asserts the classes that produce that height, since jsdom does no
layout — the measurement above is what a browser is for.

**Multi-pick highlighting is verified in a browser and by test.** In B ➌, picking 硬卧 leaves it
with the primary border and tint; picking 软卧 as well leaves **both** highlighted and the blank
reading `硬卧、软卧`; tapping 硬卧 again un-marks it and leaves 软卧. `blank-choice.test.tsx` asserts
the same from the tile's `aria-pressed`, and fails against the old whole-string comparison with
*no* tile marked once two picks are held — the reported symptom.

**B ➌'s dialog flow is verified in a browser and by test.** In the browser: tapping ② opens the
four classes with their photographs under the title *Please select an option.*; tapping 商务座
closes the dialog and the blank reads 商务座; tapping ③ opens the same dialog for K1275, where two
picks (硬卧, 软卧) leave it open and the blank reading 硬卧、软卧, and Confirm closes it with the
answer intact. The tables render their photographs as column headings with the class tokenized
under each, and B ➌ renders **no pool** below the task. `blank-choice.test.tsx` states the same
without a browser, including that a single answer has no Confirm button.

**The blank's own gestures are verified in a browser on B ➊**: a tap selects, a second tap keeps
it selected, a filled blank survives a tap, filling from the pool leaves the selection on the
blank that was filled, and every empty blank reports empty text (no placeholder inside it).
Covered by four tests in `blank-field.test.tsx` as well, one of which opens C ➊'s given ① cell
and proves the picture dialog marks its A as picked — not eliminated — and prints the
prefilled-example note under the title. `blank-choice.test.tsx` also proves a given *bank*
dialog keeps `msg.please_select_option` as its heading and prints the same note, with its answer
still eliminated.

**The pools are verified in a browser for all four behaviours.** Words are struck as they are
placed and not before — including on A ➍ (1), whose four `given` answers are in the store from
the first render and strike nothing — with `allowReuse: true` on (4) making no difference to
that. Removing one reading by hand reproduces the reported state and the three glyphs still sit
at 297..317, where they were 290..310 before the alignment fix. **The option pools are also
verified by test.** In the browser, A ➍'s pool renders
as text rather than as buttons (a `DIV` per option, no control), and its words are tokenized:
tapping 舒 in the pool opens the dictionary on 舒服 [shū fú]. C ➍'s `choose`-backed pool still
renders as buttons with `aria-pressed` and keeps the "Please select an option" hint, so the two
shapes coexist as intended. `word-bank.test.tsx` asserts against the real content that A ➍
prints five three-word pools, that each sits inside the passage whose blanks it answers rather
than in a list at the bottom, that the options are not controls, and that their words reach the
DOM through `TokenizedText`.

**Transport scoping is verified in a browser**: on A ➍, with all five players showing
`0:00 / 0:00` and disabled, pressing the first passage's play button leaves the other four at
`0:00 / 0:00` and disabled while the first runs `0:01 / 0:21` — measured by reading each
player's range value, disabled flag and time label. Before the fix all five read the same
position and duration. `audio-player.test.tsx` states the same thing without a browser, and
fails against the unscoped transport.

**The caption is verified as a look-up in a browser**, on both surfaces the tile appears
in — the printed reference grid (E ➊/➋) and the choice dialog: tapping a word opens the
dictionary with the token's entry, the answer does not change, and the popup stays
interactive inside the modal (its controls are hit-testable, so a nested Radix layer is not
swallowing pointer events); tapping the picture still fills the blank with its letter and
closes the dialog. `picture-option-tile.test.tsx` covers the same split without a browser:
the pictured tile's caption is tokenized, it is not inside the pick button, tapping it does
not call `onPick`, and the picture still does. The word-option shape has its own tests
there: the word is tokenized *inside* the one bordered tile, a tap on it does not pick, and
a tap on the tile still does; `blank-choice.test.tsx` pins the same for B ➋'s real word
bank.

**The dialog-only rule is verified by test.** `picture-set.test.tsx` renders C ➊, finds no
picture on the page at all, then taps ② and asserts the dialog lists the four options in
order. It also renders E ➊'s printed set and finds no control and no selection hint in it.
The shipped-book test pins the only sets the unit still prints to `E.t1/vocab` and
`E.t2/vocab`, so a set a blank answers from cannot quietly return to the page.

**No picture is cropped, and that is pinned by test.** `picture-option-tile.test.tsx` asserts
the dialog/reference tile's image is `object-contain` (not `object-cover`),
`data-table.test.tsx` asserts it for B ➌'s column photograph, and `blank-field.test.tsx` asserts
it for B ➎'s inline slot. The boxes themselves are unchanged — the tile keeps its uniform 4:3
area and the table/slot keep their printed sizes — so the check is about the picture fitting
whole inside its box, not about the layout moving.

**The picture-choice flow is verified in a browser, on both printings**: tapping a map
cell opens the dialog, picking fills the letter and closes it, tapping the given letter
again clears it, the numbered rows and table cells render as compact cells, and an
in-passage slot still shows its illustration once filled. The map anchors are verified
against the image itself — the bracket glyphs were detected, the gap between them
measured (all ten came out 71–79 image px, which is the printed spacing), and the cells
then drawn onto the map to confirm each one lands in its bracket.

**Rendering is verified by measurement, not by eye.** The web pass above reads
`getBoundingClientRect`, `scrollWidth` and `clientWidth` per page rather than trusting a
screenshot: the overflow fix was accepted only when the overflowing-element count went
from 10 to 0 on the reported page, and the same check was then run over eight more
tasks at three viewport widths. The same harness is what produced the measurement
behind ADR-0039's corrected note about an adjacent-ruby run being unbreakable.

A written task (D ➎ ➏, E ➍) has no verdict to report: **Mark as complete** carries the
completion and **Save** carries the save (*Saving…* → *Saved* ✓), and no result banner is
rendered, so written work is never presented as `0 / 0`. D ➐ also requires its own take
(SPEC-111). C ➌ shows no Check answers at all — it asks
for no answer — and its completion is recorded when the last of its three answers has been
checked.

The mock-app answer check found two real defects the moment it ran, both now fixed: G871
was flagged 复兴号 though its row carries no such tag, and D11 was missing from the
dataset entirely. The sleeper question also needed a fact the dataset did not model — it
asks for berths that are *not* 候补, so `sleeper` (the 铺 badge) and `sleeperAvailable`
(what the question asks) are now separate fields; Z281 and K1275 show the badge with
waitlisted berths and so do not answer the question.

**Audio playback was the one thing nothing had ever started.** The measurement pass
above never pressed a play control, and the first report of it — A ➋'s buttons producing
no sound — found why: playback is owned by one provider per task, and that provider was
handed `task.audio[]` alone. A key declared on a blank, a table row or a passage had no
URL, so the effect returned before reaching `play()`, while the control still flipped to
its "playing" state and read as a dead button rather than a broken one. A ➊, the only
task with a task-level row, was the only task that could play anything. Both clients now
derive their track set from `audioTracksIn(task)`, and each declaration level is covered
by a test pressing the control the widget actually renders — the task row (A ➊), a blank
(A ➋), a table row (A ➌) and a passage (A ➍). All four fail against the old wiring. The
URLs themselves are live (above), so what remains unconfirmed is one step: that a browser
in front of a person produces sound.

**Hydration is now verified in a real browser, both ways round.** A saved attempt in
`localStorage` is the precondition — the server has no access to it — so a task the
student had answered loaded as an unanswered page and the client's first render already
had the answers. React reported `Hydration failed because the server rendered text didn't
match the client` and discarded the tree; regenerating it is also what produced the
`Encountered a script tag while rendering React component` warning that appeared with it,
since the recovery render recreates Next's inline flight-data scripts. Measured in
headless Chromium: with a saved attempt seeded, that page reported 1 hydration failure and
1 script-tag warning before the fix and **0 and 0** after, with the answers still restored
(② E, ③ D, ④ E, ⑤ B, ⑥ G, ⑦ F). A ➊/➌/➍ are clean in the same harness, and the
server-render-then-hydrate path is covered by `task-provider.test.tsx` rather than by
inspection.

**The transcripts are verified against their sources, and one page in a browser.** The 29
recordings the workbook's Audio Transcript booklet covers were transcribed from it, matched
to files **by city/speaker rather than by position** (the booklet's order is not the audio
row's); the other ten are derived mechanically from text already in the lesson JSONs by
filling each cloze blank from its bank, so the transcript cannot disagree with the exercise
it belongs to. `scripts`-free one-off derivation aside, nothing was transcribed by ear.
`validateBook` reports no errors over the unit — every transcript is non-empty, carries no
blank marker, and no recording carries two different transcripts.

The web dialog and control are covered by `transcript-dialog.test.tsx`, which asserts the
transcript reaches the DOM through `TokenizedText` rather than as a string (a blob would
pass a text assertion and still not be the feature), that a conversation keeps its
speakers, that a translation arrives in **one** request for the whole transcript, that the
transcript segment is absent for E ➊'s dictation recordings (and present for 六D ➍-v2.mp3, which
D ➍ declares and D ➎ reuses), that play
and transcript share the one pill rather than standing loose, and that a numbered row
prints number → control → blank.

**The illustration gutter is verified in a browser, at three widths.** B ➎ was rendered in
headless Chromium at 600, 768 and 1280px: 插图一 shows its worked-example picture rather
than the letter, each tip's box sits in the right margin from 768 up and stacks under its
paragraph at 600, and no page produced horizontal overflow. An empty slot still reads as a
box ("Tap to choose a picture"), so a tip the student has not answered keeps the space its
picture will take. The split is covered without a browser by `trailingIllustrationSlot`'s
tests, which pin the two negatives — a trailing bank blank and a mid-sentence slot both
stay in their line.

**The dialog-bank pass is verified in a browser.** On B ➏ at 1280px, tapping ② opens the A–G
statement bank at the blank with no pool below the article; picking B closes it, and ③'s dialog
shows B dimmed and struck through while the other six options stay active. B ➋'s four-word bank
opens the same way, and an empty dialog-backed blank carries a caret with no pool anywhere on the
page. B ➏'s ① chip opens the same bank read-only — **keeping the bank's normal heading** and
adding the prefilled-example note below it, every tile inert (a word option is `aria-disabled` so
its word stays lookable), A dimmed and struck as eliminated — and tapping another option changes
nothing. A **picture** worked example keeps its type's heading too, but shows the prefilled picture
as *picked* (the student opened it to see that picture, so eliminating it would hide it) with the
same note under the heading. Every choice dialog therefore reads as one heading plus, when the
answer is prefilled, one muted sentence — no heading names the answer. The pool's own
gesture survives for content that does not opt in, and is pinned by a fixture in
`blank-field.test.tsx`, because no shipped bank uses a pool any more.

**C ➌'s self-check pass is verified in a browser.** All three questions render a *Check answer*
control on its own line and no input; revealing the first shows its model sentence (tokenized)
and turns the control into *Hide answer*; checking all three stores the reveals
(`b1`–`b3` = `'1'`) without recording an attempt. The end of the task then offers *Mark as
complete* and a disabled **Next**; marking it complete records one attempt with
`complete: true`, turns the button into *Completed*, enables **Next**, and Next moves to C ➍ —
the book's TOC shows C ➌ ticked and lesson C at `1/4`. A graded task's **Next** behaves the
same way around Check answers (C ➍: disabled, then enabled), and the last task (E ➍) shows no
Next at all. A read-only task (E ➌) offered an enabled Next with no Check answers when this pass
was run; that
is no longer the behaviour — see the next paragraph.

**Read-only tasks were given Mark as complete afterwards, and that control is covered by a
component test rather than a browser pass (2026-11-24).** D ➍'s read-along and E ➌'s model post
now resolve the way C ➌ does: *Mark as complete* (→ *Completed*) beside a **Next** that stays
disabled until the attempt exists, because the ungated Next left both tasks permanently unticked
in the TOC. `task-shell.test.tsx` renders both tasks and asserts the control labels, the disabled
Next, one `complete: true` attempt carrying no blanks, the idempotent second press, the move to
D ➎, and that a graded task (C ➍) still shows Check answers with no Mark as complete and no Try again. No
browser pass has been run over the read-only controls since the change.

**The two task controls are verified by test (2026-11-26).** `task-shell.test.tsx` renders C ➋ and
proves Check answers disables once it grades and comes back when the answer changes, and renders
E ➍ to prove Save reads *Saving…* while it works, then *Saved* with no result banner, and returns
to Save after an edit. The 400 ms floor is waited out rather than mocked, so the test exercises
the same state transition a student sees.

**The mock-app panel's controls are verified by test (2026-11-28).** `mock-app-frame.test.tsx`
renders B ➍ and proves: the `‹ Task 1/6 (Example) ›` paginator sits above the prompt and the
controls under it, and its suffix appears only on the worked example; the worked example is
prefilled (`b1 = G49`), ticked from the outset and explained with both
the UI sentence and the content note, with no Hint; Check answer raises the correct or the
incorrect toast and disables after a press, re-arms on a selection change, and re-arms when a done
task is revisited; Next and All Done! are gated on the
task being done and All Done! records the attempt (`complete: true`, 5 / 5); `focus` carries the
example's prefilled answer back to the app; the prompt's translation appears only when the
display setting is on; the help-mode banner heads the app frame, sits inside it above the
frame, and its close control turns the mode off; and a text-only bank lists one row per option,
with a bordered marker as the only pick control and the statement tokenized outside it, so a
look-up cannot answer (the lettered B ➏ row and the unlettered B ➋ check box are both covered). The runtime's `mock-lookup` repaint was removed
in the same change — the banner is now help mode's only marker, and the app keeps its own colours.
No browser pass has been run over the redesigned panel, and mobile's
WebView panel has no component test (it needs a device, as above).

The C ➌ pass also caught a real load failure on read-only tasks: `expandAcceptedVariants` returns
the task **synchronously** when there is nothing to convert (E ➌ has no `blanks`), and the task
provider called `.then` on that value — "*… then is not a function*". Both providers now
normalise it with `Promise.resolve`, and `task-provider.test.tsx` renders a no-blank task.

**D ➋'s drag list is verified in a browser.** The page renders no table header: five rows, four
grips and one inert grip on the pinned 路线, the description pickers at the end of each row. The
authored order positions 运营时刻 and 买票、支付 in the wrong slots, so checking it tints those two
red and the other three (including the given 路线) green — with descriptions unanswered the banner
reads *Incorrect 2 / 8* while the row colours still follow the slots alone. Moving 买票、支付 up
twice and 运营时刻 down once, then checking, tints all five green (*Incorrect 4 / 8*, the four
descriptions still being empty). A synthetic drag confirms the whole-row drag image is the row
element and that hovering previews the landing slot without writing: 买票、支付 leaves slot 4 for
slot 3 (dashed, dimmed, 站台 moving down) and only the drop writes `b7 = 3` / `b5 = 4`; cancelling
restores the stored order. Reordering by ArrowUp/ArrowDown on a focused grip rewrites the
positions, and the mobile drag path is the same `moveRow` behind a `PanResponder`.

What has **not** been verified: any part of the mobile app — no screen of this feature
has been rendered in a simulator, so mobile audio, the WebView mock-app frame, the native
ruby path, the `isMd` gutter layout and the dialog's compact label tile are unchecked — and,
on web, that playback is audible rather than merely dispatched to a media element.

