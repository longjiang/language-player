import { describe, expect, it, vi } from 'vitest';
import { SrsTestManager, formatSrsTestDiagnostic, type SrsTestCacheStorage, type SrsTestGenerationInput, type SrsTestTransport } from './srs-test-manager';
import type { SrsTestQuestion, TestQuestionKind } from './srs-test-mode';

const sleep = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

function makeResponse(kind: TestQuestionKind): string {
  return JSON.stringify({
    kind,
    question: kind === 'definition' ? 'What does this word mean?' : 'How is this word pronounced?',
    correct_answer: 'answer',
    confounders: ['one', 'two', 'three'],
  });
}

function input(kind: TestQuestionKind, wordForm = 'word'): SrsTestGenerationInput {
  return { kind, wordForm, context: 'context sentence', l1Code: 'en', l2Code: 'es' };
}

/** Pronunciation input needs a ground-truth reading (the app owns the correct answer). */
function pronunciationInput(wordForm = 'word'): SrsTestGenerationInput {
  return { kind: 'pronunciation', wordForm, context: 'context sentence', l1Code: 'en', l2Code: 'ja', pronunciation: 'おしきる' };
}

/** Transport whose calls are held open until each is resolved in order. */
function deferredTransport() {
  const calls: Array<{ prompt: string; resolve: (value: string) => void }> = [];
  return {
    calls,
    async generate(prompt: string) {
      return new Promise<string>((resolve) => {
        calls.push({ prompt, resolve });
      });
    },
  };
}

function recordingTransport(handler?: (prompt: string) => Promise<string>) {
  const calls: string[] = [];
  const transport: SrsTestTransport = {
    async generate(prompt: string) {
      calls.push(prompt);
      if (handler) return handler(prompt);
      const kind: TestQuestionKind = prompt.includes('tests the pronunciation of')
        ? 'pronunciation'
        : 'definition';
      return makeResponse(kind);
    },
  };
  return { transport, calls };
}

describe('SrsTestManager cache', () => {
  it('returns a cached question without calling the transport again', async () => {
    const { transport, calls } = recordingTransport();
    const manager = new SrsTestManager(transport);
    const first = await manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    expect(first).toMatchObject({ ok: true, fromCache: false });
    expect(calls).toHaveLength(1);

    const second = await manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    expect(second).toMatchObject({ ok: true, fromCache: true });
    expect(calls).toHaveLength(1);
  });

  it('distinguishes test kinds within one card', async () => {
    const { transport, calls } = recordingTransport();
    const manager = new SrsTestManager(transport);
    await manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    await manager.requestTest({ cardKey: 'k', priority: 'current', input: pronunciationInput() });
    expect(calls).toHaveLength(2);
  });

  it('pronunciation: keeps the app-supplied reading as the correct answer, distractor-only', async () => {
    const { transport } = recordingTransport();
    const manager = new SrsTestManager(transport);
    const res = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: pronunciationInput('反る'),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // The correct answer is the ground-truth reading, never the model's guess.
    expect(res.question.correctAnswer).toBe('おしきる');
    // The question text is deterministic (app-owned), not an LLM string.
    expect(res.question.prompt).toBe('How is "反る" pronounced?');
    // The 4 choices include the correct answer plus the 3 LLM confounders.
    expect(res.question.choices).toContain('おしきる');
    expect(res.question.choices).toHaveLength(4);
  });

  it('pronunciation: model supplies the correct answer when no kana ground truth exists', async () => {
    const { transport } = recordingTransport(async () => JSON.stringify({
      kind: 'pronunciation',
      correct_answer: 'はがいじめ',
      confounders: ['はねまじりじめ', 'はねこういしめ', 'はがいたい'],
    }));
    const manager = new SrsTestManager(transport);
    const res = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: { kind: 'pronunciation', wordForm: '羽交い締め', context: '後ろから羽交い締めにされ…', l1Code: 'en', l2Code: 'ja' },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Without a ground-truth kana reading, the model's own correct_answer is used
    // so the word still gets a pronunciation question.
    expect(res.question.correctAnswer).toBe('はがいじめ');
    expect(res.question.prompt).toBe('How is "羽交い締め" pronounced?');
    expect(res.question.choices).toHaveLength(4);
  });

  it('regenerate bypasses the cache', async () => {
    const { transport, calls } = recordingTransport();
    const manager = new SrsTestManager(transport);
    await manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    const second = await manager.requestTest({
      cardKey: 'k',
      priority: 'user',
      input: { ...input('definition'), regenerate: true },
    });
    expect(second).toMatchObject({ ok: true, fromCache: false });
    expect(calls).toHaveLength(2);
  });

  it('hydrates persisted entries from storage and saves new ones', async () => {
    const cachedQuestion: SrsTestQuestion = {
      kind: 'definition',
      prompt: 'cached question?',
      choices: ['a', 'b', 'c', 'd'],
      correctAnswer: 'a',
    };
    // Cache key format: `${cardKey}:${kind}:${md5(wordForm|context).slice(0,8)}`.
    const seededKey = 'k:definition:fe5b5455';
    const saved: Record<string, SrsTestQuestion> = { [seededKey]: cachedQuestion };
    const storage: SrsTestCacheStorage = {
      load: () => saved,
      save: vi.fn((entries: Record<string, SrsTestQuestion>) => {
        Object.assign(saved, entries);
      }),
    };
    const { transport, calls } = recordingTransport();
    const manager = new SrsTestManager(transport, { storage });

    const hit = await manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    expect(hit).toMatchObject({ ok: true, fromCache: true });
    expect((hit as { question: SrsTestQuestion }).question.prompt).toBe('cached question?');
    expect(calls).toHaveLength(0);

    await manager.requestTest({ cardKey: 'k2', priority: 'current', input: input('definition') });
    await sleep(350); // cache persistence is debounced
    expect(storage.save).toHaveBeenCalled();
    expect(saved['k2:definition:fe5b5455']).toBeDefined();
  });
});

