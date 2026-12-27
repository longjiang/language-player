// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SavedWordSource } from './saved-word-source';
vi.mock('next-auth/react',()=>({useSession:()=>({status:'authenticated',data:{user:{id:'fixture-owner'}}})}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'en'},l2:{code:'es'}})}));
vi.mock('@/hooks/use-t',()=>({useT:()=>(key:string)=>key==='action.show_more'?'Show more':'Show less'}));
vi.mock('@/components/video/subs-search-playback-modal',()=>({SubsSearchPlaybackModal:()=>null}));
vi.mock('@/lib/saved-source-navigation',()=>({sourceOwner:()=> 'fixture-owner',resolveWebInternal:async()=>null,prepareInternalSourcePath:()=>null}));

let width=25;
let remeasure:(()=>void)|undefined;
beforeEach(()=>{
  width=25;
  vi.stubGlobal('ResizeObserver',class{
    constructor(cb:()=>void){remeasure=cb;}
    observe(){}
    disconnect(){}
  });
  vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockImplementation(()=>width*7);
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
    if(this.dataset.testid!=='compact-saved-context-probe')return {height:0} as DOMRect;
    const text=this.children[0]?.textContent??'';
    const action=this.children[1] as HTMLElement|undefined;
    const length=text.length+(action?.style.display!=='none'?(action?.textContent?.length??0)+1:0);
    return {height:Math.ceil(length/width)*20} as DOMRect;
  });
  const realComputedStyle=window.getComputedStyle.bind(window);
  vi.spyOn(window,'getComputedStyle').mockImplementation((element,pseudo)=>{
    const style=realComputedStyle(element,pseudo);
    if(element instanceof HTMLElement&&element.dataset.testid==='compact-saved-context-probe')Object.defineProperty(style,'lineHeight',{value:'20px'});
    return style;
  });
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();remeasure=undefined;});

const context={form:'sacudida',text:'Durante la historia hubo muchas cosas y finalmente el niño se sacudió.'};
it('reserves space for the inline action, expands exact saved inflection and never navigates parent',()=>{
  const navigate=vi.fn();
  const view=render(<div onClick={navigate}><SavedWordSource context={context} date={0} compactSentence={context.text}
      occurrenceForm="sacudió" storedForms={['sacudir','sacudida','sacudió']}/></div>);
  const root=within(view.container),sentence=root.getByTestId('compact-saved-context-sentence');
  const more=root.getByRole('button',{name:'Show more'});
  expect(sentence.className).toContain('line-clamp-2');
  expect(sentence.contains(more)).toBe(true);
  expect(sentence.textContent?.length).toBeLessThanOrEqual(50);
  expect(root.getByTestId('compact-saved-context-probe').getAttribute('aria-hidden')).toBe('true');
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(more.getAttribute('aria-controls')).toBe(sentence.id);
  fireEvent.click(more);
  expect(sentence.className).not.toContain('line-clamp-2');
  expect(root.getByRole('button',{name:'Show less'}).getAttribute('aria-expanded')).toBe('true');
  expect(sentence.querySelector('b')?.textContent).toBe('sacudió');
  expect(sentence.textContent).toContain(context.text);
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(root.getByRole('button',{name:'Show less'}));
  expect(sentence.className).toContain('line-clamp-2');
  width=100;act(()=>remeasure?.());expect(root.queryByRole('button')).toBeNull();
  width=25;act(()=>remeasure?.());expect(root.getByRole('button',{name:'Show more'})).toBeTruthy();
});
it('recovers unique stored form, resets on new context and leaves Review unaffected',()=>{
  width=100;
  const short={form:'sacudir',text:'Se sacudió.'};
  const view=render(<SavedWordSource context={short} date={0} compactSentence={short.text} storedForms={['sacudir','sacudida','sacudió']}/>);
  const root=within(view.container);
  expect(root.getByTestId('compact-saved-context-sentence').querySelector('b')?.textContent).toBe('sacudió');
  expect(root.queryByRole('button')).toBeNull();
  width=25;
  view.rerender(<SavedWordSource context={context} date={0} compactSentence={context.text} />);
  fireEvent.click(root.getByRole('button',{name:'Show more'}));
  view.rerender(<SavedWordSource context={short} date={0} compactSentence={short.text}/>);
  expect(root.queryByRole('button')).toBeNull();
  expect(root.getByTestId('compact-saved-context-sentence').className).toContain('line-clamp-2');
  view.rerender(<SavedWordSource context={context} date={0} review/>);
  expect(root.queryByTestId('compact-saved-context-sentence')).toBeNull();
});
