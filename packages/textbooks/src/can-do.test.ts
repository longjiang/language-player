import { describe, expect, it } from 'vitest';
import { isLastTaskOfLesson } from './loaders';
import { tbltHsk4 } from './content/tblt-hsk4/book';
import { validateBook } from './schema';

/**
 * The lesson CAN-DO statements and the line that introduces them (SPEC-123).
 *
 * Both are authored L2 content on `LessonMeta`: the workbook prints one CAN-DO statement per
 * lesson, and the completion section names the lesson in Chinese. A lesson missing either would
 * render an empty section at the end of its last task — invisible on the page, visible here.
 */
const lessons = tbltHsk4.units.flatMap((unit) => unit.lessons);

describe('lesson CAN-DO statements (SPEC-123)', () => {
  it('gives every lesson a CAN-DO statement and its intro line', () => {
    for (const lesson of lessons) {
      expect(lesson.canDo, `${lesson.id} canDo`).toBeTruthy();
      expect(lesson.canDoIntro, `${lesson.id} canDoIntro`).toBeTruthy();
    }
  });

  it('names the lesson in the intro, using the workbook’s 六A–六E labels', () => {
    expect(lessons.map((lesson) => lesson.canDoIntro)).toEqual([
      '你已经学完了六A！本课的学习目标是：',
      '你已经学完了六B！本课的学习目标是：',
      '你已经学完了六C！本课的学习目标是：',
      '你已经学完了六D！本课的学习目标是：',
      '你已经学完了六E！本课的学习目标是：',
    ]);
  });

  it('keeps the workbook’s CAN-DO statements verbatim', () => {
    expect(lessons.map((lesson) => lesson.canDo)).toEqual([
      '能听懂日常交谈中关于交通出行的问题和介绍。',
      '能看懂关于交通出行内容的一般性介绍或短文故事。',
      '能询问交通出行的情况，回答关于交通出行的有一定复杂度的问题。',
      '能比较流利地介绍自己的出行情况。',
      '能写出一段话简单分享自己的出行经历和感受。',
    ]);
  });

  it('puts the section on the last task of each lesson, and nowhere else', () => {
    for (const lesson of lessons) {
      const last = lesson.tasks[lesson.tasks.length - 1]!;
      expect(isLastTaskOfLesson(tbltHsk4, last.id), `${lesson.id} last task`).toBe(true);
      for (const task of lesson.tasks.slice(0, -1)) {
        expect(isLastTaskOfLesson(tbltHsk4, task.id), task.id).toBe(false);
      }
    }
  });

  it('validates the whole book with the intros in place', () => {
    const errors = validateBook(tbltHsk4).filter((issue) => issue.level === 'error');
    expect(errors).toEqual([]);
  });
});
