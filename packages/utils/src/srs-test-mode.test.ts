import { describe, expect, it } from 'vitest';
import {
  bestScriptSimilarity,
  buildPronunciationQuestionText,
  buildSrsQuestionPrompt,
  displaySrsQuestionPrompt,
  formatDefinitionList,
  getTestKinds,
  hiraganaToKatakana,
  isInflectingLanguage,
  isObviousPronunciationWrong,
  japaneseReadingVariants,
  selectPronunciationConfounders,
  kanaVariants,
  lemmaFormOf,
  pronunciationTargetOf,
  needsPronunciationTest,
  normalizeTestChoice,
  parseSrsQuestionResponse,
  scrabbleAnswerText,
  scrabbleFallsBackToSpell,
  scrabbleNeedsEntryFetch,
  supportsScrabbleKeyboard,
  scoreSpellResult,
  scoreTestResult,
  scriptVariants,
  spellBlankText,
  spellHintInfo,
  spellSurfaceInTokens,
  spellSurfaceInContext,
  stringSimilarity,
  surfaceFormOf,
  findReviewEntry,
  validateSrsDefinitionChoices,
  validateSrsPronunciationChoices,
} from './srs-test-mode';

describe('parseSrsQuestionResponse', () => {
  const json = JSON.stringify({
    kind: 'definition',
    question: 'What does this word mean?',
    correct_answer: 'meaning',
    confounders: ['one', 'two', 'three'],
  });

  it('parses plain JSON', () => {
    expect(parseSrsQuestionResponse(json).correct_answer).toBe('meaning');
  });

  it('parses JSON wrapped in a markdown fence', () => {
    expect(parseSrsQuestionResponse(`\`\`\`json\n${json}\n\`\`\``).kind).toBe('definition');
  });

  it('parses a response with an omitted closing fence', () => {
    expect(parseSrsQuestionResponse(`\`\`\`json\n${json}`).confounders).toHaveLength(3);
  });

  it('rejects non-object JSON', () => {
    expect(() => parseSrsQuestionResponse('[1, 2, 3]')).toThrow();
  });

  it('normalizes internal whitespace when deduplicating choices', () => {
    expect(normalizeTestChoice('  very   good  ')).toBe('very good');
  });
});

describe('isObviousPronunciationWrong', () => {
  it('flags a confounder that appends junk to the correct reading', () => {
    expect(isObviousPronunciationWrong('つきものぬ', 'つきもの')).toBe(true);
    expect(isObviousPronunciationWrong('つきものだ', 'つきもの')).toBe(true);
  });

  it('flags a confounder that truncates the correct reading', () => {
    expect(isObviousPronunciationWrong('もの', 'つきもの')).toBe(true);
    expect(isObviousPronunciationWrong('つきも', 'つきもの')).toBe(true);
  });

  it('accepts real alternative readings that differ from the correct one', () => {
    // Mixed kana/kanji: kana part つき held constant, only the kanji reading
    // varies (the user-requested confound style).
    expect(isObviousPronunciationWrong('つきぶつ', 'つきもの')).toBe(false);
    expect(isObviousPronunciationWrong('つきもつ', 'つきもの')).toBe(false);
    expect(isObviousPronunciationWrong('つきもち', 'つきもの')).toBe(false);
    expect(isObviousPronunciationWrong('つきがみ', 'つきもの')).toBe(false);
  });

  it('accepts the correct answer itself and empty strings', () => {
    expect(isObviousPronunciationWrong('つきもの', 'つきもの')).toBe(false);
    expect(isObviousPronunciationWrong('', 'つきもの')).toBe(false);
    expect(isObviousPronunciationWrong('つきもの', '')).toBe(false);
  });
});

describe('validateSrsPronunciationChoices', () => {
  it('returns a reason when any confounder is an obvious wrong', () => {
    const problem = validateSrsPronunciationChoices({
      correctAnswer: 'つきもの',
      choices: ['つきもの', 'つきぶつ', 'つきものぬ', 'つきがみ'],
    });
    expect(problem).toContain('つきものぬ');
  });

  it('returns null when every confounder is plausible', () => {
    expect(validateSrsPronunciationChoices({
      correctAnswer: 'つきもの',
      choices: ['つきもの', 'つきぶつ', 'つきもつ', 'つきがみ'],
    })).toBeNull();
  });
});

describe('japaneseReadingVariants (near-miss top-up)', () => {
  it('offers gojūon vowel swaps so an all-kanji reading still gets distractors', () => {
    // 暗澹 = あんたん had no usable variants for a っ insertion (ん cannot be
    // followed by っ) or a voicing swap on ん, so vowel swaps are the top-up.
    const variants = japaneseReadingVariants('あんたん');
    expect(variants).toContain('あんてん');
    expect(variants).toContain('あんとん');
    expect(variants).not.toContain('あんたん');
    // Never insert っ before ん — that is not a legal kana sequence.
    expect(variants).not.toContain('あっんたん');
    for (const variant of variants) {
      expect(isObviousPronunciationWrong(variant, 'あんたん')).toBe(false);
    }
  });
});

describe('selectPronunciationConfounders (repair instead of failing)', () => {
  it('drops a confounder that repeats the correct reading and keeps the rest', () => {
    const selection = selectPronunciationConfounders(
      'あんたん',
      ['あんだん', 'あんたん', 'あんてん'],
      'ja',
      { topUp: false },
    );
    expect(selection.confounders).toEqual(['あんだん', 'あんてん']);
    expect(selection.rejected).toEqual([{ value: 'あんたん', reason: 'duplicate' }]);
  });

  it('drops fragments and wrong-script candidates, then tops up with kana variants', () => {
    const selection = selectPronunciationConfounders('あんたん', ['あんた', 'あんたん'], 'ja');
    expect(selection.rejected).toEqual([
      { value: 'あんた', reason: 'obvious-wrong' },
      { value: 'あんたん', reason: 'duplicate' },
    ]);
    // Topped up from deterministic variants, never the correct reading itself.
    expect(selection.confounders.length).toBeGreaterThanOrEqual(3);
    expect(selection.confounders).not.toContain('あんたん');
  });

  it('never returns more than the 3 distractors a question uses', () => {
    const selection = selectPronunciationConfounders(
      'あんたん',
      ['あんざん', 'あんてん', 'あんとん', 'あんとう', 'あんぱん'],
      'ja',
    );
    expect(selection.confounders).toHaveLength(3);
    expect(selection.rejected).toHaveLength(0);
  });

  it('rejects a Latin-script candidate for a Japanese question', () => {
    const selection = selectPronunciationConfounders('あんたん', ['antan', 'あんざん'], 'ja');
    expect(selection.rejected).toEqual([{ value: 'antan', reason: 'wrong-script' }]);
  });

  it('does not invent variants for a non-Japanese language', () => {
    const selection = selectPronunciationConfounders('xuéxí', ['xuéxí', 'xuéxī'], 'zh');
    expect(selection.confounders).toEqual(['xuéxī']);
    expect(selection.rejected).toEqual([{ value: 'xuéxí', reason: 'duplicate' }]);
  });
});

