/**
 * Content validation (SPEC-095).
 *
 * Every content file must survive this before it ships: a blank with no answer,
 * a bank that disagrees with its answers, or a marker with no matching blank
 * would otherwise surface as a broken exercise in front of a student.
 *
 * Findings are `error` (must fix) or `warning` (probably a mistake).
 */

import { extractBlankMarkers } from '@langplayer/utils';
import { answersForKeyIndex, answersForKeyLabel } from './answer-key';
import { isBlankScoreable, normalizeAnswer } from './grading';
import { recordingSlotsIn } from './recordings';
import { assetKeysIn, inlineBankIds, pictureSetsIn, recordingsIn, tasksIn, textsIn } from './types';
import type { BookMeta, LessonMeta, Task } from './types';

export type IssueLevel = 'error' | 'warning';

export interface ValidationIssue {
  level: IssueLevel;
  /** Where the problem is, for a useful message. */
  taskId?: string;
  blankId?: string;
  message: string;
}

export interface ValidationOptions {
  /**
   * Relative asset keys that exist. When supplied, audio and image references
   * are checked against it; omit to skip the check.
   */
  assetKeys?: Set<string> | string[];
}

function assetKeySet(options?: ValidationOptions): Set<string> | null {
  if (!options?.assetKeys) return null;
  return options.assetKeys instanceof Set ? options.assetKeys : new Set(options.assetKeys);
}

/**
 * Every blank reference in a task, in order.
 *
 * A blank can be referenced two ways: an inline `{{bN}}` marker in any text
 * field, or an entry in a `numberedBlanks` stimulus (the picture-set tasks print
 * `① ___ ② ___` rather than embedding blanks in a sentence).
 */
function markerIdsIn(task: Task): string[] {
  const ids = textsIn(task).flatMap((text) => extractBlankMarkers(text).markers.map((m) => m.id));
  for (const stimulus of task.body) {
    if (stimulus.kind === 'numberedBlanks') ids.push(...stimulus.ids);
    if (stimulus.kind === 'imageMap') ids.push(...stimulus.pins.map((pin) => pin.blankId));
    if (stimulus.kind === 'mockApp') ids.push(...stimulus.goals.map((goal) => goal.blankId));
    if (stimulus.kind === 'dictation') ids.push(...stimulus.ids);
    if (stimulus.kind === 'freeWrite') ids.push(stimulus.blankId);
    if (stimulus.kind === 'noteCards') {
      for (const card of stimulus.cards) {
        ids.push(card.blankId);
        if (card.headingBlankId) ids.push(card.headingBlankId);
      }
    }
    if (stimulus.kind === 'orderList') {
      for (const item of stimulus.items) {
        ids.push(item.blankId);
        if (item.descriptionBlankId) ids.push(item.descriptionBlankId);
      }
    }
  }
  return ids;
}

/** The key item a blank is checked against: explicit `keyIndex`, else its id. */
function keyIndexFor(blankId: string, keyIndex?: number | null): number | null {
  // `null` is an explicit opt-out: the key says nothing about this blank.
  if (keyIndex === null) return null;
  if (keyIndex !== undefined) return keyIndex;
  const n = Number(blankId.replace(/^b/, ''));
  return Number.isFinite(n) ? n : null;
}

