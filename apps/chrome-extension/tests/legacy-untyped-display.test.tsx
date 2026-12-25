// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,render,waitFor} from '@testing-library/react';
import type {SavedWordContext} from '@langplayer/shared';
import {SavedContextCard} from '../src/components/SavedContextCard';
const inventory=vi.hoisted(()=>({match:vi.fn(),book:vi.fn()}));
vi.mock('../src/legacy-source-inventory',async importOriginal=>{
  const original=await importOriginal<typeof import('../src/legacy-source-inventory')>();
  return {...original,matchExtensionLegacySource:inventory.match,extensionBookMetadata:inventory.book};
});
beforeEach(()=>{
  inventory.match.mockReset();inventory.book.mockReset();
  vi.stubGlobal('chrome',{i18n:{getMessage:(key:string)=>key},runtime:{getURL:(s:string)=>s}});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const ctx:SavedWordContext={form:'Hola',text:'Hola amigo',textTitle:'Chapter 28'};
const card=()=> <SavedContextCard context={ctx} timestamp={123456} wordId="example" l1Code="en" l2Code="es" glyphLang="es" ownerId="owner"/>;
it('unmatched/ambiguous/failure inventory remains passive title only',async()=>{
  inventory.match.mockResolvedValue(null);
  const {container,queryByRole}=render(card());
  await waitFor(()=>expect(inventory.match).toHaveBeenCalledTimes(1));
  expect(container.querySelector('.lpv-source-title')?.textContent).toBe('Chapter 28');
  expect(container.querySelector('.lpv-source-detail')).toBeNull();
  expect(container.querySelector('.lpv-source-thumb')).toBeNull();
  expect(container.querySelector('.lpv-source-chevron')).toBeNull();
  expect(queryByRole('link')).toBeNull();
  expect(inventory.book).not.toHaveBeenCalled();
});
it('unique actual owner resource upgrades historical label to ordinary link',async()=>{
  inventory.match.mockResolvedValue({candidate:{kind:'note',id:'12',title:'Chapter 28'}});
  const {getByRole,container}=render(card());
  const link=await waitFor(()=>getByRole('link'));
  expect(link.getAttribute('href')).toContain('/saved-source?wordId=example&timestamp=123456');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(container.querySelector('.lpv-source-chevron')).not.toBeNull();
  expect(container.querySelector('.lpv-source-detail')).not.toBeNull();
});