describe('scoreTestResult', () => {
  it('does not fabricate speed when timed evidence is absent', () => {
    expect(scoreTestResult(1, 1, null)).toBe('good');
    expect(scoreTestResult(2, 2, null)).toBe('good');
    expect(scoreTestResult(1, 2, null)).toBe('hard');
    expect(scoreTestResult(0, 1, null)).toBe('again');
  });
  it('both correct and fast (<10s for 2 tests) → easy', () => {
    expect(scoreTestResult(2, 2, 8_000)).toBe('easy');
  });

  it('both correct mid-speed (10–20s for 2 tests) → good', () => {
    expect(scoreTestResult(2, 2, 15_000)).toBe('good');
  });

  it('both correct and slow (>20s for 2 tests) → hard', () => {
    expect(scoreTestResult(2, 2, 25_000)).toBe('hard');
  });

  it('one of two correct → hard (no time adjustment)', () => {
    expect(scoreTestResult(1, 2, 5_000)).toBe('hard');
    expect(scoreTestResult(1, 2, 50_000)).toBe('hard');
  });

  it('none correct → again', () => {
    expect(scoreTestResult(0, 2, 5_000)).toBe('again');
  });

  it('single test correct and fast (<5s) → easy (scaled to 2, fast → easy)', () => {
    expect(scoreTestResult(1, 1, 4_000)).toBe('easy');
  });

  it('single test correct mid-speed (5–10s) → good', () => {
    expect(scoreTestResult(1, 1, 7_000)).toBe('good');
  });

  it('single test correct and slow (>10s) → hard', () => {
    expect(scoreTestResult(1, 1, 12_000)).toBe('hard');
  });

  it('single test wrong → again', () => {
    expect(scoreTestResult(0, 1, 4_000)).toBe('again');
  });
});

describe('needsPronunciationTest (surface-form contract)', () => {
  it('suppresses the Japanese pronunciation test when the surface form is kana-only', () => {
    expect(needsPronunciationTest('ja', 'しかるべき')).toBe(false);
    expect(needsPronunciationTest('ja', 'おしきられる')).toBe(false);
  });

  it('shows the Japanese pronunciation test when the surface form contains kanji', () => {
    expect(needsPronunciationTest('ja', '然るべき')).toBe(true);
    expect(needsPronunciationTest('ja', '押し切られ')).toBe(true);
  });

  it('always tests pronunciation for other deep-orthography L2s', () => {
    expect(needsPronunciationTest('zh', '他')).toBe(true);
    expect(needsPronunciationTest('ko', '한국어')).toBe(true);
  });

  it('never tests pronunciation for shallow orthographies', () => {
    expect(needsPronunciationTest('en', 'word')).toBe(false);
    expect(needsPronunciationTest('es', 'palabra')).toBe(false);
  });

  it('falls back to testing when no surface form is available', () => {
    expect(needsPronunciationTest('ja')).toBe(true);
  });
});

describe('getTestKinds (pronunciation first)', () => {
  it('orders pronunciation before definition when both tests run', () => {
    expect(getTestKinds('ja', '然るべき')).toEqual(['pronunciation', 'definition']);
    expect(getTestKinds('zh', '他')).toEqual(['pronunciation', 'definition']);
  });

  it('returns a single definition test when pronunciation is suppressed', () => {
    expect(getTestKinds('ja', 'しかるべき')).toEqual(['definition']);
    expect(getTestKinds('en', 'word')).toEqual(['definition']);
  });

  it('matches needsPronunciationTest for the same inputs', () => {
    for (const [l2, surface] of [
      ['ja', '然るべき'],
      ['ja', 'しかるべき'],
      ['zh', '他'],
      ['en', 'word'],
      ['ja', undefined],
    ] as const) {
      const kinds = getTestKinds(l2, surface);
      const expectPron = needsPronunciationTest(l2, surface);
      expect(kinds.includes('pronunciation')).toBe(expectPron);
      if (expectPron) {
        expect(kinds[0]).toBe('pronunciation');
        expect(kinds[1]).toBe('definition');
      } else {
        expect(kinds).toEqual(['definition']);
      }
    }
  });
});

describe('buildPronunciationQuestionText', () => {
  it('keeps the headword and renders in the L1', () => {
    expect(buildPronunciationQuestionText('反る', 'zh-Hans')).toBe('「反る」怎么读？');
    expect(buildPronunciationQuestionText('反る', 'en')).toBe('How is "反る" pronounced?');
  });
  it('resolves the base L1 code (review pages pass baseCode(l1.code))', () => {
    // baseCode("zh-Hans") → "zh"; the review page passes that as l1Code, so the
    // pronunciation question must render in Chinese — not fall back to English.
    expect(buildPronunciationQuestionText('痛烈', 'zh')).toBe('「痛烈」怎么读？');
    expect(buildPronunciationQuestionText('痛烈', 'ja')).toBe('「痛烈」はどう読みますか？');
  });
  it('prefers a full script key when present (zh-Hant varies)', () => {
    expect(buildPronunciationQuestionText('反る', 'zh-Hant')).toBe('「反る」怎麼讀？');
  });
  it('falls back to English for unmapped L1', () => {
    expect(buildPronunciationQuestionText('word', 'xx')).toBe('How is "word" pronounced?');
  });
});

