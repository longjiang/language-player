// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { DictionaryEntry, LemmatizedToken, SavedSourceV1, SavedWordContext } from '@langplayer/shared';

const cache = vi.hoisted(() => ({
  entry: undefined as DictionaryEntry | undefined,
  entries: undefined as DictionaryEntry[] | undefined,
  entriesByHead: undefined as Record<string,DictionaryEntry[]> | undefined,
  finish: undefined as (() => void) | undefined,
  translate: vi.fn(),
  translationShown: true,
  settingsLoaded: true,
  savedWords: {} as Record<string, { id: string; forms: string[]; context?: { form: string } }[]>,
}));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=> 'fixture-owner'}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useLocale: () => 'zh-Hans' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'es' }));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ loaded: cache.settingsLoaded, getL2: (_code:string) => ({ display: { translation: cache.translationShown } }) }),
}));
vi.mock('@/hooks/use-saved-words', () => ({ normalizeInstances: () => [] }));
vi.mock('@/hooks/use-srs', () => ({ removeCardFromStorage: vi.fn() }));
vi.mock('@/hooks/use-inflected-search-terms', () => ({
  useInflectedSearchTerms: () => ({ allTerms: [], inflectedTerms: [], loading: false }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({ savedWords: cache.savedWords, removeSavedWord: vi.fn() }),
}));
vi.mock('@/lib/translate', () => ({ translateText: cache.translate }));
vi.mock('@/lib/dictionary-cache', () => ({
  getCachedEntries: (_lang: string, term: string) => cache.entriesByHead?.[term] ?? (cache.entries?.[0]?.head === term
    ? cache.entries : cache.entry?.head === term ? [cache.entry] : undefined),
  bulkLookupWords: () => new Promise<void>(resolve => { cache.finish = resolve; }),
  subscribeToCache: () => () => {},
  setCachedEntries: vi.fn(),
  getL1CachedEntries: () => [],
  setL1CachedEntry: vi.fn(),
}));
vi.mock('@/lib/l1-lookup', () => ({ lookupL1Text: vi.fn(async()=>[]) }));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text, onWordLookup, onSelectionLookup, selectionDictionary, highlightSourceRange }: {
    text: string;
    onWordLookup?: (token: LemmatizedToken,range?:{start:number;end:number}) => void;
    onSelectionLookup?: (phrase: string) => void;
    selectionDictionary?: boolean;
    highlightSourceRange?: {start:number;end:number};
  }) => (
    <span data-source-highlight={highlightSourceRange ? text.slice(highlightSourceRange.start,highlightSourceRange.end) : undefined}>{text}
      {onWordLookup && <button onClick={() => onWordLookup({ text: 'historia', lemmas: [] },text.includes('historia')?{start:text.indexOf('historia'),end:text.indexOf('historia')+8}:undefined)}>Look up historia</button>}
      {selectionDictionary && onSelectionLookup && <button onClick={() => onSelectionLookup('bien con')}>Look up selection</button>}
    </span>
  ),
}));
vi.mock('@/components/text-action-menu', () => ({
  TextActionMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./dictionary-entry-card', () => ({
  DictionaryEntryCard: ({ entry }: { entry: DictionaryEntry }) => <div>{entry.definitions[0]}</div>,
  SavedEntrySrsDot: () => <span data-testid="merged-header-srs-dot" />,
}));
vi.mock('./speak-button', () => ({ SpeakButton: () => null }));
vi.mock('./save-button', () => ({ SaveButton: ({context}:{context:SavedWordContext}) => <button data-testid="merged-header-save" data-save-context={JSON.stringify(context)} /> }));
vi.mock('./ai-explanation', () => ({ AiExplanation: ({ word, initialExplanation }: { word: string; initialExplanation?: string }) => <div><span>AI for {word}</span>{initialExplanation && <span>{initialExplanation}</span>}</div> }));
vi.mock('@/components/dictionary/external-search', () => ({ ExternalSearch: ({ term }: { term: string }) => <div>External for {term}</div> }));
vi.mock('@/components/dictionary/corpus/corpus-panel', () => ({ CorpusPanel: () => null }));
vi.mock('@/components/video/subs-search-results', () => ({ SubsSearchResults: () => null }));
vi.mock('@/components/inflection-table', () => ({ InflectionTable: () => null }));