describe('SrsTestManager queue', () => {
  it('never calls the transport concurrently', async () => {
    let active = 0;
    let maxActive = 0;
    const transport: SrsTestTransport = {
      async generate() {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await sleep(10);
        active -= 1;
        return makeResponse('definition');
      },
    };
    const manager = new SrsTestManager(transport);
    const requests = ['a', 'b', 'c'].map((cardKey) =>
      manager.requestTest({ cardKey, priority: 'current', input: input('definition') }),
    );
    const results = await Promise.all(requests);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(maxActive).toBe(1);
  });

  it('dedupes identical queued requests into one transport call', async () => {
    const t = deferredTransport();
    const manager = new SrsTestManager(t);
    const p1 = manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    const p2 = manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    await sleep();
    expect(t.calls).toHaveLength(1);
    t.calls[0]!.resolve(makeResponse('definition'));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toMatchObject({ ok: true });
    expect(r2).toMatchObject({ ok: true });
    expect(t.calls).toHaveLength(1);
  });

  it('runs user > current > prefetch once the queue is stable', async () => {
    const t = deferredTransport();
    const manager = new SrsTestManager(t);
    const order: string[] = [];
    const wordOf = (prompt: string) => prompt.match(/Word: (\w+)/)?.[1] ?? '?';

    const p1 = manager.requestTest({ cardKey: 'k1', priority: 'prefetch', input: input('definition', 'A') });
    await sleep();
    // A is now in flight; everything else queues behind it.
    const p2 = manager.requestTest({ cardKey: 'k2', priority: 'prefetch', input: input('definition', 'B') });
    const p3 = manager.requestTest({ cardKey: 'k3', priority: 'current', input: input('definition', 'C') });
    const p4 = manager.requestTest({ cardKey: 'k4', priority: 'user', input: input('definition', 'D') });
    await sleep();

    // Release A — the queue should then run D (user), C (current), B (prefetch).
    t.calls[0]!.resolve(makeResponse('definition'));
    await p1;
    await sleep();
    order.push(wordOf(t.calls[1]!.prompt));
    t.calls[1]!.resolve(makeResponse('definition'));
    await p4;
    await sleep();
    order.push(wordOf(t.calls[2]!.prompt));
    t.calls[2]!.resolve(makeResponse('definition'));
    await p3;
    await sleep();
    order.push(wordOf(t.calls[3]!.prompt));
    t.calls[3]!.resolve(makeResponse('definition'));
    await p2;

    expect(order).toEqual(['D', 'C', 'B']);
  });

  it('reuses a queued prefetch when the current card requests the same test', async () => {
    const t = deferredTransport();
    const manager = new SrsTestManager(t);
    const prefetch = manager.requestTest({ cardKey: 'k', priority: 'prefetch', input: input('definition') });
    await sleep();
    const current = manager.requestTest({ cardKey: 'k', priority: 'current', input: input('definition') });
    await sleep();
    expect(t.calls).toHaveLength(1);
    t.calls[0]!.resolve(makeResponse('definition'));
    const [pr, cr] = await Promise.all([prefetch, current]);
    expect(pr).toMatchObject({ ok: true });
    expect(cr).toMatchObject({ ok: true });
    expect(t.calls).toHaveLength(1);
  });

  it('cancels queued prefetches that are no longer needed', async () => {
    const t = deferredTransport();
    const manager = new SrsTestManager(t);
    const keep = manager.requestTest({ cardKey: 'keep', priority: 'prefetch', input: input('definition') });
    const stale = manager.requestTest({ cardKey: 'stale', priority: 'prefetch', input: input('definition') });
    await sleep();
    expect(t.calls).toHaveLength(1); // keep is in flight

    manager.cancelPrefetchesExcept(new Set(['keep']));
    await sleep();
    const staleResult = await stale;
    expect(staleResult).toMatchObject({ ok: false });
    if (!staleResult.ok) expect(staleResult.diagnostic.error).toBe('Cancelled');
    expect(t.calls).toHaveLength(1); // the stale request never reached the transport

    t.calls[0]!.resolve(makeResponse('definition'));
    await keep;
  });
});

