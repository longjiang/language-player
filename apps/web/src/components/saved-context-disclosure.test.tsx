// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SavedWordSource } from './saved-word-source';
vi.mock('next-auth/react',()=>({useSession:()=>({status:'authenticated',data:{user:{id:'fixture-owner'}}})}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'en'},l2:{code:'es'}})}));
vi.mock('@/hooks/use-t',()=>({useT:()=>(key:string)=>key}));
vi.mock('@/components/video/subs-search-playback-modal',()=>({SubsSearchPlaybackModal:()=>null}));
vi.mock('@/lib/saved-source-navigation',()=>({sourceOwner:()=> 'fixture-owner',resolveWebInternal:async()=>null,prepareInternalSourcePath:()=>null}));

let lineCount=3;
let remeasure:(()=>void)|undefined;
beforeEach(()=>{
  lineCount=3;
  vi.stubGlobal('ResizeObserver',class{
    constructor(cb:()=>void){remeasure=cb;}
    observe(){}
    disconnect(){}
  });
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
    const height=this.dataset.testid==='compact-saved-context-probe'?lineCount*20:0;
    return {height} as DOMRect;
  });
  const realComputedStyle=window.getComputedStyle.bind(window);
  vi.spyOn(window,'getComputedStyle').mockImplementation((element,pseudo)=>{
    const style=realComputedStyle(element,pseudo);
    if(element instanceof HTMLElement&&element.dataset.testid==='compact-saved-context-probe') {
      Object.defineProperty(style,'lineHeight',{value:'20px'});
    }
    return style;
  });
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();remeasure=undefined;});

const context={form:'asustaba',text:'Una oración bastante larga que comienza hablando de muchas cosas, y finalmente ella se asustaba.'};
it('retains two rendered lines with a separate disclosure, full literal emphasis and no parent click',()=>{
  const navigate=vi.fn();
  const view=render(<div onClick={navigate}><SavedWordSource context={context} date={0} compactSentence={context.text}/></div>);
  const root=within(view.container);
  const sentence=root.getByTestId('compact-saved-context-sentence');
  expect(sentence.className).toContain('line-clamp-2');
  expect(sentence.textContent).toBe(context.text);
  expect(sentence.querySelector('b')?.textContent).toBe('asustaba');
  expect(root.getByTestId('compact-saved-context-probe').getAttribute('aria-hidden')).toBe('true');
  const more=root.getByRole('button',{name:'action.show_more'});
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(more.getAttribute('aria-controls')).toBe(sentence.id);
  fireEvent.click(more);
  expect(sentence.className).not.toContain('line-clamp-2');
  expect(root.getByRole('button',{name:'action.show_less'}).getAttribute('aria-expanded')).toBe('true');
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(root.getByRole('button',{name:'action.show_less'}));
  expect(sentence.className).toContain('line-clamp-2');
  lineCount=2;
  act(()=>remeasure?.());
  expect(root.queryByRole('button')).toBeNull();
  lineCount=3;
  act(()=>remeasure?.());
  expect(root.getByRole('button',{name:'action.show_more'})).toBeTruthy();
});
it('resets disclosure for a different saved sentence and does not add it to Review',()=>{
  const view=render(<SavedWordSource context={context} date={0} compactSentence={context.text}/>);
  const root=within(view.container);
  fireEvent.click(root.getByRole('button',{name:'action.show_more'}));
  const short={form:'bien',text:'Todo está bien.'};
  lineCount=1;
  view.rerender(<SavedWordSource context={short} date={0} compactSentence={short.text}/>);
  expect(root.queryByRole('button')).toBeNull();
  expect(root.getByTestId('compact-saved-context-sentence').className).toContain('line-clamp-2');
  view.rerender(<SavedWordSource context={context} date={0} review/>);
  expect(root.queryByTestId('compact-saved-context-sentence')).toBeNull();
});
