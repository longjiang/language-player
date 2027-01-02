import { expect, it } from 'vitest';
import { checkTutorOptions, tutorRecipe, type TutorSource } from '../../../../../../mcp/src/tutor';
const seed: TutorSource = {
  target: 'cuarto',
  wordId: 'es:room',
  entry: { head: 'cuarto', definitions: ['fourth', 'room'] },
  l1: 'en',
  l2: 'es',
  definitionLanguage: 'en',
  lemma: 'cuarto',
  forms: ['cuarto', 'cuartos'],
  context: { text: 'Hizo murales que cubrieron todo el cuarto.' },
};
it('uses the contextual shared template and guards answer length, repetition and embedded keys', () => {
  const recipe = tutorRecipe(seed, 'choose', 'abc');
  expect(recipe.version).toBe('lp-review-1');
  expect(recipe.tasks).toMatchObject([
    { task: 'definition', template: expect.stringContaining('fourth; room') },
  ]);
  expect(JSON.stringify(recipe)).toContain('sentence takes precedence');
  expect(checkTutorOptions('definition', 'room', ['roof', 'room', 'hall', 'road'], 'es')).toBe(
    true,
  );
  for (const wrong of [
    ['a study room', 'room', 'hall', 'roof'],
    ['room', 'Room', 'hall', 'road'],
    ['room', 'a', 'b', 'c'],
  ])
    expect(checkTutorOptions('definition', 'room', wrong, 'es')).toBe(false);
});
it('anchors Chinese compound readings and keeps written Japanese kana', () => {
  const zh = tutorRecipe(
    {
      ...seed,
      l2: 'zh',
      target: '银行',
      entry: { head: '银行', pronunciation: 'yínháng' },
      context: { text: '我去银行。' },
    },
    'choose',
    'abc',
  );
  expect(zh.tasks).toMatchObject([
    {
      task: 'pronunciation',
      word: '银行',
      correctAnswer: 'yínháng',
      requiresVisibleScript: true,
      template: expect.stringContaining('pinyin with tone marks'),
    },
    { task: 'definition' },
  ]);
  expect(
    checkTutorOptions('pronunciation', 'yínháng', ['yínháng', 'yín', 'yīnháng', 'yínhàng'], 'zh'),
  ).toBe(false);
  const ja = tutorRecipe(
    {
      ...seed,
      l2: 'ja',
      target: '食べた',
      entry: { head: '食べる', alternate: 'たべる' },
      context: { text: 'もう食べた。' },
    },
    'choose',
    'xyz',
  );
  expect(ja.tasks[0]).toMatchObject({
    word: '食べる',
    correctAnswer: 'たべる',
    template: expect.stringContaining('keep the written kana identical'),
  });
  expect(
    checkTutorOptions('pronunciation', 'たべる', ['たべる', 'taberu', 'とべる', 'なべる'], 'ja'),
  ).toBe(false);
});
it('keeps the same blank and tile order through a repeated turn, without a model or hint', () => {
  const turn = tutorRecipe(seed, 'scrabble', 'same');
  expect(turn).toEqual(tutorRecipe(seed, 'scrabble', 'same'));
  expect(turn.tasks[0]).toMatchObject({
    task: 'scrabble',
    maskedContext: 'Hizo murales que cubrieron todo el _____.',
    correctAnswer: 'cuarto',
  });
  expect(turn.tasks[0]).not.toHaveProperty('hint');
  expect(tutorRecipe({ ...seed, context: {} }, 'choose', 'x').tasks).toEqual([]);
  expect(tutorRecipe({ ...seed, truncated: true }, 'choose', 'x').tasks).toEqual([]);
});

it('supplies the ordinary spelling box count independently of the private answer',()=>{
  expect(tutorRecipe(seed,'spell','spell-count').tasks).toMatchObject([{
    task:'spell',expectedLength:6,maskedContext:'Hizo murales que cubrieron todo el _____.',
  }]);
});