import { DictionaryPopup } from './dictionary-popup';

it('keeps the translated Context mounted while the dictionary request resolves', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  const view = render(
    <DictionaryPopup token={{ text: 'conocemos', lemmas: [] }} l1Code="en" l2Code="es"
      context={{ form: 'conocemos', text: 'Ya conocemos la historia.' }}
      readerTranslation="We already know the story." onClose={() => {}} />,
  );
  try {
    const original = view.getByText('We already know the story.');
    expect(view.getByText('Ya conocemos la historia.', { exact: true })).toBeTruthy();
    expect(view.getByRole('tabpanel', { name: 'review.context_label' }).contains(original)).toBe(true);
    expect(view.queryByRole('tab', { name: 'label.videos' })).toBeNull();
    expect(view.queryByText('to know')).toBeNull();

    await act(async () => {
      cache.entry = { id: '1', kind: 'dictionary', head: 'conocemos', part_of_speech: 'verb', definitions: ['to know'] } as DictionaryEntry;
      cache.finish?.();
    });

    expect(view.getByText('to know')).toBeTruthy();
    const mergedDot = view.getByTestId('merged-header-srs-dot');
    expect(mergedDot.parentElement).toBe(view.getByTestId('merged-header-save').parentElement);
    expect(mergedDot.parentElement?.className).toContain('items-center');
    expect(view.getByRole('tab', { name: 'label.videos' })).toBeTruthy();
    expect(view.getByText('We already know the story.')).toBe(original);
    expect(cache.translate).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

it('replaces a Context word in the same dialog without remounting its translation', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  cache.entry = { id: '1', kind: 'dictionary', head: 'conocemos', part_of_speech: 'verb', definitions: ['to know'] } as DictionaryEntry;
  const view = render(
    <DictionaryPopup token={{ text: 'conocemos', lemmas: [] }} l1Code="en" l2Code="es"
      context={{ form: 'conocemos', text: 'Ya conocemos la historia.' }}
      readerTranslation="We already know the story." onClose={() => {}} />,
  );
  try {
    const dialog = view.getByRole('dialog');
    const sentence = view.getByText('Ya conocemos la historia.', { exact: true });
    const translation = view.getByText('We already know the story.');
    expect(view.getByText('to know')).toBeTruthy();
    const search = view.getByRole('button', { name: 'action.search' });
    const close = view.getByRole('button', { name: 'action.close' });
    const actionStyle = search.className;
    expect(actionStyle).toContain('h-11 w-11');
    expect(close.className).toBe(actionStyle);

    fireEvent.click(view.getByRole('button', { name: 'Look up historia' }));
    expect(view.getAllByRole('dialog')).toEqual([dialog]);
    expect(view.getByRole('button', { name: 'action.search' }).className).toBe(actionStyle);
    expect(view.getByRole('button', { name: 'action.close' }).className).toBe(actionStyle);
    expect(view.queryByText('to know')).toBeNull();
    expect(view.getByText('Ya conocemos la historia.', { exact: true })).toBe(sentence);
    expect(view.getByText('We already know the story.')).toBe(translation);
    expect(view.queryByRole('tab', { name: 'label.videos' })).toBeNull();

    await act(async () => {
      cache.entry = { id: '2', kind: 'dictionary', head: 'historia', part_of_speech: 'noun', definitions: ['story'] } as DictionaryEntry;
      cache.finish?.();
    });

    expect(view.getByText('story', { exact: true })).toBeTruthy();
    const request = vi.fn(async (url: string) => ({ ok: !!url, json: async () => ({ phrases: [] }) }));
    vi.stubGlobal('fetch', request);
    cache.entry = { id: '3', kind: 'dictionary', head: 'bien con', definitions: ['well with'] } as DictionaryEntry;
    await act(async () => fireEvent.click(view.getByRole('button', { name: 'Look up selection' })));
    expect(view.getByText('well with')).toBeTruthy();
    expect(view.queryByText('story', { exact: true })).toBeNull();
    expect(request.mock.calls.some(([url]) => String(url).includes('/extract-phrases'))).toBe(true);
    expect(view.getByRole('dialog')).toBe(dialog);
    expect(view.getByText('We already know the story.')).toBe(translation);
    expect(cache.translate).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    cache.entry = undefined;
    vi.unstubAllGlobals();
  }
});

it('keeps a 15-match lookup in one scrollable entry row', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  cache.entries = Array.from({ length: 15 }, (_, i) => ({
    id: String(i + 1), kind: 'dictionary', head: 'entrada',
    part_of_speech: 'noun', definitions: ['meaning ' + (i + 1)],
  } as DictionaryEntry));
  const view = render(<DictionaryPopup token={{ text: 'entrada', lemmas: [] }}
    l1Code="en" l2Code="es" onClose={() => {}} />);
  try {
    const strip = await view.findByTestId('dictionary-entry-strip');
    expect(strip.classList.contains('flex-nowrap')).toBe(true);
    expect(strip.classList.contains('overflow-x-auto')).toBe(true);
    const matches = strip.querySelectorAll('button');
    expect(matches).toHaveLength(15);
    fireEvent.click(matches[14]!);
    expect(matches[14]?.getAttribute('aria-pressed')).toBe('true');
    expect(view.getByText('meaning 15')).toBeTruthy();
  } finally {
    cache.entries = undefined;
    cache.entry = undefined;
    view.unmount();
    vi.unstubAllGlobals();
  }
});

