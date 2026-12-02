/**
 * Lazy book loading (SPEC-095).
 *
 * Mirrors `packages/shared/src/sample-content/loaders.ts`: one module per book
 * behind a statically-analyzable dynamic import, so opening one unit does not
 * download the whole catalogue.
 *
 * This is deliberately NOT the `packages/shared/src/docs.ts` approach — that
 * file inlines every locale into a single ~2.1 MB tracked module reachable from
 * the shared barrel, which is exactly the shape textbook content must avoid.
 */

import { requiredRecordingSlotsIn } from './recordings';
import { tasksIn } from './types';
import { taskContentDigest } from './content-signature';
import type { BookMeta, LessonMeta, Task, UnitMeta } from './types';

/** A book's shape without loading its tasks — enough to render the picker. */
export interface BookSummary {
  id: string;
  title: string;
  /** Target language the book teaches. */
  l2: string;
  /**
   * How many tasks the book has.
   *
   * Carried here so the picker can show progress without loading a book's content —
   * it renders before any task is opened. A test asserts it matches the book.
   */
  taskCount: number;
}

/**
 * The catalogue the picker renders. Only one book exists today, which is why
 * the picker is a single-item list.
 */
export const TEXTBOOK_CATALOGUE: BookSummary[] = [
  { id: 'tblt-hsk4', title: 'Tasks for Life in China (HSK 4)', l2: 'zh', taskCount: 28 },
];

/**
 * The books that teach `l2`. **This is the only source of truth for "does this
 * L2 have a textbook?"** — the nav item, the picker, and both apps' route
 * guards all derive from it, so a second book is one catalogue entry and
 * nothing else (SPEC-095 § "Initial L2 scope": non-Chinese books must not be
 * advertised until a second corpus exists).
 */
export function booksForL2(l2: string): BookSummary[] {
  return TEXTBOOK_CATALOGUE.filter((book) => book.l2 === l2);
}

/** Whether any textbook exists for `l2` — see `booksForL2`. */
export function hasTextbookForL2(l2: string): boolean {
  return TEXTBOOK_CATALOGUE.some((book) => book.l2 === l2);
}

type BookModule = { book: BookMeta };

export const bookLoaders: Record<string, () => Promise<BookModule>> = {
  'tblt-hsk4': () => import('./content/tblt-hsk4/book').then((m) => ({ book: m.tbltHsk4 })),
};

/**
 * Guard against the map drifting from the catalogue — the same completeness
 * check `sample-content` uses, so adding a catalogue entry without a loader
 * fails loudly instead of producing a book that never opens.
 */
for (const entry of TEXTBOOK_CATALOGUE) {
  if (!bookLoaders[entry.id]) {
    throw new Error(`No loader registered for textbook "${entry.id}".`);
  }
}

/** Load a book by id. Resolves to null when the id is unknown. */
export async function loadBook(bookId: string): Promise<BookMeta | null> {
  const loader = bookLoaders[bookId];
  if (!loader) return null;
  const { book } = await loader();
  return book;
}

// ─── Lookups ─────────────────────────────────────────────────────────────

export function findLesson(book: BookMeta, lessonId: string): LessonMeta | null {
  for (const unit of book.units) {
    const lesson = unit.lessons.find((l) => l.id === lessonId);
    if (lesson) return lesson;
  }
  return null;
}

/**
 * The unit and lesson a task belongs to, resolved from its canonical id.
 *
 * `findLesson` takes a bare lesson id (`A`), which is only unique *within* a unit — a second
 * unit would have its own A. A task id already carries the unit (`tblt-hsk4.u06.A.t4`), so this
 * resolves both together and cannot return another unit's lesson with the same letter.
 */
export function lessonForTask(
  book: BookMeta,
  taskId: string,
): { unit: UnitMeta; lesson: LessonMeta } | null {
  const parts = taskPathParts(taskId);
  if (!parts) return null;
  const unit = book.units.find((candidate) => candidate.id === parts.unitId);
  const lesson = unit?.lessons.find((candidate) => candidate.id === parts.lessonId);
  if (!unit || !lesson) return null;
  // The id must name a task this lesson actually holds: a hand-edited URL that keeps the
  // lesson segment but not the task must not resolve to the lesson's last task.
  return lesson.tasks.some((task) => task.id === taskId) ? { unit, lesson } : null;
}

