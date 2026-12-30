// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const state = vi.hoisted(() => ({
  totalDue: 0, loaded: true, pathname: '/review',
  push: vi.fn(), openSettings: vi.fn(),
  sync: { effectiveOffline: false, syncing: false, pendingCount: 0, errorCount: 0 },
  os: 'ios',
  collectionCounts: {playlists:null as number|null,likedVideos:null as number|null},
  remoteCounts: {watchHistory:null as number|null,myChannels:null as number|null},
  words: {} as Record<string,Array<{id:string;date?:number;savedAt?:string;instances?:{timestamp:number}[]}>>, l2:'es', ready:false, refreshCounts:vi.fn(),
}));
vi.mock('react-native', () => ({
  Text: ({children}: any) => React.createElement('span', null, children),
  View: ({children}: any) => React.createElement('div', null, children),
  Platform: {get OS(){return state.os;}},
  AppState: {addEventListener:()=>({remove:()=>{}})},
}));
vi.mock('expo-router',()=>({router: {push: state.push}, usePathname: ()=>state.pathname}));
vi.mock('lucide-react-native',()=>({Bookmark:'span'}));
vi.mock('@/components/ui/button',()=>({
  Button: ({children,onPress,accessibilityLabel,accessibilityState,disabled}:any)=>React.createElement('button',{disabled,onClick:onPress,'aria-label':accessibilityLabel,'aria-current':accessibilityState?.selected},children),
}));
vi.mock('@/components/ui/pressable',()=>({
  Pressable: ({children,accessibilityLabel}:any)=>React.createElement('button',{'aria-label':accessibilityLabel},children),
}));
vi.mock('@/components/ui/menu-view',()=>({
  MenuView: ({children,actions,onPressAction,onOpenMenu}:any)=>React.createElement('div',null,children,
    React.createElement('button',{onClick:onOpenMenu},'open-test-menu'),
    ...actions.map((a:any)=>React.createElement('button',{key:a.id,onClick:()=>onPressAction({nativeEvent:{event:a.id}})},a.title,a.subtitle && ' '+a.subtitle))),
}));
vi.mock('@/hooks/use-t',()=>({useT:()=> (key:string,values?:{count:number})=>values?`${key}:${values.count}`:key}));
vi.mock('@/hooks/use-review-counts',()=>({useReviewCounts:()=>({totalDue:state.totalDue,loaded:state.loaded})}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'fixture',email:'j@example.test'}, logout:vi.fn()})}));
vi.mock('@/contexts/LanguageContext',()=>({useLanguage:()=>({l1Lang:{code:'en'},l2Lang:{code:state.l2}})}));
vi.mock('@/contexts/UserLibraryContext',()=>({useUserLibraryContext:()=>({collectionCounts:state.collectionCounts})}));
vi.mock('@/contexts/SavedWordsContext',()=>({useSavedWordsContext:()=>({savedWords:state.words,collectionCountReady:state.ready})}));
vi.mock('@langplayer/api-client',()=>({useUserLibraryCounts:()=>({counts:state.remoteCounts,refresh:state.refreshCounts})}));
vi.mock('@/contexts/SyncStatusContext',()=>({useSyncStatus:()=>({status:state.sync})}));
vi.mock('@/contexts/SettingsDialogContext',()=>({useSettingsDialog:()=>({openSettings:state.openSettings})}));
vi.mock('@/components/about/AboutDialog',()=>({AboutDialog:()=>null}));
vi.mock('@/lib/logout-guard',()=>({confirmLogoutIfOffline:vi.fn()}));
vi.mock('@/lib/e2e',()=>({e2e:()=>({})}));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

import { SavedWordsButton } from '../components/layout/SavedWordsButton';
import { UserMenu } from '../components/layout/UserMenu';

afterEach(() => {
  cleanup();
  state.totalDue=0; state.loaded=true; state.pathname='/review';
  state.sync={effectiveOffline:false,syncing:false,pendingCount:0,errorCount:0};
  state.os='ios';
  state.collectionCounts={playlists:null,likedVideos:null}; state.remoteCounts={watchHistory:null,myChannels:null};
  state.words={}; state.l2='es'; state.ready=false; state.refreshCounts.mockClear();
  state.push.mockClear(); state.openSettings.mockClear();
});

