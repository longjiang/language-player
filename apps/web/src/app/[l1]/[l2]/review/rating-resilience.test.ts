import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function findNode<T extends ts.Node>(root: ts.Node, predicate: (node: ts.Node) => node is T): T | undefined {
  if (predicate(root)) return root;
  return ts.forEachChild(root, child => findNode(child, predicate));
}
const declaration = findNode(tree, (node): node is ts.VariableDeclaration =>
  ts.isVariableDeclaration(node) && node.name.getText(tree) === 'handleRate')!;
const callback = (declaration.initializer as ts.CallExpression).arguments[0]!.getText(tree);
const compile = (expression: string) => ts.transpileModule(expression, {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
}).outputText;

function fixture(fail: 'schedule' | 'write' | 'feedback' | null = null, stale = false) {
  const state = { locked: false, revealed: true, writes: 0, advances: 0, errors: 0, successes: 0 };
  const timers: Array<() => void> = [];
  const undoRef = { current: { wordId: 'previous' } };
  const noop = () => {};
  const toast = Object.assign(() => {
    if (fail === 'feedback') throw new Error('feedback failure');
    state.successes++;
    return 'toast';
  }, { error: () => state.errors++ });
  const ctx: Record<string, unknown> = {
    React, rated: false, setRated: (v: boolean) => { state.locked = v; },
    setShowDefinition: (v: boolean) => { state.revealed = v; },
    cards: [{ word: { id: 'fixture' }, srs: {} }], currentIndex: 0,
    savedIdsRef: { current: new Set(stale ? [] : ['fixture']) },
    undoRef, testRequestVersionRef: { current: 0 }, testSessionStartRef: { current: 0 },
    session: null, fsrs: { rate: () => {
      if (fail === 'schedule') throw new Error('schedule failure');
      return {};
    } }, newRatingId: () => 'fixture-rating', nextReviewLabelFor: () => '10 minutes',
    RATING_LABELS: [{ key: 'good', label: 'Good' }], ratingToastIdRef: {},
    RATING_TOAST_COLORS: { good: 'green' }, toast, handleUndo: noop, logwarn: vi.fn(),
    updateCard: () => {
      if (fail === 'write') throw new Error('write failure');
      state.writes++;
    }, l2Code: 'es', srsCardMeta: {}, advanceDeck: () => state.advances++,
    setJustCompleted: noop, t: (x: string) => x,
    setTimeout: (fn: () => void, delay: number) => { expect(delay).toBe(400); timers.push(fn); },
  };
  for (const match of callback.matchAll(/\b(set[A-Z]\w*)\(/g)) {
    const setter = match[1]!;
    if (!(setter in ctx)) ctx[setter] = noop;
  }
  runInNewContext(compile('globalThis.handleRate = (' + callback + ')'), ctx);
  (ctx.handleRate as (rating: string) => void)('good');
  expect(state.locked).toBe(true);
  expect(timers).toHaveLength(1);
  timers[0]!();
  expect(state.locked).toBe(false);
  return { state, undoRef, logwarn: ctx.logwarn };
}

describe('web rating transition resilience (SPEC-066)', () => {
  it('writes one rating, advances once, and releases the guard on success', () => {
    const { state, undoRef } = fixture();
    expect(state).toMatchObject({ revealed: false, writes: 1, advances: 1, successes: 1, errors: 0 });
    expect(undoRef.current.wordId).toBe('fixture');
  });

  it.each(['schedule', 'write'] as const)('keeps the answer and unlocks after a %s exception', fail => {
    const { state, undoRef, logwarn } = fixture(fail);
    expect(state).toMatchObject({ revealed: true, writes: 0, advances: 0, successes: 0, errors: 1 });
    expect(undoRef.current.wordId).toBe('previous');
    expect(logwarn).toHaveBeenCalledOnce();
  });

  it('does not retry or misreport the already-applied rating if feedback fails', () => {
    expect(fixture('feedback').state).toMatchObject({ revealed: false, writes: 1, advances: 1, errors: 0 });
  });

  it('unlocks without rating a stale card', () => {
    expect(fixture(null, true).state).toMatchObject({ revealed: true, writes: 0, advances: 0, errors: 0 });
  });

  it('renders all four rating controls with the Gecko autocomplete opt-out', () => {
    const buttons = findNode(tree, (node): node is ts.JsxElement =>
      ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === 'div' &&
      node.openingElement.attributes.getText(tree).includes('grid grid-cols-4 gap-3') && node.getText(tree).includes('requestRating(key)'))!;
    const ctx = {
      React, rated: false, suggestedRating: 'good', currentCard: null,
      RATING_LABELS: ['again', 'hard', 'good', 'easy'].map((key, i) =>
        ({ key, label: key, color: 'bg-blue', keyShortcut: i + 1 })),
      requestRating: () => {},
    };
    const render = (rated: boolean, pending = false) => {
      const scope: Record<string, unknown> = { ...ctx, rated, awaitingNext:false, guard: { pending } };
      runInNewContext(compile('globalThis.element = (' + buttons.getText(tree) + ')'), scope);
      return renderToStaticMarkup(scope.element as React.ReactElement);
    };
    const available = render(false);
    expect(available.match(/autocomplete="off"/gi)).toHaveLength(4);
    expect(available).not.toContain('disabled=""');
    expect(render(false, true).match(/disabled=""/g)).toHaveLength(4);
    expect(render(true).match(/disabled=""/g)).toHaveLength(4);
  });
});