describe('SrsTestManager retry + diagnostics', () => {
  it('auto-retries exactly once and reports the retry', async () => {
    let calls = 0;
    const transport: SrsTestTransport = {
      async generate() {
        calls += 1;
        if (calls === 1) throw new Error('boom');
        return makeResponse('definition');
      },
    };
    const manager = new SrsTestManager(transport);
    let retries = 0;
    const result = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: input('definition'),
      onRetry: () => { retries += 1; },
    });
    expect(result).toMatchObject({ ok: true });
    expect(calls).toBe(2);
    expect(retries).toBe(1);
  });

  it('stops after one retry and returns a diagnostic with prompt/response/error', async () => {
    const calls: string[] = [];
    const transport: SrsTestTransport = {
      async generate(prompt: string) {
        calls.push(prompt);
        throw new Error('boom');
      },
    };
    const manager = new SrsTestManager(transport);
    const result = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: input('definition'),
    });
    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(2); // one fresh attempt + one retry, no more
    if (!result.ok) {
      expect(result.diagnostic.error).toBe('boom');
      expect(result.diagnostic.response).toBeNull();
      expect(result.diagnostic.prompt).toContain('Word: word');
      // Retry hint: the second prompt carries the rejection reason back to the
      // model, so a retry is a different request rather than a resample.
      expect(result.diagnostic.prompt).toContain('Your previous output was rejected: boom');
      expect(result.diagnostic.prompt).toContain('Return a fresh question with 4 distinct options');
      expect(result.diagnostic.kind).toBe('definition');
      expect(result.diagnostic.wordForm).toBe('word');
      expect(result.diagnostic.attempts).toBe(2);
    }
  });

  it('captures the raw response in the diagnostic when parsing fails', async () => {
    const transport: SrsTestTransport = {
      async generate() {
        return 'not json at all';
      },
    };
    const manager = new SrsTestManager(transport);
    const result = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: input('definition'),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostic.response).toBe('not json at all');
      expect(result.diagnostic.error).toMatch(/JSON|Unexpected|parse/i);
    }
  });

  it('a regenerated request supersedes a queued generation of the same test', async () => {
    const t = deferredTransport();
    const manager = new SrsTestManager(t);
    const first = manager.requestTest({ cardKey: 'k', priority: 'prefetch', input: input('definition') });
    await sleep();
    expect(t.calls).toHaveLength(1); // first is in flight
    const queued = manager.requestTest({ cardKey: 'k2', priority: 'prefetch', input: input('definition') });
    await sleep();
    // k2 is queued; a user regeneration supersedes it.
    const regen = manager.requestTest({
      cardKey: 'k2',
      priority: 'user',
      input: { ...input('definition'), regenerate: true },
    });
    await sleep();
    const queuedResult = await queued;
    expect(queuedResult).toMatchObject({ ok: false });
    if (!queuedResult.ok) expect(queuedResult.diagnostic.error).toMatch(/Superseded/);

    // Release the in-flight call, then the regeneration runs.
    t.calls[0]!.resolve(makeResponse('definition'));
    await first;
    await sleep();
    expect(t.calls).toHaveLength(2);
    t.calls[1]!.resolve(makeResponse('definition'));
    const regenResult = await regen;
    expect(regenResult).toMatchObject({ ok: true });
  });
});

