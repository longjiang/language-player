// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { UserMenu } from './user-menu';

const mocks = vi.hoisted(() => ({ session: null as { user: { id: string; name: string; email: string } } | null, remoteCounts: {watchHistory:null as number|null,myChannels:null as number|null}, refresh:vi.fn() }));
vi.mock('@langplayer/api-client',()=>({useUserLibraryCounts:()=>({counts:mocks.remoteCounts,refresh:mocks.refresh})}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: mocks.session, status: mocks.session ? 'authenticated' : 'unauthenticated' }),
  signOut: vi.fn(),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/about/about-dialog', () => ({ AboutDialog: () => null }));
vi.mock('@/components/settings/settings-dialog', () => ({ SettingsDialog: () => null }));
vi.mock('@/lib/user-data-wipe', () => ({ clearUserData: vi.fn() }));
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children, onOpenChange }: { children: React.ReactNode; onOpenChange:(open:boolean)=>void }) => <><button onClick={()=>onOpenChange(true)}>open-test-menu</button>{children}</>,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
afterEach(() => { cleanup(); mocks.session = null; mocks.remoteCounts={watchHistory:null,myChannels:null}; mocks.refresh.mockClear(); });

it.each([false, true])('has a public localized Support item in place of Docs (signed in: %s)', signedIn => {
  if (signedIn) mocks.session = { user: { id:'fixture', name: 'Example', email: 'example@example.com' } };
  render(<UserMenu l1Code="fr" l2Code="es" />);
  expect(screen.queryByRole('link', { name: 'title.docs' })).toBeNull();
  const support = screen.getByRole('link', { name: 'title.support' });
  expect(support.getAttribute('href')).toBe('/support?l1=fr');
  expect(screen.getByRole('button', { name: 'title.about' })).toBeTruthy();
});

it('shows positive counts only and opens refresh only on menu open',()=>{
  mocks.session={user:{id:'fixture',name:'Example',email:'example@example.com'}};
  mocks.remoteCounts={watchHistory:104,myChannels:9};
  const {rerender}=render(<UserMenu l1Code="en" l2Code="es" collectionCounts={{playlists:0,likedVideos:42,savedWords:516}} />);
  for (const [label,count,href] of [
    ['watch_history',104,'watch-history'],['liked_videos',42,'liked-videos'],
    ['my_channels',9,'my-channels'],['saved_words',516,'saved-words'],
  ]) {
    expect(screen.getByRole('link',{name:`title.${label} ${count}`}).getAttribute('href')).toBe(`/en/es/${href}`);
  }
  expect(screen.getByRole('link',{name:'title.playlists'}).getAttribute('href')).toBe('/en/es/playlists');
  expect(screen.queryByRole('link',{name:'title.playlists 0'})).toBeNull();
  expect(mocks.refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('open-test-menu'));
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  mocks.remoteCounts={watchHistory:null,myChannels:null};
  rerender(<UserMenu l1Code="en" l2Code="es" collectionCounts={{playlists:null,likedVideos:42,savedWords:null}} />);
  expect(screen.getByRole('link',{name:'title.watch_history'})).toBeTruthy();
  expect(screen.getByRole('link',{name:'title.playlists'})).toBeTruthy();
  expect(screen.getByRole('link',{name:'title.saved_words'})).toBeTruthy();
  expect(screen.getByRole('link',{name:'title.liked_videos 42'})).toBeTruthy();
});


it('omits zero and invalid counts for every row but keeps navigation',()=>{
  mocks.session={user:{id:'fixture',name:'Example',email:'example@example.com'}};
  mocks.remoteCounts={watchHistory:0,myChannels:0};
  render(<UserMenu l1Code="en" l2Code="es" collectionCounts={{playlists:0,likedVideos:NaN,savedWords:0}} />);
  for(const label of ['watch_history','playlists','liked_videos','my_channels','saved_words']) {
    expect(screen.getByRole('link',{name:`title.${label}`})).toBeTruthy();
    expect(screen.queryByRole('link',{name:`title.${label} 0`})).toBeNull();
  }
});
