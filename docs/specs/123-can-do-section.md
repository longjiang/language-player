# SPEC-123: Lesson Can-Do section

## Metadata

- **Spec ID**: SPEC-123
- **Feature**: A **Can-Do** section on the last task of every lesson — the line that says the
  lesson is finished, then the workbook's CAN-DO statement in a card, on web and mobile
- **Status**: implemented
- **Created**: 2026-12-02
- **ROADMAP Phase**: Phase 5: Content Features
- **Depends on**: [SPEC-095](095-interactive-textbook.md) — the lesson/task content model and the
  task shell the section attaches to; [SPEC-121](121-focus-on-form-chips.md) — the section
  styling and the "before the controls" placement it mirrors
- **See also**: [SPEC-114](114-tokenized-dictionary-surfaces.md) — the tokenized text both lines
  use; [ADR-0057](../adr/0057-content-version-gate-compatibility.md) — why adding content fields
  does not bump the content version

## Why

The workbook prints one **CAN-DO statement** per lesson — 能听懂日常交谈中关于交通出行的问题和介绍
for 六A — and it is the whole point of the lesson: it is what the student is meant to be able to
do afterwards. SPEC-095 already carries it on `LessonMeta`, but there is no lesson page to print
it at the top of; today it appears only in the book's table of contents, before the student has
done any of the work.

A student who finishes 六A ➍ — the lesson's last task — has just met that objective and never
sees it. This spec hands it back at that moment: a short completion line naming the lesson, then
the statement itself in a card, styled as the **Focus on Form** section is.

## Non-goals

- **No progress of its own.** The section records nothing, scores nothing and unlocks nothing; it
  is a statement of what the lesson taught.
- **No new endpoint or fetch.** Both lines are authored content on the lesson, already in the
  book the task page loads.
- **No lesson page.** A `/[l1]/[l2]/tasks/<book>/<unit>/<lesson>` route is still the follow-up
  SPEC-095 records; this section is what the last task shows in its place.
- **No per-locale authoring.** The L1 line under each Chinese line is machine-generated, exactly
  as SPEC-095's instructions and SPEC-121's chips are.
