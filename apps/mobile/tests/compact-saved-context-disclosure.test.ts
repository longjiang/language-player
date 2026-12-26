// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const native = vi.hoisted(()=>({measure:undefined as ((event:any)=>void)|undefined}));
vi.mock('react-native',()=>({
  Text:({children,lang,className,numberOfLines,ellipsizeMode,accessibilityLabel,onTextLayout,testID}:any)=>{
    if(onTextLayout)native.measure=onTextLayout;
    return React.createElement('span',{lang,className,'data-lines':numberOfLines,'data-ellipsize':ellipsizeMode,'aria-label':accessibilityLabel,'data-testid':testID},children);
  },
  View:({children,className,testID,accessibilityElementsHidden,importantForAccessibility}:any)=>
    React.createElement('div',{className,'data-testid':testID,'aria-hidden':accessibilityElementsHidden||undefined,
      'data-importance':importantForAccessibility},children),
}));
vi.mock('@/components/ui/pressable',()=>({Pressable:({children,onPress,accessibilityState,testID}:any)=>
  React.createElement('button',{onClick:onPress,'aria-expanded':accessibilityState.expanded,'data-testid':testID},children)}));
vi.mock('@/hooks/use-t',()=>({useT:()=>(key:string)=>key}));
vi.mock('@/components/dictionary/SavedWordSource',()=>({SavedWordSource:'SavedWordSource'}));
import { CompactSavedWordContext } from '../components/dictionary/CompactSavedWordContext';

afterEach(()=>{cleanup();native.measure=undefined;});
const reportLines=(n:number)=>act(()=>native.measure?.({nativeEvent:{lines:Array(n).fill({})}}));

describe('shared compact saved-word context',()=>{
  it('contains a plain foreground italic two-line sentence, only saved surface bold with no token lookup and full accessible text',()=>{
    const context={form:'hola',text:'Hola amiga',textTitle:'Book',readerKind:'epub' as const,translation:'Hi friend'};
    const date=Date.parse('2026-12-25T12:00:00');
    const component=CompactSavedWordContext({context,l2Code:'es',date}) as ReactElement<Record<string,any>>;
    expect(component.props.context).toBe(context);
    expect(component.props.date).toBe(date);
    expect(component.props.review).toBeUndefined();
    const view=render(component.props.compactSentence);
    const root=within(view.container);
    const rule=root.getByTestId('compact-context-rule');
    const sentence=root.getByTestId('compact-saved-context-sentence');
    expect(view.container.firstElementChild?.className).toBe('gap-2.5');
    expect(rule.className).toContain('h-px w-6 self-start');
    expect(rule.getAttribute('aria-hidden')).toBe('true');
    expect(sentence.textContent).toBe(context.text);
    expect(sentence.querySelector('.font-bold')?.textContent).toBe('Hola');
    expect(sentence.getAttribute('aria-label')).toBe(context.text);
    expect(sentence.getAttribute('data-lines')).toBe('2');
    expect(sentence.getAttribute('data-ellipsize')).toBe('tail');
    expect(sentence.className).toBe('text-sm leading-snug font-normal italic text-foreground');
    expect(root.queryByRole('button')).toBeNull();
    reportLines(2);
    expect(root.queryByRole('button')).toBeNull();
  });
  it('uses the saved occurrence fallback form when a legacy context lacks a surface',()=>{
    const context={form:'',text:'Una casa grande'};
    const component=CompactSavedWordContext({context,l2Code:'es',form:'casa grande'}) as ReactElement<Record<string,any>>;
    const view=render(component.props.compactSentence);
    const sentence=within(view.container).getByTestId('compact-saved-context-sentence');
    expect(sentence.textContent).toBe(context.text);
    expect(sentence.querySelectorAll('.font-bold')).toHaveLength(1);
    expect(sentence.querySelector('.font-bold')?.textContent).toBe('casa grande');
  });
  it('reveals the full sentence and late target, collapses, and remeasures actual wrapping',()=>{
    const context={form:'asustaba',text:'Una oración bastante larga que comienza hablando de muchas cosas, y finalmente ella se asustaba.'};
    const component=CompactSavedWordContext({context,l2Code:'es'}) as ReactElement<Record<string,any>>;
    const view=render(component.props.compactSentence);
    const root=within(view.container);
    const sentence=root.getByTestId('compact-saved-context-sentence');
    expect(root.getByTestId('compact-saved-context-probe').parentElement?.getAttribute('aria-hidden')).toBe('true');
    expect(sentence.getAttribute('data-lines')).toBe('2');
    reportLines(3);
    const more=root.getByRole('button',{name:'action.show_more'});
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(root.getByRole('button',{name:'action.show_less'}).getAttribute('aria-expanded')).toBe('true');
    expect(sentence.getAttribute('data-lines')).toBeNull();
    expect(sentence.textContent).toBe(context.text);
    expect(sentence.querySelector('.font-bold')?.textContent).toBe('asustaba');
    fireEvent.click(root.getByRole('button',{name:'action.show_less'}));
    expect(sentence.getAttribute('data-lines')).toBe('2');
    reportLines(2);
    expect(root.queryByRole('button')).toBeNull();
    reportLines(3);
    fireEvent.click(root.getByRole('button',{name:'action.show_more'}));
    const another=CompactSavedWordContext({context:{form:'bien',text:'Todo está bien.'},l2Code:'es'}) as ReactElement<Record<string,any>>;
    view.rerender(another.props.compactSentence);
    expect(root.getByTestId('compact-saved-context-sentence').getAttribute('data-lines')).toBe('2');
    reportLines(1);
    expect(root.queryByRole('button')).toBeNull();
  });
});
