import { describe, expect, it } from 'vitest';
import type {
  AiChatConversation,
  AiChatMessage,
  AiChatMirrorConversation,
} from '@langplayer/shared';
import {
  MAX_MIRROR_CONVERSATIONS,
  MAX_MIRROR_MESSAGES,
  MAX_SITUATION_CHARS,
  appendSituationDetails,
  avatarCrop,
  avatarPosition,
  conversationSubtitle,
  fallbackConversationTitle,
  isAbsorbedAction,
  mergeConversationLists,
  messageText,
  newClientMessageId,
  serializeAssistantSegments,
  sortConversations,
  trimConversationMirror,
} from './ai-chat';

function conversation(
  id: string,
  updatedAt: number,
  messages: AiChatMessage[] = [],
): AiChatMirrorConversation {
  return {
    id,
    l1Code: 'en',
    l2Code: 'zh',
    situation: 'A shop',
    studentRole: 'a shopper',
    aiRole: 'a clerk',
    title: null,
    avatar: null,
    createdAt: updatedAt,
    updatedAt,
    messageCount: messages.length,
    messages,
  };
}

function message(id: string, text: string): AiChatMessage {
  return {
    id,
    role: 'assistant',
    segments: [{ type: 'dialogue', text }],
    createdAt: 1,
  };
}

describe('text helpers', () => {
  it('collapses whitespace', () => {
    expect(conversationSubtitle({ aiRole: '  a  clerk ', situation: '  a\nshop  ' })).toBe(
      'a clerk · a shop',
    );
  });

  it('joins message segments with newlines and skips empties', () => {
    expect(
      messageText({
        segments: [
          { type: 'narration', text: 'The clerk waves. ' },
          { type: 'dialogue', text: ' Hello! ' },
          { type: 'narration', text: ' ' },
        ],
      }),
    ).toBe('The clerk waves.\nHello!');
  });

  it('falls back to the role and situation excerpt', () => {
    expect(fallbackConversationTitle('a clerk', 'A Li-Ning store')).toBe(
      'a clerk · A Li-Ning store',
    );
    expect(fallbackConversationTitle('', 'A Li-Ning store')).toBe('A Li-Ning store');
    const long = fallbackConversationTitle('a clerk', 'x'.repeat(100));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('conversation lists', () => {
  it('sorts by updatedAt desc and breaks ties by id', () => {
    const sorted = sortConversations([conversation('a', 1), conversation('b', 2), conversation('c', 2)]);
    expect(sorted.map((c) => c.id)).toEqual(['c', 'b', 'a']);
  });

  it('server metadata wins; local-only rows are dropped; messages survive', () => {
    const local = [conversation('a', 1, [message('m1', 'hi')]), conversation('gone', 2)];
    const server: AiChatConversation[] = [
      {
        ...conversation('a', 3),
        title: 'Server title',
        avatar: { row: 2, col: 15 },
      },
    ];
    const merged = mergeConversationLists(local, server);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.title).toBe('Server title');
    expect(merged[0]?.messages.map((m) => m.id)).toEqual(['m1']);
  });

  it('keeps the newest N conversations', () => {
    const many = Array.from({ length: MAX_MIRROR_CONVERSATIONS + 5 }, (_, i) =>
      conversation(`c${i}`, i, [message(`m${i}`, 'hi')]),
    );
    const trimmed = trimConversationMirror(many);
    expect(trimmed).toHaveLength(MAX_MIRROR_CONVERSATIONS);
    expect(trimmed[0]?.id).toBe(`c${MAX_MIRROR_CONVERSATIONS + 4}`);
  });

  it('keeps the newest N messages of a conversation', () => {
    const one = [
      conversation(
        'c',
        1,
        Array.from({ length: MAX_MIRROR_MESSAGES + 5 }, (_, j) => message(`m${j}`, 'hi')),
      ),
    ];
    const trimmed = trimConversationMirror(one);
    expect(trimmed[0]?.messages).toHaveLength(MAX_MIRROR_MESSAGES);
    expect(trimmed[0]?.messages[0]?.id).toBe('m5');
  });
});

describe('appendSituationDetails', () => {
  it('appends with a space', () => {
    expect(appendSituationDetails('A shop.', 'It is raining.')).toBe(
      'A shop. It is raining.',
    );
  });

  it('is a no-op for an empty addition', () => {
    expect(appendSituationDetails('A shop.', '   ')).toBe('A shop.');
  });

  it('keeps the field under the cap at a sentence boundary', () => {
    const base = 'A'.repeat(MAX_SITUATION_CHARS - 20);
    const result = appendSituationDetails(base, 'One sentence. Two sentence. Three sentence.');
    expect(result.length).toBeLessThanOrEqual(MAX_SITUATION_CHARS);
    expect(result.startsWith(base)).toBe(true);
  });

  it('does not rewrite an already-full situation', () => {
    const base = 'A'.repeat(MAX_SITUATION_CHARS);
    expect(appendSituationDetails(base, 'More.')).toBe(base);
  });
});

describe('avatar geometry', () => {
  it('maps the corners to 0/0 and 100/100', () => {
    expect(avatarPosition(1, 1)).toMatchObject({ xPct: 0, yPct: 0 });
    expect(avatarPosition(10, 20)).toMatchObject({ xPct: 100, yPct: 100 });
  });

  it('maps a middle cell', () => {
    const p = avatarPosition(2, 15);
    expect(p.row).toBe(2);
    expect(p.col).toBe(15);
    expect(p.xPct).toBeCloseTo((14 / 19) * 100);
    expect(p.yPct).toBeCloseTo((1 / 9) * 100);
  });

  it('clamps out-of-range values', () => {
    expect(avatarPosition(0, 0)).toMatchObject({ row: 1, col: 1 });
    expect(avatarPosition(99, -5)).toMatchObject({ row: 10, col: 1 });
    expect(avatarPosition(Number.NaN, Number.NaN)).toMatchObject({ row: 1, col: 1 });
  });

  it('returns the pixel crop', () => {
    expect(avatarCrop(2, 15)).toEqual({ x: 1400, y: 100, size: 100 });
  });
});

describe('message kind helpers', () => {
  it('detects a single-segment student action', () => {
    expect(
      isAbsorbedAction({
        role: 'user',
        segments: [{ type: 'action', text: 'check the tag' }],
      }),
    ).toBe(true);
    expect(
      isAbsorbedAction({
        role: 'user',
        segments: [{ type: 'dialogue', text: 'hello' }],
      }),
    ).toBe(false);
    expect(
      isAbsorbedAction({
        role: 'assistant',
        segments: [{ type: 'action', text: 'x' }],
      }),
    ).toBe(false);
  });

  it('serializes assistant segments back to the line protocol', () => {
    expect(
      serializeAssistantSegments([
        { type: 'narration', text: 'You enter.' },
        { type: 'dialogue', text: 'Hi!' },
      ]),
    ).toEqual(['NARRATION: You enter.', 'SAY: Hi!']);
  });
});

describe('newClientMessageId', () => {
  it('is unique enough for one conversation', () => {
    const ids = new Set(Array.from({ length: 100 }, () => newClientMessageId()));
    expect(ids.size).toBe(100);
  });
});
