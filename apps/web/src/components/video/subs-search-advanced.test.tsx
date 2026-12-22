// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import type { SubsSearchVideo } from '@langplayer/shared';

vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({l1: {code:'en'}, l2:{code:'es'}}) }));
vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => ({getL2: () => ({display:{translation:false}}), search:{expandSubsSearch:false}}) }));
vi.mock('@/providers/subscription-provider', () => ({ useSubscriptionContext: () => ({isPro:true}) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, values?: Record<string, string | number>) => key === 'label.category_n' ? `Category ${values?.n}` : key }));
vi.mock('@/hooks/use-subtitle-translation', () => ({ useSubtitleTranslation: () => ({translatedLines: [], loading:false}) }));
vi.mock('@/lib/api-url', () => ({PYTHON_API_URL:'https://test.invalid'}));
vi.mock('@/lib/logger', () => ({log:vi.fn(), logwarn:vi.fn()}));
vi.mock('@/components/pro-banner', () => ({ProBanner: () => null}));
vi.mock('./video-queue-panel', () => ({VideoQueuePanel: ({items}:{items: SubsSearchVideo[]}) => <ul>{items.map(item => <li key={item.id}>{item.title}</li>)}</ul>}));
vi.mock('./subs-search-row', () => ({SubsSearchRow: () => null}));
vi.mock('./subs-search-playback-modal', () => ({SubsSearchPlaybackModal: () => null}));

import { SubsSearchResults } from './subs-search-results';

afterEach(() => vi.unstubAllGlobals());
const rows = [
  {id:1, title:'Video one', youtube_id:'x', category:10, tv_show:101, subs_l2:'starttime,line\n0,noticia especial'},
  {id:2, title:'Video two', youtube_id:'y', category:25, tv_show:102, subs_l2:'starttime,line\n0,unas noticias'},
];
const shows = [{id:101,title:'Show one'},{id:102,title:'Show two'}];
function setup() {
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
  const view=render(<SubsSearchResults allTerms={['noticia']} headTerm="noticia" inflectedTerms={['noticias','noticiaron']}/>);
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
  const allShows = list.getByRole('checkbox',{name:'label.all_shows'}) as HTMLInputElement;
  expect(allShows.checked).toBe(true);
  expect(showsHeading.getAttribute('aria-expanded')).toBe('true');
  await list.findByRole('checkbox',{name:'Show one'});
  fireEvent.click(allShows.parentElement as HTMLElement); // row, not just input
  await waitFor(()=>expect(allShows.checked).toBe(false));
  expect(showsHeading.getAttribute('aria-expanded')).toBe('true');
  expect(requested.length).toBe(1); // none must not query unfiltered results
  expect(view.queryByText('Video one')).toBeNull();
  fireEvent.click(list.getByRole('checkbox',{name:'Show one'}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('tv_show')).toBe('101'));
  expect(allShows.indeterminate).toBe(true);
  await view.findByText('Video one');
  expect(view.queryByText('Video two')).toBeNull();
  const allCategories = list.getByRole('checkbox',{name:'label.all_categories'}) as HTMLInputElement;
  const categoryHeading = list.getByRole('button',{name:'label.categories_to_include'});
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(allCategories);
  await waitFor(()=>expect(view.queryByText('Video one')).toBeNull());
  expect(categoryHeading.getAttribute('aria-expanded')).toBe('true');
  expect(list.getByRole('checkbox',{name:/Category 25/})).toBeTruthy();
  fireEvent.click(allCategories);
  await view.findByText('Video one');
  fireEvent.click(list.getByRole('checkbox',{name:/Category 10/}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('category')).toBe('10'));
  expect(requested.at(-1)?.searchParams.get('tv_show')).toBe('101');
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
  expect(view.getByRole('button',{name:'msg.all_forms'}).getAttribute('aria-pressed')).toBe('false');

  fireEvent.click(forms);
  const reopened=within(view.getByRole('dialog',{name:'label.forms_to_include'}));
  fireEvent.click(reopened.getByRole('checkbox',{name:'noticias'}));
  const count=requested.length;
  fireEvent.click(reopened.getByRole('button',{name:'action.apply'}));
  await waitFor(()=>expect(view.queryByText('Video two')).toBeNull());
  expect(requested.length).toBe(count); // explicitly none must not fetch all
  fireEvent.click(view.getByRole('button',{name:'msg.all_forms'}));
  await waitFor(()=>expect(requested.at(-1)?.searchParams.get('terms')).toBe('noticia'));
  await view.findByText('Video one');
});
