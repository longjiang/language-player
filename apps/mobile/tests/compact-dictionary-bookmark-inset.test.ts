import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
it('offsets only the compact top-right bookmark by its 12pt visual padding and keeps its 44pt hit target',()=>{
  const card=readFileSync(new URL('../components/dictionary/DictionaryEntryCard.tsx',import.meta.url),'utf8');
  const save=readFileSync(new URL('../components/dictionary/SaveButton.tsx',import.meta.url),'utf8');
  const compact=card.slice(card.indexOf('// ── COMPACT variant'),card.indexOf('// ── FULL variant'));
  expect(compact).toContain('px-4');
  expect(compact).toContain('popup && !mergedPopupHeader && saveButton &&');
  expect(compact).toContain('marginEnd: -12');
  expect(save).toContain('h-11 w-11');
  expect(save).toContain('size={popupIcon ? 20 : 16}');
  expect(card.slice(card.indexOf('// ── FULL variant'))).not.toContain('compact-dictionary-bookmark-inset');
});