describe('surfaceFormOf / lemmaFormOf', () => {
  const word = {
    head: '押し切る',
    forms: ['押し切る', '押し切られ'],
    context: { form: '押し切られ' },
    instances: [{ form: '押し切られ' }],
  };

  it('surfaceFormOf returns the form as it appears in the context', () => {
    expect(surfaceFormOf(word, 'fallback')).toBe('押し切られ');
  });

  it('surfaceFormOf falls back through instances, then the fallback', () => {
    expect(surfaceFormOf({ ...word, context: undefined }, 'fallback')).toBe('押し切られ');
    expect(surfaceFormOf({ head: 'x', forms: ['x'] }, 'fallback')).toBe('fallback');
    expect(surfaceFormOf(undefined, 'fallback')).toBe('fallback');
  });

  it('lemmaFormOf prefers the head form', () => {
    expect(lemmaFormOf(word, 'fallback')).toBe('押し切る');
  });

  it('lemmaFormOf falls back to forms[0], then the fallback', () => {
    expect(lemmaFormOf({ forms: ['押し切る', '押し切られ'] }, 'fallback')).toBe('押し切る');
    expect(lemmaFormOf({ forms: [] }, 'fallback')).toBe('fallback');
    expect(lemmaFormOf(undefined, 'fallback')).toBe('fallback');
  });

  it('lemmaFormOf skips placeholder heads and forms', () => {
    expect(lemmaFormOf({ head: '?', forms: ['押し切る'] }, 'fallback')).toBe('押し切る');
    expect(lemmaFormOf({ head: '押し切る', forms: ['?'] }, 'fallback')).toBe('押し切る');
  });
});

describe('pronunciationTargetOf (question/answer same-word guard)', () => {
  it('uses the resolved entry headword over the record inference', () => {
    // forms[0] is length-sorted and can be a non-lemma variant; the entry
    // resolved by saved id carries the true lemma headword.
    expect(
      pronunciationTargetOf(
        { forms: ['研ぎすまし', '研ぎ澄ます'] },
        '研ぎすまし',
        { head: '研ぎ澄ます' },
      ),
    ).toBe('研ぎ澄ます');
  });

  it('falls back to lemmaFormOf when no entry resolved', () => {
    expect(pronunciationTargetOf({ head: '押し切る' }, 'x', null)).toBe('押し切る');
    expect(pronunciationTargetOf({ forms: ['見せつけ'] }, '見せつけ', undefined)).toBe('見せつけ');
  });

  it('ignores placeholder or blank entry headwords', () => {
    expect(pronunciationTargetOf({ head: '押し切る' }, 'x', { head: '?' })).toBe('押し切る');
    expect(pronunciationTargetOf({ head: '押し切る' }, 'x', { head: '  ' })).toBe('押し切る');
    expect(pronunciationTargetOf({ head: '押し切る' }, 'x', {})).toBe('押し切る');
  });
});

describe('buildSrsQuestionPrompt (terse, language-specific)', () => {
  it('anchors the pronunciation prompt on the lemma headword (grounded = confounders only)', () => {
    const ja = buildSrsQuestionPrompt({
      word: '押し切る', contextSentence: '彼は反対を押し切って決行した。',
      l1Code: 'en', l2Code: 'ja', kind: 'pronunciation', pronunciation: 'おしきる',
    });
    expect(ja).toContain('tests the pronunciation of the Japanese headword');
    expect(ja).toContain('hiragana only');
    expect(ja).toContain('never derived/inflected forms of it');
    expect(ja).toContain('correct_answer (the headword\'s reading): おしきる');
    expect(ja).toContain('Generate ONLY 5 confounder');
    expect(ja).toContain('Output valid JSON only, no markdown');
    // Grounded → the model must NOT write the correct answer.
    expect(ja).not.toContain('correct_answer + 5 confounders');
    expect(ja).not.toContain('pinyin');
    expect(ja).not.toContain('Chinese');
  });

  it('falls back to model-supplied correct answer when no ground-truth reading', () => {
    const ja = buildSrsQuestionPrompt({
      word: '羽交い締め', contextSentence: '後ろから羽交い締めにされ、もう一人にクロロホルムを嗅がされた。',
      l1Code: 'en', l2Code: 'ja', kind: 'pronunciation', // no pronunciation ground truth
    });
    expect(ja).toContain('tests the pronunciation of the Japanese headword');
    expect(ja).toContain('correct_answer + 5 confounders');
    expect(ja).toContain('"correct_answer"');
    expect(ja).not.toContain('Generate ONLY 5 confounder');
    expect(ja).toContain('hiragana only');
  });

  it('uses pinyin for Chinese pronunciation', () => {
    const zh = buildSrsQuestionPrompt({
      word: '决定', contextSentence: '我决定明天去北京。',
      l1Code: 'en', l2Code: 'zh', kind: 'pronunciation',
    });
    expect(zh).toContain('tests the pronunciation of the Chinese headword');
    expect(zh).toContain('pinyin with tone marks');
    expect(zh).not.toContain('hiragana');
    expect(zh).not.toContain('kana');
    expect(zh).not.toContain('kanji');
  });

  it('definition prompt names the language and L1 for the answers', () => {
    const def = buildSrsQuestionPrompt({
      word: '押し切る', contextSentence: '彼は反対を押し切って決行した。',
      l1Code: 'en', l2Code: 'ja', kind: 'definition',
    });
    expect(def).toContain('tests the meaning of a Japanese phrase');
    expect(def).toContain('concise en definitions');
    expect(def).toContain('Length-mix the options');
    expect(def).toContain('answer length cannot reveal the correct one');
    expect(def).not.toContain('hiragana');
    expect(def).not.toContain('pronunciation');
  });

  describe('validateSrsDefinitionChoices', () => {
    it('accepts options of comparable length', () => {
      const problem = validateSrsDefinitionChoices({
        correctAnswer: 'to push through despite opposition',
        choices: [
          'to push through despite opposition',
          'to cut a piece off with scissors',
          'to sit down and rest for a while',
          'to speak very quietly and softly',
        ],
      });
      expect(problem).toBeNull();
    });

    it('rejects when the correct answer is the unique, clearly longest option', () => {
      const problem = validateSrsDefinitionChoices({
        correctAnswer: 'to carry out a course of action in the face of strong resistance or pressure',
        choices: [
          'to carry out a course of action in the face of strong resistance or pressure',
          'to chop food into small pieces',
          'to make a bed',
          'to read a book',
        ],
      });
      expect(problem).toMatch(/longest option/);
    });

    it('allows the correct answer to be longest when lengths are close', () => {
      const problem = validateSrsDefinitionChoices({
        correctAnswer: 'the ability to be carried out despite resistance',
        choices: [
          'the ability to be carried out despite resistance',
          'the act of cutting something into parts',
          'the act of resting quietly for a time',
          'the act of speaking in a very low voice',
        ],
      });
      expect(problem).toBeNull();
    });
  });
});

