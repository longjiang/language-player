import { describe, expect, it } from 'vitest';
import {TEXTBOOK_CATALOGUE, adjacentTasks, allTasks, bookLoaders, booksForL2, buildTocTree, findLesson, findTask, hasTextbookForL2, isLastTaskOfLesson, lessonForTask, loadBook, taskHref, taskPathParts} from './loaders';
import { transcriptsIn } from './types';

describe('catalogue and loaders', () => {
  it('has a loader for every catalogued book', () => {
    for (const entry of TEXTBOOK_CATALOGUE) {
      expect(bookLoaders[entry.id]).toBeTypeOf('function');
    }
  });

  it('loads the pilot book', async () => {
    const book = await loadBook('tblt-hsk4');
    expect(book?.id).toBe('tblt-hsk4');
    expect(book?.l2).toBe('zh');
    expect(book?.units.length).toBeGreaterThan(0);
  });

  it('returns null for an unknown book rather than throwing', async () => {
    expect(await loadBook('nope')).toBeNull();
  });

  it("gives D ➎'s second recording the same transcript as ➋'s", async () => {
    const book = await loadBook('tblt-hsk4');
    const byKey = transcriptsIn(book!);
    const d5 = byKey.get('tblt-hsk4/u06/六D ➍-v2.mp3');
    const d4 = byKey.get('tblt-hsk4/u06/六D ➋.mp3');
    expect(d5).toHaveLength(4);
    expect(d5!.map((line) => line.text)).toEqual(d4!.map((line) => line.text));
  });
});

describe('per-L2 availability (SPEC-095 § "Initial L2 scope")', () => {
  it('offers the HSK 4 book for zh', () => {
    expect(booksForL2('zh').map((book) => book.id)).toEqual(['tblt-hsk4']);
    expect(hasTextbookForL2('zh')).toBe(true);
  });

  it('reports no textbook for an L2 that has no corpus, so the nav item and the route can be hidden', () => {
    expect(booksForL2('ja')).toEqual([]);
    expect(hasTextbookForL2('ja')).toBe(false);
    expect(hasTextbookForL2('')).toBe(false);
  });

  it('keeps booksForL2 in step with the catalogue, whatever the catalogue holds', () => {
    for (const book of TEXTBOOK_CATALOGUE) {
      expect(booksForL2(book.l2)).toContainEqual(book);
    }
  });

  it('advertises only Chinese books until a second corpus exists', () => {
    // SPEC-095: "Non-Chinese books must not be advertised until a second
    // corpus exists." Adding a non-zh book is a deliberate change: this test
    // is the reminder to revisit the L2-scope rule, not an accident.
    for (const book of TEXTBOOK_CATALOGUE) {
      expect(book.l2).toBe('zh');
    }
  });
});

describe('task id ⇄ URL segments', () => {
  it('splits a canonical id into route segments', () => {
    expect(taskPathParts('tblt-hsk4.u06.B.t2')).toEqual({
      bookId: 'tblt-hsk4',
      unitId: 'u06',
      lessonId: 'B',
      taskId: 't2',
    });
  });

  it('rejects an id that is too short to route', () => {
    expect(taskPathParts('tblt-hsk4.u06')).toBeNull();
  });

  it('builds a web href that round-trips back to the task id', () => {
    for (const id of ['tblt-hsk4.u06.B.t2', 'tblt-hsk4.u12.D.t11']) {
      const href = taskHref('en', 'zh', id);
      // /{l1}/{l2}/tasks/{bookId}/{unitId}/{lessonId}/{taskId}
      const [, , , , bookId, unitId, lessonId, taskId] = href.split('/');
      expect(`${bookId}.${unitId}.${lessonId}.${taskId}`).toBe(id);
    }
  });

  it('falls back to the picker for an unroutable id', () => {
    expect(taskHref('en', 'zh', 'broken')).toBe('/en/zh/tasks');
  });
});

