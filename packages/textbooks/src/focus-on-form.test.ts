import { describe, expect, it } from 'vitest';
import { findTask } from './loaders';
import { tbltHsk4 } from './content/tblt-hsk4/book';
import { validateBook } from './schema';
import { textsIn } from './types';

/**
 * The Focus on Form chips (SPEC-121).
 *
 * The link is editorial: the task says which HSK 2025 **item** it teaches, and the same point
 * can appear under two tasks with different sentences. These pin the five authored links so a
 * content edit cannot silently drop one — a chip whose id no longer exists renders nothing at
 * runtime, which is invisible on the page and only visible here.
 */
const pointsOf = (taskId: string) => findTask(tbltHsk4, taskId)?.focusOnForm ?? [];

describe('Focus on Form chips (SPEC-121)', () => {
  it('attaches 不管……都/也…… to A ➍ with the summary’s two sentences', () => {
    expect(pointsOf('tblt-hsk4.u06.A.t4')).toEqual([
      {
        grammarPointId: '328',
        examples: [
          '不管东京还是大阪，都能直达。',
          '不管去北海道，去冲绳，还是日本什么别的地方，一趟航班就到，特别方便。',
        ],
      },
    ]);
  });

  it('attaches 也许 to B ➎ with the article’s refresh sentence', () => {
    expect(pointsOf('tblt-hsk4.u06.B.t5')).toEqual([
      {
        grammarPointId: '256.01',
        examples: ['所以如果多刷新，也许可以买到这些没有支付的票，增加成功率。'],
      },
    ]);
  });

  it('attaches both of D ➊’s points, in authored order', () => {
    expect(pointsOf('tblt-hsk4.u06.D.t1')).toEqual([
      { grammarPointId: '311', examples: ['既省钱，还能多交朋友。'] },
      {
        grammarPointId: '328',
        examples: ['在伦敦，不管坐公交车还是地铁，都可以直接用信用卡碰一下支付。'],
      },
    ]);
  });

  it('attaches 按照 to D ➋, the id of the split 按照 row rather than its parent', () => {
    // Parent 262 also holds 作为 (262.01) and 按 (262.02), so the parent id would name three
    // points at once.
    expect(pointsOf('tblt-hsk4.u06.D.t2')).toEqual([
      { grammarPointId: '262.03', examples: ['按照区域收费。'] },
    ]);
  });

  it('leaves the other tasks without a section', () => {
    expect(pointsOf('tblt-hsk4.u06.C.t5')).toEqual([]);
    expect(pointsOf('tblt-hsk4.u06.E.t1')).toEqual([]);
  });

  it('keeps every chip example in the task’s renderable text', () => {
    const task = findTask(tbltHsk4, 'tblt-hsk4.u06.D.t1')!;
    expect(textsIn(task)).toContain('既省钱，还能多交朋友。');
  });

  it('validates the whole book with the chips in place', () => {
    const errors = validateBook(tbltHsk4).filter((issue) => issue.level === 'error');
    expect(errors).toEqual([]);
  });
});
