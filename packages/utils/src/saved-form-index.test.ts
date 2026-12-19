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

it('matches synced Spanish records by all candidate IDs and ignores generated false positives', () => {
  const reloj = { id: 'w2790346931', forms: ['relojes'] };
  const sorprender = { id: 'w1916324771', forms: ['sorprendió'] };
  const plazo = { id: 'w170538381', forms: ['plazo', 'plaza'] };
  const index = createSavedFormIndex<typeof reloj>(() => 1);
  const { matchToken } = index([reloj, sorprender, plazo]);
  const entries = new Map([
    ['reloj', [reloj]], ['plaza', [{ id: 'w3827567914' }]],
    ['sorprenderlas', [{ id: 'w3860451806' }]],
    ['sorprenderla', [{ id: 'w649451326' }]],
    ['sorprender', [{ id: 'w123' }, sorprender]],
  ]);
  const lookup = (key: string) => entries.get(key);
  expect(matchToken({ text: 'Reloj', lemmas: [] }, lookup)).toBe(reloj);
  expect(matchToken({ text: 'sorprenderlas', lemmas: [
    { lemma: 'sorprenderla' }, { lemma: 'sorprender' },
  ] }, lookup)).toBe(sorprender);
  const plaza = { text: 'plaza', lemmas: [{ lemma: 'plaza' }] };
  expect(matchToken(plaza, lookup)).toBeUndefined();
  expect(matchToken(plaza)).toBe(plazo);
  expect(matchToken({ text: 'relojes', lemmas: [] }, lookup)).toBe(reloj);
});

it('filters shared phrase candidates by paragraph without changing entry matching', () => {
  const index = createSavedFormIndex<{ forms: string[] }>(() => 1);
  const { phrasesIn, matchToken } = index([{ forms: [' Ir ', 'Ir a', 'ir a casa', '家賃滞納', 'a', 'otra'] }]);
  expect(phrasesIn('IR A CASA, ir a casa')).toEqual(['ir', 'ir a', 'ir a casa']);
  expect(phrasesIn('家賃滞納')).toEqual(['家賃滞納']);
  expect(matchToken({ text: 'a', lemmas: [] })).toBeTruthy();
});
