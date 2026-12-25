import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('uses one aligned 44pt popup control row, wrapping leading actions before the trailing group',()=>{
  const source=readFileSync(new URL('../components/dictionary/DictionaryPopup.tsx',import.meta.url),'utf8');
  const header=source.slice(source.indexOf('testID="dictionary-popup-control-row"'),source.indexOf('testID="dictionary-popup-lemma"'));
  expect(header).toContain('min-h-11 flex-1 flex-row flex-wrap items-center content-center');
  expect(header).toContain('min-h-11 shrink-0 flex-row items-center');
  expect(header).toContain('touchTarget={44}');
  expect(header).toContain('h-11 w-11 shrink-0 items-start justify-center');
  expect(header).toContain('testID="dictionary-popup-speak-copy"');
  expect(header).toContain('touchTargetAlign="start"');
  expect(header).toContain('marginStart:-4');
  expect(header).toContain('popupIcon');
  expect(header.match(/className="h-11 w-11"/g)?.length).toBe(2);
  expect(header).toContain('pointerEvents="none" style={{marginTop:-6,marginBottom:8}}');
  expect(source.indexOf('testID="dictionary-popup-lemma"')).toBeGreaterThan(source.indexOf('testID="dictionary-popup-close"'));
});