describe('lookups', () => {
  it('finds a task and the lesson containing it', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    const task = findTask(book, 'tblt-hsk4.u06.B.t2');
    expect(task?.number).toBe('➋');
    expect(findLesson(book, 'B')?.tasks.some((t) => t.id === task!.id)).toBe(true);
  });

  it('returns null for an unknown task or lesson', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    expect(findTask(book, 'tblt-hsk4.u06.Z.t9')).toBeNull();
    expect(findLesson(book, 'Z')).toBeNull();
  });

  it('walks tasks in reading order with prev/next', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    const tasks = allTasks(book);
    if (tasks.length < 2) return;
    const { prev, next } = adjacentTasks(book, tasks[1]!.id);
    expect(prev?.id).toBe(tasks[0]!.id);
    expect(adjacentTasks(book, tasks[0]!.id).prev).toBeNull();
  });
});

describe('lesson of a task (SPEC-123)', () => {
  it('resolves the unit and lesson a task belongs to', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    const found = lessonForTask(book, 'tblt-hsk4.u06.C.t2');
    expect(found?.unit.id).toBe('u06');
    expect(found?.lesson.id).toBe('C');
  });

  it('refuses an id whose task is not in the lesson it names', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    // A real lesson with a task that does not exist in it must not fall through to its last task.
    expect(lessonForTask(book, 'tblt-hsk4.u06.A.t99')).toBeNull();
    expect(lessonForTask(book, 'tblt-hsk4.u99.A.t1')).toBeNull();
  });

  it('marks exactly the last task of each lesson', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    const finals = book.units.flatMap((unit) =>
      unit.lessons.map((lesson) => lesson.tasks[lesson.tasks.length - 1]!.id),
    );
    expect(finals).toEqual([
      'tblt-hsk4.u06.A.t4',
      'tblt-hsk4.u06.B.t6',
      'tblt-hsk4.u06.C.t7',
      'tblt-hsk4.u06.D.t7',
      'tblt-hsk4.u06.E.t4',
    ]);
    for (const unit of book.units) {
      for (const lesson of unit.lessons) {
        for (const task of lesson.tasks) {
          expect(isLastTaskOfLesson(book, task.id)).toBe(
            task.id === lesson.tasks[lesson.tasks.length - 1]!.id,
          );
        }
      }
    }
  });
});

describe('TOC tree', () => {
  it('excludes task bodies, so answers are not serialised to the client', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    const tree = buildTocTree(book);
    const serialised = JSON.stringify(tree);
    // The passage text and the answer key must not appear in the TOC payload.
    expect(serialised).not.toContain('和谐号');
    expect(serialised).not.toContain('免费Wi-Fi');
    expect(serialised).not.toContain('answerKeyRaw');
  });

  it('keeps the ids a route needs', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    const tree = buildTocTree(book);
    const lessonIds = tree.units[0]!.lessons.map((l) => l.id);
    // Lessons come out in workbook order, not alphabetically by accident.
    expect(lessonIds).toEqual(['A', 'B', 'C', 'D', 'E']);
    const allTaskIds = tree.units.flatMap((u) => u.lessons.flatMap((l) => l.tasks.map((t) => t.id)));
    expect(allTaskIds).toContain('tblt-hsk4.u06.A.t2');
    expect(allTaskIds).toContain('tblt-hsk4.u06.B.t2');
    expect(allTaskIds).toContain('tblt-hsk4.u06.C.t4');
    expect(allTaskIds).toContain('tblt-hsk4.u06.E.t1');
    expect(allTaskIds).toContain('tblt-hsk4.u06.D.t5');
    expect(tree.contentVersion).toBe(book.contentVersion);
  });
});

describe('catalogue', () => {
  it('reports each book\'s task count accurately', async () => {
    // The picker shows progress against this number without loading the book, so it
    // has to stay true as tasks are added.
    for (const entry of TEXTBOOK_CATALOGUE) {
      const module = bookLoaders[entry.id];
      expect(module, `no loader for ${entry.id}`).toBeTruthy();
    }
    const loaded = await bookLoaders['tblt-hsk4']!();
    expect(TEXTBOOK_CATALOGUE[0]!.taskCount).toBe(allTasks(loaded.book).length);
  });
});
