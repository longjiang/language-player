// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewPanels, type Panels } from "@/lib/review-bridge";
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import type { SubsSearchVideo } from '@langplayer/shared';

const language = vi.hoisted(() => ({code:'es', traditional:false}));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({l1: {code:'en'}, l2:{code:language.code}}) }));
vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => ({getL2: () => ({display:{translation:false,traditional:language.traditional}}), search:{expandSubsSearch:false}}) }));
vi.mock('@/providers/subscription-provider', () => ({ useSubscriptionContext: () => ({isPro:true}) }));
vi.mock('next-intl', () => ({ useLocale: () => 'zh-Hans' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, values?: Record<string, string | number>) => key === 'label.category_n' ? `Category ${values?.n}` : key }));
vi.mock('@/hooks/use-subtitle-translation', () => ({ useSubtitleTranslation: () => ({translatedLines: [], loading:false}) }));
vi.mock('@/lib/api-url', () => ({PYTHON_API_URL:'https://test.invalid'}));
vi.mock('@/lib/logger', () => ({log:vi.fn(), logwarn:vi.fn()}));
vi.mock('@/components/pro-banner', () => ({ProBanner: () => null}));
vi.mock('./video-queue-panel', () => ({VideoQueuePanel: ({items}:{items: SubsSearchVideo[]}) => <ul>{items.map(item => <li key={item.id}>{item.title}</li>)}</ul>}));
vi.mock('./subs-search-row', () => ({SubsSearchRow: () => null}));
vi.mock('./subs-search-playback-modal', () => ({SubsSearchPlaybackModal: () => null}));

import { SubsSearchResults } from './subs-search-results';

afterEach(() => { vi.unstubAllGlobals(); language.code='es'; language.traditional=false; });
const rows = [
  {id:1, title:'Video one', youtube_id:'x', category:10, tv_show:101, subs_l2:'starttime,line\n0,noticia especial'},
  {id:2, title:'Video two', youtube_id:'y', category:25, tv_show:102, subs_l2:'starttime,line\n0,unas noticias'},
];
const shows = [{id:101,title:'Show one'},{id:102,title:'Show two'}];
function setup(panels:Panels|null=null) {
  const requested: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/tv-shows') return {ok:true,json:async() => shows};
    requested.push(parsed);
    const categories = parsed.searchParams.get('category')?.split(',').map(Number);
    const showIds = parsed.searchParams.get('tv_show')?.split(',').map(Number);
    return {ok:true,json:async()=>rows.filter(row => (!categories || categories.includes(row.category)) && (!showIds || showIds.includes(row.tv_show)))};
  }));
  vi.stubGlobal('IntersectionObserver', class {observe(){} disconnect(){}});
  const view=render(<ReviewPanels.Provider value={panels}><SubsSearchResults allTerms={['noticia']} headTerm="noticia" inflectedTerms={['noticias','noticiaron']}/></ReviewPanels.Provider>);
  return {view,requested};
}

