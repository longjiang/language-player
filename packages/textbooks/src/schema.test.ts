import { describe, expect, it } from 'vitest';
import { assertValid, validateBook, validateTask } from './schema';
import { tbltHsk4 } from './content/tblt-hsk4/book';
import { TBLT_HSK4_ASSET_KEYS } from './content/tblt-hsk4/assets';
import { allTasks } from './loaders';
import { assetKeysIn, BookMeta, dialogPictureSetIds, inlineBankIds, pictureSetsIn } from './types';
import type { Task } from './types';

const base = (over: Partial<Task> = {}): Task => ({
  id: 'tblt-hsk4.u06.B.t9',
  number: '➒',
  sourcePage: 1,
  instructions: '填词',
  body: [{ kind: 'passage', text: '比较{{b1}}。' }],
  blanks: { b1: { id: 'b1', kind: 'type', answer: '新' } },
  ...over,
});

const errorsOf = (issues: ReturnType<typeof validateTask>) =>
  issues.filter((i) => i.level === 'error').map((i) => i.message);

describe('validateTask', () => {
  it('accepts a well-formed task', () => {
    expect(errorsOf(validateTask(base()))).toEqual([]);
  });

  it('rejects a blank with no answer', () => {
    const t = base({ blanks: { b1: { id: 'b1', kind: 'type', answer: '' } } });
    expect(errorsOf(validateTask(t)).join()).toContain('has no answer');
  });

  it('rejects a marker with no matching blank', () => {
    const t = base({ body: [{ kind: 'passage', text: '比较{{b1}}，也{{b2}}。' }] });
    expect(errorsOf(validateTask(t)).join()).toContain('"b2" has no matching entry');
  });

  it('rejects a blank no marker references', () => {
    const t = base({
      blanks: {
        b1: { id: 'b1', kind: 'type', answer: '新' },
        b2: { id: 'b2', kind: 'type', answer: '快' },
      },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('is not referenced by any');
  });

  it('rejects a duplicated reference', () => {
    const t = base({ body: [{ kind: 'passage', text: '{{b1}}和{{b1}}' }] });
    expect(errorsOf(validateTask(t)).join()).toContain('Duplicate blank references');
  });

  it('rejects an imageMap pin outside the image', () => {
    // The control would be clipped by the frame's overflow-hidden, leaving a blank the
    // student can never reach — and the task still renders, so nothing else reports it.
    const t = base({
      body: [{ kind: 'imageMap', id: 'm', image: 'tblt-hsk4/u06/a1-map.png', pins: [{ blankId: 'b1', x: 104, y: 12 }] }],
      blanks: { b1: { id: 'b1', kind: 'choose', answer: 'B', optionSet: 'ps1' } },
      answerKeyRaw: '① B。',
    });
    expect(errorsOf(validateTask(t)).join()).toContain('outside the image');
  });

  it('accepts an imageMap pin inside the image', () => {
    const t = base({
      body: [{ kind: 'imageMap', id: 'm', image: 'tblt-hsk4/u06/a1-map.png', pins: [{ blankId: 'b1', x: 32.5, y: 8.26 }] }],
      blanks: { b1: { id: 'b1', kind: 'choose', answer: 'B', optionSet: 'ps1' } },
      answerKeyRaw: '① B。',
    });
    expect(errorsOf(validateTask(t)).join()).not.toContain('outside the image');
  });

  it('accepts a blank referenced only by numberedBlanks', () => {
    const t = base({
      body: [{ kind: 'numberedBlanks', ids: ['b1'] }],
      blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A', optionSet: 'ps1' } },
      answerKeyRaw: '① A。',
    });
    // The pictureSet is referenced, so the only complaint is the missing set.
    expect(errorsOf(validateTask(t)).join()).toContain('missing pictureSet');
    expect(errorsOf(validateTask(t)).join()).not.toContain('not referenced');
  });

  it('rejects a choose blank pointing at a missing bank', () => {
    const t = base({ blanks: { b1: { id: 'b1', kind: 'choose', answer: '新', bank: 'nope' } } });
    expect(errorsOf(validateTask(t)).join()).toContain('references missing bank');
  });

  it('rejects a choose answer that is not in its bank', () => {
    const t = base({
      blanks: { b1: { id: 'b1', kind: 'choose', answer: '快', bank: 'w1' } },
      banks: [{ id: 'w1', items: ['新', '旧'] }],
    });
    expect(errorsOf(validateTask(t)).join()).toContain('is not in bank');
  });

  it('rejects an answer that disagrees with the printed key', () => {
    const t = base({ answerKeyRaw: '① 快。' });
    expect(errorsOf(validateTask(t)).join()).toContain('disagrees with the key');
  });

  it('rejects a blank missing from the key', () => {
    const t = base({ answerKeyRaw: '② 快。' });
    expect(errorsOf(validateTask(t)).join()).toContain('absent from the answer key');
  });

  it('does not require a key entry for a given blank', () => {
    const t = base({
      body: [{ kind: 'passage', text: '{{b1}}{{b2}}' }],
      blanks: {
        b1: { id: 'b1', kind: 'given', answer: '快' },
        b2: { id: 'b2', kind: 'type', answer: '新' },
      },
      answerKeyRaw: '② 新。',
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('flags a missing audio asset when a manifest is supplied', () => {
    const t = base({ audio: [{ key: 'u06/B/t2.mp3' }] });
    const issues = validateTask(t, { assetKeys: new Set(['other.mp3']) });
    expect(errorsOf(issues).join()).toContain('not in the asset manifest');
  });

  it('warns rather than errors on soft problems', () => {
    const t = base({ sourcePage: undefined, type: 'listening' });
    const warnings = validateTask(t).filter((i) => i.level === 'warning').map((i) => i.message);
    expect(warnings.join()).toContain('no sourcePage');
    expect(warnings.join()).toContain('no audio');
  });

  it('requires instructions', () => {
    expect(errorsOf(validateTask(base({ instructions: '' }))).join()).toContain('no instructions');
  });

  // A carried slot shows an earlier task's pick (B ➏'s pictures from B ➎). It has no
  // answer of its own, so the answer rule must not apply — but it must say where the pick
  // comes from, or the box is empty forever with nothing to report it.
  it('accepts a carried slot that names an earlier task and blank', () => {
    const t = base({
      body: [{ kind: 'passage', text: '正文{{b1}}' }],
      blanks: {
        b1: {
          id: 'b1',
          kind: 'carried',
          answer: '',
          carriedFrom: { taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' },
        },
      },
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('rejects a carried slot that does not say what it carries', () => {
    const t = base({ blanks: { b1: { id: 'b1', kind: 'carried', answer: '' } } });
    expect(errorsOf(validateTask(t)).join()).toContain('does not say which task/blank');
  });

  it('rejects a carried slot declaring its own answer, bank or set', () => {
    const t = base({
      blanks: {
        b1: {
          id: 'b1',
          kind: 'carried',
          answer: 'A',
          carriedFrom: { taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' },
        },
      },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('cannot declare an answer');
  });

  it('rejects carriedFrom on a blank that is not carried', () => {
    const t = base({
      blanks: {
        b1: {
          id: 'b1',
          kind: 'type',
          answer: '新',
          carriedFrom: { taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' },
        },
      },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('declares carriedFrom but is not a carried blank');
  });
});

describe('the shipped book', () => {
  const issues = validateBook(tbltHsk4);

  it('has no validation errors', () => {
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
  });

  it('passes assertValid', () => {
    expect(() => assertValid(issues, 'tblt-hsk4')).not.toThrow();
  });

  it('every task has a unique id and a parseable unit prefix', () => {
    const ids = allTasks(tbltHsk4).map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const task of allTasks(tbltHsk4)) {
      expect(task.id.startsWith('tblt-hsk4.u06.')).toBe(true);
    }
  });

  it('every task declares at least one stimulus', () => {
    for (const task of allTasks(tbltHsk4)) {
      expect(task.body.length).toBeGreaterThan(0);
    }
  });

  it('offers every picture set a blank answers from at the blank, and prints only the vocabulary sets', () => {
    // A set whose letters are answers is the option list: it is opened at the blank and not
    // printed on the page (SPEC-095 § Picture choices). The only sets the workbook prints are
    // E ➊/➋'s vocabulary, which no blank answers from and which the dictation asks the student
    // to write — removing those would remove the words being tested.
    const printed: string[] = [];
    for (const task of allTasks(tbltHsk4)) {
      const inDialog = dialogPictureSetIds(task);
      for (const id of pictureSetsIn(task).keys()) {
        if (!inDialog.has(id)) printed.push(`${task.id}/${id}`);
      }
    }
    expect(printed).toEqual(['tblt-hsk4.u06.E.t1/vocab', 'tblt-hsk4.u06.E.t2/vocab']);
  });

  it('offers every bank printed at the foot of a task in the dialog at the blank', () => {
    // The pool used to sit under the task, and a student who never scrolled to it never saw
    // there were choices. A bank a passage prints under itself (A ➍'s per-summary pools) is
    // already beside its blanks and stays printed; every other bank a `choose` blank draws on
    // opens at the blank instead (SPEC-095 § Banks).
    for (const task of allTasks(tbltHsk4)) {
      const inline = inlineBankIds(task);
      for (const bank of task.banks ?? []) {
        if (inline.has(bank.id)) continue;
        const drawnByChoose = Object.values(task.blanks ?? {}).some(
          (blank) => blank.bank === bank.id && blank.kind === 'choose',
        );
        if (!drawnByChoose) continue;
        expect(bank.choicesInDialog, `${task.id} bank ${bank.id}`).toBe(true);
      }
    }
  });

  it('gives every worked example the dialog bank its answer came from', () => {
    // A given blank names its bank so its chip can open the choices read-only and its answer can
    // show eliminated (B ➏'s ① A). Without the reference the chip is inert and the option looks
    // available to the other blanks. A pool's given answers are the exception: A ➍'s pools are
    // inline reference lists, and its worked examples are words in the text, not picks.
    for (const task of allTasks(tbltHsk4)) {
      const inline = inlineBankIds(task);
      for (const bank of task.banks ?? []) {
        if (!bank.choicesInDialog || inline.has(bank.id)) continue;
        for (const blank of Object.values(task.blanks ?? {})) {
          if (blank.kind !== 'given') continue;
          const picks = blank.answer
            .split(/[、,，]/)
            .map((part) => part.trim())
            .filter(Boolean);
          if (picks.length === 0 || !picks.every((pick) => bank.items.includes(pick))) continue;
          expect(blank.bank, `${task.id} ${blank.id} should name ${bank.id}`).toBe(bank.id);
        }
      }
    }
  });
});

describe('asset manifest', () => {
  const issues = validateBook(tbltHsk4, { assetKeys: TBLT_HSK4_ASSET_KEYS });

  it('every asset the content references is declared in the manifest', () => {
    // This is the check that catches a mistyped audio filename or image key: a
    // content reference to an unpublished asset is a broken exercise, and it is
    // far cheaper to catch here than in front of a student.
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
  });

  it('declares no duplicate keys', () => {
    expect(new Set(TBLT_HSK4_ASSET_KEYS).size).toBe(TBLT_HSK4_ASSET_KEYS.length);
  });

  it('declares no asset that nothing references', () => {
    // Uses the same walk as the validator, so a new declaration point cannot make
    // the two disagree.
    const referenced = new Set<string>();
    for (const task of allTasks(tbltHsk4)) {
      for (const ref of assetKeysIn(task)) referenced.add(ref.key);
    }
    // The manifest lists what tasks need; files staged for tasks not yet authored
    // are declared separately and deliberately not required to be referenced.
    const unused = TBLT_HSK4_ASSET_KEYS.filter((key) => !referenced.has(key));
    expect(unused).toEqual([]);
  });
});

describe('picture sets and shared key items', () => {
  const withSet = (over: Partial<Task> = {}): Task =>
    base({
      body: [
        {
          kind: 'pictureSet',
          id: 'ps1',
          items: [
            { letter: 'A', label: '一', image: 'x/a.png' },
            { letter: 'B', label: '二', image: 'x/b.png' },
          ],
        },
        { kind: 'numberedBlanks', ids: ['b1'] },
      ],
      blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A', optionSet: 'ps1' } },
      answerKeyRaw: '① A。',
      ...over,
    });

  it('accepts a blank answered from a picture set', () => {
    expect(errorsOf(validateTask(withSet()))).toEqual([]);
  });

  it('rejects an answer that is not a letter in the set', () => {
    const t = withSet({
      blanks: { b1: { id: 'b1', kind: 'choose', answer: 'Z', optionSet: 'ps1' } },
      answerKeyRaw: '① Z。',
    });
    expect(errorsOf(validateTask(t)).join()).toContain('is not a letter in pictureSet');
  });

  it('rejects a reference to a set that does not exist', () => {
    const t = withSet({
      blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A', optionSet: 'nope' } },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('references missing pictureSet');
  });

  it('rejects a choose blank with neither a bank nor an option set', () => {
    const t = base({ blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A' } } });
    expect(errorsOf(validateTask(t)).join()).toContain('neither a bank nor an optionSet');
  });

  it('lets two blanks share one key item (the A ➌ row shape)', () => {
    // `2. 金敏俊: B、c` gives both the "how" and the "where" answer in one item,
    // so both blanks of that row cite it.
    const t = base({
      body: [{ kind: 'passage', text: '{{b1}}{{b2}}' }],
      blanks: {
        b1: { id: 'b1', kind: 'type', answer: 'B', keyIndex: 2 },
        b2: { id: 'b2', kind: 'type', answer: 'c', keyIndex: 2 },
      },
      answerKeyRaw: '2. 金名: B、c。',
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('still catches an answer that disagrees within a shared key item', () => {
    const t = base({
      body: [{ kind: 'passage', text: '{{b1}}{{b2}}' }],
      blanks: {
        b1: { id: 'b1', kind: 'type', answer: 'B', keyIndex: 2 },
        b2: { id: 'b2', kind: 'type', answer: 'X', keyIndex: 2 },
      },
      answerKeyRaw: '2. 金名: B、c。',
    });
    expect(errorsOf(validateTask(t)).join()).toContain('disagrees with the key');
  });

  it('accepts a picture set nothing references — it is a printed reference grid', () => {
    // E ➊/➋ print their vocabulary as pictures and ask for it as dictation, so a set no
    // blank answers from is deliberate: it is rendered as a reference grid, not offered at
    // a blank (SPEC-095 § Picture choices).
    const t = base({
      body: [
        { kind: 'pictureSet', id: 'vocab', items: [{ letter: 'A', label: '一', image: 'x/a.png' }] },
        { kind: 'passage', text: '{{b1}}' },
      ],
    });
    const warnings = validateTask(t).filter((i) => i.level === 'warning').map((i) => i.message);
    expect(warnings.join()).not.toContain('never referenced');
    expect(errorsOf(validateTask(t))).toEqual([]);
  });
});

describe('mock app goals', () => {
  const app = (over: Partial<Task> = {}): Task =>
    base({
      body: [
        {
          kind: 'mockApp',
          app: 'railway-12306',
          fallbackImage: 'x/fallback.png',
          goals: [
            { id: 'fastest', blankId: 'b1' },
            { id: 'cheapest', blankId: 'b2' },
          ],
        },
      ],
      blanks: {
        b1: { id: 'b1', kind: 'goal', answer: 'G49' },
        b2: { id: 'b2', kind: 'goal', answer: 'K1275' },
      },
      answerKeyRaw: '① G49; ② K1275。',
      ...over,
    });

  it('accepts goals linked to goal blanks', () => {
    expect(errorsOf(validateTask(app()))).toEqual([]);
  });

  it('rejects a goal linking a blank that is not a goal blank', () => {
    const t = app({
      blanks: {
        b1: { id: 'b1', kind: 'goal', answer: 'G49' },
        b2: { id: 'b2', kind: 'type', answer: 'K1275' },
      },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('must reference a goal or given blank');
  });

  it('allows a goal to link a worked example, which is demonstrated not scored', () => {
    // The 12306 app naturally answers all six questions, but ① is pre-filled in
    // the workbook — `given` already means exactly that.
    const t = app({
      blanks: {
        b1: { id: 'b1', kind: 'given', answer: 'G49' },
        b2: { id: 'b2', kind: 'goal', answer: 'K1275' },
      },
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('rejects a goal blank nothing links', () => {
    const t = app({
      body: [{ kind: 'mockApp', app: 'x', goals: [{ id: 'a', blankId: 'b1' }] }],
    });
    expect(errorsOf(validateTask(t)).join()).toContain('is not linked from any mockApp goal');
  });

  it('rejects a duplicate goal id', () => {
    const t = app({
      body: [
        {
          kind: 'mockApp',
          app: 'x',
          goals: [
            { id: 'a', blankId: 'b1' },
            { id: 'a', blankId: 'b2' },
          ],
        },
      ],
    });
    expect(errorsOf(validateTask(t)).join()).toContain('declares goal "a" twice');
  });

  it('rejects a goal blank that draws from a bank', () => {
    const t = app({
      blanks: {
        b1: { id: 'b1', kind: 'goal', answer: 'G49', bank: 'w1' },
        b2: { id: 'b2', kind: 'goal', answer: 'K1275' },
      },
      banks: [{ id: 'w1', items: ['G49'] }],
    });
    expect(errorsOf(validateTask(t)).join()).toContain('cannot draw from a bank');
  });

  it('checks every accepted answer against the key, not only the primary one', () => {
    // A goal satisfied by any of several trains must not accept a train the
    // printed key does not list.
    const t = app({
      blanks: {
        b1: { id: 'b1', kind: 'goal', answer: 'G49', accept: ['G999'] },
        b2: { id: 'b2', kind: 'goal', answer: 'K1275' },
      },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('"G999" disagrees with the key');
  });
});

describe('ungraded and dictation stimuli', () => {
  it('accepts a free blank with no answer key entry', () => {
    const t = base({
      body: [{ kind: 'freeWrite', blankId: 'b1' }],
      blanks: { b1: { id: 'b1', kind: 'free', answer: '' } },
      answerKeyRaw: '',
    });
    // Free text has no answer to require, so nothing should complain.
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('accepts a dictation stimulus whose ids reference type blanks', () => {
    const t = base({
      body: [{ kind: 'dictation', ids: ['b1'] }],
      blanks: { b1: { id: 'b1', kind: 'type', answer: '我需要在北京转机', expectedLength: 8 } },
      answerKeyRaw: '① 我需要在北京转机。',
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('accepts note cards', () => {
    const t = base({
      body: [{ kind: 'noteCards', cards: [{ blankId: 'b1', title: '路线' }] }],
      blanks: { b1: { id: 'b1', kind: 'free', answer: '' } },
      answerKeyRaw: '',
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });
});

describe('item audio', () => {
  const withAudio = (over: Partial<Task>) =>
    base({ audio: [{ key: 'tblt-hsk4/u06/row.mp3' }], ...over });

  it('accepts a recording declared on a blank that is its own item', () => {
    // A numbered slot (or a dictation item) is one blank, so the blank is the item.
    const t = base({
      audio: undefined,
      body: [{ kind: 'numberedBlanks', ids: ['b1'] }],
      blanks: { b1: { id: 'b1', kind: 'type', answer: '新', audio: [{ key: 'a.mp3' }] } },
    });
    expect(errorsOf(validateTask(t, { assetKeys: ['a.mp3'] }))).toEqual([]);
  });

  it('rejects a recording on a blank that lives in a passage', () => {
    // The block owns the recording there; a per-blank control has nowhere to sit.
    const t = withAudio({
      audio: undefined,
      blanks: { b1: { id: 'b1', kind: 'type', answer: '新', audio: [{ key: 'a.mp3' }] } },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('the block owns the recording');
  });

  it('rejects a recording on a blank inside a dialogue line', () => {
    const t = base({
      body: [{ kind: 'dialogue', lines: [{ speaker: '甲', text: '{{b1}}' }] }],
      blanks: { b1: { id: 'b1', kind: 'type', answer: '新', audio: [{ key: 'a.mp3' }] } },
    });
    expect(errorsOf(validateTask(t)).join()).toContain('the block owns the recording');
  });

  it('checks a recording declared on a table row against the manifest', () => {
    const t = base({
      audio: undefined,
      body: [{ kind: 'dataTable', columns: ['a'], rows: [{ cells: ['{{b1}}'], audio: [{ key: 'x.mp3' }] }] }],
    });
    expect(errorsOf(validateTask(t, { assetKeys: ['other.mp3'] })).join()).toContain('dataTable row 1');
  });

  it('checks a recording declared on an audio block against the manifest', () => {
    const t = base({ audio: undefined, body: [{ kind: 'audio', tracks: [{ key: 'x.mp3' }] }] });
    expect(errorsOf(validateTask(t, { assetKeys: ['other.mp3'] })).join()).toContain('audio block');
  });

  it('checks a recording declared on a passage block against the manifest', () => {
    const t = base({
      audio: undefined,
      body: [{ kind: 'passage', text: '{{b1}}', audio: [{ key: 'x.mp3' }] }],
    });
    expect(errorsOf(validateTask(t, { assetKeys: ['other.mp3'] })).join()).toContain('passage block');
  });
});

describe('authored item audio', () => {
  it('binds the item-per-recording tasks and leaves A ➊ task-level', () => {
    const byId = new Map(allTasks(tbltHsk4).map((t) => [t.id, t]));
    // A ➌: five speakers, each recording on their row.
    const a3 = byId.get('tblt-hsk4.u06.A.t3')!;
    const table = a3.body.find((b) => b.kind === 'dataTable') as { rows: { audio?: unknown[] }[] };
    expect(table.rows.length).toBe(5);
    expect(table.rows.every((r) => (r.audio?.length ?? 0) === 1)).toBe(true);
    // A ➊: nine tracks on the task, none on an item.
    const a1 = byId.get('tblt-hsk4.u06.A.t1')!;
    expect(a1.audio?.length).toBe(9);
    expect(a1.body.some((b) => 'audio' in b && b.audio)).toBe(false);
  });

  it('moves A ➋ and the dictation recordings onto their blanks', () => {
    const byId = new Map(allTasks(tbltHsk4).map((t) => [t.id, t]));
    const a2 = byId.get('tblt-hsk4.u06.A.t2')!;
    expect(a2.audio).toBeUndefined();
    const keyed = Object.values(a2.blanks!).filter((b) => b.audio?.length);
    expect(keyed.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7']);
  });
});

describe('recall stimuli (D ➐)', () => {
  const book = (taskId: string): BookMeta =>
    ({
      id: 'tblt-hsk4',
      unit: undefined,
      units: [
        {
          id: 'u06',
          lessons: [
            {
              id: 'D',
              letter: 'D',
              title: 't',
              canDo: 'c',
              tasks: [
                base({ id: 'tblt-hsk4.u06.D.t6' }),
                base({
                  id: 'tblt-hsk4.u06.D.t7',
                  number: '➐',
                  body: [{ kind: 'recall', taskId, items: [{ blankId: 'b1', title: '路线' }] }],
                }),
              ],
            },
          ],
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ],
    }) as any;

  it('accepts a recall that names a task in the same book', () => {
    const issues = validateBook(book('tblt-hsk4.u06.D.t6'));
    expect(issues.filter((i) => i.message.includes('Recall stimulus'))).toEqual([]);
  });

  it('rejects a recall pointing at a task that does not exist', () => {
    // A wrong id renders nothing at all, silently, which is worth catching here.
    const issues = validateBook(book('tblt-hsk4.u06.D.t9'));
    expect(issues.some((i) => i.message.includes('Recall stimulus points at'))).toBe(true);
  });
});

/**
 * B ➏ carries B ➎'s six illustrations. Both ends of that reference live in different
 * tasks, so the checks belong in `validateBook` — a carried slot whose source is missing
 * renders an empty box forever, and nothing else would report it.
 */
describe('carried slots between tasks (B ➎ → B ➏)', () => {
  const slotTask: Task = base({
    id: 'tblt-hsk4.u06.B.t5',
    body: [
      { kind: 'pictureSet', id: 'ps', items: [{ letter: 'A', label: '一', image: 'b/pic.png' }] },
      { kind: 'passage', text: '正文{{b1}}' },
    ],
    blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A', optionSet: 'ps' } },
  });

  const carriedTask = (from: { taskId: string; blankId: string }): Task =>
    base({
      id: 'tblt-hsk4.u06.B.t6',
      body: [{ kind: 'passage', text: '正文{{b1}}' }],
      blanks: { b1: { id: 'b1', kind: 'carried', answer: '', carriedFrom: from } },
    });

  const book = (tasks: Task[]): BookMeta =>
    ({
      id: 'tblt-hsk4',
      title: 'B',
      l2: 'zh',
      contentVersion: 3,
      units: [
        { id: 'u06', number: 6, title: 'U', lessons: [{ id: 'B', letter: 'B', title: 'B', tasks }] },
      ],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;

  it('accepts a slot carried from another task’s picture blank', () => {
    const issues = validateBook(
      book([slotTask, carriedTask({ taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' })]),
    );
    expect(issues.filter((i) => i.message.includes('Carried blank'))).toEqual([]);
  });

  it('rejects a slot carried from a task this book does not have', () => {
    const issues = validateBook(
      book([slotTask, carriedTask({ taskId: 'tblt-hsk4.u06.B.t9', blankId: 'b1' })]),
    );
    expect(issues.some((i) => i.message.includes('which this book does not have'))).toBe(true);
  });

  it('rejects a slot carried from a blank that does not exist', () => {
    const issues = validateBook(
      book([slotTask, carriedTask({ taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b9' })]),
    );
    expect(issues.some((i) => i.message.includes('which does not exist'))).toBe(true);
  });

  it('rejects carrying a blank that is not a picture slot', () => {
    const notASlot: Task = base({
      id: 'tblt-hsk4.u06.B.t5',
      body: [{ kind: 'passage', text: '正文{{b1}}' }],
      blanks: { b1: { id: 'b1', kind: 'type', answer: '新' } },
    });
    const issues = validateBook(
      book([notASlot, carriedTask({ taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' })]),
    );
    expect(issues.some((i) => i.message.includes('not a picture-set slot'))).toBe(true);
  });

  it('rejects a slot that carries from its own task', () => {
    const selfCarry: Task = base({
      id: 'tblt-hsk4.u06.B.t6',
      body: [
        { kind: 'pictureSet', id: 'ps', items: [{ letter: 'A', label: '一', image: 'b/pic.png' }] },
        { kind: 'passage', text: '正文{{b1}}{{b2}}' },
      ],
      blanks: {
        b1: { id: 'b1', kind: 'choose', answer: 'A', optionSet: 'ps' },
        b2: {
          id: 'b2',
          kind: 'carried',
          answer: '',
          carriedFrom: { taskId: 'tblt-hsk4.u06.B.t6', blankId: 'b1' },
        },
      },
    });
    const issues = validateBook(book([selfCarry]));
    expect(issues.some((i) => i.message.includes('carries from its own task'))).toBe(true);
  });
});

describe('transcripts', () => {
  const withTranscript = (transcript: { speaker?: string; text: string }[]) =>
    base({
      audio: [{ key: 'a/one.mp3', transcript }],
      blanks: {},
      body: [{ kind: 'audio', tracks: [{ key: 'a/one.mp3' }] }],
    });

  it('accepts a transcript on a recording', () => {
    const issues = validateTask(
      withTranscript([{ speaker: '男', text: '西安是我的老家。' }, { text: '然后是正文。' }]),
      { assetKeys: new Set(['a/one.mp3']) },
    );
    expect(errorsOf(issues)).toEqual([]);
  });

  it('rejects a blank marker inside a transcript', () => {
    // The dialog renders read-only text, so a marker there is a blank nothing renders —
    // and the recording does not have a hole in it where the student hears a word.
    const issues = validateTask(withTranscript([{ text: '下了飞机以后{{b1}}，' }]));
    expect(errorsOf(issues).join()).toContain('A transcript is read-only text');
  });

  it('rejects an empty transcript line', () => {
    const issues = validateTask(withTranscript([{ speaker: '男', text: '   ' }]));
    expect(errorsOf(issues).join()).toContain('is empty');
  });

  it('rejects one recording carrying two different transcripts across the book', () => {
    // The index is keyed by recording, so the second declaration would be ignored —
    // silently showing one task's text for another's recording.
    const one = base({
      id: 'tblt-hsk4.u06.D.t2',
      audio: [{ key: 'a/shared.mp3', transcript: [{ text: '第一版' }] }],
      blanks: {},
      body: [{ kind: 'audio', tracks: [{ key: 'a/shared.mp3' }] }],
    });
    const two = { ...one, id: 'tblt-hsk4.u06.D.t3', audio: [{ key: 'a/shared.mp3', transcript: [{ text: '第二版' }] }] };
    const bookMeta: BookMeta = {
      id: 'tblt-hsk4',
      title: 'T',
      l2: 'zh',
      contentVersion: 1,
      units: [{ id: 'u06', number: 6, title: 'U6', lessons: [{ id: 'D', letter: 'D', title: 'D', tasks: [one, two] }] }],
    };
    const issues = validateBook(bookMeta);
    expect(issues.some((i) => i.message.includes('two different transcripts'))).toBe(true);
  });

  it('accepts the same transcript declared twice for one recording', () => {
    const one = base({
      id: 'tblt-hsk4.u06.D.t2',
      audio: [{ key: 'a/shared.mp3', transcript: [{ text: '同一版' }] }],
      blanks: {},
      body: [{ kind: 'audio', tracks: [{ key: 'a/shared.mp3' }] }],
    });
    const two = { ...one, id: 'tblt-hsk4.u06.D.t3' };
    const bookMeta: BookMeta = {
      id: 'tblt-hsk4',
      title: 'T',
      l2: 'zh',
      contentVersion: 1,
      units: [{ id: 'u06', number: 6, title: 'U6', lessons: [{ id: 'D', letter: 'D', title: 'D', tasks: [one, two] }] }],
    };
    expect(validateBook(bookMeta).filter((i) => i.message.includes('two different transcripts'))).toEqual([]);
  });
});

describe('typed blanks and the pool they draw from', () => {
  const typed = (over: Partial<Task> = {}) =>
    base({
      body: [{ kind: 'passage', text: '比较{{b1}}。', banks: ['pool'] }],
      blanks: { b1: { id: 'b1', kind: 'type', answer: '舒服', bank: 'pool' } },
      banks: [{ id: 'pool', items: ['舒服', '随处'] }],
      ...over,
    });

  it('accepts a typed blank whose answer is one of the pool’s words', () => {
    expect(errorsOf(validateTask(typed()))).toEqual([]);
  });

  it('rejects a typed blank whose answer is not in its pool', () => {
    // The student can only write what the pool in front of them offers. This is the rule
    // that caught A ➍ (5) ① answering 要 against a pool that printed 差不多.
    const issues = validateTask(typed({ blanks: { b1: { id: 'b1', kind: 'type', answer: '要', bank: 'pool' } } }));
    expect(errorsOf(issues).join()).toContain('is not in bank "pool"');
  });

  it('rejects a typed blank naming a pool that does not exist', () => {
    const issues = validateTask(typed({ banks: [] }));
    expect(errorsOf(issues).join()).toContain('references missing bank "pool"');
  });

  it('rejects a passage printing a pool that does not exist', () => {
    const issues = validateTask(typed({ body: [{ kind: 'passage', text: '比较{{b1}}。', banks: ['nope'] }] }));
    expect(errorsOf(issues).join()).toContain('prints missing bank "nope"');
  });

  it('warns when options are printed away from the blanks they answer', () => {
    const issues = validateTask(
      typed({
        body: [
          { kind: 'passage', text: '比较{{b1}}。', banks: ['pool'] },
          { kind: 'passage', text: '再说{{b2}}。' },
        ],
        blanks: {
          b1: { id: 'b1', kind: 'type', answer: '舒服', bank: 'pool' },
          b2: { id: 'b2', kind: 'type', answer: '随处', bank: 'pool' },
        },
      }),
    );
    const warnings = issues.filter((i) => i.level === 'warning').map((i) => i.message).join();
    expect(warnings).toContain('where its options are not shown');
  });

  it('does not warn when a pool is printed with the blanks it answers', () => {
    const issues = validateTask(
      typed({
        blanks: { b1: { id: 'b1', kind: 'type', answer: '舒服', bank: 'pool' } },
      }),
    );
    expect(issues.filter((i) => i.level === 'warning').map((i) => i.message).join()).not.toContain(
      'not shown',
    );
  });
});

describe('banks offered in a dialog', () => {
  const dialogTask = (over: Partial<Task> = {}) =>
    base({
      body: [{ kind: 'passage', text: '比较{{b1}}。', banks: ['seats'] }],
      blanks: { b1: { id: 'b1', kind: 'choose', answer: '无座', bank: 'seats' } },
      banks: [{ id: 'seats', items: ['无座', '商务座'], choicesInDialog: true }],
      ...over,
    });

  it('accepts a dialog bank whose blanks are chosen', () => {
    expect(errorsOf(validateTask(dialogTask()))).toEqual([]);
  });

  it('rejects a typed blank drawing on a dialog bank', () => {
    // A typed blank has nowhere to put a pick, so its options cannot live in a dialog.
    const issues = validateTask(
      dialogTask({ blanks: { b1: { id: 'b1', kind: 'type', answer: '无座', bank: 'seats' } } }),
    );
    expect(errorsOf(issues).join()).toContain('only a choose blank can be picked from one');
  });
});

describe('column pictures', () => {
  const table = (columnImages?: string[]) =>
    base({
      body: [{ kind: 'dataTable', columns: ['A', 'B'], columnImages, rows: [{ cells: ['x', 'y'] }] }],
      blanks: {},
    });

  it('accepts one picture per column', () => {
    const options = { assetKeys: new Set(['a/one.jpg']) };
    expect(errorsOf(validateTask(table(['a/one.jpg', '']), options))).toEqual([]);
  });

  it('rejects a picture count that does not match the columns', () => {
    // Positional, so a short or long array silently misplaces the pictures.
    const issues = validateTask(table(['a/one.jpg']));
    expect(errorsOf(issues).join()).toContain('1 column pictures for 2 columns');
  });
});

/**
 * D ➋ is an `orderList`: rows dragged into the recording's order, with the position written into
 * each row's own blank. The validator has to keep the positions a permutation of 1..n, pin a
 * locked worked example where the book prints it, and make sure only a draggable row is written.
 */
describe('an orderList (D ➋)', () => {
  const shipped = () => allTasks(tbltHsk4).find((task) => task.id === 'tblt-hsk4.u06.D.t2')!;

  const withOrder = (mutate: (task: Task) => void): Task => {
    const task = structuredClone(shipped());
    mutate(task);
    return task;
  };

  const orderOf = (task: Task) => {
    const stimulus = task.body.find((s) => s.kind === 'orderList');
    if (!stimulus || stimulus.kind !== 'orderList') throw new Error('no orderList');
    return stimulus;
  };

  it('accepts the shipped drag list', () => {
    expect(errorsOf(validateTask(shipped()))).toEqual([]);
  });

  it('rejects a row pointing at a blank the task does not have', () => {
    const task = withOrder((t) => {
      orderOf(t).items[1]!.blankId = 'b99';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('references missing blank "b99"');
  });

  it('rejects two rows claiming the same position', () => {
    const task = withOrder((t) => {
      t.blanks!.b5!.answer = '4';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('both answer position 4');
  });

  it('rejects a missing position', () => {
    const task = withOrder((t) => {
      t.blanks!.b9!.answer = '9';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('missing a row that answers position 5');
  });

  it('rejects a locked row that is not a given blank', () => {
    const task = withOrder((t) => {
      t.blanks!.b1!.kind = 'choose';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('locked but its blank "b1" is "choose"');
  });

  it('rejects a locked row whose position is not its printed slot', () => {
    const task = withOrder((t) => {
      t.blanks!.b1!.answer = '2';
      t.blanks!.b3!.answer = '4';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('must answer position 1');
  });

  it('rejects a draggable row that is not a choose blank', () => {
    const task = withOrder((t) => {
      t.blanks!.b3!.kind = 'given';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('draggable but its blank "b3" is "given"');
  });

  it('rejects a row whose description blank does not exist', () => {
    const task = withOrder((t) => {
      orderOf(t).items[0]!.descriptionBlankId = 'b99';
    });
    expect(errorsOf(validateTask(task)).join()).toContain('missing description blank "b99"');
  });

  it('rejects an empty list', () => {
    const task = withOrder((t) => {
      orderOf(t).items.length = 0;
    });
    expect(errorsOf(validateTask(task)).join()).toContain('has no items');
  });
});

describe('validateTask — Focus on Form tasks (C ➎–➐)', () => {
  const patternNotes = (over: Partial<Task> = {}): Task =>
    base({
      body: [
        {
          kind: 'patternNotes',
          items: [
            { text: '可以用**那就……吧**：', examples: [{ speaker: '乘客', text: '那就下班车吧。' }] },
          ],
        },
      ],
      blanks: {},
      ...over,
    });

  it('accepts a usage note with no blanks at all', () => {
    expect(errorsOf(validateTask(patternNotes()))).toEqual([]);
  });

  it('warns when a usage note prints no example', () => {
    const t = patternNotes({
      body: [{ kind: 'patternNotes', items: [{ text: '可以用要不：', examples: [] }] }],
    });
    const issues = validateTask(t);
    expect(issues.filter((i) => i.level === 'warning').map((i) => i.message).join()).toContain(
      'prints no example exchange',
    );
  });

  const sectionMatch = (over: Partial<Task> = {}): Task =>
    base({
      body: [
        {
          kind: 'sectionMatch',
          parts: [{ text: '向售票员提出要求' }, { text: '售票员给出不同车次的选项' }],
          sections: [
            { blankId: 'b1', lines: [{ speaker: '乘客', text: '你好，买一张去上海的票。' }] },
            { blankId: 'b2', lines: [{ speaker: '售票员', text: '今天的吗？' }] },
          ],
          thinking: '想一想：他们是怎么表达自己的意思的？',
        },
      ],
      blanks: {
        b1: { id: 'b1', kind: 'choose', answer: '①' },
        b2: { id: 'b2', kind: 'choose', answer: '②' },
      },
      ...over,
    });

  it('accepts a section match whose tags are the parts’ numerals', () => {
    expect(errorsOf(validateTask(sectionMatch()))).toEqual([]);
  });

  it('rejects a tag that is not one of the parts', () => {
    const t = sectionMatch();
    t.blanks!.b2!.answer = '③';
    expect(errorsOf(validateTask(t)).join()).toContain('which is not one of the parts');
  });

  it('rejects a tag blank that is not a choose blank', () => {
    const t = sectionMatch();
    t.blanks!.b1 = { id: 'b1', kind: 'free', answer: '' };
    expect(errorsOf(validateTask(t)).join()).toContain('must be a choose blank');
  });

  it('rejects two runs tagged through the same blank', () => {
    const t = sectionMatch();
    t.body[0]!.kind === 'sectionMatch' &&
      ((t.body[0] as Extract<Task['body'][number], { kind: 'sectionMatch' }>).sections[1]!.blankId =
        'b1');
    expect(errorsOf(validateTask(t)).join()).toContain('tags two runs with the same blank');
  });

  it('rejects fewer than two parts', () => {
    const t = sectionMatch();
    t.body[0] = {
      kind: 'sectionMatch',
      parts: [{ text: '向售票员提出要求' }],
      sections: [
        { blankId: 'b1', lines: [{ text: '你好。' }] },
        { blankId: 'b2', lines: [{ text: '今天的吗？' }] },
      ],
    };
    expect(errorsOf(validateTask(t)).join()).toContain('needs at least two');
  });

  const roleplay = (over: Partial<Task> = {}): Task =>
    base({
      body: [
        {
          kind: 'roleplay',
          instructions: '现在，按照 ➏ 分析出的部分练习。',
          requirements: [
            { prompt: '你现在在哪里', hint: '（比如……）', blankId: 'b1' },
            { prompt: '你想去哪里', blankId: 'b2' },
          ],
          chats: [
            {
              id: '1',
              label: '你是乘客，AI是售票员',
              studentRole: '乘客',
              aiRole: '售票员',
              blankId: 'b3',
            },
            {
              id: '2',
              label: '你是售票员，AI是乘客',
              studentRole: '售票员',
              aiRole: '乘客',
              blankId: 'b4',
            },
          ],
          note: '如果你扮演售票员，先去 12306 查车次。',
        },
      ],
      blanks: {
        b1: { id: 'b1', kind: 'free', answer: '' },
        b2: { id: 'b2', kind: 'free', answer: '' },
        b3: { id: 'b3', kind: 'chat', answer: '' },
        b4: { id: 'b4', kind: 'chat', answer: '' },
      },
      ...over,
    });

  it('accepts a well-formed role-play', () => {
    expect(errorsOf(validateTask(roleplay()))).toEqual([]);
  });

  it('rejects a chat blank that is not a chat blank', () => {
    const t = roleplay();
    t.blanks!.b3 = { id: 'b3', kind: 'free', answer: '' };
    expect(errorsOf(validateTask(t)).join()).toContain('must be a chat blank');
  });

  it('rejects a requirement blank that is not free', () => {
    const t = roleplay();
    t.blanks!.b1 = { id: 'b1', kind: 'type', answer: '北京' };
    expect(errorsOf(validateTask(t)).join()).toContain('must be a free blank');
  });

  it('rejects a chat whose roles are not both named', () => {
    const t = roleplay();
    const body = t.body[0] as Extract<Task['body'][number], { kind: 'roleplay' }>;
    body.chats[1]!.aiRole = '';
    expect(errorsOf(validateTask(t)).join()).toContain('does not name both roles');
  });

  it('rejects two chats storing ids in the same blank', () => {
    const t = roleplay();
    const body = t.body[0] as Extract<Task['body'][number], { kind: 'roleplay' }>;
    body.chats[1]!.blankId = 'b3';
    expect(errorsOf(validateTask(t)).join()).toContain('can never be resumed');
  });

  it('rejects a chat blank that declares an answer', () => {
    const t = roleplay();
    t.blanks!.b3 = { id: 'b3', kind: 'chat', answer: 'conv-123' };
    expect(errorsOf(validateTask(t)).join()).toContain('cannot declare an answer');
  });

  it('rejects a role-play with no chats', () => {
    const t = roleplay();
    (t.body[0] as Extract<Task['body'][number], { kind: 'roleplay' }>).chats = [];
    expect(errorsOf(validateTask(t)).join()).toContain('declares no chats');
  });
});

describe('validateTask — Focus on Form chips (SPEC-121)', () => {
  it('accepts an item id with and without a custom example', () => {
    const t = base({
      focusOnForm: [
        { grammarPointId: '328' },
        { grammarPointId: '262.03', examples: ['按照区域收费。'] },
      ],
    });
    expect(errorsOf(validateTask(t))).toEqual([]);
  });

  it('rejects an id that is not an HSK 2025 item id', () => {
    const t = base({ focusOnForm: [{ grammarPointId: '262.03.1' }] });
    expect(errorsOf(validateTask(t)).join()).toContain('is not an HSK 2025 item id');
  });

  it('rejects the same point listed twice', () => {
    const t = base({
      focusOnForm: [{ grammarPointId: '328' }, { grammarPointId: '328' }],
    });
    expect(errorsOf(validateTask(t)).join()).toContain('twice');
  });

  it('rejects an empty custom example', () => {
    const t = base({ focusOnForm: [{ grammarPointId: '328', examples: ['  '] }] });
    expect(errorsOf(validateTask(t)).join()).toContain('empty example');
  });

  it('rejects a blank marker inside a chip example', () => {
    const t = base({
      focusOnForm: [{ grammarPointId: '328', examples: ['不管{{b1}}，都行。'] }],
    });
    expect(errorsOf(validateTask(t)).join()).toContain('is read-only text');
  });
});