it('keeps no-result actions in tabs and starts them only when selected', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ results: [] }) })));
  const view = render(<DictionaryPopup token={{ text: 'notfound', lemmas: [] }} l1Code="en" l2Code="es"
    context={{ form: 'notfound', text: 'Context for notfound.' }} readerTranslation="Translated context." onClose={() => {}} />);
  try {
    const context = view.getByText('Translated context.');
    expect(view.queryByRole('tab', { name: 'action.explain' })).toBeNull();
    await act(async () => { cache.finish?.(); });
    expect(view.getByText('msg.no_dictionary_entry')).toBeTruthy();
    expect(view.getByText('Translated context.')).toBe(context);
    expect(view.queryByRole('tab', { name: 'label.videos' })).toBeNull();
    expect(view.queryByText('AI for notfound')).toBeNull();
    expect(view.queryByText('External for notfound')).toBeNull();
    const explain = view.getByRole('tab', { name: 'action.explain' });
    fireEvent.keyDown(explain, { key: 'Enter' });
    expect(view.getByText('AI for notfound')).toBeTruthy();
    const external = view.getByRole('tab', { name: 'action.external_search' });
    fireEvent.keyDown(external, { key: 'Enter' });
    expect(view.getByText('External for notfound')).toBeTruthy();
    expect(view.queryByText('AI for notfound')).toBeNull();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

it.each(['por mi cuenta','unos cuantos'])('selects exact %s before extracted fragments, including delayed exact cards', async surface => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const make = (id:string,head:string,meaning:string):DictionaryEntry => ({id,head,kind:id === 'ai' ? 'llm' : 'dictionary',part_of_speech:'determiner',definitions:[meaning]} as DictionaryEntry);
  const component = surface.split(' ')[0]!;
  cache.entriesByHead={ en:[make('other','en','in')],[component]:[make('fragment',component,'fragment')] };
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>({
    ok:true,json:async()=>String(url).endsWith('/extract-phrases') ? {phrases:['en',component]} : {results:[]},
  })));
  const context='Pues había '+surface+' aquí.';
  const view=render(<DictionaryPopup token={{text:surface,lemmas:[]}} l1Code="en" l2Code="es" extractPhrases context={{form:surface,text:context}} readerTranslation="test translation" onClose={()=>{}} />);
  try {
    const strip=await view.findByTestId('dictionary-entry-strip');
    expect(strip.querySelectorAll('button')).toHaveLength(2);
    expect(view.getByText('in',{exact:true})).toBeTruthy();
    expect(view.container.ownerDocument.querySelector('[data-source-highlight]')?.getAttribute('data-source-highlight')).toBe(surface);
    await act(async()=>{
      cache.entriesByHead![surface]=[make('ai',surface,'whole phrase')];
      cache.finish?.();
    });
    const buttons=strip.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(view.getByText('whole phrase')).toBeTruthy();
    fireEvent.click(buttons[1]!);
    expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true');
    expect(view.getByText('in',{exact:true})).toBeTruthy();
  } finally { view.unmount();cache.entriesByHead=undefined; vi.unstubAllGlobals(); }
});