it('opens Advanced with one icon, toggles All independently from accordion, and applies real filter scopes', async () => {
  const {view,requested}=setup();
  await view.findByText('Video one');
  const advanced = view.getByRole('button',{name:'action.advanced_search'});
  expect(advanced.textContent).toBe('');
  fireEvent.click(advanced);
  const dialog = view.getByRole('dialog',{name:'action.advanced_search'});
  const list = within(dialog);
  const showsHeading = list.getByRole('button',{name:'label.shows_to_include'});
  const allShows = list.getByRole('button',{name:/label.all_shows/});
  expect(allShows.textContent).toBe('action.deselect_all');
  expect(showsHeading.getAttribute('aria-expanded')).toBe('true');
  const showOne = await list.findByRole('checkbox',{name:'Show one'}) as HTMLInputElement;
  const showTwo = list.getByRole('checkbox',{name:'Show two'}) as HTMLInputElement;
  expect(showOne.checked).toBe(true);
  expect(showTwo.checked).toBe(true);
  const showsMaster = within(allShows.parentElement as HTMLElement);
  // Regression: the user clicks the visible right-hand summary, not the input.
  fireEvent.click(showsMaster.getByText('action.deselect_all'));
  await waitFor(()=>expect(allShows.textContent).toBe('action.select_all'));
  expect(showsHeading.getAttribute('aria-expanded')).toBe('true');
  expect(requested.length).toBe(1); // none must not query unfiltered results
  expect(showOne.checked).toBe(false);
  expect(showTwo.checked).toBe(false);
  expect(view.queryByText('Video one')).toBeNull();
  fireEvent.click(list.getByRole('checkbox',{name:'Show one'}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('tv_show')).toBe('101'));
  expect(allShows.textContent).toBe('action.select_all');
  expect(showOne.checked).toBe(true);
  expect(showTwo.checked).toBe(false);
  await view.findByText('Video one');
  expect(view.queryByText('Video two')).toBeNull();
  const allCategories = list.getByRole('button',{name:/label.all_categories/});
  const categoryHeading = list.getByRole('button',{name:'label.categories_to_include'});
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('true');
  const categoriesMaster = within(allCategories.parentElement as HTMLElement);
  fireEvent.click(categoriesMaster.getByText('action.deselect_all'));
  await waitFor(()=>expect(view.queryByText('Video one')).toBeNull());
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('true');
  expect(list.getByRole('checkbox',{name:/Category 25/})).toBeTruthy();
  fireEvent.click(categoriesMaster.getByText('action.select_all'));
  await view.findByText('Video one');
  const category10 = list.getByRole('checkbox',{name:/Category 10/}) as HTMLInputElement;
  const category25 = list.getByRole('checkbox',{name:/Category 25/}) as HTMLInputElement;
  expect(category10.checked).toBe(true);
  expect(category25.checked).toBe(true);
  fireEvent.click(category25); // from All, deselect only 25
  expect(category10.checked).toBe(true);
  expect(category25.checked).toBe(false);
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('category')).toBe('10'));
  expect(requested.at(-1)?.searchParams.get('tv_show')).toBe('101');
  // Collapse independently, then the visible Select all action remains a
  // working master control without reopening or closing the accordion.
  fireEvent.click(categoryHeading);
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('false');
  expect(list.queryByRole('checkbox',{name:/Category 25/})).toBeNull();
  fireEvent.click(categoriesMaster.getByText('action.select_all'));
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('false');
  expect(allCategories.textContent).toBe('action.deselect_all');
  await waitFor(()=>expect(requested.at(-1)?.searchParams.has('category')).toBe(false));
  fireEvent.click(categoryHeading);
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('true');
  expect(list.getByRole('checkbox',{name:/Category 25/})).toBeTruthy();
  fireEvent.click(list.getByRole('button',{name:'action.reset'}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.has('category')).toBe(false));
  expect(requested.at(-1)?.searchParams.has('tv_show')).toBe(false);
  await view.findByText('Video two');
  fireEvent.click(list.getByRole('button',{name:'action.apply'}));
  expect(view.queryByRole('dialog',{name:'action.advanced_search'})).toBeNull();
});

