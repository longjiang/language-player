import { describe, it, expect, vi } from 'vitest';
import {
  MAX_FEEDBACK_CHARS,
  buildFeedbackPrompt,
  buildGrammarMatchPrompt,
  extractJsonObject,
  mergeGrammarMatches,
  parseFeedbackResponse,
  runCorrectiveFeedback,
  buildChatFeedbackPrompt,
  chatTurnsFromMessages,
  feedbackSourceChars,
  sliceChatTurns,
  parseGrammarMatches,
  retrieveGrammarCandidates,
  scoreGrammarItem,
  sliceFeedbackText,
  type GrammarCatalogItem,
  type ChatFeedbackTurn,
  type GrammarIssue,
} from './corrective-feedback';

const catalog: GrammarCatalogItem[] = [
  { id: '25', title: '动态助词 了', grammarPoint: '了', examples: '今天我们学了十个汉字。\n我买了一些苹果。' },
  { id: '26.02', title: '语气助词 了', grammarPoint: '了', examples: '八点了，起床吧。\n她病了，在家休息呢。' },
  { id: '101', title: '动态助词 过', grammarPoint: '过', examples: '你学过中文吗？' },
  { id: '152.05', title: '能愿动词 得', grammarPoint: '得', examples: '要上课了，咱们得快点儿走。' },
  { id: '100.01', title: '结构助词 得', grammarPoint: '得', examples: '他汉语说得很好。' },
  { id: '215', title: '“把”字句1 主语+把+宾语+动词+在/到+处所', grammarPoint: '主语+把+宾语+动词+在/到+处所', examples: '你把箱子放在这儿吧。' },
  { id: '77', title: '人称代词 自己', grammarPoint: '自己', examples: '下午我有事，你自己去，可以吗？' },
  { id: '9.01', title: '人称代词 我', grammarPoint: '我', examples: '我是学生。' },
];

function issue(overrides: Partial<GrammarIssue> = {}): GrammarIssue {
  return { quote: '', correction: '', explanation: '', grammarHint: '', itemId: null, itemTitle: null, ...overrides };
}

describe('sliceFeedbackText', () => {
  it('passes a short note through untouched', () => {
    expect(sliceFeedbackText('你好。')).toEqual({ text: '你好。', truncated: false });
  });

  it('caps a long note and reports the cut', () => {
    const result = sliceFeedbackText('a'.repeat(MAX_FEEDBACK_CHARS + 10));
    expect(result.text).toHaveLength(MAX_FEEDBACK_CHARS);
    expect(result.truncated).toBe(true);
  });
});

