'use client';
import { ReaderSpeechUsagePanel } from '@/components/reader/reader-speech-usage';
import { readerSpeechLimitMessage } from '@langplayer/utils';
import {useDocumentVisible} from '@/hooks/use-document-visible';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronsUpDown, createLucideIcon, LoaderCircle, SlidersHorizontal, Square, Volume2 } from 'lucide-react';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { SearchField } from '@/components/ui/search-field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { getGiggyReaderVoice, getGiggyReaderSelection, giggyReaderUnavailable, giggyReaderPlaybackUnavailable, giggyReaderPlaybackLimited, giggyReaderGenerationLimited, getGiggyReaderLimitError, clearGiggyReaderPlaybackCooldown, giggyReaderRetryDelay, giggyReaderAvailabilityVersion, markGiggyReaderUnavailable, markGiggyReaderAvailable, GIGGY_VOICE_CHANGE, listGiggyReaderVoices, selectGiggyReaderVoice, chooseGiggyReaderVoice, resolveGiggyReaderVoice, type GiggyReaderVoice, type GiggyReaderSelection, type GiggyVoiceFacets, type GiggyVoiceFilters } from '@/lib/giggy-reader';
import { translateTexts, readerVoiceEnergyLevel, READER_VOICE_ENERGY_ARCS, readerVoiceFilterKey, parseReaderVoiceFilters } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { VoiceAvatar } from './reader/voice-avatar';
export { voiceInitials } from './reader/voice-avatar';

type Props = { preview: (done: () => void, interrupted: () => void, loading: (value: boolean) => void, forceSystem: boolean) => void; stop: () => void; isSpeaking: boolean; locale: string; language?: string; children: ReactNode };
const FILTER_KEYS = ['accent', 'gender', 'useCase', 'energy'] as const;
const EMPTY: GiggyVoiceFilters = { accent: '', gender: '', useCase: '', energy: '' };
const EMPTY_FACETS: GiggyVoiceFacets = { accent: [], gender: [], useCase: [], energy: [] };
const FILTER_TITLES = { accent: 'reader_voice.accent', gender: 'title.gender', useCase: 'reader_voice.style', energy: 'reader_voice.energy' } as const;
const isKnownGender=(value:string)=>/^(male|female|neutral|unknown)$/i.test(value.trim());
const human = (value: string) => value.replaceAll('_', ' ').replace(/^./u, ch => ch.toLocaleUpperCase());
const labelCache = new Map<string, string>();
const energyIcons = [1, 2, 3].map(level => createLucideIcon('VoiceEnergy' + level, READER_VOICE_ENERGY_ARCS.map((d, i) => ['path', { d, key: String(i), stroke: i < level ? 'hsl(var(--highlight-foreground))' : 'currentColor', opacity: i < level ? '1' : '0.5' }])));


export function useVoiceLabels(values: string[], locale: string) {
  const ownerId=useTranslationOwner();
  const documentVisible=useDocumentVisible();
  const [, redraw] = useState(0);
  const signature = [...new Set(values.filter(value=>!!value&&!isKnownGender(value)).map(human))].sort().join('\u0000');
  useEffect(() => {
    if (!documentVisible||!ownerId || !signature || locale === 'en') return;
    const texts = signature.split('\u0000').filter(value => !labelCache.has(JSON.stringify([ownerId,locale,value])));
    if (!texts.length) return;
    const controller = new AbortController();
    void translateTexts({texts, l1: locale, l2: 'en', apiBaseUrl: PYTHON_API_URL, ownerId, fetcher:(input,init)=>authenticatedTranslationFetch(ownerId,input,{...init,headers:{...Object.fromEntries(new Headers(init?.headers)),'X-LP-Surface':'ui-label'}}), signal: controller.signal}).then(result => {
      if (controller.signal.aborted || !result) return;
      texts.forEach((value, i) => { if(result[i]&&result[i]!==value){labelCache.set(JSON.stringify([ownerId,locale,value]),result[i]!);if(labelCache.size>512)labelCache.delete(labelCache.keys().next().value!);} });
      redraw(n => n + 1);
    }).catch(() => { /* Original metadata stays visible on failure. */ });
    return () => controller.abort();
  }, [signature, locale,ownerId,documentVisible]);
  return (value: string) => (ownerId?labelCache.get(JSON.stringify([ownerId,locale,human(value)])):undefined) ?? human(value);
}

