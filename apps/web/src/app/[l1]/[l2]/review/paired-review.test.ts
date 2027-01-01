// Exercise the real route callbacks in the same isolated VM as rating-resilience.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';

const page = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('page.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(node: ts.Node): ts.JsxSelfClosingElement | undefined {
  if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(tree) === 'ReviewConnection')
    return node;
  return ts.forEachChild(node, find);
}
const attrs = find(tree)!.attributes.properties;
function callback(name: string, ctx: object) {
  const a = attrs.find(
    (n) => ts.isJsxAttribute(n) && n.name.getText(tree) === name,
  ) as ts.JsxAttribute;
  const body = (a.initializer as ts.JsxExpression).expression!.getText(tree);
  return runInNewContext(
    ts.transpileModule('(' + body + ')', { compilerOptions: { target: ts.ScriptTarget.ES2022 } })
      .outputText,
    ctx,
  );
}
function fixture() {
  const ctx = {
    practiceDone: false,
    guard: { busy: false, pending: null },
    awaitingNext: false,
    showDefinition: false,
    testStartedAt: 0,
    scrabbleEntryPending: false,
    changeReviewMode: vi.fn(),
    handleReveal: vi.fn(),
    panels: { scrabble: { state:()=>({}), act: vi.fn(() => true) } },
    testAnswers: [],
    testQuestionIndex: 0,
    spellSubmitted: false,
    slot: {
      question: { choices: ['bag', 'map', 'compass'], correctAnswer: 'map', prompt: 'meaning' },
    },
    effectiveMode: 'choose',
    handleTestAnswer: vi.fn(),
    setSpellText: vi.fn(),
    handleSpellSubmit: vi.fn(),
    nextPractice: vi.fn(() => true),
    writable: true,
    learner: null,
    l1: { code: 'en' },
    l2Code: 'es',
    cards: [{}],
    currentIndex: 0,
    reviewMode: 'choose',
    isSpellLike: false,
    wordCtx: { form: 'mapa', text: 'El mapa.' },
    entry: { definitions: ['map'] },
    testRequestVersionRef: { current: 1 },
    setTestStartedAt: vi.fn(),
    setTestSlots: vi.fn(),
    setShowDefinition: vi.fn(),
  };
  return { ctx, act: callback('act', ctx), state: callback('state', ctx) };
}
it.each(['mixed', 'recall', 'choose', 'spell', 'scrabble'])(
  'routes %s through the page start control',
  async (mode) => {
    const { ctx, act } = fixture();
    expect(await act({ kind: 'mode', mode })).toBe(true);
    expect(ctx.changeReviewMode).toHaveBeenCalledWith(mode);
    expect(await act({ kind: 'start' })).toBe(true);
    expect(ctx.handleReveal).toHaveBeenCalledOnce();
  },
);
it('returns options without answer and dispatches only eligible answers', async () => {
  const { ctx, act, state } = fixture();
  ctx.testStartedAt = 1;
  expect(state().choices).toEqual(ctx.slot.question.choices);
  expect(state()).not.toHaveProperty('correctAnswer');
  expect(await act({ kind: 'answer', text: 'unknown' })).toBe(false);
  expect(await act({ kind: 'answer', text: 'map' })).toBe(true);
  expect(ctx.handleTestAnswer).toHaveBeenCalledWith('map');
  ctx.effectiveMode = 'spell';
  ctx.isSpellLike = true;
  Object.assign(ctx, { slot: undefined });
  expect(state()).not.toHaveProperty('target');
  expect(await act({ kind: 'answer', text: 'mapa' })).toBe(true);
  expect(ctx.handleSpellSubmit).toHaveBeenCalledWith('mapa');
  ctx.effectiveMode = 'scrabble';
  expect(await act({ kind: 'answer', text: 'apma' })).toBe(true);
  expect(ctx.panels.scrabble.act).toHaveBeenCalledOnce();
});
it('holds after reveal and requires a confirmed receipt before writable Next', async () => {
  const { ctx, act } = fixture();
  expect(await act({ kind: 'reveal' })).toBe(true);
  expect(ctx.setShowDefinition).toHaveBeenCalledWith(true);
  ctx.showDefinition = true;
  expect(await act({ kind: 'next' })).toBe(false);
  ctx.awaitingNext = true;
  expect(await act({ kind: 'mode', mode: 'spell' })).toBe(false);
  expect(await act({ kind: 'next' })).toBe(true);
  expect(ctx.nextPractice).toHaveBeenCalledOnce();
});