describe('stringSimilarity', () => {
  it('returns 1 for identical strings after normalization', () => {
    expect(stringSimilarity('押し切られ', '押し切られ')).toBe(1);
    expect(stringSimilarity('  Apple   tree ', 'apple tree')).toBe(1);
  });

  it('returns 0 when either side is empty (and they differ)', () => {
    expect(stringSimilarity('', 'word')).toBe(0);
  });

  it('returns a high ratio for a light edit', () => {
    expect(stringSimilarity('押し切られ', '押し切ら')).toBeGreaterThanOrEqual(0.7);
  });

  it('returns a lower ratio for a completely different string', () => {
    expect(stringSimilarity('apple', 'wrench')).toBeLessThan(0.5);
  });
});

describe('scoreSpellResult', () => {
  it('correctness-only score without a measured duration', () => {
    expect(scoreSpellResult(['Apple tree'], ['Apple tree'], null)).toBe('good');
    expect(scoreSpellResult(['Appel tree'], ['Apple tree'], null)).toBe('hard');
    expect(scoreSpellResult(['wrench'], ['Apple tree'], null)).toBe('again');
  });
  it('exact answer (base 2), normal speed → good (2)', () => {
    expect(scoreSpellResult(['Apple tree'], ['Apple tree'], 15_000)).toBe('good');
  });

  it('exact answer, fast (<10s) → easy (3)', () => {
    expect(scoreSpellResult(['Apple tree'], ['Apple tree'], 8_000)).toBe('easy');
  });

  it('exact answer, slow (>20s) → hard (1)', () => {
    expect(scoreSpellResult(['Apple tree'], ['Apple tree'], 22_000)).toBe('hard');
  });

  it('exact answer, boundary 10s stays in the fast window → easy', () => {
    // Doubled fast mark: < 10s → easy (choose mode would use 5s).
    expect(scoreSpellResult(['Apple tree'], ['Apple tree'], 9_999)).toBe('easy');
  });

  it('exact answer, boundary 20s stays good (not yet slow)', () => {
    expect(scoreSpellResult(['Apple tree'], ['Apple tree'], 20_000)).toBe('good');
  });

  it('very wrong answer is again regardless of time', () => {
    expect(scoreSpellResult(['wrench'], ['Apple tree'], 22_000)).toBe('again');
    expect(scoreSpellResult(['wrench'], ['Apple tree'], 3_000)).toBe('again');
  });

  it('a fast wrong answer is never rescued (はばり vs はまぐり)', () => {
    // sim ≈ 0.5 → wrong → again, even typed very fast.
    expect(scoreSpellResult(['はばり'], ['はまぐり'], 1_000)).toBe('again');
  });

  it('one-char-edit answer (base 1, close) → hard, time-independent', () => {
    // "Appel tree" vs "Apple tree" → sim ≈ 0.8 → close → hard.
    expect(scoreSpellResult(['Appel tree'], ['Apple tree'], 15_000)).toBe('hard');
    expect(scoreSpellResult(['Appel tree'], ['Apple tree'], 3_000)).toBe('hard');
  });

  it('script variants match (katakana vs hiragana) → correct', () => {
    // たじろかせる (hiragana) vs タジロカセル (katakana) share a variant.
    expect(scriptVariants('たじろかせる', 'ja')).toContain('タジロカセル');
    expect(scoreSpellResult(
      scriptVariants('たじろかせる', 'ja'),
      scriptVariants('タジロカセル', 'ja'),
      15_000,
    )).toBe('good');
  });

  it('script variants match (simplified vs traditional Chinese)', () => {
    expect(scoreSpellResult(
      ['這裡', '这里'],
      ['这里', '這裏'],
      15_000,
    )).toBe('good');
  });
});

describe('kanaVariants / scriptVariants', () => {
  it('katakana → hiragana and back', () => {
    expect(hiraganaToKatakana('たじろかせる')).toBe('タジロカセル');
    expect(kanaVariants('たじろかせる')).toEqual(expect.arrayContaining(['たじろかせる', 'タジロカセル']));
  });

  it('scriptVariants only folds Japanese kana (Chinese folding is app-side)', () => {
    expect(scriptVariants('这里', 'zh-CN')).toEqual(['这里']);
    expect(scriptVariants('这里', 'yue')).toEqual(['这里']);
    expect(scriptVariants('hello', 'fr')).toEqual(['hello']);
  });
});

describe('bestScriptSimilarity', () => {
  it('takes the best across script-folded variant pairs', () => {
    expect(bestScriptSimilarity(
      scriptVariants('タジロカセル', 'ja'),
      scriptVariants('たじろかせる', 'ja'),
    )).toBe(1);
    // Chinese variants are app-supplied (OpenCC is lazy/async); the comparator
    // is indifferent to which script each side is in.
    expect(bestScriptSimilarity(
      ['這裡', '这里'],
      ['这里', '這裏'],
    )).toBe(1);
  });
});

