// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const native=vi.hoisted(()=>({measure:undefined as ((event:any)=>void)|undefined,layout:undefined as ((event:any)=>void)|undefined}));
vi.mock('react-native',()=>({
  useWindowDimensions:()=>({fontScale:1}),
  Text:({children,lang,className,numberOfLines,ellipsizeMode,accessibilityLabel,accessibilityRole,accessibilityState,onTextLayout,onPress,testID}:any)=>{
    if(onTextLayout)native.measure=onTextLayout;
    return React.createElement('span',{lang,className,'data-lines':numberOfLines,'data-ellipsize':ellipsizeMode,'aria-label':accessibilityLabel,
      role:accessibilityRole,'aria-expanded':accessibilityState?.expanded,onClick:onPress,'data-testid':testID},children);
  },
  View:({children,className,testID,accessibilityElementsHidden,importantForAccessibility,onLayout}:any)=>{
    if(onLayout)native.layout=onLayout;
    return React.createElement('div',{className,'data-testid':testID,'aria-hidden':accessibilityElementsHidden||undefined,
      'data-importance':importantForAccessibility},children);
  }
}));
vi.mock('@/hooks/use-t',()=>({useT:()=>(key:string)=>key==='action.show_more'?'Show more':'Show less'}));
vi.mock('@/components/dictionary/SavedWordSource',()=>({SavedWordSource:'SavedWordSource'}));
import { CompactSavedWordContext } from '../components/dictionary/CompactSavedWordContext';

afterEach(()=>{cleanup();native.measure=undefined;native.layout=undefined;});
function fit(view:ReturnType<typeof render>,charsPerLine:number){
  act(()=>native.layout?.({nativeEvent:{layout:{width:charsPerLine*7}}}));
  let iterations=0;
  while(iterations++<30){
    const probe=within(view.container).queryByTestId('compact-saved-context-probe');
    if(!probe)return;
    const text=probe.textContent??'';
    const lines=Array.from({length:Math.ceil(text.length/charsPerLine)},(_,i)=>({text:text.slice(i*charsPerLine,(i+1)*charsPerLine)}));
    act(()=>native.measure?.({nativeEvent:{lines}}));
  }
  throw Error('inline context fitting did not terminate');
}

describe('shared compact saved-word context',()=>{
  it('keeps short plain foreground italic sentence and literal target, no disclosure',()=>{
    const context={form:'hola',text:'Hola amiga',textTitle:'Book',readerKind:'epub' as const,translation:'Hi friend'};
    const date=Date.parse('2026-12-25T12:00:00');
    const component=CompactSavedWordContext({context,l2Code:'es',date}) as ReactElement<Record<string,any>>;
    expect(component.props.context).toBe(context);
    expect(component.props.date).toBe(date);
    expect(component.props.review).toBeUndefined();
    const view=render(component.props.compactSentence);fit(view,20);
    const root=within(view.container),sentence=root.getByTestId('compact-saved-context-sentence');
    expect(root.getByTestId('compact-context-rule').getAttribute('aria-hidden')).toBe('true');
    expect(sentence.textContent).toBe(context.text);
    expect(sentence.querySelector('.font-bold')?.textContent).toBe('Hola');
    expect(sentence.getAttribute('aria-label')).toBe(context.text);
    expect(sentence.getAttribute('data-lines')).toBe('2');
    expect(root.queryByRole('button')).toBeNull();
  });
  it('fits the inline ellipsis and action within two lines; expands historical inflection, collapses and resets',()=>{
    const context={form:'sacudida',text:'Durante la historia hubo muchas cosas y finalmente el niño se sacudió.'};
    const component=CompactSavedWordContext({context,l2Code:'es',form:'sacudió',storedForms:['sacudir','sacudida','sacudió']}) as ReactElement<Record<string,any>>;
    const view=render(component.props.compactSentence);fit(view,25);
    const root=within(view.container),sentence=root.getByTestId('compact-saved-context-sentence');
    const more=root.getByRole('button',{name:'Show more'});
    expect(sentence.contains(more)).toBe(true);
    expect(sentence.textContent?.length).toBeLessThanOrEqual(50);
    expect(sentence.textContent).toContain('…');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(root.getByRole('button',{name:'Show less'}).getAttribute('aria-expanded')).toBe('true');
    expect(sentence.getAttribute('data-lines')).toBeNull();
    expect(sentence.textContent).toContain(context.text);
    expect(sentence.querySelector('.font-bold')?.textContent).toBe('sacudió');
    fireEvent.click(root.getByRole('button',{name:'Show less'}));
    expect(sentence.getAttribute('data-lines')).toBe('2');
    fit(view,100);
    expect(root.queryByRole('button')).toBeNull();
    const another=CompactSavedWordContext({context:{form:'bien',text:'Todo está bien.'},l2Code:'es'}) as ReactElement<Record<string,any>>;
    view.rerender(another.props.compactSentence);fit(view,20);
    expect(root.queryByRole('button')).toBeNull();
  });
  it('uses only unique literal stored inflection for legacy context',()=>{
    const context={form:'sacudir',text:'Se sacudió. No fue una sacudida.'};
    const component=CompactSavedWordContext({context,l2Code:'es',form:'sacudida',storedForms:['sacudir','sacudió']}) as ReactElement<Record<string,any>>;
    const view=render(component.props.compactSentence);fit(view,100);
    expect(within(view.container).getByTestId('compact-saved-context-sentence').querySelector('.font-bold')?.textContent).toBe('sacudida');
    const legacy=CompactSavedWordContext({context:{form:'sacudir',text:'Se sacudió.'},l2Code:'es',storedForms:['sacudir','sacudió','sacudida']}) as ReactElement<Record<string,any>>;
    view.rerender(legacy.props.compactSentence);fit(view,100);
    expect(within(view.container).getByTestId('compact-saved-context-sentence').querySelector('.font-bold')?.textContent).toBe('sacudió');
  });
});