describe('native header Saved Words & Sync Status (SPEC-066 / SPEC-053)', () => {
  it('always navigates to Saved Words, including before hydration and at zero', () => {
    state.loaded=false;
    const {rerender}=render(React.createElement(SavedWordsButton));
    const control=screen.getByRole('button',{name:'title.saved_words'});
    fireEvent.click(control);
    expect(state.push).toHaveBeenCalledWith('/(tabs)/(vocab)/saved-words');
    state.loaded=true;
    state.pathname='/saved-words';
    rerender(React.createElement(SavedWordsButton));
    expect(screen.getByRole('button',{name:'title.saved_words · dashboard.review_total:0'}).textContent).toBe('');
    fireEvent.click(control);
    expect(state.push).toHaveBeenCalledTimes(2);
  });
  it('renders live total; caps badge only; returns to empty after rating', () => {
    state.totalDue=104;
    const {rerender}=render(React.createElement(SavedWordsButton));
    expect(screen.getByRole('button',{name:'title.saved_words · dashboard.review_total:104'}).textContent).toBe('99+');
    state.totalDue=99;
    rerender(React.createElement(SavedWordsButton));
    expect(screen.getByRole('button').textContent).toBe('99');
    state.totalDue=0;
    rerender(React.createElement(SavedWordsButton));
    expect(screen.getByRole('button').textContent).toBe('');
  });
  it('opens native Sync Status in place and preserves pending/error counts on the avatar and menu', () => {
    state.sync={effectiveOffline:true,syncing:false,pendingCount:105,errorCount:2};
    render(React.createElement(UserMenu));
    const avatar=screen.getByRole('button',{name:/j@example.test.*title.sync_status/});
    expect(avatar.textContent).toBe('J99+');
    const action=screen.getByRole('button',{name:/^title.sync_status.*msg.needs_attention: 2.*label.offline.*msg.pending_changes:105/});
    fireEvent.click(action);
    expect(state.openSettings).toHaveBeenCalledWith('sync');
    expect(state.push).not.toHaveBeenCalled();
    expect(avatar.getAttribute('aria-label')).toContain('msg.pending_changes:105');
  });
  it('shows the same pending detail in Android title and removes attention badge once synced', () => {
    state.os='android';
    state.sync={effectiveOffline:false,syncing:true,pendingCount:4,errorCount:0};
    const {rerender}=render(React.createElement(UserMenu));
    expect(screen.getByRole('button',{name:/^title.sync_status.*msg.syncing.*msg.pending_changes:4/})).toBeTruthy();
    expect(screen.getByRole('button',{name:/j@example.test.*title.sync_status/}).textContent).toBe('J4');
    state.sync={effectiveOffline:false,syncing:false,pendingCount:0,errorCount:0};
    rerender(React.createElement(UserMenu));
    expect(screen.getByRole('button',{name:/^title.sync_status.*msg.synced/})).toBeTruthy();
    expect(screen.getByRole('button',{name:/j@example.test.*title.sync_status/}).textContent).toBe('J');
  });
  it('shows positive counts and newly saved words today, scoped to L2; refreshes remote only with native menu', () => {
    state.collectionCounts={playlists:0,likedVideos:42};
    state.remoteCounts={watchHistory:104,myChannels:9};
    const today=new Date(); today.setHours(0,0,0,0);
    const start=today.getTime();
    state.words={es:[{id:'new',date:start},{id:'legacy',savedAt:new Date(start+123).toISOString()},
      {id:'old',date:start-1},{id:'older-resaved',date:start+50,instances:[{timestamp:start-1000}]},{id:'missing'}],
      ja:[{id:'other',date:start}]};
    state.ready=true;
    const {rerender}=render(React.createElement(UserMenu));
    for (const [label,count] of [['watch_history',104],['liked_videos',42],['my_channels',9],['saved_words',2]]) {
      expect(screen.getByRole('button',{name:`title.${label} · ${count}`})).toBeTruthy();
    }
    expect(screen.getByRole('button',{name:'title.playlists'})).toBeTruthy();
    expect(screen.queryByRole('button',{name:'title.playlists · 0'})).toBeNull();
    expect(state.refreshCounts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'open-test-menu'}));
    expect(state.refreshCounts).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button',{name:'title.saved_words · 2'}));
    expect(state.push).toHaveBeenCalledWith('/(tabs)/(vocab)/saved-words');
    state.l2='ja'; rerender(React.createElement(UserMenu));
    expect(screen.getByRole('button',{name:'title.saved_words · 1'})).toBeTruthy();
    state.words={ja:[{id:'old-only',date:start-10}]}; rerender(React.createElement(UserMenu));
    expect(screen.getByRole('button',{name:'title.saved_words'})).toBeTruthy();
    state.collectionCounts={playlists:null,likedVideos:null};
    state.remoteCounts={watchHistory:null,myChannels:null}; state.ready=false;
    rerender(React.createElement(UserMenu));
    for (const label of ['watch_history','playlists','liked_videos','my_channels','saved_words']) {
      expect(screen.getByRole('button',{name:`title.${label}`})).toBeTruthy();
    }
  });
  it('places both controls outside the breakpoint-dependent nav and has no standalone cloud', () => {
    const source=readFileSync('apps/mobile/components/layout/Header.tsx','utf8');
    expect(source).toContain('<SavedWordsButton />');
    expect(source).toContain('<UserMenu />');
    expect(source).not.toContain('SyncStatusIcon');
    expect(source).not.toMatch(/isMd\s*&&\s*<SavedWordsButton/);
  });
});