describe('spellBlankText', () => {
  const word = { forms: ['たじろか', 'たじろかせる'], head: 'たじろぐ', context: { form: 'たじろか' } };
  const context = 'それは第一印象でまず人をたじろかせる（“退縮”）種類の顔だった。';

  it('picks the longest form that actually appears in the context', () => {
    expect(spellBlankText(context, word, 'たじろぐ', null, 'ja')).toBe('たじろかせる');
  });

  it('returns the exact context substring for katakana-in-context', () => {
    const katakanaContext = 'それは第一印象でまず人をタジロカセル（“退縮”）種類の顔だった。';
    expect(spellBlankText(katakanaContext, word, 'たじろぐ', null, 'ja')).toBe('タジロカセル');
  });

  it('falls back to surfaceFormOf when no form appears', () => {
    expect(spellBlankText('全く別の文です。', word, 'たじろぐ', null, 'ja')).toBe('たじろか');
  });
});

describe('spellSurfaceInTokens (lemma-only record with an inflected surface)', () => {
  // Reproduces the SPEC-066 bug: the saved record carries only lemma forms
  // (kanji 傾げる + its conjunctions + the kana lemma reading かしげる) while the
  // sentence surface is the inflected かしげた. No recorded form equals it, so
  // spellBlankText falls back to the lemma 傾げる.
  const word = {
    forms: ['傾げられる', '傾げり', '傾げる', '傾げった'],
    context: { form: '傾げる' },
    instances: [{ form: '傾げる' }],
  };
  const entry = { head: '傾げる', alternate: 'かしげる', phonetic_detail: { kana: 'かしげる' } };

  it('returns the surface of the token whose lemma matches the reading', () => {
    const tokens = [
      { text: 'と', lemmas: [{ lemma: 'と' }] },
      { text: '首', lemmas: [{ lemma: '首' }] },
      { text: 'を', lemmas: [{ lemma: 'を' }] },
      { text: 'かしげた', lemmas: [{ lemma: 'かしげる' }] },
      { text: '。', lemmas: [] },
    ];
    expect(spellSurfaceInTokens(tokens, word, '傾げられる', entry)).toBe('かしげた');
  });

  it('matches on an exact token surface too', () => {
    const tokens = [
      { text: '首', lemmas: [{ lemma: '首' }] },
      { text: 'を', lemmas: [] },
      { text: '傾げる', lemmas: [{ lemma: '傾げる' }] },
    ];
    expect(spellSurfaceInTokens(tokens, word, '傾げられる', entry)).toBe('傾げる');
  });

  it('returns empty when no token matches', () => {
    const tokens = [{ text: '猫', lemmas: [{ lemma: '猫' }] }];
    expect(spellSurfaceInTokens(tokens, word, '傾げられる', entry)).toBe('');
  });

  it('returns empty when tokens are undefined/empty', () => {
    expect(spellSurfaceInTokens([], word, '傾げられる', entry)).toBe('');
  });

  it('scrabbleAnswerText honours a pre-resolved surface', () => {
    expect(scrabbleAnswerText('と首をかしげた。', word, '傾げられる', entry, 'ja', 'かしげた')).toBe('かしげた');
  });

  it('spellHintInfo orthographic branch uses a pre-resolved answer', () => {
    const noReading = { head: '傾げる', pronunciation: '' };
    const info = spellHintInfo('と首をかしげた。', word, '傾げられる', noReading, 'ja', 'かしげた');
    expect(info).toEqual({ char: 'か', kind: 'orthographic' });
  });
});

describe('spellSurfaceInContext (answer must match the context highlight)', () => {
  // The lemmatizer fragments the inflected surface そぐわなかった into
  // そぐわ + なかっ + た. Because そぐわ is itself one of the saved forms, the
  // raw-token resolution stopped at the fragment, so the learner who typed the
  // highlighted そぐわなかった was graded wrong against そぐわ.
  const text = 'それは彼女のイメージにまったくそぐわなかった（不適合的）。';
  const tokens = [
    { text: 'それ', lemmas: [{ lemma: '其れ' }] },
    { text: 'は', lemmas: [{ lemma: 'は' }] },
    { text: '彼女', lemmas: [{ lemma: '彼女' }] },
    { text: 'の', lemmas: [{ lemma: 'の' }] },
    { text: 'イメージ', lemmas: [{ lemma: 'イメージ' }] },
    { text: 'に', lemmas: [{ lemma: 'に' }] },
    { text: 'まったく', lemmas: [{ lemma: '全く' }] },
    { text: 'そぐわ', lemmas: [{ lemma: 'そぐう' }] },
    { text: 'なかっ', lemmas: [{ lemma: 'ない' }] },
    { text: 'た', lemmas: [{ lemma: 'た' }] },
    { text: '（', lemmas: [] },
    { text: '不', lemmas: [{ lemma: '不' }] },
    { text: '適合', lemmas: [{ lemma: '適合' }] },
    { text: '的', lemmas: [{ lemma: '的' }] },
    { text: '）', lemmas: [] },
    { text: '。', lemmas: [] },
  ];
  const word = {
    head: 'そぐう',
    forms: ['そぐう', 'そぐわ', 'そぐわない', 'そぐわなかった'],
    context: { form: 'そぐわ', text },
  };

  it('merges the fragmented form into the span the highlight covers', () => {
    // The raw path stops at the first matching fragment…
    expect(spellSurfaceInTokens(tokens, word, 'そぐう', null)).toBe('そぐわ');
    // …while the highlight-aligned path returns the whole highlighted span.
    expect(spellSurfaceInContext(text, tokens, word, 'そぐう', null)).toBe('そぐわなかった');
  });

  it('keeps an already-atomic surface unchanged', () => {
    const atomic = [
      { text: '水', lemmas: [{ lemma: '水' }] },
      { text: 'を', lemmas: [{ lemma: 'を' }] },
      { text: '飲む', lemmas: [{ lemma: '飲む' }] },
      { text: '。', lemmas: [] },
    ];
    const w = { head: '水', forms: ['水'], context: { form: '水', text: '水を飲む。' } };
    expect(spellSurfaceInContext('水を飲む。', atomic, w, '水', null)).toBe('水');
  });

  it('falls back to the raw-token result when the tokens do not tile the text', () => {
    // mergePhraseTokens bails without exact tiling, so the previous raw-token
    // behavior (first matching token) is preserved rather than failing.
    const w = { head: '水', forms: ['水'], context: { form: '水', text } };
    const partial = [{ text: '水', lemmas: [{ lemma: '水' }] }];
    expect(spellSurfaceInContext(text, partial, w, '水', null)).toBe('水');
  });

  it('returns "" when nothing matches, so callers use spellBlankText', () => {
    const w = { head: '猫', forms: ['猫'], context: { form: '猫', text } };
    expect(spellSurfaceInContext(text, tokens, w, '猫', null)).toBe('');
  });
});

