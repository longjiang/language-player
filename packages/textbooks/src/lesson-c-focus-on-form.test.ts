import { describe, expect, it } from 'vitest';
import { taskControlMode } from './controls';
import { tbltHsk4, TBLT_HSK4_CONTENT_VERSION } from './content/tblt-hsk4/book';
import { indexToCircled } from './answer-key';
import { emphasisRanges } from './emphasis';
import { roleplaySituation } from './roleplay';
import { validateBook } from './schema';
import { allTasks } from './loaders';
import type { RoleplayStimulus, SectionMatchStimulus, Stimulus, Task } from './types';

const task = (id: string): Task => {
  const found = allTasks(tbltHsk4).find((t) => t.id === id);
  if (!found) throw new Error(`missing task ${id}`);
  return found;
};

const stimulusOf = <K extends Stimulus['kind']>(t: Task, kind: K): Extract<Stimulus, { kind: K }> => {
  const found = t.body.find((s) => s.kind === kind);
  if (!found) throw new Error(`${t.id} has no ${kind} stimulus`);
  return found as Extract<Stimulus, { kind: K }>;
};

/**
 * The workbook's *Focus on Form* spread — 六C ➎ ➏ ➐ — is the only part of the pilot that is
 * neither a bank nor a picture set, and the only part whose product is conversation. These
 * tests pin the three shapes against the printed page so a re-authoring cannot quietly turn
 * ➏ into six unrelated blanks or ➐ into a single chat.
 */
describe('六C ➎: the usage notes', () => {
  const t = task('tblt-hsk4.u06.C.t5');

  it('prints three numbered usage notes, each with examples', () => {
    const notes = stimulusOf(t, 'patternNotes');
    expect(notes.items).toHaveLength(3);
    for (const item of notes.items) {
      expect(item.text.length).toBeGreaterThan(0);
      expect(item.examples.length).toBeGreaterThan(0);
      expect(item.examples.every((line) => line.speaker && line.text)).toBe(true);
    }
  });

  it('marks the workbook’s key phrases with **…**', () => {
    const notes = stimulusOf(t, 'patternNotes');
    // The workbook sets the pattern itself larger: 那/就/那就……吧, 要不, and the three
    // waiting phrases. Every note must bold at least one span, and the markers must be
    // stripped from the text the student reads.
    const spans = notes.items.map((item) => {
      const { text, formats } = emphasisRanges(item.text);
      expect(text).not.toContain('**');
      return formats.map((f) => text.slice(f.start, f.end));
    });
    expect(spans).toEqual([
      ['那/就/那就……吧'],
      ['要不'],
      ['等一下', '我看看', '我看一下'],
    ]);
  });

  it('asks for nothing, so it completes explicitly', () => {
    expect(t.blanks ?? {}).toEqual({});
    expect(taskControlMode(t)).toBe('complete');
  });
});

describe('六C ➏: the dialogue analysis', () => {
  const t = task('tblt-hsk4.u06.C.t6');
  const match = stimulusOf(t, 'sectionMatch') as SectionMatchStimulus;

  it('has the workbook’s six parts, in order', () => {
    expect(match.parts).toHaveLength(6);
    expect(match.parts.map((part) => part.text)).toEqual([
      '向售票员提出要求',
      '售票员给出不同车次的选项',
      '乘客根据情况做出决定：',
      '售票员跟乘客确认车次、座位和价格',
      '乘客提交证件（身份证或护照）',
      '确认支付方式，完成支付',
    ]);
    // ③ is the part with the workbook's two branches printed under it.
    expect(match.parts[2]!.lines).toHaveLength(2);
  });

  it('cuts the dialogue into six consecutive runs, each tagged with its part', () => {
    expect(match.sections).toHaveLength(6);
    const answers = match.sections.map((section) => t.blanks![section.blankId]!.answer);
    expect(answers).toEqual([1, 2, 3, 4, 5, 6].map((n) => indexToCircled(n)));
  });

  it('replays ➍’s transcript with its cloze blanks filled in', () => {
    const text = match.sections.flatMap((s) => s.lines.map((line) => line.text));
    expect(text[0]).toBe('你好，买一张去上海的商务票。');
    // ➍ asks for these four words; the analysis prints them, because it asks about the
    // sections rather than the blank.
    const joined = text.join('');
    for (const word of ['那2点56的', '你要不买那个吧', '我看一下啊', '等一下我看看']) {
      expect(joined).toContain(word);
    }
    // No cloze markers: ➍ is where the blanks are.
    expect(joined).not.toContain('{{');
  });

  it('ends with the 想一想 box', () => {
    expect(match.thinking).toContain('想一想');
  });

  it('is graded, six blanks and nothing to type', () => {
    expect(Object.keys(t.blanks ?? {})).toHaveLength(6);
    expect(taskControlMode(t)).toBe('graded');
  });
});

describe('六C ➐: the role-play', () => {
  const t = task('tblt-hsk4.u06.C.t7');
  const roleplay = stimulusOf(t, 'roleplay') as RoleplayStimulus;

  it('asks the three booking questions with the workbook’s hints', () => {
    expect(roleplay.requirements.map((r) => r.prompt)).toEqual([
      '你现在在哪里',
      '你想去哪里',
      '你希望怎样的座位',
    ]);
    expect(roleplay.requirements[2]!.hint).toContain('软卧');
  });

  it('declares the two swapped-role chats the task asks for', () => {
    expect(roleplay.chats).toHaveLength(2);
    const [first, second] = roleplay.chats;
    expect(first!.studentRole).toBe('乘客');
    expect(first!.aiRole).toBe('售票员');
    expect(second!.studentRole).toBe('售票员');
    expect(second!.aiRole).toBe('乘客');
  });

  it('stores each conversation in its own chat blank', () => {
    const ids = roleplay.chats.map((chat) => chat.blankId);
    expect(ids).toEqual(['b4', 'b5']);
    for (const id of ids) expect(t.blanks![id]!.kind).toBe('chat');
  });

  it('builds the scene from the three answers', () => {
    expect(roleplaySituation(roleplay, { b1: '北京', b2: '上海', b3: '二等' })).toBe(
      '你现在在哪里：北京。你想去哪里：上海。你希望怎样的座位：二等。',
    );
  });

  it('completes explicitly: the chats are practice, not a submission', () => {
    expect(taskControlMode(t)).toBe('complete');
  });
});

describe('the unit’s content version', () => {
  it('moved for the re-authored lesson C', () => {
    // Responses from before ➎–➐ existed are discarded on load (ADR-0044), because lesson C's
    // task t4 kept its blanks but the book gained three tasks.
    expect(TBLT_HSK4_CONTENT_VERSION).toBe(5);
    expect(tbltHsk4.contentVersion).toBe(TBLT_HSK4_CONTENT_VERSION);
  });

  it('validates with no errors after the addition', () => {
    expect(validateBook(tbltHsk4).filter((issue) => issue.level === 'error')).toEqual([]);
  });
});