it('opens the bookmarked intruso noun first when tapping intrusa and keeps a manually chosen card', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const make = (id: string, head: string, pos: string, meaning: string) => ({
    id, head, kind: 'dictionary', part_of_speech: pos, definitions: [meaning],
  } as DictionaryEntry);
  const exact = make('es-a1b2c3d4e5f6', 'intrusa', 'noun', 'female intruder');
  const adjective = make('w12345', 'intruso', 'adjective', 'intrusive');
  const saved = make('w12346', 'intruso', 'noun', 'intruder');
  const verb = make('w12347', 'intrusar', 'verb', 'to intrude');
  cache.savedWords = { es: [{ id: saved.id, forms: ['intruso', 'intrusa'] }] };
  cache.entriesByHead = { intrusa: [exact], intruso: [adjective, saved], intrusar: [verb] };
  const token = { text: 'intrusa', lemmas: [{ lemma: 'intrusa' }, { lemma: 'intruso' }, { lemma: 'intrusar' }] } as LemmatizedToken;
  const view = render(<DictionaryPopup token={token} l1Code="en" l2Code="es" onClose={() => {}} />);
  try {
    const strip = await view.findByTestId('dictionary-entry-strip');
    const buttons = strip.querySelectorAll('button');
    expect(buttons).toHaveLength(4);
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(view.getByText('intruder', { exact: true })).toBeTruthy();
    fireEvent.click(buttons[1]!);
    expect(view.getByText('female intruder')).toBeTruthy();
    await act(async () => { cache.finish?.(); });
    expect(view.getByText('female intruder')).toBeTruthy();
  } finally {
    view.unmount();
    cache.savedWords = {};
    cache.entriesByHead = undefined;
    vi.unstubAllGlobals();
  }
});

it.each([true, false])('recovers a missing saved noun by exact ID (matching response: %s)', async match => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const surface = match ? 'intrusa' : 'intrusoform';
  const id = match ? 'w9375351' : 'w9375352';
  const generated = { id: 'es-abcdef123456', kind: 'llm', head: surface, definitions: ['female intruder'], part_of_speech: 'noun' } as unknown as DictionaryEntry;
  cache.entriesByHead = { [surface]: [generated] };
  // A legacy record may have only the canonical head in forms; the saved
  // occurrence proves the actual surface was bookmarked.
  cache.savedWords = { es: [{ id, forms: ['intruso'], context: { form: surface } }] };
  const api = vi.fn(async () => ({ ok: true, json: async () => ({ entry: {
    id: match ? id : 'w9999999', kind: 'dictionary', head: 'intruso', definitions: ['saved intruder'], part_of_speech: 'noun',
  } }) }));
  vi.stubGlobal('fetch', api);
  const view = render(<DictionaryPopup token={{ text: surface, lemmas: [] }} l1Code="en" l2Code="es" onClose={() => {}} />);
  try {
    if (match) {
      expect(await view.findByText('saved intruder')).toBeTruthy();
      expect(view.getByTestId('dictionary-entry-strip').querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
      expect(view.queryByText('female intruder')).toBeNull();
    } else {
      await act(async () => {});
      expect(view.getByText('female intruder')).toBeTruthy();
      expect(view.queryByText('saved intruder')).toBeNull();
    }
    expect(api.mock.calls.some(call => String((call as unknown[])[0]).includes('/dictionary/entry?') && String((call as unknown[])[0]).includes(id))).toBe(true);
  } finally {
    view.unmount(); cache.savedWords = {}; cache.entriesByHead = undefined; vi.unstubAllGlobals();
  }
});