describe('spellHintInfo', () => {
  it('uses the first char of the reading when the entry has one (phonetic)', () => {
    const info = spellHintInfo(
      '然るべき',
      { forms: ['然るべき'], head: '然るべき', context: { form: '然るべき' } },
      '然るべき',
      { head: '然るべき', alternate: 'しかるべき', pronunciation: 'shikarubeki' },
      'ja',
    );
    // EDICT reading is the kana alternate, not the romaji pronunciation.
    expect(info).toEqual({ char: 'し', kind: 'phonetic' });
  });

  it('falls back to the first char of the answer (orthographic) when there is no reading', () => {
    const info = spellHintInfo(
      '然るべき',
      { forms: ['然るべき'], head: '然るべき', context: { form: '然るべき' } },
      '然るべき',
      { head: '然るべき', pronunciation: '' },
      'ja',
    );
    expect(info).toEqual({ char: '然', kind: 'orthographic' });
  });

  it('derives the orthographic hint from the ANSWER, not the dictionary lemma', () => {
    // No kana reading on the entry, so no phonetic hint. The answer (the exact
    // surface blanked in the context) is the kana あわさ, whose first char is あ
    // — never the lemma's first char 遣 — so the hint matches the answer.
    const info = spellHintInfo(
      '彼らが私をどんな目にあわされるのか。',
      { forms: ['遣わす', 'あわさ'], head: '遣わす', context: { form: 'あわさ' } },
      '遣わす',
      { head: '遣わす', pronunciation: 'awasu' },
      'ja',
    );
    expect(info).toEqual({ char: 'あ', kind: 'orthographic' });
  });

  it('returns null when the answer is a single character (no hint)', () => {
    const info = spellHintInfo(
      '猫',
      { forms: ['猫'], head: '猫', context: { form: '猫' } },
      '猫',
      { head: '猫', pronunciation: '' },
      'ja',
    );
    expect(info).toBeNull();
  });

  it('returns null when there is no entry and the answer is one char', () => {
    expect(spellHintInfo('a', undefined, 'a', undefined, 'en')).toBeNull();
  });

  it('uses the orthography first char of the answer for a Latin-script language', () => {
    // 'en' is phonetics-suppressed (isPhoneticsEligible false) — the reading
    // hint (the first char of the IPA "ˈæpəl" = "ˈ") would be noise. The hint
    // is the orthography first char of the answer.
    const info = spellHintInfo(
      'an apple',
      { forms: ['apple'], head: 'apple', context: { form: 'apple' } },
      'apple',
      { head: 'apple', pronunciation: 'ˈæpəl' },
      'en',
    );
    expect(info).toEqual({ char: 'a', kind: 'orthographic' });
  });

  it('still uses the reading hint for a phonetics-eligible non-CJK language', () => {
    // 'th' is phonetics-eligible; a reading (romanization) hint is meaningful.
    const info = spellHintInfo(
      'สวัสดี',
      { forms: ['สวัสดี'], head: 'สวัสดี', context: { form: 'สวัสดี' } },
      'สวัสดี',
      { head: 'สวัสดี', pronunciation: 'sà-wàt-dii' },
      'th',
    );
    expect(info).toEqual({ char: 's', kind: 'phonetic' });
  });
});

