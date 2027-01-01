import { expect, it } from 'vitest';
import { appendSavedWord, createSavedFormIndex } from './saved-form-index';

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

it('indexes only a bounded tail on append and leaves previous snapshots untouched', () => {
  const make = (n: number) => ({ id: 'w' + n, forms: ['unique ' + n], date: n });
  let reads = 0;
  const index = createSavedFormIndex<ReturnType<typeof make>>(word => { reads++; return word.date; });
  const original = Array.from({ length: 4000 }, (_, i) => make(i));
  const start = index(original);
  let words = original;
  for (let i = 1; i <= 130; i++) {
    const added = make(4000 + i);
    words = appendSavedWord(words, added);
    reads = 0;
    const current = index(words);
    expect(reads).toBe(i === 129 ? words.length : i % 129);
    expect(index(words)).toBe(current);
    expect(current.matchToken({ text: added.forms[0]!, lemmas: [] })).toBe(added);
    expect(start.matchToken({ text: added.forms[0]!, lemmas: [] })).toBeUndefined();
  }
  expect(original).toHaveLength(4000);
  const replaced = [{ ...original[0]!, forms: ['changed'] }, ...original.slice(1)];
  expect(index(replaced).matchToken({ text: 'unique 0', lemmas: [] })).toBeUndefined();
  expect(index(replaced).matchToken({ text: 'changed', lemmas: [] })).toBe(replaced[0]);
  expect(index(words.slice(1)).matchToken({ text: 'unique 0', lemmas: [] })).toBeUndefined();
  expect(start.matchToken({ text: 'unique 0', lemmas: [] })).toBe(original[0]);
});

it('agrees with a full scan for ties, overlapping phrases, ID matches and PDF maps', () => {
  const make = (n: number) => ({
    id: 'w' + n, date: 1, forms: ['other ' + n], head: 'original ' + n,
    context: { form: 'context ' + n }, instances: [{ form: 'example ' + n }],
  });
  const index = createSavedFormIndex<ReturnType<typeof make>>(w => w.date, w => w.head);
  const base = Array.from({ length: 140 }, (_, i) => make(i));
  base[0]!.forms = ['IR', 'Ir a', 'Fui'];
  const same = { ...make(140), forms: ['ir', 'ir a casa', 'Casa'] };
  const newer = { ...make(141), date: 3, forms: ['FUI', 'casas'] };
  const updated = appendSavedWord(appendSavedWord(base, same), newer);
  const fast = index(updated);
  const full = index([...updated]);
  expect(fast.matchToken({ text: 'ir', lemmas: [] })).toBe(base[0]);
  expect(fast.matchToken({ text: 'fui', lemmas: [] })).toBe(newer);
  expect(fast.matchToken({ text: 'ir', lemmas: [] }, () => [same])).toBe(same);
  expect(fast.matchToken({ text: 'ir', lemmas: [] }, () => [{ id: 'w999' }])).toBeUndefined();
  const text = 'IR A CASA. Fui a otras casas. Original 141 context 140 example 141';
  expect(fast.phrasesIn(text)).toEqual(full.phrasesIn(text));
  expect(fast.savedPhraseCandidates).toEqual(full.savedPhraseCandidates);
  expect([...fast.savedFormSet]).toEqual([...full.savedFormSet]);
  expect([...fast.savedRecordByForm]).toEqual([...full.savedRecordByForm]);
  expect(fast.savedRecordByForm).toBe(fast.savedRecordByForm);
  expect(index(base).savedRecordByForm.has('casas')).toBe(false);
});