it('follows the language Settings translation switch without an independent popup switch or request while off', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  cache.settingsLoaded=false;
  cache.translationShown=true;
  cache.translate.mockClear();
  const props={token:{text:'frase',lemmas:[]},l1Code:'en',l2Code:'es',context:{form:'frase',text:'Esta frase no se había traducido.'},onClose:()=>{}};
  const view=render(<DictionaryPopup {...props}/>);
  try {
    expect(view.queryByRole('switch',{name:'action.translation'})).toBeNull();
    expect(cache.translate).not.toHaveBeenCalled();
    cache.settingsLoaded=true;
    cache.translationShown=false;
    view.rerender(<DictionaryPopup {...props}/>);
    expect(cache.translate).not.toHaveBeenCalled();
    cache.translate.mockResolvedValueOnce('This sentence had not been translated.');
    cache.translationShown=true;
    await act(async()=>view.rerender(<DictionaryPopup {...props}/>));
    expect(cache.translate).toHaveBeenCalledTimes(1);
    expect(view.getByText('This sentence had not been translated.')).toBeTruthy();
    cache.translationShown=false;
    view.rerender(<DictionaryPopup {...props}/>);
    expect(view.queryByText('This sentence had not been translated.')).toBeNull();
    expect(cache.translate).toHaveBeenCalledTimes(1);
  } finally {view.unmount();cache.translationShown=true;cache.settingsLoaded=true;cache.translate.mockClear();vi.unstubAllGlobals();}
});


