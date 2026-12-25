import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { readFileSync } from 'node:fs';
vi.mock('@/components/TokenizedText',()=>({TokenizedText:'TokenizedText'}));
vi.mock('@/components/dictionary/SavedWordSource',()=>({SavedWordSource:'SavedWordSource'}));
import { CompactSavedWordContext } from '../components/dictionary/CompactSavedWordContext';

describe('shared compact saved-word context',()=>{
  it('contains the original token-interactive bold sentence and occurrence date, without translation',()=>{
    const context={form:'hola',text:'Hola amiga',textTitle:'Book',readerKind:'epub' as const,translation:'Hi friend'};
    const date=Date.parse('2026-12-25T12:00:00');
    const component=CompactSavedWordContext({context,l2Code:'es',date}) as ReactElement<Record<string,any>>;
    expect(component.props.context).toBe(context);
    expect(component.props.date).toBe(date);
    expect(component.props.review).toBeUndefined();
    const sentence=component.props.compactSentence;
    expect(sentence.props.text).toBe(context.text);
    expect(sentence.props.ctx).toBe(context);
    expect(sentence.props.bold).toBe(true);
    expect(sentence.props.quickGloss).toBe(false);
    expect(sentence.props.showDefinition).toBe(false);
    expect(sentence.props.readerTranslation).toBeUndefined();
    expect(sentence.props.disablePopup).toBeUndefined();
    expect(sentence.props.highlightTerms).toEqual(['hola']);
  });
});

it('places the independently interactive sentence above the separate source flex row',()=>{
  const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
  const layout=source.slice(source.indexOf('testID="compact-saved-source"'),source.indexOf('const Action=pending'));
  expect(layout.indexOf('{compactSentence}')).toBeGreaterThan(-1);
  expect(layout.indexOf('{compactSentence}')).toBeLessThan(layout.indexOf('testID="compact-saved-source-details"'));
  expect(layout.indexOf('{icon}')).toBeGreaterThan(layout.indexOf('testID="compact-saved-source-details"'));
  expect(layout.indexOf('<Pressable')).toBeGreaterThan(layout.indexOf('{compactSentence}'));
});
