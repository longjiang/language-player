// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { SubtitleDisplay } from './subtitle-display';
const mock = vi.hoisted(() => ({isPro:true, t:(s:string)=>s}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'zh-Hans'},l2:{code:'de'}})}));
vi.mock('@/providers/settings-provider',()=>({useSettingsContext:()=>({display:{},playback:{karaokeMode:true},getL2:()=>({display:{translation:true}})})}));
vi.mock('@/providers/subscription-provider',()=>({useSubscriptionContext:()=>({isPro:mock.isPro})}));
vi.mock('@/hooks/use-t',()=>({useT:()=>mock.t}));
vi.mock('@/hooks/use-text-scale',()=>({useTextScale:()=>1}));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=>null}));
vi.mock('@/hooks/use-caption-normalization',()=>({useCaptionNormalization:()=>({normalizedLines:[]})}));
vi.mock('@/hooks/use-subtitle-translation',()=>({
  useSubtitleTranslation:()=>({translatedLines:[],loading:false,progress:0}),
  boundedVideoSubtitleLines:(lines:unknown[],pro:boolean)=>pro?lines:lines.slice(0,10),
  isLineInTranslationLookahead:()=>false,
}));
vi.mock('@/components/tokenized-text',()=>({TokenizedText:({text}:{text:string})=><span data-testid="heavy-token">{text}</span>}));
vi.mock('@/components/text-action-menu',()=>({TextActionMenu:({children}:{children:React.ReactNode})=><div>{children}</div>}));
vi.mock('@/components/pro-banner',()=>({ProBanner:()=> <div data-testid="pro-banner"/>}));
vi.mock('@/hooks/use-transcript-auto-scroll',()=>({useTranscriptAutoScroll:()=>{}}));
vi.mock('@/lib/logger',()=>({log:()=>{}}));

const rows = Array.from({length:2000},(_,i)=>({l2Line:`Der Zug fährt heute nach Berlin. ${i}`,l1Line:'',starttime:i*2,duration:2}));
let emit: IntersectionObserverCallback;
let observe: ReturnType<typeof vi.fn>;
let disconnect: ReturnType<typeof vi.fn>;
beforeEach(()=>{
  mock.isPro=true;
  observe=vi.fn();disconnect=vi.fn();
  vi.stubGlobal('IntersectionObserver',class{constructor(cb:IntersectionObserverCallback){emit=cb;}observe=observe;disconnect=disconnect;});
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
function viewport(container:HTMLElement, indices:number[], leaving:number[]=[]){
  act(()=>emit([...leaving.map(i=>({target:container.querySelector(`[data-subtitle-index="${i}"]`),isIntersecting:false})),...indices.map(i=>({target:container.querySelector(`[data-subtitle-index="${i}"]`),isIntersecting:true}))] as IntersectionObserverEntry[],{} as IntersectionObserver));
}
it('keeps all 2,000 indexes seekable while only the viewport and active row hydrate',()=>{
  const seek=vi.fn();
  const watch = { lines: rows, full: true, limited: false, generated: false, batch: vi.fn() };
  const view=render(<SubtitleDisplay watch={watch} youtubeId="fixture" currentTime={0} initialLines={rows} onSeekToLine={seek}/>);
  const c=view.container;
  expect(c.querySelectorAll('[data-subtitle-index]')).toHaveLength(2000);
  expect(c.querySelectorAll('[data-transcript-interactive]').length).toBeLessThanOrEqual(12);
  expect(observe).toHaveBeenCalledTimes(2000);
  expect(c.querySelector('[aria-current="time"]')?.getAttribute('data-subtitle-index')).toBe('0');
  viewport(c,[0,1,2,3]);
  expect(c.querySelectorAll('[data-transcript-interactive]')).toHaveLength(4);
  viewport(c,[950,951,952],[0,1,2,3]);
  expect(c.querySelectorAll('[data-transcript-interactive]')).toHaveLength(4); // active 0 retained
  expect(c.querySelector('[data-subtitle-index="950"] [data-transcript-interactive]')).not.toBeNull();
  const target = c.querySelector('[data-subtitle-index="950"]')!;
  const text = target.querySelector('[data-testid="heavy-token"]')!.firstChild!;
  const selection = document.getSelection()!;
  selection.setBaseAndExtent(text, 0, text, 7);
  fireEvent.click(target);
  expect(seek).not.toHaveBeenCalled();
  selection.removeAllRanges();
  fireEvent.click(target);
  expect(seek).toHaveBeenCalledWith(1900);
  view.rerender(<SubtitleDisplay watch={watch} youtubeId="fixture" currentTime={1900} initialLines={rows} onSeekToLine={seek}/>);
  expect(c.querySelectorAll('[data-transcript-interactive]')).toHaveLength(3);
  expect(c.querySelectorAll('[aria-current="time"]')).toHaveLength(1);
  expect(c.querySelector('[aria-current="time"]')?.getAttribute('data-subtitle-index')).toBe('950');
  expect(c.querySelector('[data-subtitle-index="950"]')?.className).toContain('ring-primary');
  expect(c.querySelector('[data-subtitle-index="0"] [data-transcript-shell]')).not.toBeNull();
});
it('keeps the free preview bounded to ten rows without a viewport observer',()=>{
  mock.isPro=false;
  const view=render(<SubtitleDisplay youtubeId="preview" currentTime={0} initialLines={rows}/>);
  expect(view.container.querySelectorAll('[data-subtitle-index]')).toHaveLength(10);
  expect(view.container.querySelectorAll('[data-transcript-interactive]')).toHaveLength(10);
  expect(observe).not.toHaveBeenCalled();
  expect(view.container.querySelector('[aria-current="time"]')).toBeNull();
});
