import { describe, it, expect } from 'vitest';
import { compositionText, isCompositionTask } from './composition';
import type { Task } from './types';

function task(body: Task['body']): Task {
  return { id: 't', number: '1', instructions: '', body };
}

describe('isCompositionTask', () => {
  it('is true for freeWrite and noteCards', () => {
    expect(isCompositionTask(task([{ kind: 'freeWrite', blankId: 'b1' }]))).toBe(true);
    expect(
      isCompositionTask(task([{ kind: 'noteCards', cards: [{ blankId: 'b1' }] }])),
    ).toBe(true);
  });

  it('is false for a roleplay or a passage', () => {
    expect(
      isCompositionTask(
        task([
          {
            kind: 'roleplay',
            requirements: [],
            chats: [],
          },
        ]),
      ),
    ).toBe(false);
    expect(isCompositionTask(task([{ kind: 'passage', text: '…' }]))).toBe(false);
  });
});

describe('compositionText', () => {
  it('collects a free write', () => {
    expect(
      compositionText(task([{ kind: 'freeWrite', blankId: 'b1' }]), { b1: '  我的作文。 ' }),
    ).toBe('我的作文。');
  });

  it('joins several blocks in authored order and skips empty ones', () => {
    expect(
      compositionText(
        task([
          { kind: 'freeWrite', blankId: 'b1' },
          { kind: 'freeWrite', blankId: 'b2' },
          { kind: 'freeWrite', blankId: 'b3' },
        ]),
        { b1: '第一段', b3: '第三段' },
      ),
    ).toBe('第一段\n\n第三段');
  });

  it('keeps a student-written note-card heading but not a printed one', () => {
    expect(
      compositionText(
        task([
          {
            kind: 'noteCards',
            cards: [
              { blankId: 'b1', title: '打印的标题' },
              { blankId: 'b2', headingBlankId: 'h2' },
            ],
          },
        ]),
        { b1: '第一条笔记', b2: '第二条笔记', h2: '我写的标题' },
      ),
    ).toBe('第一条笔记\n\n我写的标题\n第二条笔记');
  });

  it('ignores roleplay requirements', () => {
    expect(
      compositionText(
        task([
          {
            kind: 'roleplay',
            requirements: [{ prompt: '你在哪里？', blankId: 'r1' }],
            chats: [],
          },
        ]),
        { r1: '我在火车站' },
      ),
    ).toBe('');
  });
});
