// @vitest-environment jsdom
import { render, within, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SavedWordSource } from './saved-word-source';

vi.mock('next-auth/react',()=>({useSession:()=>({status:'authenticated',data:{user:{id:'fixture-owner'}}})}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'en'},l2:{code:'es'}})}));
vi.mock('@/hooks/use-t',()=>({useT:()=>(key:string)=>key}));
vi.mock('@/components/video/subs-search-playback-modal',()=>({SubsSearchPlaybackModal:()=>null}));
vi.mock('@/lib/saved-source-navigation',()=>({sourceOwner:()=> 'fixture-owner',resolveWebInternal:async()=>null,prepareInternalSourcePath:()=>null}));

for(const review of [false,true]) it(`keeps unresolved PDF metadata display-only (${review?'Review':'compact'})`,async()=>{
  const context={text:'Una frase de ejemplo.',form:'frase',readerKind:'pdf' as const,textTitle:'Fictional Book.pdf — Page 10'};
  const view=render(<SavedWordSource context={context} date={new Date(2026,11,25).getTime()} review={review} compactSentence={review?undefined:context.text}/>);
  await waitFor(()=>expect(view.container.querySelector('.animate-spin')).toBeNull());
  const screen=within(view.container);
  expect(screen.getByText("Fictional Book.pdf")).toBeTruthy();
  expect(screen.getByText(/2026-12-25/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('msg.saved_source_unavailable')).toBeNull();
  expect(view.container.querySelector('.lucide-link2-off')).toBeNull();
  expect(view.container.querySelector('.lucide-chevron-right')).toBeNull();
  expect(view.container.querySelector('.lucide-book-open')).not.toBeNull();
  expect(view.container.querySelector('.lucide-file-text')).toBeNull();
  expect(view.container.querySelector('.animate-pulse')).toBeNull();
  view.unmount();
});