/**
 * Whether `taskId` is the last task of its lesson.
 *
 * The **Can-Do** section (SPEC-123) appears only here: it closes the lesson, so it must not
 * follow every task, and it must follow the lesson's *own* last task even when the book has a
 * next lesson to move on to.
 */
export function isLastTaskOfLesson(book: BookMeta, taskId: string): boolean {
  const found = lessonForTask(book, taskId);
  if (!found) return false;
  return found.lesson.tasks[found.lesson.tasks.length - 1]?.id === taskId;
}

export function findTask(book: BookMeta, taskId: string): Task | null {
  for (const unit of book.units) {
    for (const lesson of unit.lessons) {
      const task = lesson.tasks.find((t) => t.id === taskId);
      if (task) return task;
    }
  }
  return null;
}

/** A task's shape without its body — enough to render the TOC. */
export interface TocTask {
  id: string;
  /** Display glyph, e.g. ➋. */
  number: string;
  type?: Task['type'];
  /** Slots that must have a stored take before the task is complete (SPEC-111). */
  requiredRecordings: string[];
  /**
   * Digest of the task's blank signatures (ADR-0057).
   *
   * The tree deliberately excludes task bodies so the browser is not sent every answer, which
   * leaves the TOC unable to compare signatures directly — this digest is what tells it whether
   * a saved attempt belongs to the task's current content. It reveals no answer the workbook
   * does not print, and it is what keeps a tick truthful after an author changes a blank.
   */
  contentDigest: string;
}

export interface TocLesson {
  id: string;
  letter: string;
  title: string;
  canDo?: string;
  tasks: TocTask[];
}

export interface TocUnit {
  id: string;
  number: number;
  title: string;
  lessons: TocLesson[];
}

export interface TocTree {
  bookId: string;
  bookTitle: string;
  contentVersion: number;
  units: TocUnit[];
}

/**
 * Build the navigation tree for a book.
 *
 * Deliberately excludes task bodies and blank answers: the TOC is rendered on
 * every task page, and serialising the whole book to the client for it would
 * ship every answer to the browser.
 */
export function buildTocTree(book: BookMeta): TocTree {
  return {
    bookId: book.id,
    bookTitle: book.title,
    contentVersion: book.contentVersion,
    units: book.units.map((unit) => ({
      id: unit.id,
      number: unit.number,
      title: unit.title,
      lessons: unit.lessons.map((lesson) => ({
        id: lesson.id,
        letter: lesson.letter,
        title: lesson.title,
        canDo: lesson.canDo,
        tasks: lesson.tasks.map((task) => ({
          id: task.id,
          number: task.number,
          type: task.type,
          requiredRecordings: requiredRecordingSlotsIn(task),
          contentDigest: taskContentDigest(task),
        })),
      })),
    })),
  };
}

/** The URL segments for a task id (`tblt-hsk4.u06.B.t2` → 4 parts). */
export function taskPathParts(taskId: string): {
  bookId: string;
  unitId: string;
  lessonId: string;
  taskId: string;
} | null {
  const parts = taskId.split('.');
  if (parts.length < 4) return null;
  return {
    bookId: parts[0]!,
    unitId: parts[1]!,
    lessonId: parts[2]!,
    taskId: parts.slice(3).join('.'),
  };
}

/** Canonical href for a task, given the language pair. */
export function taskHref(l1: string, l2: string, taskId: string): string {
  const parts = taskPathParts(taskId);
  if (!parts) return `/${l1}/${l2}/tasks`;
  return `/${l1}/${l2}/tasks/${parts.bookId}/${parts.unitId}/${parts.lessonId}/${parts.taskId}`;
}

/** Every task in the book, in reading order. */
export function allTasks(book: BookMeta): Task[] {
  return tasksIn(book);
}

/**
 * The task before/after `taskId` in reading order, for prev/next affordances.
 * Returns null at the ends.
 */
export function adjacentTasks(book: BookMeta, taskId: string): { prev: Task | null; next: Task | null } {
  const tasks = allTasks(book);
  const index = tasks.findIndex((t) => t.id === taskId);
  if (index === -1) return { prev: null, next: null };
  return { prev: tasks[index - 1] ?? null, next: tasks[index + 1] ?? null };
}