describe('extractJsonObject', () => {
  it('ignores a markdown fence and surrounding prose', () => {
    expect(extractJsonObject('Here you go:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('does not stop at a brace inside a string', () => {
    expect(extractJsonObject('{"overall":"use {braces} here"}')).toEqual({
      overall: 'use {braces} here',
    });
  });

  it('handles an escaped quote before a closing brace', () => {
    expect(extractJsonObject('{"a":"she said \\"x\\"}"}')).toEqual({ a: 'she said "x"}' });
  });

  it('returns null when there is no object', () => {
    expect(extractJsonObject('no json here')).toBeNull();
  });
});

describe('parseFeedbackResponse', () => {
  it('parses and normalises a full reply', () => {
    const parsed = parseFeedbackResponse({
      overall: '  Good work.  ',
      grammar: [
        { quote: '讲一个故事了', correction: '讲了一个故事', explanation: '了 follows the verb.', grammar_hint: '动态助词 了' },
      ],
      vocabulary: [{ word: '依靠性', suggestion: '依赖性', reason: '依靠性 is not a word.' }],
    });

    expect(parsed).not.toBeNull();
    expect(parsed!.overall).toBe('Good work.');
    expect(parsed!.grammar).toHaveLength(1);
    expect(parsed!.grammar[0]!.grammarHint).toBe('动态助词 了');
    expect(parsed!.grammar[0]!.itemId).toBeNull();
    expect(parsed!.vocabulary[0]!.suggestion).toBe('依赖性');
  });

  it('drops a vocabulary item whose suggestion repeats the word', () => {
    const parsed = parseFeedbackResponse({
      overall: 'x',
      grammar: [],
      vocabulary: [{ word: '娇惯', suggestion: '娇惯 ', reason: 'fine' }],
    });
    expect(parsed!.vocabulary).toEqual([]);
  });

  it('drops grammar rows without a quote or correction', () => {
    const parsed = parseFeedbackResponse({
      overall: 'x',
      grammar: [
        { quote: '', correction: 'y', explanation: 'e', grammar_hint: '' },
        { quote: 'a', correction: '', explanation: 'e', grammar_hint: '' },
      ],
      vocabulary: [],
    });
    expect(parsed!.grammar).toEqual([]);
  });

  it('caps each section at the issue limit', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      quote: `q${i}`,
      correction: `c${i}`,
      explanation: 'e',
      grammar_hint: 'h',
    }));
    const parsed = parseFeedbackResponse({ overall: 'x', grammar: rows, vocabulary: [] });
    expect(parsed!.grammar).toHaveLength(8);
  });

  it('keeps the vocabulary span separate from the headword pair', () => {
    const parsed = parseFeedbackResponse({
      overall: 'x',
      grammar: [],
      vocabulary: [
        {
          quote: '父母娇惯我',
          correction: '父母溺爱我',
          word: '娇惯',
          suggestion: '溺爱',
          reason: '`溺爱` is more precise.',
        },
      ],
    });
    expect(parsed!.vocabulary[0]).toMatchObject({
      quote: '父母娇惯我',
      correction: '父母溺爱我',
      word: '娇惯',
      suggestion: '溺爱',
    });
  });

  it('falls back to the headwords when the span is missing', () => {
    const parsed = parseFeedbackResponse({
      overall: 'x',
      grammar: [],
      vocabulary: [{ word: '反省', suggestion: '反思', reason: 'r' }],
    });
    expect(parsed!.vocabulary[0]!.quote).toBe('反省');
    expect(parsed!.vocabulary[0]!.correction).toBe('反思');
  });

  it('strips backticks from data fields but keeps them in prose', () => {
    const parsed = parseFeedbackResponse({
      overall: 'Use `依赖性` here.',
      grammar: [
        {
          quote: '`靠`别人',
          correction: '`靠`别人做',
          explanation: 'Drop `来` after 靠.',
          grammar_hint: '`介词 靠`',
        },
      ],
      vocabulary: [
        { word: '`依靠性`', suggestion: '`依赖性`', reason: '`依赖性` is the standard term.' },
      ],
    });

    expect(parsed!.grammar[0]!.quote).toBe('靠别人');
    expect(parsed!.grammar[0]!.correction).toBe('靠别人做');
    expect(parsed!.grammar[0]!.grammarHint).toBe('介词 靠');
    // Prose keeps its markup so the renderer can tokenize the L2 span.
    expect(parsed!.grammar[0]!.explanation).toBe('Drop `来` after 靠.');
    expect(parsed!.vocabulary[0]!.word).toBe('依靠性');
    expect(parsed!.vocabulary[0]!.suggestion).toBe('依赖性');
    expect(parsed!.vocabulary[0]!.reason).toBe('`依赖性` is the standard term.');
  });

  it('returns null for a reply that is not a report', () => {
    expect(parseFeedbackResponse('{"error":"rate limited"}')).toBeNull();
    expect(parseFeedbackResponse('not json')).toBeNull();
  });
});