- **No gating on completion.** The section is part of the last task, not a reward that appears
  after a button press — see [When it appears](#when-it-appears).
- No celebration animation, modal, badge or sound.

## Data model

The statement already existed; this spec adds the line that introduces it.

```ts
export interface LessonMeta {
  // …
  /** The workbook's CAN-DO statement for the lesson. */
  canDo?: string;
  /**
   * The L2 line printed above the CAN-DO statement at the end of the lesson.
   */
  canDoIntro?: string;
  tasks: Task[];
}
```

`canDoIntro` is **authored per lesson** rather than templated from the letter. The workbook labels
lessons 六A–六E, so the sentence carries the unit's own numeral (`六`) as well as the letter, and a
second unit must not have that numeral computed wrong at render time. It is content, like `canDo`
itself.

| Lesson | `canDoIntro` | `canDo` |
|---|---|---|
| A | 你已经学完了六A！本课的学习目标是： | 能听懂日常交谈中关于交通出行的问题和介绍。 |
| B | 你已经学完了六B！本课的学习目标是： | 能看懂关于交通出行内容的一般性介绍或短文故事。 |
| C | 你已经学完了六C！本课的学习目标是： | 能询问交通出行的情况，回答关于交通出行的有一定复杂度的问题。 |
| D | 你已经学完了六D！本课的学习目标是： | 能比较流利地介绍自己的出行情况。 |
| E | 你已经学完了六E！本课的学习目标是： | 能写出一段话简单分享自己的出行经历和感受。 |

### Which task carries it

`isLastTaskOfLesson(book, taskId)` in `packages/textbooks/src/loaders.ts` owns the rule, so web and
mobile cannot disagree about where a lesson ends. It resolves the unit and lesson from the task id
(`lessonForTask`) rather than taking a bare lesson id, because a lesson letter is only unique
within its unit.

| Lesson | Last task |
|---|---|
| A | A ➍ `tblt-hsk4.u06.A.t4` |
| B | B ➏ `tblt-hsk4.u06.B.t6` |
| C | C ➐ `tblt-hsk4.u06.C.t7` |
| D | D ➐ `tblt-hsk4.u06.D.t7` |
| E | E ➍ `tblt-hsk4.u06.E.t4` |

## The section

```
Can-Do                                            ← h2 (title.can_do)
你已经学完了六A！本课的学习目标是：                  ← intro, tokenized
You have finished 六A! This lesson's objective:    ← machine translation (display setting)
┌──────────────────────────────────────────────┐
│ 能听懂日常交谈中关于交通出行的问题和介绍。         │  ← statement, tokenized, in the card
│ Be able to understand questions and …         │  ← machine translation (always)
└──────────────────────────────────────────────┘
```

1. **Heading.** An `h2` reading **Can-Do** (`title.can_do`), set as a section heading like Focus on
   Form's — larger than body text, with space under it.
2. **Intro line.** `canDoIntro`, tokenized so any word opens the dictionary, with its machine
   translation underneath **when `display.translation` is on** — the instruction rule (SPEC-095 §
   Instructions), the same switch the Focus on Form instruction follows.
3. **Card.** The statement (`canDo`) tokenized, inside a bordered surface on the card background
   (`rounded-lg border border-border bg-card p-3`) — the grammar card's shape. Its translation is
   always shown, as a grammar chip's is: the card *is* the explanation, not a line of instructions.

Both lines are L2 content, so both are tokenized with everything else in the task and any word in
them opens the dictionary (SPEC-114).

The translation is into the **learner's L1**, not English: the interface language is one of 18
(AGENTS.md § Internationalization), and a learner reading Chinese with a Japanese interface must
get Japanese under the statement. For an English interface it is English.

### When it appears

On the last task of every lesson, and only there — the other 23 tasks render nothing, so their
pages are unchanged.

It is **not** gated on the last task having been resolved. The section is the lesson's summary, and
"you have finished 六A" is the frame the student reads it in; hiding it until they press Check
answers or Mark as complete would make the statement a reward rather than the closing page of the
lesson. The controls that resolve the last task still come after it, so the section never hides the
buttons.

### Placement

After the task's body and its **Focus on Form** section, and **before the controls** — the order
SPEC-121 established, so Check answers · Mark as complete · Save · Next stay the last thing on the
page and the verdict banner travels with them. A ➍ is the one task that carries both sections, and
the order there is: stimulus → Focus on Form → Can-Do → verdict → controls.

## States

- **Lesson has no `canDo`** — the section is absent rather than a heading over an empty card.
- **Lesson has no `canDoIntro`** — the heading and the card still render; only the intro line is
  skipped.
- **Translation pending or failed** — that line is absent; the L2 text is always shown. An echo of
  the source is treated as a failure, never printed twice (the same rule as SPEC-121).

## i18n

One new key, all 18 locales: `title.can_do` (English **Can-Do**; zh-Hans 能力目标, ja できること,
de Kann-Ziele, …). The two L2 lines are **not** keys: they are course content on `LessonMeta`,
translated at read time like a task's instructions.

## Deviations recorded

1. **SPEC-095 prints the CAN-DO statement "at the top of the lesson", and there is no lesson
   page.** The book's table of contents shows it under each lesson; this section is the same
   statement at the end of the lesson's last task, which is the only surface a student actually
   lands on. SPEC-095 § *A lesson* now points here for the second placement.
2. **The statement's translation is always shown while the intro's is gated.** They are different
   kinds of line: the intro is instructional prose (support under content), the card is the
   objective itself (the content). SPEC-121 draws the same distinction between its instruction and
   its chips.

## Acceptance criteria

1. The last task of each of 六A–六E renders a **Can-Do** section after its body and Focus on Form
   section and **before its controls**; every other task renders none.
2. The section shows the `title.can_do` heading, the lesson's `canDoIntro` tokenized with its L1
   translation when `display.translation` is on, and the lesson's `canDo` tokenized in a card with
   its L1 translation underneath.
3. A lesson with no `canDo` renders nothing; a lesson with no `canDoIntro` renders the heading and
   the card only.
4. `isLastTaskOfLesson` resolves exactly the five tasks listed above, and refuses a task id that
   names a lesson it does not belong to.
5. The section is present on web and mobile, from the same rule and the same content.
6. `npx turbo typecheck` passes; `npm run build:check -w apps/web` passes;
   `packages/textbooks` tests pin the five intros and the last-task rule.

## Implementation notes

| Piece | Path |
|---|---|
| Model | `packages/textbooks/src/types.ts` (`LessonMeta.canDo`, `canDoIntro`) |
| Last-task rule | `packages/textbooks/src/loaders.ts` (`lessonForTask`, `isLastTaskOfLesson`) |
| Content | `packages/textbooks/src/content/tblt-hsk4/u06/lesson-{a,b,c,d,e}.ts` |
| Web section | `apps/web/src/components/textbook/can-do-section.tsx` |
| Web wiring | `apps/web/src/components/textbook/task-shell.tsx` |
| Mobile section | `apps/mobile/components/textbook/CanDoSection.tsx` |
| Mobile wiring | `apps/mobile/components/textbook/TaskShell.tsx` |
| Tests | `packages/textbooks/src/can-do.test.ts`, `apps/web/src/components/textbook/task-view-can-do.test.tsx` |

Decisions worth knowing:

- **The rule lives in the package, not in each shell.** Both apps load the book, so both could
  compare `task.id` with `lesson.tasks.at(-1)` themselves; doing it once is what stops the two
  surfaces drifting on where a lesson ends.
- **`canDoIntro` is content, so it does not bump the content version.** ADR-0057's gate exists to
  protect saved answers against changed blanks; adding a lesson-level string changes no blank.