describe('SrsTestManager offline fallback (SPEC-066)', () => {
  const failing: SrsTestTransport = {
    async generate() {
      throw new Error('Could not connect to the server');
    },
  };

  const fallbackQuestion: SrsTestQuestion = {
    kind: 'definition',
    prompt: 'What does "夢" mean in this sentence?',
    correctAnswer: 'a dream',
    choices: ['a dream', 'a nightmare', 'an illusion'],
  };

  it('returns a programmatic question when generation fails, flagged as a fallback', async () => {
    const manager = new SrsTestManager(failing);
    const fallback = vi.fn(async () => fallbackQuestion);
    const result = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: input('definition'),
      fallback,
    });
    expect(result).toMatchObject({ ok: true, source: 'fallback', fromCache: false });
    expect(fallback).toHaveBeenCalledTimes(1);
    if (result.ok) expect(result.question).toEqual(fallbackQuestion);
  });

  it('does not cache a fallback question — the next request tries the LLM again', async () => {
    const calls: string[] = [];
    let online = false;
    const transport: SrsTestTransport = {
      async generate(prompt: string) {
        calls.push(prompt);
        if (!online) throw new Error('offline');
        return makeResponse('definition');
      },
    };
    const manager = new SrsTestManager(transport);
    const fallback = async () => fallbackQuestion;

    const offlineResult = await manager.requestTest({
      cardKey: 'k', priority: 'current', input: input('definition'), fallback,
    });
    expect(offlineResult).toMatchObject({ ok: true, source: 'fallback' });

    online = true;
    const onlineResult = await manager.requestTest({
      cardKey: 'k', priority: 'current', input: input('definition'), fallback,
    });
    expect(onlineResult).toMatchObject({ ok: true, source: 'llm', fromCache: false });
    expect(calls).toHaveLength(3); // two failed attempts offline, then a fresh one
  });

  it('keeps the diagnostic when the fallback cannot build a question', async () => {
    const manager = new SrsTestManager(failing);
    const result = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: input('definition'),
      fallback: async () => null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostic.error).toContain('Could not connect');
  });

  it('survives a throwing fallback and still reports the generation diagnostic', async () => {
    const manager = new SrsTestManager(failing);
    const result = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: input('definition'),
      fallback: async () => { throw new Error('dictionary exploded'); },
    });
    expect(result.ok).toBe(false);
  });
});

describe('SrsTestManager fallback upgrade', () => {
  it('attaches a fallback to a queued prefetch that the current card takes over', async () => {
    // The prefetch is held open so the current-card request reuses it.
    const held: Array<(value: string) => void> = [];
    const transport: SrsTestTransport = {
      async generate() {
        return new Promise<string>((resolve) => { held.push(resolve); });
      },
    };
    const manager = new SrsTestManager(transport);
    const prefetch = manager.requestTest({
      cardKey: 'k', priority: 'prefetch', input: input('definition'),
    });
    // Let the prefetch start (so the second call joins the in-flight request).
    await sleep();

    const fallback = vi.fn(async () => ({
      kind: 'definition' as const,
      prompt: 'What does it mean?',
      correctAnswer: 'answer',
      choices: ['answer', 'one', 'two'],
    }));
    const current = manager.requestTest({
      cardKey: 'k', priority: 'current', input: input('definition'), fallback,
    });

    // Both attempts fail.
    held[0]!(JSON.stringify({ kind: 'definition', question: '', correct_answer: '', confounders: [] }));
    await sleep();
    held[1]?.(JSON.stringify({ kind: 'definition', question: '', correct_answer: '', confounders: [] }));
    await sleep(10);

    const [a, b] = await Promise.all([prefetch, current]);
    expect(a).toMatchObject({ ok: true, source: 'fallback' });
    expect(b).toMatchObject({ ok: true, source: 'fallback' });
    expect(fallback).toHaveBeenCalledTimes(1); // exactly one fallback build
  });
});