describe('scoreGrammarItem / retrieveGrammarCandidates', () => {
  it('ranks the hint over stray characters in the span', () => {
    const candidates = retrieveGrammarCandidates(
      issue({ quote: '我弟弟也替我做我的自己做的事情', correction: '我弟弟也替我做我自己做的事情', grammarHint: '代词 自己' }),
      catalog,
    );
    expect(candidates[0]!.id).toBe('77');
  });

  it('puts the correct sense of 了 first when the hint names it', () => {
    const candidates = retrieveGrammarCandidates(
      issue({ quote: '我反省自己了', correction: '我反省了自己', grammarHint: '动态助词 了' }),
      catalog,
    );
    expect(candidates[0]!.id).toBe('25');
    expect(candidates.map((c) => c.id)).toContain('26.02');
  });

  it('does not let a bare pronoun in the quote outrank the hinted point', () => {
    const candidates = retrieveGrammarCandidates(
      issue({ quote: '我买了一件T恤', correction: '我买了一件T恤', grammarHint: '动态助词 了' }),
      catalog,
    );
    const pronounIndex = candidates.findIndex((c) => c.id === '9.01');
    const leIndex = candidates.findIndex((c) => c.id === '25');
    expect(leIndex).toBeGreaterThanOrEqual(0);
    expect(pronounIndex === -1 || pronounIndex > leIndex).toBe(true);
  });

  it('finds a long pattern row whose hint is a substring of it', () => {
    const candidates = retrieveGrammarCandidates(
      issue({ quote: '我把书放桌子上了', correction: '我把书放在桌子上了', grammarHint: '把字句' }),
      catalog,
    );
    expect(candidates.map((c) => c.id)).toContain('215');
  });

  it('prefers the 能愿动词 reading of 得 over the 结构助词 one', () => {
    const candidates = retrieveGrammarCandidates(
      issue({ quote: '得自己做的', correction: '自己的事得自己做', grammarHint: '助动词 得' }),
      catalog,
    );
    expect(candidates[0]!.id).toBe('152.05');
  });

  it('is deterministic and caps the list', () => {
    const input = issue({ quote: '了', correction: '了', grammarHint: '了' });
    const first = retrieveGrammarCandidates(input, catalog, 2);
    const second = retrieveGrammarCandidates(input, catalog, 2);
    expect(first).toEqual(second);
    expect(first).toHaveLength(2);
  });

  it('scores an unrelated hint at zero', () => {
    expect(scoreGrammarItem(catalog[0]!, issue({ quote: '天气', correction: '天气', grammarHint: '颜色' }))).toBe(0);
  });
});

describe('parseGrammarMatches', () => {
  it('reads ids, nulls and confidence', () => {
    expect(parseGrammarMatches({ matches: [{ issue: 1, item_id: '25', confidence: 'high' }, { issue: 2, item_id: null, confidence: 'low' }] })).toEqual([
      { issue: 1, itemId: '25', confidence: 'high' },
      { issue: 2, itemId: null, confidence: 'low' },
    ]);
  });

  it('defaults an unknown confidence to low', () => {
    expect(parseGrammarMatches({ matches: [{ issue: 1, item_id: '25', confidence: 'certain' }] })[0]!.confidence).toBe('low');
  });

  it('returns an empty list for garbage', () => {
    expect(parseGrammarMatches('no json')).toEqual([]);
  });
});

describe('mergeGrammarMatches', () => {
  const feedback = {
    overall: 'x',
    grammar: [issue({ quote: 'a', correction: 'b' }), issue({ quote: 'c', correction: 'd' }), issue({ quote: 'e', correction: 'f' })],
    vocabulary: [],
  };
  const candidates = [[{ ...catalog[0]!, score: 40 }], [{ ...catalog[3]!, score: 40 }], [{ ...catalog[2]!, score: 40 }]];

  it('attaches an id that is in that issue’s shortlist', () => {
    const merged = mergeGrammarMatches({
      feedback,
      matches: [{ issue: 1, itemId: '25', confidence: 'high' }],
      candidates,
    });
    expect(merged.grammar[0]!.itemId).toBe('25');
    expect(merged.grammar[0]!.itemTitle).toBe('动态助词 了');
  });

  it('drops a hallucinated id and an id borrowed from another issue', () => {
    const merged = mergeGrammarMatches({
      feedback,
      matches: [
        { issue: 1, itemId: '999', confidence: 'high' },
        { issue: 2, itemId: '25', confidence: 'high' },
      ],
      candidates,
    });
    expect(merged.grammar[0]!.itemId).toBeNull();
    expect(merged.grammar[1]!.itemId).toBeNull();
  });

  it('refuses a low-confidence match', () => {
    const merged = mergeGrammarMatches({
      feedback,
      matches: [{ issue: 1, itemId: '25', confidence: 'low' }],
      candidates,
    });
    expect(merged.grammar[0]!.itemId).toBeNull();
  });

  it('leaves issues the model did not answer untouched', () => {
    const merged = mergeGrammarMatches({ feedback, matches: [], candidates });
    expect(merged.grammar.map((g) => g.itemId)).toEqual([null, null, null]);
  });
});