/** Searchable, language-scoped development selector. No provider image requests. */
export function GiggyReaderVoicePicker({ preview, stop, isSpeaking, locale, language = 'es', children }: Props) {
  const {getL2, updateL2, cloudHydrated} = useSettingsContext();
  const [selected, setSelected] = useState<GiggyReaderSelection>(() => getGiggyReaderSelection(language));
  const needsResolution = selected === undefined;
  const [availability, setAvailability] = useState(() => ({ unavailable: giggyReaderUnavailable(language), playbackUnavailable: giggyReaderPlaybackUnavailable(language), version: giggyReaderAvailabilityVersion(language), delay: giggyReaderRetryDelay(language) }));
  const [recovering, setRecovering] = useState(false);
  const unavailable = availability.unavailable;
  const playbackUnavailable = availability.playbackUnavailable;
  const [defaultLoading, setDefaultLoading] = useState(selected === undefined);
  const [defaultFailed, setDefaultFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<GiggyVoiceFilters>(() => {
    try { return parseReaderVoiceFilters(window.localStorage.getItem(readerVoiceFilterKey(language))); }
    catch { return EMPTY; }
  });
  const updateFilters = (next: GiggyVoiceFilters) => {
    setFilters(next);
    try { window.localStorage.setItem(readerVoiceFilterKey(language), JSON.stringify(next)); } catch {}
  };
  const [facets, setFacets] = useState<GiggyVoiceFacets>(EMPTY_FACETS);
  const [offset, setOffset] = useState(0);
  const [voices, setVoices] = useState<GiggyReaderVoice[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const handledRetry = useRef(0);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewGeneration = useRef(0);
  const [previewActive, setPreviewActive] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const t = useT();
  const [visibleVoiceIds,setVisibleVoiceIds]=useState<ReadonlySet<string>>(new Set());
  useEffect(()=>{
    if(!open||!listRef.current){setVisibleVoiceIds(new Set());return;}
    const list=listRef.current;
    if(typeof IntersectionObserver==='undefined'){setVisibleVoiceIds(new Set(voices.slice(0,4).map(v=>v.id)));return;}
    const visible=new Set<string>();
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const id=(entry.target as HTMLElement).dataset.voiceId;
        if(id){if(entry.isIntersecting)visible.add(id);else visible.delete(id);}
      }
      setVisibleVoiceIds(new Set(visible));
    },{root:list,rootMargin:'60px 0px'});
    list.querySelectorAll('[data-voice-id]').forEach(row=>observer.observe(row));
    return()=>observer.disconnect();
  },[open,voices]);
  const labels=useMemo(()=>[
    ...(open&&filtersOpen?[...facets.accent,...facets.gender,...facets.useCase]:[]),
    ...(open?voices.filter(v=>visibleVoiceIds.has(v.id)).flatMap(v=>[v.accent,v.gender,v.useCase]):[]),
    ...(!unavailable&&selected?[selected.accent,selected.gender,selected.useCase]:[]),
  ],[open,filtersOpen,facets,voices,visibleVoiceIds,unavailable,selected]);
  const dynamicLabel=useVoiceLabels(labels,locale);
  const localize=(value:string)=>isKnownGender(value)?t('reader_voice.gender_'+value.trim().toLowerCase()):dynamicLabel(value);
  const activeFilters = FILTER_KEYS.filter(key => !!filters[key]).length;
  const describeVoice = (v: GiggyReaderVoice) => {
    const Icon = energyIcons[readerVoiceEnergyLevel(v.energy) - 1];
    const label = readerVoiceEnergyLevel(v.energy) ? t('reader_voice.energy')+': '+t('reader_voice.energy_'+v.energy) : '';
    return <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">{Icon && <span role="img" aria-label={label} title={label} className="shrink-0"><Icon size={13} aria-hidden="true" /></span>}<span className="truncate">{[v.accent,v.useCase,v.gender].filter(Boolean).map(localize).join(' · ')}</span></span>;
  };

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      setSelected(getGiggyReaderSelection(language));
      setAvailability({unavailable: giggyReaderUnavailable(language), playbackUnavailable: giggyReaderPlaybackUnavailable(language), version: giggyReaderAvailabilityVersion(language), delay: giggyReaderRetryDelay(language)});
    };
    window.addEventListener(GIGGY_VOICE_CHANGE, refresh);
    refresh();
    if (getGiggyReaderSelection(language) === undefined && !giggyReaderUnavailable(language)) {
      setDefaultLoading(true);
      setDefaultFailed(false);
      const timer = setTimeout(() => {
        controller.abort();
        setDefaultLoading(false);
        setDefaultFailed(true);
        markGiggyReaderUnavailable(language);
      }, 10_000);
      void resolveGiggyReaderVoice(language, controller.signal).then(voice => {
        if (controller.signal.aborted) return;
        refresh();
        setDefaultLoading(false);
        setDefaultFailed(!voice && getGiggyReaderSelection(language) === undefined);
      }).catch(() => {
        if (!controller.signal.aborted && getGiggyReaderSelection(language) === undefined) { setDefaultLoading(false); setDefaultFailed(true); markGiggyReaderUnavailable(language); }
      }).finally(() => clearTimeout(timer));
      return () => { clearTimeout(timer); controller.abort(); window.removeEventListener(GIGGY_VOICE_CHANGE, refresh); };
    }
    setDefaultLoading(false);
    return () => window.removeEventListener(GIGGY_VOICE_CHANGE, refresh);
  }, [language, unavailable, needsResolution, availability.version]);

  // Existing saved voices predate energy metadata. Refresh only their exact
  // matching ID, and never overwrite an explicit selection made meanwhile.
  useEffect(() => {
    if (!selected || selected.energy !== undefined || unavailable) return;
    const controller = new AbortController();
    const version = giggyReaderAvailabilityVersion(language);
    const { id, name } = selected;
    void listGiggyReaderVoices(name.slice(0, 80), 0, controller.signal, EMPTY, language).then(result => {
      const current = getGiggyReaderVoice(language);
      const refreshed = result.voices.find(v => v.id === id);
      if (!controller.signal.aborted && version === giggyReaderAvailabilityVersion(language) && current?.id === id && current.energy === undefined && refreshed?.energy !== undefined) selectGiggyReaderVoice(refreshed, language, false);
    }).catch(() => {});
    return () => controller.abort();
  }, [language, selected?.id, selected?.name, selected?.energy, unavailable]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      setOffset(0);
      setQuery(input.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [input, open]);
  useEffect(() => {
    if (!open || unavailable) return;
    const controller = new AbortController();
    const version = giggyReaderAvailabilityVersion(language);
    setLoading(true);
    setError(false);
    if (offset === 0) {
      setVoices([]);
      setNextOffset(null);
      if (listRef.current) listRef.current.scrollTop = 0;
    }
    void listGiggyReaderVoices(query, offset, controller.signal, filters, language).then(result => {
      if (controller.signal.aborted || version !== giggyReaderAvailabilityVersion(language)) return;
      setFacets(result.facets);
      setNextOffset(result.nextOffset);
      setVoices(prior => offset === 0 ? result.voices : [...prior, ...result.voices.filter(v => !prior.some(p => p.id === v.id))]);
      const previous = getGiggyReaderVoice(language);
      const refreshed = result.voices.find(v => v.id === previous?.id);
      if (refreshed) { selectGiggyReaderVoice(refreshed, language, false); setSelected(refreshed); }
    }, () => {
      if (!controller.signal.aborted && version === giggyReaderAvailabilityVersion(language)) {
        setError(true); setOpen(false); markGiggyReaderUnavailable(language);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [open, query, offset, filters, retry, language, unavailable]);
  useEffect(() => {
    if (!open || loading || error || nextOffset === null || !sentinelRef.current || !listRef.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setOffset(nextOffset);
    }, { root: listRef.current, rootMargin: '100px' });
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [open, loading, error, nextOffset]);

  useEffect(() => {
    if (!unavailable) return;
    setOpen(false);
    const controller = new AbortController();
    const version = availability.version;
    const immediate = retry !== handledRetry.current;
    handledRetry.current = retry;
    const timer = setTimeout(() => {
      setRecovering(true);
      void listGiggyReaderVoices('', 0, controller.signal, EMPTY, language).then(result => {
        if (controller.signal.aborted || !markGiggyReaderAvailable(language, version)) return;
        const stored = getGiggyReaderVoice(language);
        const refreshed = result.voices.find(v => v.id === stored?.id);
        if (refreshed) selectGiggyReaderVoice(refreshed, language, false);
        setError(false); setDefaultFailed(false);
      }, () => {
        if (!controller.signal.aborted && version === giggyReaderAvailabilityVersion(language)) markGiggyReaderUnavailable(language);
      }).finally(() => { if (!controller.signal.aborted) setRecovering(false); });
    }, immediate ? 0 : availability.delay);
    return () => { clearTimeout(timer); controller.abort(); setRecovering(false); };
  }, [unavailable, availability.version, availability.delay, retry, language]);

  const choose = (voice: GiggyReaderVoice | null) => {
    previewGeneration.current++;
    setPreviewActive(false);
    setPreviewLoading(false);
    setPreviewFailed(false);
    stop();
    if (!cloudHydrated) return;
    chooseGiggyReaderVoice(voice, language);
    updateL2(language, { speech: {...getL2(language).speech, readerVoiceId: voice?.id ?? null} });
    setSelected(getGiggyReaderSelection(language));
    setDefaultLoading(false); setDefaultFailed(false);
    setInput(''); setQuery(''); setOffset(0); setFiltersOpen(false);
    setOpen(false);
  };

  return <div className="min-w-0 w-full max-w-full space-y-3">
    <div className="space-y-2">
      <label className="sr-only" htmlFor="giggy-reader-voice">{t('reader_voice.selector')}</label>
      <Popover modal open={open} onOpenChange={value => {
        if (!value) { setInput(''); setQuery(''); setOffset(0); setFiltersOpen(false); }
        setOpen(value);
      }}>
        <PopoverTrigger asChild>
          <button type="button" id="giggy-reader-voice" role="combobox" disabled={unavailable} aria-expanded={open} aria-controls="giggy-voice-results" className="flex w-full min-w-0 items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-left hover:bg-muted/40 disabled:opacity-50 disabled:cursor-not-allowed">
            <VoiceAvatar voice={unavailable ? undefined : selected ?? undefined} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{!unavailable && selected ? selected.name : t(unavailable || selected === null ? 'reader_voice.system' : defaultLoading ? 'reader_voice.loading_default' : 'reader_voice.recommended')}</span>
              {!unavailable && selected && describeVoice(selected)}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="z-[70] flex max-h-[var(--radix-popover-content-available-height)] w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] flex-col p-2" onOpenAutoFocus={e => { e.preventDefault(); searchRef.current?.focus(); }}>
          <div className="flex gap-1.5">
            <SearchField ref={searchRef} type="search" aria-label={t('reader_voice.search_accessibility')} value={input} maxLength={80} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); listRef.current?.querySelector<HTMLElement>('[role="option"]')?.focus(); } }} onClear={() => setInput('')} clearLabel={t('reader_voice.clear_search')} placeholder={t('reader_voice.search')} wrapperClassName="flex-1 min-w-0" />
            <button type="button" aria-label={t('reader_voice.filter')} aria-expanded={filtersOpen} title={t('reader_voice.filter')} onClick={() => setFiltersOpen(v => !v)} className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border hover:bg-muted ${activeFilters ? 'text-primary' : 'text-muted-foreground'}`}>
              <SlidersHorizontal className="h-4 w-4" />
              {!!activeFilters && <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-[10px] text-primary-foreground">{activeFilters}</span>}
            </button>
          </div>
          {filtersOpen && <div className="space-y-2 border-b border-border py-2">
            {FILTER_KEYS.map(key => <label key={key} className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <span className="w-24 shrink-0">{t(FILTER_TITLES[key])}</span>
              <span className="relative min-w-0 flex-1"><select value={filters[key]} onChange={e => { setOffset(0); updateFilters({...filters, [key]: e.target.value}); }} className="w-full min-w-0 appearance-none rounded border border-border bg-background py-1.5 pl-2.5 pr-9 text-sm text-foreground">
                <option value="">{t('label.all')}</option>
                {facets[key].map(value => <option key={value} value={value}>{key==='energy'?t('reader_voice.energy_'+value):localize(value)}</option>)}
              </select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /></span>
            </label>)}
            {!!activeFilters && <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setOffset(0); updateFilters(EMPTY); }}>{t('action.clear_filters')}</button>}
          </div>}
          <div ref={listRef} id="giggy-voice-results" role="listbox" aria-label={t('reader_voice.results')} onWheel={event => event.stopPropagation()} onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            const options = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
            const index = options.indexOf(document.activeElement as HTMLElement);
            if (index < 0) return;
            e.preventDefault();
            const target = options[index + (e.key === 'ArrowDown' ? 1 : -1)];
            if (target) target.focus();
            else if (e.key === 'ArrowUp') searchRef.current?.focus();
          }} className="min-h-0 max-h-[min(17rem,40vh)] flex-1 overflow-y-auto overscroll-contain py-1">
            <button type="button" role="option" aria-selected={selected === null} onClick={() => choose(null)} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted">
              <VoiceAvatar /><span className="flex-1">{t('reader_voice.system')}</span>{selected === null && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </button>
            {voices.map(v => <button type="button" role="option" aria-selected={v.id === selected?.id} key={v.id} data-voice-id={v.id} onClick={() => choose(v)} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted focus-visible:bg-muted">
              <VoiceAvatar voice={v} /><span className="min-w-0 flex-1"><span className="block truncate text-sm">{v.name}{v.recommended ? ` (${t('label.suggested')})` : ''}</span>{describeVoice(v)}</span>
              {v.id === selected?.id && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </button>)}
            {loading && <p role="status" className="px-2 py-2 text-xs text-muted-foreground">{t('reader_voice.loading')}</p>}
            {error && <div className="px-2 py-2 text-xs text-muted-foreground">{t('reader_voice.unavailable')} <button type="button" className="text-primary underline" onClick={() => setRetry(n => n+1)}>{t('action.retry')}</button></div>}
            {!loading && !error && !voices.length && <p className="px-2 py-2 text-xs text-muted-foreground">{t('reader_voice.empty')}</p>}
            <div ref={sentinelRef} aria-hidden="true" className="h-px" />
          </div>
        </PopoverContent>
      </Popover>
    </div>
    {!unavailable && playbackUnavailable && selected && <p role="status" className="text-xs text-muted-foreground">{t(giggyReaderPlaybackLimited(language) ? readerSpeechLimitMessage(getGiggyReaderLimitError(language)?.limitReason) : 'reader_voice.playback_unavailable')} {giggyReaderGenerationLimited(language)&&t('reader_voice.quota_cached')} {!giggyReaderPlaybackLimited(language) && <button type="button" className="text-primary underline" onClick={() => clearGiggyReaderPlaybackCooldown(language)}>{t('action.retry')}</button>}</p>}
    {(unavailable || (defaultFailed && selected === undefined)) && <p role="status" className="text-xs text-muted-foreground">{t('reader_voice.unavailable')} <button type="button" disabled={recovering} className="text-primary underline disabled:opacity-50" onClick={() => setRetry(n => n + 1)}>{t(recovering ? 'reader_voice.loading' : 'action.retry')}</button></p>}
    <ReaderSpeechUsagePanel locale={locale} refreshKey={previewActive}/>
    {children}
    <div className="space-y-1.5">
      <button type="button" onClick={() => {
        if (previewActive || isSpeaking) {
          previewGeneration.current++;
          setPreviewActive(false); setPreviewLoading(false); stop(); return;
        }
        const generation = ++previewGeneration.current;
        const current = () => generation === previewGeneration.current;
        setPreviewActive(true);
        setPreviewLoading(true);
        setPreviewFailed(false);
        const finish = (failed: boolean) => {
          if (!current()) return;
          previewGeneration.current++;
          setPreviewActive(false); setPreviewLoading(false); setPreviewFailed(failed);
        };
        preview(() => finish(false), () => finish(true), value => {
          if (current()) setPreviewLoading(value);
        }, unavailable || (playbackUnavailable && !giggyReaderGenerationLimited(language)) || selected === null);
      }} aria-label={t(previewActive || isSpeaking ? 'reader_voice.stop_preview' : (unavailable || (playbackUnavailable && !giggyReaderGenerationLimited(language)) || selected === null) ? 'reader_voice.test_system' : 'reader_voice.test_cloud')} className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
        {previewLoading ? <span className="relative flex h-5 w-5 items-center justify-center" aria-hidden="true"><LoaderCircle className="absolute inset-0 h-5 w-5 motion-safe:animate-spin" /><Square className="h-2.5 w-2.5" /></span> : previewActive || isSpeaking ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        {t(previewLoading ? 'reader_voice.loading_preview' : previewActive || isSpeaking ? 'reader_voice.stop_preview' : (unavailable || (playbackUnavailable && !giggyReaderGenerationLimited(language)) || selected === null) ? 'reader_voice.test_system' : 'reader_voice.test_cloud')}
      </button>
      {previewFailed && <p role="status" className="text-xs text-muted-foreground">{t('reader_voice.preview_failed')}</p>}
    </div>
    <p className="text-xs text-muted-foreground">{t('reader_voice.notice')}</p>
  </div>;
}