export function validateTask(task: Task, options?: ValidationOptions): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (level: IssueLevel, message: string, blankId?: string) =>
    issues.push({ level, taskId: task.id, blankId, message });

  if (!task.id) add('error', 'Task has no id.');
  if (!task.number) add('error', 'Task has no display number (e.g. ➋).');
  if (!task.instructions?.trim()) add('error', 'Task has no instructions.');
  if (task.sourcePage === undefined) {
    add('warning', 'Task has no sourcePage, so it cannot be audited against the workbook.');
  }

  const blanks = task.blanks ?? {};
  const banks = new Map((task.banks ?? []).map((b) => [b.id, b]));
  const pictureSets = pictureSetsIn(task);

  // ── Recording slots (SPEC-111) ──
  const slotIds = new Set<string>();
  for (const slot of recordingSlotsIn(task)) {
    if (slotIds.has(slot.slotId)) {
      add('error', `Two record stimuli share the slot "${slot.slotId}" (${slot.where}).`);
    }
    slotIds.add(slot.slotId);
  }
  // A self-check question is answered in the head and a scoreable blank is graded;
  // a task mixing them would either submit what it cannot grade or never complete.
  const hasSelfCheck = Object.values(blanks).some((blank) => blank.kind === 'selfCheck');
  const hasScoreable = Object.values(blanks).some(isBlankScoreable);
  if (hasSelfCheck && hasScoreable) {
    add('error', 'A task cannot mix selfCheck blanks with scoreable ones.');
  }

  // ── Blanks ──
  for (const [key, blank] of Object.entries(blanks)) {
    if (key !== blank.id) {
      add('error', `Blank key "${key}" does not match its id "${blank.id}".`, key);
    }
    // A `free` blank is ungraded prose and a `carried` slot shows another task's pick,
    // so neither has an answer of its own to require.
    if (blank.kind !== 'free' && blank.kind !== 'carried' && !blank.answer?.trim()) {
      add('error', `Blank "${key}" has no answer.`, key);
    }
    if (blank.kind === 'carried') {
      // The slot is filled by the earlier task; what it must name is where that pick
      // comes from. The task and blank themselves are checked in `validateBook`, which
      // is the first place the book's task list is known.
      if (!blank.carriedFrom?.taskId || !blank.carriedFrom?.blankId) {
        add('error', `Carried blank "${key}" does not say which task/blank it carries.`, key);
      }
      if (blank.bank || blank.optionSet || blank.answer) {
        add(
          'error',
          `Carried blank "${key}" cannot declare an answer, bank or optionSet — they belong to the task it carries.`,
          key,
        );
      }
    } else if (blank.carriedFrom) {
      add('error', `Blank "${key}" declares carriedFrom but is not a carried blank.`, key);
    }
    if (blank.prefill !== undefined && blank.kind !== 'free') {
      add('error', `Blank "${key}" declares prefill, which only a free blank can carry.`, key);
    }
    if (blank.kind === 'choose') {
      if (!blank.bank && !blank.optionSet) {
        add('error', `Choose blank "${key}" has neither a bank nor an optionSet.`, key);
      }
      if (blank.bank) {
        const bank = banks.get(blank.bank);
        if (!bank) {
          add('error', `Choose blank "${key}" references missing bank "${blank.bank}".`, key);
        } else if (blank.multiple) {
          // Each pick must be an option; the answer as a whole is a set, not an item.
          for (const pick of blank.answer.split(/[、,，]/).map((p) => p.trim()).filter(Boolean)) {
            if (!bank.items.includes(pick)) {
              add('error', `Blank "${key}" pick "${pick}" is not in bank "${bank.id}".`, key);
            }
          }
        } else if (!bank.items.includes(blank.answer)) {
          add('error', `Blank "${key}" answer "${blank.answer}" is not in bank "${bank.id}".`, key);
        }
      }
      if (blank.optionSet) {
        const set = pictureSets.get(blank.optionSet);
        if (!set) {
          add('error', `Choose blank "${key}" references missing pictureSet "${blank.optionSet}".`, key);
        } else if (!set.items.some((item) => item.letter === blank.answer)) {
          add(
            'error',
            `Blank "${key}" answer "${blank.answer}" is not a letter in pictureSet "${set.id}".`,
            key,
          );
        }
      }
    }
    // A typed blank may name the pool it draws from too, and the same rule applies: the
    // answer has to be one of the words printed there, or the student cannot produce it
    // from the bank in front of them. (A ➍'s (5) answered 要 against a pool that printed
    // 差不多 — the blank sits before 要, so 要 is the printed word and 差不多 is the answer;
    // nothing checked it while only `choose` blanks were compared with their bank.)
    if (blank.kind === 'type' && blank.bank) {
      const bank = banks.get(blank.bank);
      if (!bank) {
        add('error', `Typed blank "${key}" references missing bank "${blank.bank}".`, key);
      } else if (!bank.items.includes(blank.answer)) {
        add(
          'error',
          `Typed blank "${key}" answer "${blank.answer}" is not in bank "${bank.id}" (${bank.items.join('、')}).`,
          key,
        );
      }
    }
    // A worked example may name its bank: that is what makes the chip open the choices (read
    // only) and its answer show as eliminated there. It is not "drawing" on the bank — nothing
    // is picked — so the answer is checked the same way a choose blank's is (a set is split on
    // the pick separators), and a bank that is not offered in a dialog is a warning: naming it
    // would do nothing.
    if (blank.kind === 'given' && blank.bank) {
      const bank = banks.get(blank.bank);
      if (!bank) {
        add('error', `Given blank "${key}" references missing bank "${blank.bank}".`, key);
      } else {
        if (!bank.choicesInDialog) {
          add(
            'warning',
            `Given blank "${key}" names bank "${bank.id}", which is not offered in a dialog; the reference only matters for a dialog bank.`,
            key,
          );
        }
        for (const pick of blank.answer.split(/[、,，]/).map((p) => p.trim()).filter(Boolean)) {
          if (!bank.items.includes(pick)) {
            add(
              'error',
              `Given blank "${key}" answer "${pick}" is not in bank "${bank.id}".`,
              key,
            );
          }
        }
      }
    }
    if (blank.kind === 'free' && blank.bank) {
      add('error', `Free blank "${key}" cannot draw from a bank.`, key);
    }
    if (blank.kind === 'goal' && (blank.bank || blank.optionSet)) {
      add('error', `Goal blank "${key}" cannot draw from a bank or picture set.`, key);
    }
    if (blank.kind === 'selfCheck' && (blank.bank || blank.optionSet)) {
      add(
        'error',
        `Self-check blank "${key}" cannot draw from a bank or picture set — it reveals its own model answer.`,
        key,
      );
    }
    if (blank.expectedLength !== undefined && blank.answer && blank.expectedLength !== blank.answer.length) {
      add(
        'warning',
        `Blank "${key}" expectedLength ${blank.expectedLength} != answer length ${blank.answer.length}.`,
        key,
      );
    }
  }

  // ── Markers ↔ blanks, both directions ──
  const markers = markerIdsIn(task);
  const markerSet = new Set(markers);
  if (markers.length !== markerSet.size) {
    const dupes = markers.filter((id, i) => markers.indexOf(id) !== i);
    add('error', `Duplicate blank references: ${[...new Set(dupes)].join(', ')}.`);
  }
  for (const id of markerSet) {
    if (!blanks[id]) {
      add('error', `Blank reference "${id}" has no matching entry in blanks.`, id);
    }
  }
  for (const id of Object.keys(blanks)) {
    if (!markerSet.has(id)) {
      add(
        'error',
        `Blank "${id}" is not referenced by any marker or numberedBlanks entry.`,
        id,
      );
    }
  }

  // ── Banks ──
  const referencedBanks = new Set(
    Object.values(blanks)
      .map((b) => b.bank)
      .filter((id): id is string => Boolean(id)),
  );
  // A bank printed under a passage counts as referenced even when no blank draws on it:
  // A ➍'s (1) is the printed worked example, so its three words appear in the text as
  // answers and the pool is there for the student to check them against.
  const printedBanks = inlineBankIds(task);
  for (const bank of banks.values()) {
    if (bank.items.length === 0) add('error', `Bank "${bank.id}" is empty.`);
    if (!referencedBanks.has(bank.id) && !printedBanks.has(bank.id)) {
      add(
        'warning',
        `Bank "${bank.id}" is neither drawn on by a blank nor printed with a passage.`,
      );
    }
  }

  // ── Banks offered in a dialog ──
  // A dialog bank is picked at the blank, so the blanks drawing on it have to be `choose`
  // blanks: a typed blank has nowhere to put a pick. A `given` blank is the exception — it is
  // pre-filled from the printed worked example and never picked, but it still names the bank
  // it was drawn from (B ➊'s ① a and ② b, B ➋'s ① 快, D ➋'s ① 1 / ［A］).
  for (const bank of banks.values()) {
    if (!bank.choicesInDialog) continue;
    for (const [id, blank] of Object.entries(blanks)) {
      if (blank.bank === bank.id && blank.kind !== 'choose' && blank.kind !== 'given') {
        add(
          'error',
          `Bank "${bank.id}" offers its options in a dialog, but blank "${id}" is "${blank.kind}" — only a choose blank can be picked from one.`,
          id,
        );
      }
    }
  }

  // ── Column pictures ──
  // `columnImages` is positional, so a short array silently drops the last columns' pictures and
  // a long one is ignored. Both are authoring mistakes that look like nothing on the page.
  for (const stimulus of task.body) {
    if (stimulus.kind !== 'dataTable') continue;
    if (!stimulus.columnImages) continue;
    if (stimulus.columnImages.length !== stimulus.columns.length) {
      add(
        'error',
        `dataTable "${stimulus.id ?? '(unnamed)'}" has ${stimulus.columnImages.length} column pictures for ${stimulus.columns.length} columns.`,
      );
    }
  }

  // ── Where a bank is printed ──
  // A passage that names a bank prints it under itself. The pool must exist, and it should
  // be the pool its own blanks use: options printed under item (3) that item (5) needs are
  // options the student cannot see while answering (5).
  const blankOwners = new Map<string, string[]>();
  for (const [id, blank] of Object.entries(blanks)) {
    if (!blank.bank) continue;
    blankOwners.set(blank.bank, [...(blankOwners.get(blank.bank) ?? []), id]);
  }
  for (const [index, stimulus] of task.body.entries()) {
    if (stimulus.kind !== 'passage') continue;
    const here = new Set(
      extractBlankMarkers(stimulus.text).markers.map((marker) => marker.id),
    );
    for (const bankId of stimulus.banks ?? []) {
      if (!banks.has(bankId)) {
        add('error', `Passage ${index + 1} prints missing bank "${bankId}".`);
        continue;
      }
      const elsewhere = (blankOwners.get(bankId) ?? []).filter((id) => !here.has(id));
      if (elsewhere.length > 0) {
        add(
          'warning',
          `Bank "${bankId}" is printed at the end of passage ${index + 1} but also answers ${elsewhere.join(', ')} elsewhere, where its options are not shown.`,
        );
      }
    }
  }

  // ── Image maps ──
  // A pin is a percentage of the image, and it is also the anchor of an interactive
  // control: a coordinate outside 0–100 puts that control outside the picture, where
  // the frame's `overflow-hidden` clips it and the blank becomes unreachable. The
  // values are measured off the image rather than eyeballed, so a typo here is a
  // plausible mistake — and a silent one, because the task still renders, minus one
  // answerable blank.
  for (const stimulus of task.body) {
    if (stimulus.kind !== 'imageMap') continue;
    for (const pin of stimulus.pins) {
      if (pin.x < 0 || pin.x > 100 || pin.y < 0 || pin.y > 100) {
        add(
          'error',
          `imageMap pin for blank "${pin.blankId}" is outside the image (x: ${pin.x}, y: ${pin.y}); a pin is a percentage of the image, 0–100.`,
          pin.blankId,
        );
      }
    }
  }

  // ── Note cards ──
  for (const stimulus of task.body) {
    if (stimulus.kind !== 'noteCards') continue;
    for (const card of stimulus.cards) {
      if (!card.title && !card.headingBlankId) {
        add(
          'error',
          `Note card "${card.blankId}" has neither a printed title nor a heading blank.`,
          card.blankId,
        );
      }
      if (card.headingBlankId) {
        const heading = blanks[card.headingBlankId];
        if (!heading) {
          add(
            'error',
            `Note card "${card.blankId}" heading blank "${card.headingBlankId}" does not exist.`,
            card.headingBlankId,
          );
        } else if (heading.kind !== 'free') {
          add(
            'error',
            `Note card heading "${card.headingBlankId}" must be a free blank.`,
            card.headingBlankId,
          );
        }
      }
    }
  }

  // ── Mock apps ──
  const goalBlanks = new Set(
    Object.values(blanks)
      .filter((b) => b.kind === 'goal')
      .map((b) => b.id),
  );
  const linkedGoalBlanks = new Set<string>();
  for (const stimulus of task.body) {
    if (stimulus.kind !== 'mockApp') continue;
    if (!stimulus.app) add('error', 'mockApp stimulus has no app id.');
    const seenGoalIds = new Set<string>();
    for (const goal of stimulus.goals) {
      if (seenGoalIds.has(goal.id)) {
        add('error', `mockApp declares goal "${goal.id}" twice.`);
      }
      seenGoalIds.add(goal.id);
      const blank = blanks[goal.blankId];
      if (!blank) {
        add('error', `mockApp goal "${goal.id}" references missing blank "${goal.blankId}".`);
        continue;
      }
      // A goal may link a `goal` blank (answered in the app) or a `given` blank
      // (a worked example the workbook pre-fills). The second case is real: the
      // 12306 app naturally answers all six questions, but ① is demonstrated
      // rather than scored, and `given` already means exactly that.
      if (blank.kind !== 'goal' && blank.kind !== 'given') {
        add(
          'error',
          `mockApp goal "${goal.id}" must reference a goal or given blank, but "${goal.blankId}" is "${blank.kind}".`,
          goal.blankId,
        );
      }
      linkedGoalBlanks.add(goal.blankId);
    }
  }
  for (const id of goalBlanks) {
    if (!linkedGoalBlanks.has(id)) {
      add('error', `Goal blank "${id}" is not linked from any mockApp goal.`, id);
    }
  }

  // ── Picture sets ──
  // A set a blank answers from is offered in the dialog at the blank; a set no blank
  // answers from is a printed reference grid (E ➊/➋'s vocabulary). Both are legitimate, so
  // an unreferenced set is not a warning — only an empty one is.
  for (const set of pictureSets.values()) {
    if (set.items.length === 0) add('error', `pictureSet "${set.id}" is empty.`);
    for (const item of set.items) {
      if (!item.letter) add('error', `pictureSet "${set.id}" has an option with no letter.`);
      if (!item.image) add('warning', `pictureSet "${set.id}" option "${item.letter}" has no image.`);
    }
  }

  // ── Ordered lists (D ➋) ──
  // The drag writes each row's position into its own blank, so the blanks must be a permutation
  // of 1..n or two rows can never both be right; a locked worked example must sit where the
  // workbook prints it, and only a draggable row may be written by the drag.
  for (const stimulus of task.body) {
    if (stimulus.kind !== 'orderList') continue;
    if (stimulus.items.length === 0) add('error', 'An orderList has no items.');

    const positionOwner = new Map<string, string>();
    stimulus.items.forEach((item, index) => {
      const blank = blanks[item.blankId];
      if (!blank) {
        add(
          'error',
          `OrderList row "${item.id}" references missing blank "${item.blankId}".`,
          item.blankId,
        );
        return;
      }
      const position = blank.answer.trim();
      if (!/^[1-9]\d*$/.test(position)) {
        add(
          'error',
          `OrderList blank "${item.blankId}" answer "${blank.answer}" is not a position number.`,
          item.blankId,
        );
      } else if (positionOwner.has(position)) {
        add(
          'error',
          `OrderList blanks "${positionOwner.get(position)}" and "${item.blankId}" both answer position ${position}.`,
          item.blankId,
        );
      } else {
        positionOwner.set(position, item.blankId);
      }
      if (item.locked) {
        if (blank.kind !== 'given') {
          add(
            'error',
            `OrderList row "${item.id}" is locked but its blank "${item.blankId}" is "${blank.kind}" — a locked worked example is a given blank.`,
            item.blankId,
          );
        }
        if (position !== String(index + 1)) {
          add(
            'error',
            `OrderList locked row "${item.id}" must answer position ${index + 1}, not "${blank.answer}".`,
            item.blankId,
          );
        }
      } else if (blank.kind !== 'choose') {
        add(
          'error',
          `OrderList row "${item.id}" is draggable but its blank "${item.blankId}" is "${blank.kind}" — the drag writes a position into a choose blank.`,
          item.blankId,
        );
      }
      if (item.descriptionBlankId && !blanks[item.descriptionBlankId]) {
        add(
          'error',
          `OrderList row "${item.id}" references missing description blank "${item.descriptionBlankId}".`,
          item.descriptionBlankId,
        );
      }
    });
    for (let position = 1; position <= stimulus.items.length; position += 1) {
      if (!positionOwner.has(String(position))) {
        add('error', `OrderList is missing a row that answers position ${position}.`);
      }
    }
  }

  // ── Assets ──
  // One walk covers every place a key can be declared, so a new declaration point
  // cannot silently escape the manifest check.
  const keys = assetKeySet(options);
  if (keys) {
    for (const { key, where } of assetKeysIn(task)) {
      if (!keys.has(key)) {
        add('error', `Asset "${key}" (${where}) is not in the asset manifest.`);
      }
    }
  }
  if (task.type === 'listening' && !(task.audio ?? []).length) {
    add('warning', 'Task is typed "listening" but has no audio.');
  }

  // ── Item audio ──
  // A recording declared inside a passage or dialogue is ambiguous: the block owns
  // the recording, and a per-blank control inside running text has nowhere to sit.
  const inlineBlockIds = new Set(
    task.body.flatMap((stimulus) =>
      stimulus.kind === 'passage'
        ? extractBlankMarkers(stimulus.text).markers.map((m) => m.id)
        : stimulus.kind === 'bulletNotes'
          ? stimulus.items.flatMap((text) =>
              extractBlankMarkers(text).markers.map((m) => m.id),
            )
          : stimulus.kind === 'dialogue'
            ? stimulus.lines.flatMap((l) => extractBlankMarkers(l.text).markers.map((m) => m.id))
            : [],
    ),
  );
  for (const [id, blank] of Object.entries(blanks)) {
    if (blank.audio?.length && inlineBlockIds.has(id)) {
      add(
        'error',
        `Blank "${id}" carries audio but lives in a passage or dialogue, where the block owns the recording.`,
        id,
      );
    }
  }

  // ── Transcripts ──
  // A transcript is what the recording says, so it is read-only: a blank in it would
  // be a blank no widget renders (the transcript opens in a dialog, not in the task),
  // and the text the student hears is not the text with holes in it.
  for (const { track, where } of recordingsIn(task)) {
    for (const line of track.transcript ?? []) {
      if (!line.text?.trim()) {
        add('error', `A transcript line on the recording "${track.key}" (${where}) is empty.`);
        continue;
      }
      const markers = extractBlankMarkers(line.text).markers;
      if (markers.length > 0) {
        add(
          'error',
          `Transcript of "${track.key}" (${where}) contains the blank marker(s) ${markers
            .map((m) => m.id)
            .join(', ')}. A transcript is read-only text and carries no blanks.`,
        );
      }
    }
  }

  // ── Answer key agreement ──
  if (task.answerKeyRaw) {
    for (const blank of Object.values(blanks)) {
      // The key omits worked examples and has nothing to say about free text, a slot carried
      // from another task, or a self-check answer: C ➌'s key prints model sentences, not the
      // exact strings a student compares against.
      if (
        blank.kind === 'given' ||
        blank.kind === 'free' ||
        blank.kind === 'carried' ||
        blank.kind === 'selfCheck'
      ) {
        continue;
      }
      const keyed = blank.keyLabel
        ? answersForKeyLabel(task.answerKeyRaw, blank.keyLabel)
        : (() => {
            const index = keyIndexFor(blank.id, blank.keyIndex);
            return index === null ? null : answersForKeyIndex(task.answerKeyRaw, index);
          })();
      if (keyed === null) continue;
      if (keyed.length === 0) {
        add(
          'error',
          `Blank "${blank.id}"${blank.keyLabel ? ` (label "${blank.keyLabel}")` : ''} is absent from the answer key for this task.`,
          blank.id,
        );
        continue;
      }
      const normalizedKeyed = keyed.map(normalizeAnswer);
      const asSet = (value: string) =>
        normalizeAnswer(value)
          .split(/[、,，]|和|与/)
          .map((p) => p.trim())
          .filter(Boolean)
          .sort()
          .join('|');
      // Every accepted form is checked, not just the primary one: an `accept[]` entry
      // that contradicts the key is an authoring mistake worth catching.
      for (const candidate of [blank.answer, ...(blank.accept ?? [])]) {
        // A multi-select blank may join its picks differently from the key — 硬卧和软卧
        // against 硬卧、软卧 — so its picks are compared as a set.
        // A multiple blank's key lists its picks as separate entries (`G875 / G49 /
        // D17 / D11`), so the whole list is compared as one set.
        const agrees = blank.multiple === true
          ? asSet(normalizedKeyed.join('、')) === asSet(candidate)
          : normalizedKeyed.includes(normalizeAnswer(candidate));
        if (!agrees) {
          add(
            'error',
            `Blank "${blank.id}" answer "${candidate}" disagrees with the key (${keyed.join(' / ')}).`,
            blank.id,
          );
        }
      }
    }
  } else {
    add('warning', 'Task has no answerKeyRaw, so its answers cannot be cross-checked.');
  }

  return issues;
}