describe('scrabbleAnswerText / scrabbleFallsBackToSpell (single-char scrabble by typology)', () => {
  it('keeps the blanked word for a multi-character answer', () => {
    const word = { forms: ['たじろか', 'たじろかせる'], head: 'たじろぐ', context: { form: 'たじろか' } };
    const context = 'それは第一印象でまず人をたじろかせる（“退縮”）種類の顔だった。';
    expect(scrabbleAnswerText(context, word, 'たじろぐ', null, 'ja')).toBe('たじろかせる');
    expect(scrabbleFallsBackToSpell(context, word, 'たじろぐ', null, 'ja')).toBe(false);
  });

  it('sends a single-char answer in an INFLECTING language to spell mode (ja)', () => {
    // SPEC-066: the dictionary head's reading can disagree with the surface —
    // surface 渋 (しぶ) whose saved entry is the lemma 渋い (しぶい) — so an
    // inflecting language types the blanked character instead of arranging a
    // reading the learner cannot derive from the context.
    const word = { forms: ['水'], head: '水', context: { form: '水' } };
    const context = '水を飲む。';
    const entry = { head: '水', alternate: 'みず', pronunciation: 'mizu' };
    expect(scrabbleAnswerText(context, word, '水', entry, 'ja')).toBe('水');
    expect(scrabbleFallsBackToSpell(context, word, '水', entry, 'ja')).toBe(true);
  });

  it('sends a single-char answer to spell mode in an inflecting language even with no entry (ko)', () => {
    const word = { forms: ['물'], head: '물', context: { form: '물' } };
    const context = '물을 마신다.';
    expect(scrabbleAnswerText(context, word, '물', null, 'ko')).toBe('물');
    expect(scrabbleFallsBackToSpell(context, word, '물', null, 'ko')).toBe(true);
  });

  it('still arranges pinyin for a single-char Chinese answer (non-inflecting)', () => {
    const word = { forms: ['我'], head: '我', context: { form: '我' } };
    const context = '我明天去北京。';
    const entry = { head: '我', phonetic_detail: { pinyin: 'wǒ' } };
    expect(scrabbleAnswerText(context, word, '我', entry, 'zh')).toBe('wǒ');
    expect(scrabbleFallsBackToSpell(context, word, '我', entry, 'zh')).toBe(false);
  });

  it('still arranges pinyin for a subtagged non-inflecting code (zh-Hant)', () => {
    // The typology check strips the subtag, so zh-Hant/zh-Hans take the
    // non-inflecting phonetics path exactly like zh.
    const word = { forms: ['我'], head: '我', context: { form: '我' } };
    const context = '我明天去北京。';
    const entry = { head: '我', phonetic_detail: { pinyin: 'wǒ' } };
    expect(scrabbleAnswerText(context, word, '我', entry, 'zh-Hant')).toBe('wǒ');
    expect(scrabbleFallsBackToSpell(context, word, '我', entry, 'zh-Hant')).toBe(false);
  });

  it('falls back to spell when a non-inflecting entry exposes no reading (zh)', () => {
    // Chinese entry with no pinyin → nothing to arrange → spell mode.
    const word = { forms: ['我'], head: '我', context: { form: '我' } };
    const context = '我明天去北京。';
    const entry = { head: '我' };
    expect(scrabbleAnswerText(context, word, '我', entry, 'zh')).toBe('我');
    expect(scrabbleFallsBackToSpell(context, word, '我', entry, 'zh')).toBe(true);
  });

  it('falls back to spell for a phonetics-suppressed (Latin-script) single-char answer', () => {
    // 'vi' is phonetics-suppressed; even though the entry carries a reading, a
    // 1-block Latin arrangement is not meaningful → spell mode.
    const word = { forms: ['a'], head: 'a', context: { form: 'a' } };
    const context = 'a';
    const entry = { head: 'a', pronunciation: 'aː' };
    expect(scrabbleAnswerText(context, word, 'a', entry, 'vi')).toBe('a');
    expect(scrabbleFallsBackToSpell(context, word, 'a', entry, 'vi')).toBe(true);
  });

  it('scrabbleNeedsEntryFetch waits for the entry only in a non-inflecting language', () => {
    const word = { forms: ['我'], head: '我', context: { form: '我' } };
    const context = '我明天去北京。';
    // Entry not loaded (null) + single-char answer → needs a fetch.
    expect(scrabbleNeedsEntryFetch(context, word, '我', null, 'zh')).toBe(true);
    // Multi-char answer → never needs the entry (blocks come from the word).
    const multi = { forms: ['たじろかせる'], head: 'たじろぐ', context: { form: 'たじろか' } };
    const multiContext = '人をたじろかせる（“退縮”）種類の顔だった。';
    expect(scrabbleNeedsEntryFetch(multiContext, multi, 'たじろぐ', null, 'ja')).toBe(false);
  });

  it('scrabbleNeedsEntryFetch is never true in an inflecting language', () => {
    // A single-char inflecting card is spell mode — its answer comes from the
    // context sentence, not the entry — so it must never hold the spinner.
    const jaWord = { forms: ['水'], head: '水', context: { form: '水' } };
    expect(scrabbleNeedsEntryFetch('水を飲む。', jaWord, '水', null, 'ja')).toBe(false);
    const koWord = { forms: ['물'], head: '물', context: { form: '물' } };
    expect(scrabbleNeedsEntryFetch('물을 마신다.', koWord, '물', null, 'ko')).toBe(false);
  });

  it('scrabbleNeedsEntryFetch is false once the entry is loaded', () => {
    const word = { forms: ['我'], head: '我', context: { form: '我' } };
    const context = '我明天去北京。';
    const entry = { head: '我', phonetic_detail: { pinyin: 'wǒ' } };
    expect(scrabbleNeedsEntryFetch(context, word, '我', entry, 'zh')).toBe(false);
  });
});

describe('isInflectingLanguage (SPEC-066 single-char scrabble typology)', () => {
  it('classifies the analytic (non-inflecting) languages — including subtagged codes', () => {
    for (const l2 of ['zh', 'zh-Hans', 'zh-Hant', 'cmn', 'yue', 'nan', 'hak', 'lzh', 'th', 'km', 'lo', 'my', 'bo', 'dz', 'ms', 'id', 'vi', 'za']) {
      expect(isInflectingLanguage(l2), l2).toBe(false);
    }
  });

  it('treats every other language as inflecting', () => {
    for (const l2 of ['ja', 'ko', 'ru', 'bg', 'uk', 'mk', 'sr', 'el', 'hy', 'ka', 'ar', 'fa', 'he', 'hi', 'bn', 'ta', 'ta-LK', 'ml', 'sa', 'ojp', 'ryu', 'tr', 'en']) {
      expect(isInflectingLanguage(l2), l2).toBe(true);
    }
  });
});

describe('supportsScrabbleKeyboard', () => {
  it('allows non-IME (non-CJK) languages', () => {
    expect(supportsScrabbleKeyboard('en')).toBe(true);
    expect(supportsScrabbleKeyboard('fr')).toBe(true);
    expect(supportsScrabbleKeyboard('de')).toBe(true);
    expect(supportsScrabbleKeyboard('es')).toBe(true);
    expect(supportsScrabbleKeyboard('ar')).toBe(true);
    expect(supportsScrabbleKeyboard('hi')).toBe(true);
    expect(supportsScrabbleKeyboard('ru')).toBe(true);
    expect(supportsScrabbleKeyboard('th')).toBe(true);
  });

  it('gates out languages that require an IME (Chinese/Japanese/Korean)', () => {
    expect(supportsScrabbleKeyboard('zh')).toBe(false);
    expect(supportsScrabbleKeyboard('zh-Hans')).toBe(false);
    expect(supportsScrabbleKeyboard('yue')).toBe(false);
    expect(supportsScrabbleKeyboard('ja')).toBe(false);
    expect(supportsScrabbleKeyboard('ko')).toBe(false);
  });

  it('gates out Han-script Chinese varieties too', () => {
    expect(supportsScrabbleKeyboard('lzh')).toBe(false);
    expect(supportsScrabbleKeyboard('nan')).toBe(false);
    expect(supportsScrabbleKeyboard('wuu')).toBe(false);
  });
});