const nestedSources:Array<{resource:SavedSourceV1['resource'];location?:SavedSourceV1['location']}>= [
 {resource:{kind:'note',noteId:'19'},location:{kind:'note',blockId:'2',offset:40}},
 {resource:{kind:'epub',sha256:'a'.repeat(64)},location:{kind:'epub',portable:{formatVersion:1,spineIndex:2,blockIndex:3,offset:40,chapterHref:'x.xhtml',chapterLabel:'Página-3',blockTextHash:'abcdef12'}}},
 {resource:{kind:'pdf',sha256:'b'.repeat(64)},location:{kind:'page',page:37}},
 {resource:{kind:'image',sha256:'c'.repeat(64)},location:{kind:'image'}},
 {resource:{kind:'web',url:'https://example.com/article'},location:{kind:'web',fragment:'chapter'}},
 {resource:{kind:'youtube',videoId:'abcdefghijk'},location:{kind:'cue',startMs:2000,endMs:4000}},
 {resource:{kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123'},location:{kind:'cue',startMs:2000}},
 {resource:{kind:'other',category:'generated'}},
];
it.each(nestedSources)('nested Context lookup preserves and retargets saved source: $resource.kind',async({resource,location})=>{
 vi.stubGlobal('ResizeObserver',class{observe(){} disconnect(){}});
 cache.entriesByHead={
  conocemos:[{id:'1',kind:'dictionary',head:'conocemos',part_of_speech:'verb',definitions:['know']} as DictionaryEntry],
  historia:[{id:'2',kind:'dictionary',head:'historia',part_of_speech:'noun',definitions:['story']} as DictionaryEntry],
 };
 const ctx:SavedWordContext={form:'conocemos',text:'Ya conocemos la historia.',textTitle:'Original Title',source:{version:1,capturedVia:'web',title:'Original Title',resource,location}};
 const view=render(<DictionaryPopup token={{text:'conocemos',lemmas:[]}} l1Code="en" l2Code="es" context={ctx} contextHighlightRange={{start:3,end:12}} readerTranslation="Translation." onClose={()=>{}}/>);
 try{
  await act(async()=>{fireEvent.click(view.getByRole('button',{name:'Look up historia'}));});
  expect(view.getByText('story',{exact:true})).toBeTruthy();
  const result=JSON.parse(view.getByTestId('merged-header-save').getAttribute('data-save-context')!);
  expect(result).toMatchObject({form:'historia',text:ctx.text,textTitle:ctx.textTitle,source:{title:ctx.source!.title,resource}});
  if(location?.kind==='epub')expect(result.source.location.portable).toEqual({...location.portable,offset:53});
  else if(location?.kind==='note')expect(result.source.location).toEqual({...location,offset:53});
  else expect(result.source.location).toEqual(location);
 }finally{view.unmount();cache.entriesByHead=undefined;vi.unstubAllGlobals();}
});

it('selection phrase uses exact SQL first and preserves non-English definition by entry ID without rich generation',async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  const selection='spec154 selection',phrase='nombre';
  const primary={id:'w123456',kind:'dictionary',head:selection,definitions:['primary']} as DictionaryEntry;
  const exact={id:'w234567',kind:'dictionary',head:phrase,definitions:['name']} as DictionaryEntry;
  cache.entriesByHead={[selection]:[primary]};
  cache.finish=undefined;
  const requests=vi.fn(async(url:string)=>{
    if(String(url).includes('/extract-phrases'))return {ok:true,json:async()=>({phrases:[phrase,' '+phrase+' ',phrase]})};
    if(String(url).includes('/dictionary/entry?'))return {ok:true,json:async()=>({entry:{...exact,definitions:['名字']}})};
    return {ok:true,json:async()=>({results:[]})};
  });
  vi.stubGlobal('fetch',requests);
  const view=render(<DictionaryPopup token={{text:selection,lemmas:[]}} l1Code="zh" l2Code="es" extractPhrases onClose={()=>{}}/>);
  try{
    await vi.waitFor(()=>expect(cache.finish).toBeTypeOf('function'));
    await act(async()=>{cache.entriesByHead![phrase]=[exact];cache.finish?.();});
    const strip=await view.findByTestId('dictionary-entry-strip');
    const phraseButton=[...strip.querySelectorAll('button')].find(button=>button.textContent?.includes(phrase));
    expect(phraseButton).toBeTruthy();fireEvent.click(phraseButton!);
    expect(view.getByText('名字')).toBeTruthy();
    expect(requests.mock.calls.filter(([url])=>String(url).includes('/dictionary/entry?'))).toHaveLength(1);
    expect(requests.mock.calls.filter(([url])=>String(url).includes('/dictionary/lookup'))).toHaveLength(0);
  }finally{view.unmount();cache.entriesByHead=undefined;vi.unstubAllGlobals();}
});


it('sends selected source context and forwards only the matching generated explanation to Explain',async()=>{
 vi.stubGlobal('ResizeObserver',class{observe(){} disconnect(){}});
 const sentence='Renderizar con materiales PBR y sombras.';
 const generated={id:'es-012345abcdef012345abcdef',dictionary:{id:'llm',name:'AI',version:'v1'},kind:'llm',head:'PBR',definitions:['physically based rendering']};
 const fetchMock=vi.fn(async (_url:string,_init?:RequestInit)=>({ok:true,json:async()=>({results:[generated],recovery:{lemmas:['PBR'],rejected:false},generatedExplanation:{entryId:generated.id,text:'The graphics meaning fits the lighting context.'}})}));
 vi.stubGlobal('fetch',fetchMock);
 const view=render(<DictionaryPopup token={{text:'PBR',lemmas:[]}} l1Code="en" l2Code="es" context={{form:'PBR',text:sentence}} readerTranslation="Render with PBR materials and shadows." onClose={()=>{}}/>);
 try {
  await act(async()=>{cache.finish?.();});
  expect(await view.findByText('physically based rendering')).toBeTruthy();
  const lookup=fetchMock.mock.calls.find(([url])=>url.endsWith('/dictionary/lookup'));
  expect(JSON.parse(String(lookup?.[1]?.body))).toMatchObject({text:'PBR',surface:'PBR',context:sentence});
  expect(view.queryByText('The graphics meaning fits the lighting context.')).toBeNull();
  fireEvent.keyDown(view.getByRole('tab',{name:'action.explain'}),{key:'Enter'});
  expect(await view.findByText('The graphics meaning fits the lighting context.')).toBeTruthy();
 }finally{view.unmount();vi.unstubAllGlobals();}
});

it('lays out surface pronunciation and distinct lemma below the control row in normal flow', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const view = render(<DictionaryPopup token={{text:'sacudida',lemmas:[{lemma:'sacudir'}],pronunciation:'sa.kuˈði.ða'} as LemmatizedToken}
    l1Code="zh-Hans" l2Code="es" onClose={()=>{}}/>);
  try{
    const row=view.getByTestId('dictionary-popup-control-row');
    const pronunciation=view.getByTestId('dictionary-popup-surface-pronunciation');
    const lemma=view.getByTestId('dictionary-popup-lemma');
    expect(row.parentElement).toBe(pronunciation.parentElement);
    expect(pronunciation.nextElementSibling).toBe(lemma);
    expect(row.nextElementSibling).toBe(pronunciation);
    expect(pronunciation.className).toContain('leading-snug');
    expect(pronunciation.className).toContain('break-words');
    expect(lemma.className).toContain('mt-1');
    expect(lemma.textContent).toContain('sacudir');
    expect(row.contains(view.getByRole('button',{name:'action.close'}))).toBe(true);
  }finally{view.unmount();vi.unstubAllGlobals();}
});