export function validateLesson(lesson: LessonMeta, options?: ValidationOptions): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!lesson.letter) issues.push({ level: 'error', message: `Lesson "${lesson.id}" has no letter.` });
  for (const task of lesson.tasks) issues.push(...validateTask(task, options));
  return issues;
}

export function validateBook(book: BookMeta, options?: ValidationOptions): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seenTasks = new Set<string>();
  const seenBlankIds = new Set<string>();

  // A `recall` renders nothing at all if its target id is wrong, so check it against
  // the book's own task list once that list is known.
  const allTaskIds = new Set(
    book.units.flatMap((u) => u.lessons.flatMap((l) => l.tasks.map((t) => t.id))),
  );
  // A carried slot shows another task's pick. If either end of that reference is wrong
  // the slot renders an empty box forever, so both are checked here — `validateTask`
  // cannot, since it never sees the rest of the book.
  const tasksById = new Map(tasksIn(book).map((task) => [task.id, task]));
  for (const task of tasksIn(book)) {
    for (const blank of Object.values(task.blanks ?? {})) {
      if (blank.kind !== 'carried' || !blank.carriedFrom) continue;
      const from = blank.carriedFrom;
      const source = tasksById.get(from.taskId);
      if (!source) {
        issues.push({
          level: 'error',
          taskId: task.id,
          blankId: blank.id,
          message: `Carried blank "${blank.id}" points at "${from.taskId}", which this book does not have.`,
        });
        continue;
      }
      if (source.id === task.id) {
        issues.push({
          level: 'error',
          taskId: task.id,
          blankId: blank.id,
          message: `Carried blank "${blank.id}" carries from its own task; it shows an earlier task's pick.`,
        });
        continue;
      }
      const sourceBlank = source.blanks?.[from.blankId];
      if (!sourceBlank) {
        issues.push({
          level: 'error',
          taskId: task.id,
          blankId: blank.id,
          message: `Carried blank "${blank.id}" points at "${from.taskId}" blank "${from.blankId}", which does not exist.`,
        });
        continue;
      }
      // The source must itself print as a picture slot: a carried slot has no image of
      // its own, so it resolves one from the picture set that blank answers from. A
      // carried blank carrying another carried blank is rejected to keep it one hop.
      const printsAsSlot =
        (sourceBlank.kind === 'choose' || sourceBlank.kind === 'given') &&
        Boolean(sourceBlank.optionSet);
      if (!printsAsSlot) {
        issues.push({
          level: 'error',
          taskId: task.id,
          blankId: blank.id,
          message: `Carried blank "${blank.id}" carries "${from.taskId}" blank "${from.blankId}", which is not a picture-set slot (${sourceBlank.kind}${sourceBlank.optionSet ? `, set ${sourceBlank.optionSet}` : ''}).`,
        });
      }
    }
  }
  for (const unit of book.units) {
    for (const lesson of unit.lessons) {
      for (const task of lesson.tasks) {
        for (const stimulus of task.body) {
          if (stimulus.kind !== 'recall') continue;
          if (!allTaskIds.has(stimulus.taskId)) {
            issues.push({
              level: 'error',
              taskId: task.id,
              message: `Recall stimulus points at "${stimulus.taskId}", which this book does not have.`,
            });
            continue;
          }
          const source = tasksById.get(stimulus.taskId);
          for (const item of stimulus.items) {
            if (!source?.blanks?.[item.blankId]) {
              issues.push({
                level: 'error',
                taskId: task.id,
                message: `Recall item "${item.blankId}" does not exist in "${stimulus.taskId}".`,
              });
            }
            if (item.headingBlankId && !source?.blanks?.[item.headingBlankId]) {
              issues.push({
                level: 'error',
                taskId: task.id,
                message: `Recall heading "${item.headingBlankId}" does not exist in "${stimulus.taskId}".`,
              });
            }
          }
        }
      }
      issues.push(...validateLesson(lesson, options));
      for (const task of lesson.tasks) {
        if (seenTasks.has(task.id)) {
          issues.push({ level: 'error', taskId: task.id, message: `Duplicate task id "${task.id}".` });
        }
        seenTasks.add(task.id);
        if (!task.id.startsWith(`${book.id}.${unit.id}.`)) {
          issues.push({
            level: 'warning',
            taskId: task.id,
            message: `Task id "${task.id}" does not follow ${book.id}.${unit.id}.<lesson>.t<n>.`,
          });
        }
        // Blank ids are task-scoped, so uniqueness here is within the task
        // (handled by validateTask); this catches a blank declared twice across
        // tasks only if ids were reused verbatim, which is a content smell.
        for (const blankId of Object.keys(task.blanks ?? {})) {
          const scoped = `${task.id}:${blankId}`;
          if (seenBlankIds.has(scoped)) {
            issues.push({ level: 'error', taskId: task.id, message: `Duplicate blank "${scoped}".` });
          }
          seenBlankIds.add(scoped);
        }
      }
    }
  }

  // ── Transcripts agree, key by key ──
  // A transcript is indexed by recording, so the SAME file used by two tasks must carry
  // the same text: whichever task is read first would otherwise silently decide what
  // every control playing that file shows. (D ➋/➌/➍ and A ➌/➍ all replay one file.)
  const transcriptOwner = new Map<string, { text: string; taskId: string }>();
  for (const task of tasksIn(book)) {
    for (const { track } of recordingsIn(task)) {
      const text = JSON.stringify(track.transcript ?? []);
      if (!track.transcript?.length) continue;
      const seen = transcriptOwner.get(track.key);
      if (!seen) {
        transcriptOwner.set(track.key, { text, taskId: task.id });
        continue;
      }
      if (seen.text !== text) {
        issues.push({
          level: 'error',
          taskId: task.id,
          message: `Recording "${track.key}" has two different transcripts — declared in ${seen.taskId} and in ${task.id}. One recording has one transcript; declare it once.`,
        });
      }
    }
  }

  return issues;
}

/** Throw if any issue is an error — for use in tests and CI. */
export function assertValid(issues: ValidationIssue[], label = 'content'): void {
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length) {
    throw new Error(
      `${label} has ${errors.length} validation error(s):\n` +
        errors.map((e) => `  - ${e.taskId ? `[${e.taskId}] ` : ''}${e.message}`).join('\n'),
    );
  }
}