describe('prompt builders', () => {
  it('carries the text and the learner language into stage 1', () => {
    const prompt = buildFeedbackPrompt({ text: '我的作文。', l1Name: 'English', l2Name: 'Chinese' });
    expect(prompt).toContain('<text>\n我的作文。\n</text>');
    expect(prompt).toContain('in English');
    expect(prompt).toContain('grammar_hint');
  });

  it('lists every shortlist id and the issue number in stage 2', () => {
    const prompt = buildGrammarMatchPrompt({
      issues: [issue({ quote: 'q1', correction: 'c1', grammarHint: 'h1' }), issue({ quote: 'q2', correction: 'c2', grammarHint: 'h2' })],
      candidates: [[{ ...catalog[0]!, score: 40 }], [{ ...catalog[2]!, score: 30 }]],
      l2Name: 'Chinese',
    });
    expect(prompt).toContain('Issue 1');
    expect(prompt).toContain('25 | 动态助词 了');
    expect(prompt).toContain('101 | 动态助词 过');
    expect(prompt).toContain('Never invent an id');
  });
});

describe('runCorrectiveFeedback', () => {
  const report = {
    overall: 'Good.',
    grammar: [
      {
        quote: '我反省自己了',
        correction: '我反省了自己',
        explanation: 'The 了 belongs after the verb.',
        grammar_hint: '动态助词 了',
      },
    ],
    vocabulary: [],
  };

  it('runs analysis, retrieval and adjudication in order', async () => {
    const ask = vi
      .fn()
      .mockResolvedValueOnce(JSON.stringify(report))
      .mockResolvedValueOnce(JSON.stringify({ matches: [{ issue: 1, item_id: '25', confidence: 'high' }] }));
    const loadCatalog = vi.fn().mockResolvedValue(catalog);
    const stages: string[] = [];

    const result = await runCorrectiveFeedback({
      source: { kind: 'text', text: '我反省自己了。我反省自己了。' },
      l1Name: 'English',
      l2Name: 'Chinese',
      ask,
      loadCatalog,
      onStage: (stage) => stages.push(stage),
    });

    expect(stages).toEqual(['analyzing', 'matching']);
    expect(result.feedback.grammar[0]!.itemId).toBe('25');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('degrades to the stage-1 report when adjudication fails', async () => {
    const ask = vi
      .fn()
      .mockResolvedValueOnce(JSON.stringify(report))
      .mockRejectedValueOnce(new Error('adjudication down'));
    const onDegrade = vi.fn();

    const result = await runCorrectiveFeedback({
      source: { kind: 'text', text: '我反省自己了。' },
      l1Name: 'English',
      l2Name: 'Chinese',
      ask,
      loadCatalog: vi.fn().mockResolvedValue(catalog),
      onDegrade,
    });

    expect(onDegrade).toHaveBeenCalledTimes(1);
    expect(result.feedback.grammar[0]!.itemId).toBeNull();
    expect(result.feedback.overall).toBe('Good.');
  });

  it('propagates an abort instead of degrading it', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    const ask = vi
      .fn()
      .mockResolvedValueOnce(JSON.stringify(report))
      .mockRejectedValueOnce(abort);
    const onDegrade = vi.fn();

    await expect(
      runCorrectiveFeedback({
        source: { kind: 'text', text: '我反省自己了。' },
        l1Name: 'English',
        l2Name: 'Chinese',
        ask,
        loadCatalog: vi.fn().mockResolvedValue(catalog),
        onDegrade,
      }),
    ).rejects.toThrow('aborted');
    expect(onDegrade).not.toHaveBeenCalled();
  });

  it('reports truncation and skips the catalog when there is no grammar', async () => {
    const ask = vi.fn().mockResolvedValue(JSON.stringify({ overall: 'x', grammar: [], vocabulary: [] }));
    const loadCatalog = vi.fn().mockResolvedValue(catalog);

    const result = await runCorrectiveFeedback({
      source: { kind: 'text', text: 'a'.repeat(MAX_FEEDBACK_CHARS + 10) },
      l1Name: 'English',
      l2Name: 'Chinese',
      ask,
      loadCatalog,
    });

    expect(result.truncated).toBe(true);
    expect(loadCatalog).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('throws when stage 1 cannot be parsed', async () => {
    await expect(
      runCorrectiveFeedback({
        source: { kind: 'text', text: '我反省自己了。' },
        l1Name: 'English',
        l2Name: 'Chinese',
        ask: vi.fn().mockResolvedValue('not json'),
        loadCatalog: vi.fn().mockResolvedValue(catalog),
      }),
    ).rejects.toThrow('unparseable');
  });
});

describe('chat feedback', () => {
  const turns: ChatFeedbackTurn[] = [
    { speaker: 'ai', kind: 'dialogue', text: '你想去哪儿？' },
    { speaker: 'student', kind: 'dialogue', text: '我要买一张去北京的票了。' },
    { speaker: 'ai', kind: 'narration', text: '售票员敲了敲键盘。' },
    { speaker: 'student', kind: 'action', text: '我把钱放在柜台上了。' },
  ];

  it('puts the whole conversation in the prompt but fences the student turns', () => {
    const prompt = buildChatFeedbackPrompt({
      turns,
      l1Name: 'English',
      l2Name: 'Chinese',
      situation: '在火车站买票',
      studentRole: '乘客',
      aiRole: '售票员',
    });

    expect(prompt).toContain('[AI · dialogue] 你想去哪儿？');
    expect(prompt).toContain('[AI · narration] 售票员敲了敲键盘。');
    expect(prompt).toContain('[Student · action] 我把钱放在柜台上了。');
    expect(prompt).toContain('Analyse ONLY the learner');
    expect(prompt).toContain('Never quote, correct or comment on an AI turn');
    expect(prompt).toContain('乘客');
    expect(prompt).toContain('在火车站买票');
  });

  it('counts only the student text for the too-short test', () => {
    expect(
      feedbackSourceChars({
        kind: 'chat',
        turns: [
          { speaker: 'ai', kind: 'dialogue', text: '长'.repeat(200) },
          { speaker: 'student', kind: 'dialogue', text: '短' },
        ],
      }),
    ).toBe(1);
  });

  it('keeps the latest turns when the transcript exceeds the cap', () => {
    const sliced = sliceChatTurns([
      { speaker: 'student', kind: 'dialogue', text: 'A'.repeat(MAX_FEEDBACK_CHARS - 10) },
      { speaker: 'ai', kind: 'dialogue', text: 'B'.repeat(100) },
      { speaker: 'student', kind: 'dialogue', text: 'last' },
    ]);
    expect(sliced.truncated).toBe(true);
    expect(sliced.turns.at(-1)!.text).toBe('last');
  });

  it('maps stored messages into labelled turns', () => {
    expect(
      chatTurnsFromMessages([
        {
          id: '1',
          role: 'assistant',
          createdAt: 1,
          segments: [
            { type: 'narration', text: '雨下得很大。' },
            { type: 'dialogue', text: '你要去哪儿？' },
          ],
        },
        {
          id: '2',
          role: 'user',
          createdAt: 2,
          segments: [
            { type: 'action', text: '我打开伞。' },
            { type: 'dialogue', text: '我要去北京。' },
          ],
        },
      ]),
    ).toEqual([
      { speaker: 'ai', kind: 'narration', text: '雨下得很大。' },
      { speaker: 'ai', kind: 'dialogue', text: '你要去哪儿？' },
      { speaker: 'student', kind: 'action', text: '我打开伞。' },
      { speaker: 'student', kind: 'dialogue', text: '我要去北京。' },
    ]);
  });

  it('runs the chat prompt through the pipeline', async () => {
    const ask = vi.fn().mockResolvedValue(JSON.stringify({ overall: 'Nice.', grammar: [], vocabulary: [] }));
    const result = await runCorrectiveFeedback({
      source: {
        kind: 'chat',
        turns: [{ speaker: 'student', kind: 'dialogue', text: '我要买票。' }],
      },
      l1Name: 'English',
      l2Name: 'Chinese',
      ask,
      loadCatalog: vi.fn(),
    });

    expect(result.feedback.overall).toBe('Nice.');
    expect(String(ask.mock.calls[0]![0])).toContain('<conversation>');
  });
});