it('counts actual literal forms and selects specific conjugations through independent accordion controls', async () => {
  const {view,requested}=setup();
  await view.findByText('Video one');
  expect(requested[0]?.searchParams.get('terms')).toBe('noticia');
  expect(view.queryByRole('button',{name:'noticia'})).toBeNull();
  const forms=view.getByRole('button',{name:'label.forms_to_include'});
  fireEvent.click(forms);
  const modal=within(view.getByRole('dialog',{name:'label.forms_to_include'}));
  const all=modal.getByRole('checkbox',{name:'msg.all_forms'}) as HTMLInputElement;
  const head=modal.getByRole('checkbox',{name:'noticia'}) as HTMLInputElement;
  const conjugations=modal.getByRole('checkbox',{name:'title.conjugations'}) as HTMLInputElement;
  expect(all.checked).toBe(true);
  expect(head.checked).toBe(true);
  expect(conjugations.checked).toBe(true);
  const allAccordion=modal.getByRole('button',{name:'msg.all_forms'});
  expect(allAccordion.textContent).toContain('3'); // 3 literal forms, 1 optimized query term
  const conjugationAccordion=modal.getByRole('button',{name:'title.conjugations'});
  expect(conjugationAccordion.textContent).toContain('2');
  fireEvent.click(conjugationAccordion);
  expect(conjugationAccordion.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(all);
  expect(conjugationAccordion.getAttribute('aria-expanded')).toBe('true');
  expect(head.checked).toBe(false);
  const literal=modal.getByRole('checkbox',{name:'noticias'}) as HTMLInputElement;
  fireEvent.click(literal);
  expect(all.indeterminate).toBe(true);
  expect(conjugations.indeterminate).toBe(true);
  fireEvent.click(modal.getByRole('button',{name:'action.apply'}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('terms')).toBe('noticias'));
  await view.findByText('Video two');
  expect(view.queryByText('Video one')).toBeNull();
  expect(forms.getAttribute('aria-pressed')).toBe('true');
  expect(forms.textContent).toContain('noticias');
  expect(forms.getAttribute('aria-label')).toBe('label.forms_to_include: noticias');
  expect(view.getByRole('button',{name:'msg.all_forms'}).getAttribute('aria-pressed')).toBe('false');

  fireEvent.click(forms);
  let reopened=within(view.getByRole('dialog',{name:'label.forms_to_include'}));
  fireEvent.click(reopened.getByRole('checkbox',{name:'noticiaron'}));
  fireEvent.click(reopened.getByRole('button',{name:'action.apply'}));
  expect(forms.textContent).toContain('2/3');
  expect(forms.getAttribute('aria-label')).toBe('label.forms_to_include: 2/3');
  fireEvent.click(forms);
  reopened=within(view.getByRole('dialog',{name:'label.forms_to_include'}));
  fireEvent.click(reopened.getByRole('checkbox',{name:'noticias'}));
  fireEvent.click(reopened.getByRole('checkbox',{name:'noticiaron'}));
  const count=requested.length;
  fireEvent.click(reopened.getByRole('button',{name:'action.apply'}));
  await waitFor(()=>expect(view.queryByText('Video two')).toBeNull());
  expect(requested.length).toBe(count); // explicitly none must not fetch all
  expect(forms.textContent).toContain('0/3');
  expect(forms.getAttribute('aria-label')).toBe('label.forms_to_include: 0/3');
  fireEvent.click(view.getByRole('button',{name:'msg.all_forms'}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('terms')).toBe('noticia'));
  await view.findByText('Video one');
  expect(forms.textContent).toBe('');
  expect(forms.getAttribute('aria-label')).toBe('label.forms_to_include');
});

it('uses preferred headword script and independently queries both Chinese writing variants', async () => {
  language.code='zh';
  language.traditional=true;
  const requests: URL[] = [];
  const videos = [
    {id:1, title:'Simplified video', youtube_id:'s', category:10, tv_show:null, subs_l2:'starttime,line\n0,我感觉很好'},
    {id:2, title:'Traditional video', youtube_id:'t', category:10, tv_show:null, subs_l2:'starttime,line\n0,我感覺很好'},
  ];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const parsed = new URL(url);
    requests.push(parsed);
    const terms=parsed.searchParams.get('terms')?.split(',') ?? [];
    return {ok:true,json:async()=>videos.filter(row=>terms.some(term=>row.subs_l2.includes(term)))};
  }));
  vi.stubGlobal('IntersectionObserver', class {observe(){} disconnect(){}});
  const view=render(<SubsSearchResults allTerms={['感觉','感覺']} headTerm="感觉" writtenTerms={['感觉','感覺']}
    hanForms={{simplified:'感觉',traditional:'感覺'}} discoveredTerms={['感覺']} inflectedTerms={['感覺']}/>);
  await view.findByText('Simplified video');
  await view.findByText('Traditional video');
  expect(requests[0]?.searchParams.get('terms')).toBe('感觉,感覺');
  fireEvent.click(view.getByRole('button',{name:'label.forms_to_include'}));
  let modal=within(view.getByRole('dialog',{name:'label.forms_to_include'}));
  expect(modal.getByRole('checkbox',{name:'感覺'})).toBeTruthy(); // preferred traditional head
  expect(modal.queryByRole('checkbox',{name:'title.conjugations'})).toBeNull();
  expect(modal.getByRole('button',{name:'msg.all_forms'}).textContent).toContain('2');
  fireEvent.click(modal.getByRole('button',{name:'label.writing_variants'}));
  const simplified=modal.getByRole('checkbox',{name:'感觉 · 简体'}) as HTMLInputElement;
  const traditional=modal.getByRole('checkbox',{name:'感覺 · 繁體'}) as HTMLInputElement;
  expect(simplified.checked && traditional.checked).toBe(true);
  fireEvent.click(simplified);
  expect((modal.getByRole('checkbox',{name:'感覺'}) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(modal.getByRole('button',{name:'action.apply'}));
  await waitFor(()=>expect(requests.at(-1)?.searchParams.get('terms')).toBe('感覺'));
  await view.findByText('Traditional video');
  expect(view.queryByText('Simplified video')).toBeNull();

  fireEvent.click(view.getByRole('button',{name:'label.forms_to_include: 感覺'}));
  modal=within(view.getByRole('dialog',{name:'label.forms_to_include'}));
  fireEvent.click(modal.getByRole('checkbox',{name:'感觉 · 简体'}));
  fireEvent.click(modal.getByRole('checkbox',{name:'感覺 · 繁體'}));
  expect((modal.getByRole('checkbox',{name:'感覺'}) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(modal.getByRole('button',{name:'action.apply'}));
  await waitFor(()=>expect(requests.at(-1)?.searchParams.get('terms')).toBe('感觉'));
  await view.findByText('Simplified video');
  expect(view.queryByText('Traditional video')).toBeNull();

  fireEvent.click(view.getByRole('button',{name:'msg.all_forms'}));
  await waitFor(()=>expect(requests.at(-1)?.searchParams.get('terms')).toBe('感觉,感覺'));
  await view.findByText('Traditional video');
});


it('Select all checks each row, deselecting one from All preserves the others, and selecting the final missing row restores unrestricted', async () => {
  const {view,requested}=setup();
  await view.findByText('Video one');
  fireEvent.click(view.getByRole('button',{name:'action.advanced_search'}));
  const modal=within(view.getByRole('dialog',{name:'action.advanced_search'}));
  const one=await modal.findByRole('checkbox',{name:'Show one'}) as HTMLInputElement;
  const two=modal.getByRole('checkbox',{name:'Show two'}) as HTMLInputElement;
  const allShows=modal.getByRole('button',{name:/label.all_shows/});
  const category10=modal.getByRole('checkbox',{name:/Category 10/}) as HTMLInputElement;
  const category25=modal.getByRole('checkbox',{name:/Category 25/}) as HTMLInputElement;
  const allCategories=modal.getByRole('button',{name:/label.all_categories/});
  expect([one,two,category10,category25].every(input=>input.checked)).toBe(true);
  expect(allShows.textContent).toBe('action.deselect_all');
  expect(allCategories.textContent).toBe('action.deselect_all');
  expect(modal.queryByRole('checkbox',{name:/label.all_shows|label.all_categories/})).toBeNull();

  fireEvent.click(one);
  expect([one.checked,two.checked,allShows.textContent]).toEqual([false,true,'action.select_all']);
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('tv_show')).toBe('102'));
  await view.findByText('Video two');
  expect(view.queryByText('Video one')).toBeNull();
  fireEvent.click(one);
  expect([one,two].every(input=>input.checked)).toBe(true);
  expect(allShows.textContent).toBe('action.deselect_all');
  await waitFor(()=>expect(requested.at(-1)?.searchParams.has('tv_show')).toBe(false));
  await view.findByText('Video one');

  fireEvent.click(category10);
  expect([category10.checked,category25.checked,allCategories.textContent]).toEqual([false,true,'action.select_all']);
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('category')).toBe('25'));
  await view.findByText('Video two');
  const categoriesMaster = within(allCategories.parentElement as HTMLElement);
  fireEvent.click(categoriesMaster.getByText('action.select_all'));
  expect([category10,category25].every(input=>input.checked)).toBe(true);
  expect(allCategories.textContent).toBe('action.deselect_all');
  await waitFor(()=>expect(requested.at(-1)?.searchParams.has('category')).toBe(false));
  fireEvent.click(categoriesMaster.getByText('action.deselect_all'));
  expect([category10,category25].some(input=>input.checked)).toBe(false);
  expect(allCategories.textContent).toBe('action.select_all');
  await waitFor(()=>expect(view.queryByText('Video one')).toBeNull());
  fireEvent.click(categoriesMaster.getByText('action.select_all'));
  expect([category10,category25].every(input=>input.checked)).toBe(true);
  expect(allCategories.textContent).toBe('action.deselect_all');
  await view.findByText('Video one');
});

it('publishes current filter, ordering, forms and filtered video choices',async()=>{
  const panels:Panels={};
  const {view}=setup(panels);
  await view.findByText('Video one');
  for (const sort of ['views','likes','date','length','leftContext','rightContext'] as const){
    for (const filter of ['all','tvShows','entertainment','other'] as const){
      const forms=filter!=='other';
      await act(async()=>{expect(panels.videos?.act({kind:'filter',filter,sort,forms})).toBe(true)});
      expect(panels.videos?.state()).toMatchObject({filter,sort,forms});
      if(filter==='entertainment')expect(panels.videos?.state().items).toHaveLength(1);
    }
  }
  expect(panels.videos?.act({kind:'video',video:'missing'})).toBe(false);
  view.unmount();
});