describe('SrsTestManager pronunciation confounder repair (SPEC-066)', () => {
  /** The reported screenshot: the model echoed the correct reading as a confounder. */
  const anntanInput: SrsTestGenerationInput = {
    kind: 'pronunciation',
    wordForm: '暗澹',
    context: '本田ひとりで何ができるかということになると、暗澹たる気持ちにならざるをえません。',
    l1Code: 'zh',
    l2Code: 'ja',
    pronunciation: 'あんたん',
  };

  it('drops the confounder that repeats the correct reading instead of failing the question', async () => {
    const { transport } = recordingTransport(async () => JSON.stringify({
      kind: 'pronunciation',
      confounders: ['あんだん', 'あんたん', 'あんてん'],
    }));
    const manager = new SrsTestManager(transport);
    const res = await manager.requestTest({ cardKey: 'k', priority: 'current', input: anntanInput });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.question.correctAnswer).toBe('あんたん');
    expect(res.question.choices).toHaveLength(4);
    expect(new Set(res.question.choices).size).toBe(4);
    // The correct reading appears exactly once, and the model's usable
    // distractors are kept — the question is repaired, not resampled.
    expect(res.question.choices.filter((c) => c === 'あんたん')).toHaveLength(1);
    expect(res.question.choices).toEqual(expect.arrayContaining(['あんだん', 'あんてん']));
  });

  it('accepts more usable candidates than it needs (no fatal over-count)', async () => {
    const { transport } = recordingTransport(async () => JSON.stringify({
      kind: 'pronunciation',
      confounders: ['あんざん', 'あんてん', 'あんとん', 'あんとう', 'あんぱん'],
    }));
    const manager = new SrsTestManager(transport);
    const res = await manager.requestTest({ cardKey: 'k', priority: 'current', input: anntanInput });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.question.choices).toHaveLength(4);
  });

  it('tops up from deterministic kana variants when too few candidates are usable', async () => {
    const { transport } = recordingTransport(async () => JSON.stringify({
      kind: 'pronunciation',
      confounders: ['あんたん', 'あんた'],
    }));
    const manager = new SrsTestManager(transport);
    const res = await manager.requestTest({ cardKey: 'k', priority: 'current', input: anntanInput });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.question.choices).toHaveLength(4);
    expect(res.question.choices).not.toContain('あんた');
  });

  it('feeds the rejected output back into the automatic retry prompt', async () => {
    const prompts: string[] = [];
    let call = 0;
    const transport: SrsTestTransport = {
      async generate(prompt: string) {
        prompts.push(prompt);
        call += 1;
        return call === 1
          ? JSON.stringify({ kind: 'pronunciation', confounders: ['xuéxī'] })
          : JSON.stringify({ kind: 'pronunciation', confounders: ['xuéxī', 'xuéxì', 'xuéxǐ'] });
      },
    };
    const manager = new SrsTestManager(transport);
    const res = await manager.requestTest({
      cardKey: 'k',
      priority: 'current',
      input: { kind: 'pronunciation', wordForm: '学习', context: '我每天学习中文。', l1Code: 'en', l2Code: 'zh', pronunciation: 'xuéxí' },
    });
    expect(res.ok).toBe(true);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Your previous output was rejected');
    expect(prompts[1]).toContain('Previous output: {"kind":"pronunciation","confounders":["xuéxī"]}');
    expect(prompts[1]).toContain('"xuéxí" is the correct reading and must not appear');
    expect(prompts[1]).toContain('Return 5 different wrong readings');
  });

  it('remembers the failure so a manual regeneration also carries the feedback', async () => {
    // 学习 has no deterministic top-up variants (only Japanese has them), so a
    // response made entirely of the correct reading fails — and the learner's
    // "Try again" must send the rejection back rather than resample.
    const xuexiInput: SrsTestGenerationInput = {
      kind: 'pronunciation',
      wordForm: '学习',
      context: '我每天学习中文。',
      l1Code: 'en',
      l2Code: 'zh',
      pronunciation: 'xuéxí',
    };
    const prompts: string[] = [];
    let failing = true;
    const transport: SrsTestTransport = {
      async generate(prompt: string) {
        prompts.push(prompt);
        return failing
          ? JSON.stringify({ kind: 'pronunciation', confounders: ['xuéxí', 'xuéxí', 'xuéxí'] })
          : JSON.stringify({ kind: 'pronunciation', confounders: ['xuéxī', 'xuéxì', 'xuéxǐ'] });
      },
    };
    const manager = new SrsTestManager(transport);
    const first = await manager.requestTest({ cardKey: 'k', priority: 'current', input: xuexiInput });
    expect(first.ok).toBe(false);
    if (!first.ok) {
      // The error names the actual reason and the offending value.
      expect(first.diagnostic.error).toContain('only 0 of 3 usable confounders');
      expect(first.diagnostic.error).toContain('duplicate of the correct reading ("xuéxí")');
      expect(first.diagnostic.attempts).toBe(2);
      expect(first.diagnostic.wordForm).toBe('学习');
      const copied = formatSrsTestDiagnostic(first.diagnostic);
      expect(copied).toContain('Test: pronunciation');
      expect(copied).toContain('Word: 学习');
      expect(copied).toContain('Attempts: 2');
      expect(copied).toContain('Prompt:');
      expect(copied).toContain('Response:');
      expect(copied).toContain('Error:');
    }

    failing = false;
    const retry = await manager.requestTest({
      cardKey: 'k',
      priority: 'user',
      input: { ...xuexiInput, regenerate: true },
    });
    expect(retry.ok).toBe(true);
    const retryPrompt = prompts[prompts.length - 1]!;
    expect(retryPrompt).toContain('Your previous output was rejected');
    expect(retryPrompt).toContain('duplicate of the correct reading');
  });
});

