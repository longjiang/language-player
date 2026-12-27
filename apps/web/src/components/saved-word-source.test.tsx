// @vitest-environment jsdom
import { render, within, waitFor, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SavedWordSource } from './saved-word-source';

vi.mock('next-auth/react',()=>({useSession:()=>({status:'authenticated',data:{user:{id:'fixture-owner'}}})}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'en'},l2:{code:'es'}})}));
vi.mock('@/hooks/use-t',()=>({useT:()=>(key:string)=>key}));
vi.mock('@/components/video/subs-search-playback-modal',()=>({SubsSearchPlaybackModal:()=>null}));
const resolve=vi.hoisted(()=>vi.fn(async()=>null as unknown));
vi.mock('@/lib/saved-source-navigation',()=>({sourceOwner:()=> 'fixture-owner',resolveWebInternal:resolve,prepareInternalSourcePath:()=>"/en/es/epub?sourceIntent=fixture"}));
const imagePreview=vi.hoisted(()=>vi.fn());
const invalidatePreview=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/shelf-sync',async importOriginal=>({...await importOriginal<typeof import('@/lib/shelf-sync')>(),shelfFileUrl:imagePreview,invalidateShelfFileUrl:invalidatePreview}));


for(const review of [false,true]) it(`keeps unresolved PDF metadata display-only (${review?'Review':'compact'})`,async()=>{
  const context={text:'Una frase de ejemplo.',form:'frase',readerKind:'pdf' as const,textTitle:'Fictional Book.pdf — Page 10'};
  const view=render(<SavedWordSource context={context} date={new Date(2026,11,25).getTime()} review={review} compactSentence={review?undefined:context.text}/>);
  await waitFor(()=>expect(view.container.querySelector('.animate-spin')).toBeNull());
  const screen=within(view.container);
  expect(screen.getByText("Fictional Book.pdf")).toBeTruthy();
  expect(screen.getByText('PDF')).toBeTruthy();
  expect(screen.queryByText('title.pdf_reader')).toBeNull();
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


for(const review of [false,true]) it(`shows only the muted stored legacy label and document glyph (${review?'Review':'compact'})`,async()=>{
  resolve.mockResolvedValueOnce(null);
  const context={form:'frase',text:'Una frase de ejemplo.',textTitle:'Historical chapter-7'};
  const view=render(<SavedWordSource context={context} date={new Date(2026,11,25).getTime()} review={review} compactSentence={review?undefined:context.text}/>);
  await waitFor(()=>expect(resolve).toHaveBeenCalled());
  const root=within(view.container), label=root.getByText(context.textTitle);
  expect(label.parentElement?.className).toContain('text-muted-foreground');
  expect(view.container.querySelector('.lucide-file-text')).not.toBeNull();
  expect(view.container.querySelector('.lucide-book-open')).toBeNull();
  expect(view.container.querySelector('.lucide-chevron-right')).toBeNull();
  expect(root.queryByRole('button')).toBeNull();
  expect(root.queryByRole('link')).toBeNull();
  expect(root.queryByText(/2026-12-25/)).toBeNull();
  expect(root.queryByText('msg.saved_source_unavailable')).toBeNull();
  view.unmount();
});

it('replaces the passive label with the real matched owner resource action and type',async()=>{
  resolve.mockResolvedValueOnce({kind:'note',id:'fixture',cloudOnly:false});
  const context={form:'frase',text:'Una frase de ejemplo.',textTitle:'A verified note'};
  const view=render(<SavedWordSource context={context} date={new Date(2026,11,25).getTime()} compactSentence={context.text}/>);
  await waitFor(()=>expect(within(view.container).queryByRole('button')).not.toBeNull());
  expect(view.container.querySelector('.lucide-notebook-pen')).not.toBeNull();
  expect(view.container.querySelector('.lucide-file-text')).toBeNull();
  expect(within(view.container).getByText(/2026-12-25/)).toBeTruthy();
  view.unmount();
});

it('explicit snippet and genuinely untitled legacy records still hide attribution',()=>{
  const context={form:'frase',text:'Una frase de ejemplo.',textTitle:'Hidden snippet label',source:{version:1 as const,capturedVia:'web' as const,title:'Generated',resource:{kind:'other' as const,category:'generated' as const}}};
  const view=render(<SavedWordSource context={context} date={1} compactSentence={context.text}/>);
  expect(within(view.container).queryByText(context.textTitle)).toBeNull();
  expect(view.container.querySelector('.lucide-file-text')).toBeNull();
  view.rerender(<SavedWordSource context={{form:'frase',text:'Una frase.',textTitle:' '}} date={1} compactSentence="Una frase."/>);
  expect(view.container.querySelector('.lucide-file-text')).toBeNull();
  expect(within(view.container).queryByRole('button')).toBeNull();
});


for(const review of [false,true]) for(const matched of [false,true]) it(`known note uses static ebook-sized NotebookPen placeholder (${review?'Review':'compact'}, ${matched?'matched':'unresolved'})`,async()=>{
  resolve.mockResolvedValueOnce(matched?{kind:'note',id:'fixture',cloudOnly:false,coverFileId:'must-not-fetch'}:null);
  const context={form:'frase',text:'Una frase de ejemplo.',textTitle:'My fictional note',readerKind:'note' as const,source:{version:1 as const,capturedVia:'web' as const,title:'My fictional note',resource:{kind:'note' as const,noteId:'fixture'}}};
  const view=render(<SavedWordSource context={context} date={new Date(2026,11,25).getTime()} compactSentence={review?undefined:context.text} review={review}/>);
  await waitFor(()=>expect(view.container.querySelector('.animate-spin')).toBeNull());
  const root=within(view.container);
  expect(root.getByText(context.textTitle)).toBeTruthy();
  expect(root.getByText('2026-12-25')).toBeTruthy();
  const icons=view.container.querySelectorAll('.lucide-notebook-pen');
  expect(icons).toHaveLength(1);
  const cover=icons[0]!.parentElement!;
  expect(cover.className).toContain('h-8');
  expect(cover.className).toContain('w-6');
  expect(cover.className).toContain('bg-muted');
  expect(cover.className).toContain('items-center');
  expect(cover.className).toContain('justify-center');
  expect(view.container.querySelector('.animate-pulse')).toBeNull();
  expect(view.container.querySelector('img')).toBeNull();
  expect(view.container.querySelector('.lucide-book-open')).toBeNull();
  expect(!!root.queryByRole('button')).toBe(matched);
  expect(root.queryByRole('link')).toBeNull();
  view.unmount();
});

for(const review of [false,true])it(`retains the actual two-line image slot across unresolved, authorized preview and decode failure (${review?'Review':'compact'})`,async()=>{
 const sha='c'.repeat(64);
 const context={form:'frase',text:'Una frase.',textTitle:'Image',readerKind:'image' as const,source:{version:1 as const,capturedVia:'web' as const,title:'Image',resource:{kind:'image' as const,sha256:sha}}};
 imagePreview.mockClear().mockResolvedValue('https://example.test/image.jpg');
 invalidatePreview.mockClear();
 resolve.mockResolvedValueOnce(null);
 const props={context,date:new Date(2026,11,25).getTime(),review,compactSentence:review?undefined:context.text};
 const unresolved=render(<SavedWordSource {...props}/>);
 await waitFor(()=>expect(unresolved.container.querySelector('.animate-spin')).toBeNull());
 let box=within(unresolved.container).getByTestId('saved-source-image-placeholder').parentElement!;
 expect(box.className).toContain('h-8');
 expect(box.className).toContain('w-6');
 expect(unresolved.container.querySelector('.lucide-image')).toBeNull();
 expect(imagePreview).not.toHaveBeenCalled();
 unresolved.unmount();
 resolve.mockResolvedValueOnce({kind:'image',id:sha,sha256:sha,cloudOnly:true});
 const resolved=render(<SavedWordSource {...props}/>);
 await waitFor(()=>expect(resolved.container.querySelector('img[src="https://example.test/image.jpg"]')).not.toBeNull());
 expect(imagePreview).toHaveBeenCalledWith(sha,'image','fixture-owner');
 const img=resolved.container.querySelector('img[src="https://example.test/image.jpg"]')!;
 expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
 fireEvent.error(img);
 await waitFor(()=>expect(within(resolved.container).queryByTestId('saved-source-image-placeholder')).not.toBeNull());
 box=within(resolved.container).getByTestId('saved-source-image-placeholder').parentElement!;
 expect(box.className).toContain('h-8');
 expect(box.className).toContain('w-6');
 expect(resolved.container.querySelector('.lucide-image')).toBeNull();
 expect(invalidatePreview).toHaveBeenCalledWith('fixture-owner',sha,'image','https://example.test/image.jpg');
 expect(within(resolved.container).getByRole('button')).toBeTruthy();
 resolved.unmount();
});

it('opens a single isolated book tab directly from rapid review chip taps', async () => {
  resolve.mockResolvedValueOnce({kind:'pdf', id:'fixture', cloudOnly:true});
  const context={text:'Una frase.',form:'frase',readerKind:'pdf' as const,textTitle:'Fixture.pdf — Page 10'};
  const tab={opener:window};
  const open=vi.spyOn(window,'open').mockReturnValue(tab as unknown as Window);
  const view=render(<SavedWordSource context={context} date={1} review />);
  try {
    const chip=await within(view.container).findByRole('button');
    fireEvent.click(chip);
    fireEvent.click(chip);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('/en/es/epub?sourceIntent=fixture','_blank');
    expect(tab.opener).toBeNull();
    expect(view.container.contains(chip)).toBe(true);
  } finally {
    open.mockRestore();
    view.unmount();
  }
});
