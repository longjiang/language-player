import { expect, it } from 'vitest';
import { createSavedFormIndex } from './saved-form-index';

it('shares one scan across paragraphs and refreshes on a new vocabulary snapshot', () => {
  const first = { head: 'Ir', forms: ['IR'], date: 1, context: { form: 'voy' }, instances: [{ form: 'fui' }] };
  let reads = 0;
  const index = createSavedFormIndex<typeof first>((word) => {
    reads++;
    return word.date;
  }, (word) => word.head);
  const words = [first];
  const page = index(words);
  for (let i = 0; i < 30; i++) expect(index(words)).toBe(page);
  expect(reads).toBe(1);
  expect(page.savedPhraseCandidates).toEqual(['Ir', 'voy', 'fui']);
  expect(page.savedFormSet.has('ir')).toBe(true);
  const latest = { ...first, date: 2 };
  const updated = index([first, latest, { ...latest }]);
  expect(updated.savedRecordByForm.get('fui')).toBe(latest);
  expect(page.savedRecordByForm.get('fui')).toBe(first);
  expect(index([]).savedFormSet.size).toBe(0);
});