describe('formatDefinitionList (spell/scrabble card-front definitions line)', () => {
  it('joins definitions with an ASCII semicolon for non-CJK L1s', () => {
    expect(formatDefinitionList(['to suit', 'to match'], 'en')).toBe('to suit; to match');
    expect(formatDefinitionList(['convenir', 'correspondre'], 'fr')).toBe('convenir; correspondre');
  });

  it('uses a fullwidth semicolon for CJK L1s, subtags included', () => {
    expect(formatDefinitionList(['合适的', '相称的'], 'zh')).toBe('合适的；相称的');
    expect(formatDefinitionList(['合适的', '相称的'], 'zh-Hans')).toBe('合适的；相称的');
    expect(formatDefinitionList(['合う', '似合う'], 'ja')).toBe('合う；似合う');
    expect(formatDefinitionList(['어울리다'], 'ko')).toBe('어울리다');
  });

  it('trims entries and drops empties without leaving stray separators', () => {
    expect(formatDefinitionList(['  合适的  ', '', '   ', '相称的'], 'zh')).toBe('合适的；相称的');
  });

  it('returns "" when there is nothing to show', () => {
    expect(formatDefinitionList([], 'zh')).toBe('');
    expect(formatDefinitionList(undefined, 'zh')).toBe('');
    expect(formatDefinitionList(null, 'zh')).toBe('');
  });
});

describe('review entry identity', () => {
  it('does not replace a missing saved sense with a different lookup match', () => {
    const alternate = { id: 'fincar-verb', head: 'fincar' };
    expect(findReviewEntry('llm-es-123', 'es', [alternate])).toBeUndefined();
    const saved = { id: 'llm-es-123', head: 'fincada' };
    expect(findReviewEntry(saved.id, 'es', [alternate, saved])).toBe(saved);
  });

  it('normalizes a scoped API entry without changing its saved identity', () => {
    expect(findReviewEntry('llm-es-123', 'es', [{ id: 'es-123', head: 'fincada' }]))
      .toEqual({ id: 'llm-es-123', head: 'fincada' });
  });

  it('tests the contextual inflection rather than the first canonical form', () => {
    expect(surfaceFormOf({ forms: ['fincar', 'fincada'], context: { form: 'fincada' } }, 'fincar'))
      .toBe('fincada');
  });
});


describe('displaySrsQuestionPrompt', () => {
  const template = 'What does “{word}” mean in this sentence?';
  const context = 'El visitante llegó temprano, pero el museo seguía cerrado. Al final encontró otra entrada.';
  const definition = (prompt: string) => ({ kind: 'definition' as const, prompt });

  it('shortens an exact long repeated sentence without changing the cached question', () => {
    const question = definition(`In the sentence “${context}”, what does “encontró” mean?`);
    const original = question.prompt;
    expect(displaySrsQuestionPrompt(question, context, 'encontró', template))
      .toBe('What does “encontró” mean in this sentence?');
    expect(question.prompt).toBe(original);
  });

  it.each([
    ['El tren llega.', 'In the sentence "El tren llega", what does "llega" mean?', 'llega', template],
    ['El tren llega.', 'In the sentence « El tren llega. », what does « llega » mean?', 'llega', template],
    ['El tren\n llega.', 'In the sentence “El tren llega.”, what does llega mean?', 'llega', template],
    ['彼は駅に着いた。', '「彼は駅に着いた」の「着いた」の意味は？', '着いた', 'この文での「{word}」の意味は？'],
    ['El tren llega.', '在「El tren llega.」中，「llega」是什么意思？', 'llega', '「{word}」在这句话里是什么意思？'],
    ['El tren llega.', 'Dans « El tren llega. », quel est le sens de « llega » ?', 'llega', 'Que signifie « {word} » dans cette phrase ?'],
  ])('compacts punctuation/quote/whitespace variations and localizes %s', (visible, prompt, word, localized) => {
    expect(displaySrsQuestionPrompt(definition(prompt), visible, word, localized))
      .toBe(localized.replace('{word}', word));
  });

  it.each([
    [undefined, 'In “El tren llega.”, what does “llega” mean?'],
    ['', 'In “El tren llega.”, what does “llega” mean?'],
    ['El tren llega.', 'What does “llega” mean in this sentence?'],
    ['El tren llega.', 'What does “llega” mean in “La visita llega tarde”?'],
    ['El tren llega.', 'In “El tren llega.”, compare “llega” with “llegó”. What does it mean?'],
    ['El tren llega.', 'In “El tren llega.”, what does “tren” mean?'],
    ['El tren llega.', 'In “El tren llega. Mañana se irá.”, what does “llega” mean?'],
    ['El tren llega.', 'In “El tren llega.”, what does “llega” mean? What happened next?'],
    ['El tren llega.', 'Compare the other example: La visita llega tarde. In “El tren llega.”, what does “llega” mean?'],
    ['El tren llega.', 'In “El tren llega.”, what does llegaron mean?'],
    ['llega', 'What does “llega” mean?'],
  ])('preserves nonredundant, different-target or missing-context question %s', (visible, prompt) => {
    expect(displaySrsQuestionPrompt(definition(prompt), visible, 'llega', template)).toBe(prompt);
  });

  it('preserves pronunciation questions even if they contain context', () => {
    const prompt = 'In “El tren llega.”, how is “llega” pronounced?';
    expect(displaySrsQuestionPrompt({ kind: 'pronunciation', prompt }, 'El tren llega.', 'llega', template))
      .toBe(prompt);
  });
});


it('shuffles choices fairly without mutating the question source', async () => {
  const {shuffleTestChoices}=await import('./srs-test-mode');
  const original=['correct','b','c','d'];
  expect(shuffleTestChoices(original,()=>0)).toEqual(['b','c','d','correct']);
  expect(shuffleTestChoices(original,()=>.999)).toEqual(original);
  expect(original).toEqual(['correct','b','c','d']);
});

it('rejects a distractor that leaks the answer within self-correcting commentary',()=>{
  expect(validateSrsDefinitionChoices({correctAnswer:'tusks',choices:['tusks','ears','trunks','tusks? no; hides']})).toContain('repeats the correct answer');
});