describe('SPEC154 review prefetch leases',()=>{
  it('does not enqueue a speculative request after asynchronous cache hydration when intent is gone',async()=>{
    let release!:(value:Record<string,SrsTestQuestion>)=>void;
    const {transport,calls}=recordingTransport();
    const manager=new SrsTestManager(transport,{storage:{load:()=>new Promise(r=>{release=r;}),save:()=>{}}});
    let active=true;
    const request=manager.requestTest({cardKey:'lease-hydrate',priority:'prefetch',input:input('definition'),prefetchLease:()=>active});
    active=false;await vi.waitFor(()=>expect(release).toBeTypeOf('function'));release({});
    expect(await request).toMatchObject({ok:false});
    expect(calls).toHaveLength(0);
  });
  it('cancels queued stale future work without cancelling current question',async()=>{
    const transport=deferredTransport(),manager=new SrsTestManager(transport);
    const current=manager.requestTest({cardKey:'current-a',priority:'current',input:input('definition')});
    await vi.waitFor(()=>expect(transport.calls).toHaveLength(1));
    let active=true;
    const future=manager.requestTest({cardKey:'future-b',priority:'prefetch',input:input('definition'),prefetchLease:()=>active});
    await sleep();active=false;manager.cancelInvalidPrefetches();
    expect(await future).toMatchObject({ok:false});
    transport.calls[0]!.resolve(makeResponse('definition'));expect(await current).toMatchObject({ok:true});
    expect(transport.calls).toHaveLength(1);
  });
  it('does not retry a failed speculative inference once the screen is gone',async()=>{
    const transport=deferredTransport(),manager=new SrsTestManager(transport);
    let active=true;
    const future=manager.requestTest({cardKey:'future-retry',priority:'prefetch',input:input('definition'),prefetchLease:()=>active});
    await vi.waitFor(()=>expect(transport.calls).toHaveLength(1));
    active=false;transport.calls[0]!.resolve('invalid response');
    expect(await future).toMatchObject({ok:false});
    expect(transport.calls).toHaveLength(1);
  });
  it('upgrades an identical queued prefetch to a current question and preserves its validation',async()=>{
    const transport=deferredTransport(),manager=new SrsTestManager(transport);
    const blocker=manager.requestTest({cardKey:'blocker',priority:'current',input:input('definition')});
    await vi.waitFor(()=>expect(transport.calls).toHaveLength(1));
    let active=true;
    const params={cardKey:'future-upgrade',input:input('definition')};
    const future=manager.requestTest({...params,priority:'prefetch',prefetchLease:()=>active});
    await sleep();
    const current=manager.requestTest({...params,priority:'current'});
    await sleep();active=false;manager.cancelInvalidPrefetches();
    transport.calls[0]!.resolve(makeResponse('definition'));await blocker;
    await vi.waitFor(()=>expect(transport.calls).toHaveLength(2));
    transport.calls[1]!.resolve(makeResponse('definition'));
    expect(await current).toMatchObject({ok:true});expect(await future).toMatchObject({ok:true});
    expect(transport.calls).toHaveLength(2);
  });
});
