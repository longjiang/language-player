import React, { useCallback, useEffect, useRef, useState } from 'react';
import { baseCode, buildSentenceMap, sentenceIndexAt } from '@langplayer/utils';
import { useTranslationOwner } from '../translation-auth';
import {translateExtensionBatch} from '../translation-batch';
import {useTranslationVisibility} from '../use-translation-visibility';
import { log, logwarn, t } from '../i18n';
import { Button } from './ui/button';
import { Ellipsis } from './Icons';
import { applySpeechToUtterance, loadSpeechSettings } from '../extension-settings';

interface PageBlock {
  id: string;
  text: string;
  href?: string | null;
}

interface PageLookup {
  blockId?: string | null;
  token?: { text?: string };
  /** SPEC-135 EXT-18: offset/index of the looked-up token inside its block. */
  tokenOffset?: number | null;
  sentenceIndex?: number;
}

type TranslationStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

interface PageTranslationPanelProps {
  tabId: number | null;
  l1Code: string;
  l2Code: string;
  pageUrl?: string;
  lookup?: PageLookup | null;
  /** SPEC-135 EXT-18: open the line-explanation surface for a block. */
  onExplainBlock?: (text: string) => void;
  onRequireLogin?:()=>void;
  active?:boolean;
}

const TRANSLATION_BATCH_SIZE = 5;
const RETRY_DELAY_MS = 80;

function skeletonWidths(text: string): number[] {
  const lineCount = Math.max(1, Math.min(8, Math.ceil(text.length / 48)));
  return Array.from({ length: lineCount }, (_, index) => {
    if (index === lineCount - 1) return 38 + ((text.length * 7) % 38);
    return 72 + ((text.length * (index + 3)) % 25);
  });
}

/**
 * Side-panel page translation. Source text stays on the webpage; this panel
 * renders only translated blocks. IntersectionObserver queues only blocks
 * currently visible in this scroll container, while every block gets a
 * length-proportional skeleton so unloaded content still has stable layout.
 */
export const PageTranslationPanel: React.FC<PageTranslationPanelProps> = ({
  tabId,
  l1Code,
  l2Code,
  pageUrl,
  lookup,
  onExplainBlock,onRequireLogin,active=true,
}) => {
  const [blocks, setBlocks] = useState<PageBlock[]>([]);
  const [status, setStatus] = useState<TranslationStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [translated, setTranslated] = useState<Map<string, string>>(new Map());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(null);
  /** SPEC-135 EXT-18: which block's "…" action menu is open (one at a time). */
  const [menuBlockId, setMenuBlockId] = useState<string | null>(null);
  /** Per-block active-sentence state used to highlight the translation SENTENCE
   *  on token click. Keyed by the rendered block id (a whole paragraph block). */
  const [activeHover, setActiveHover] = useState<Record<string, { tokenOffset?: number | null; sentenceIndex: number }>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const blockElements = useRef(new Map<string, HTMLElement>());
  const blocksRef = useRef<PageBlock[]>([]);
  const translatedRef = useRef(new Map<string, string>());
  const queueRef = useRef<string[]>([]);
  const inFlightRef = useRef(new Set<string>());
  const visibleRef=useRef(new Set<string>());
  const failedRef=useRef(new Set<string>());
  const controllerRef=useRef<AbortController|null>(null);
  const scheduleRef=useRef<()=>void>(()=>{});
  const flushTimerRef = useRef<number | null>(null);
  const requestGenerationRef = useRef(0);
  const translateBlocksRef = useRef<(ids: string[], generation: number) => void>(() => {});

  // Translating a language into itself is meaningless (l1 === l2) — disable
  // page translation entirely in that case.
  const owner=useTranslationOwner();
  const visible=useTranslationVisibility();
  const enabled=!!owner&&active&&visible;
  const enabledRef=useRef(enabled);enabledRef.current=enabled;
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const loadedOwner=useRef<string|null>(null);
  const canTranslate = baseCode(l1Code) !== baseCode(l2Code);

  useEffect(() => {
    if (!canTranslate) return;
    log('[PAGE] panel status', { status, error, blocks: blocks.length, l1Code, l2Code, hasPageUrl: !!pageUrl });
  }, [status, error, blocks.length, canTranslate, l1Code, l2Code, pageUrl]);

  const loadSnapshot = useCallback(async () => {
    if(!owner)return;
    loadedOwner.current=owner;
    const generation = ++requestGenerationRef.current;
    setStatus('loading');
    setError(null);
    setBlocks([]);
    blocksRef.current = [];
    setTranslated(new Map());
    translatedRef.current = new Map();
    setPending(new Set());
    setFailed(new Set());
    setActiveHover({});
    queueRef.current = [];
    inFlightRef.current.clear();
    visibleRef.current.clear();failedRef.current.clear();
    controllerRef.current?.abort();controllerRef.current=null;
    if(flushTimerRef.current!==null)window.clearTimeout(flushTimerRef.current);
    flushTimerRef.current=null;

    if (!tabId) {
      setStatus('error');
      setError(t('pageUnavailable'));
      logwarn('[PAGE] translation snapshot skipped: no active tab');
      return;
    }

    try {
      let response: any = null;
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        try {
          response = await chrome.tabs.sendMessage(tabId, { action: 'getPageTranslationSnapshot' });
        } catch (sendErr: any) {
          // No content script is running on this tab (e.g. the tab predates a
          // reload of the extension, or the page isn't a supported one). The
          // message channel has no receiver, so retrying is pointless — the
          // outer catch turns this into a friendly error, not Chrome's raw
          // "Could not establish connection. Receiving end does not exist."
          logwarn('[PAGE] no content script on tab for translation snapshot', {
            tabId,
            generation,
            message: sendErr?.message,
            name: sendErr?.name,
          });
          break;
        }
        if (response?.ok || response?.error !== 'page translation is not active') break;
        // The page content script reports the lifecycle is not active (its
        // panelOpen/enabled state was lost, e.g. the tab navigated and the
        // background hasn't re-asserted panel-open yet). Re-assert the
        // page-translation lifecycle — the same message the tab switch sends —
        // so a retry recovers instead of spinning on "not active".
        if (attempt === 1) {
          try {
            await chrome.tabs.sendMessage(tabId, { action: 'pageTranslationVisibility', open: true });
          } catch {}
        }
        await new Promise((resolve) => window.setTimeout(resolve, RETRY_DELAY_MS));
      }
      if (ownerRef.current!==owner||generation !== requestGenerationRef.current) return;
      if (!response?.ok) throw new Error(response?.error || t('pageUnavailable'));
      const nextBlocks = Array.isArray(response.blocks) ? response.blocks : [];
      blocksRef.current = nextBlocks;
      setBlocks(nextBlocks);
      setStatus(nextBlocks.length > 0 ? 'ready' : 'empty');
    } catch (err: any) {
      if (ownerRef.current!==owner||generation !== requestGenerationRef.current) return;
      setStatus('error');
      // Never surface internal protocol tokens (e.g. "page translation is not
      // active") or Chrome's generic "Could not establish connection. Receiving
      // end does not exist." — map both to a friendly, translated message.
      const raw = err?.message || '';
      const friendly = raw === 'page translation is not active'
        || /Receiving end does not exist/i.test(raw)
        ? t('pageUnavailable')
        : (raw || t('pageUnavailable'));
      setError(friendly);
      logwarn('[PAGE] translation snapshot failed', {
        generation,
        message: raw,
        name: err?.name,
      });
    }
  }, [l1Code, l2Code, pageUrl, tabId,owner]);

  useEffect(() => {
    if (!canTranslate||!owner) return;
    loadSnapshot();
    return () => {
      requestGenerationRef.current += 1;
      if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current=null;
      queueRef.current = [];
      inFlightRef.current.clear();
      visibleRef.current.clear();failedRef.current.clear();
      controllerRef.current?.abort();controllerRef.current=null;
    };
  }, [canTranslate, loadSnapshot,owner]);

  const translateBlocks = useCallback(async (ids: string[], generation: number) => {
    if(!owner||!enabledRef.current||ownerRef.current!==owner||generation!==requestGenerationRef.current||inFlightRef.current.size)return;
    const selected=ids
      .filter(id=>visibleRef.current.has(id)&&!translatedRef.current.has(id)&&!failedRef.current.has(id))
      .map(id=>blocksRef.current.find(block=>block.id===id))
      .filter((block):block is PageBlock=>!!block);
    if(!selected.length){setPending(current=>{const next=new Set(current);ids.forEach(id=>next.delete(id));return next;});scheduleRef.current();return;}
    const controller=new AbortController();controllerRef.current=controller;
    selected.forEach(block=>inFlightRef.current.add(block.id));
    try{
      const values=await translateExtensionBatch(owner,selected.map(block=>block.text),l1Code,l2Code,'reader',controller.signal);
      if(controller.signal.aborted||ownerRef.current!==owner||generation!==requestGenerationRef.current||!enabledRef.current)return;
      if(values.length!==selected.length)throw new Error('Incomplete translation');
      const next=new Map(translatedRef.current);
      selected.forEach((block,index)=>next.set(block.id,values[index]!));
      translatedRef.current=next;setTranslated(next);
    }catch(err:any){
      if(controller.signal.aborted||ownerRef.current!==owner||generation!==requestGenerationRef.current)return;
      selected.forEach(block=>failedRef.current.add(block.id));
      setFailed(new Set(failedRef.current));
    }finally{
      if(controllerRef.current===controller&&generation===requestGenerationRef.current&&ownerRef.current===owner){
        controllerRef.current=null;
        selected.forEach(block=>inFlightRef.current.delete(block.id));
        setPending(current=>{
          const next=new Set(current);selected.forEach(block=>next.delete(block.id));return next;
        });
        scheduleRef.current();
      }
    }
  },[l1Code,l2Code,owner]);

  translateBlocksRef.current=translateBlocks;
  const schedule=useCallback(()=>{
    if(!enabledRef.current||inFlightRef.current.size||flushTimerRef.current!==null||!queueRef.current.length)return;
    flushTimerRef.current=window.setTimeout(()=>{
      flushTimerRef.current=null;
      if(!enabledRef.current||inFlightRef.current.size)return;
      const ids=queueRef.current.splice(0,TRANSLATION_BATCH_SIZE);
      const visible=ids.filter(id=>visibleRef.current.has(id));
      if(visible.length)void translateBlocksRef.current(visible,requestGenerationRef.current);
      else scheduleRef.current();
    },60);
  },[]);
  scheduleRef.current=schedule;
  const queueBlock=useCallback((id:string,retry=false)=>{
    if(!owner||!enabledRef.current||ownerRef.current!==owner||!visibleRef.current.has(id))return;
    if(retry){failedRef.current.delete(id);setFailed(new Set(failedRef.current));}
    if(translatedRef.current.has(id)||failedRef.current.has(id)||inFlightRef.current.has(id)||queueRef.current.includes(id))return;
    queueRef.current.push(id);
    setPending(current=>new Set(current).add(id));
    schedule();
  },[owner,schedule]);

  useEffect(()=>{
    if(!enabled){
      if(flushTimerRef.current!==null)window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current=null;queueRef.current=[];
      controllerRef.current?.abort();controllerRef.current=null;inFlightRef.current.clear();
      setPending(new Set());
    }else visibleRef.current.forEach(id=>queueBlock(id));
  },[enabled,queueBlock]);

  useEffect(()=>{
    const root=scrollRef.current;
    if(!root||!blocks.length)return;
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const id=(entry.target as HTMLElement).dataset.blockId;if(!id)continue;
        if(entry.isIntersecting){visibleRef.current.add(id);queueBlock(id);}
        else{
          visibleRef.current.delete(id);
          queueRef.current=queueRef.current.filter(value=>value!==id);
          if(!inFlightRef.current.has(id))setPending(current=>{const next=new Set(current);next.delete(id);return next;});
        }
      }
    },{root,rootMargin:'0px'});
    blockElements.current.forEach(element=>observer.observe(element));
    return ()=>observer.disconnect();
  },[blocks,queueBlock]);

  // SPEC-135 EXT-18: hovering a source token highlights the translation
  // sentence that contains it (web reader parity); leaving the token clears it.
  useEffect(() => {
    const onMessage = (message: any) => {
      if (message?.action === 'pageTokenHover') {
        const { blockId, sentenceIndex } = message.payload || {};
        if (!blockId) return;
        setActiveHover({ [blockId]: { tokenOffset: null, sentenceIndex: typeof sentenceIndex === 'number' ? sentenceIndex : 0 } });
      } else if (message?.action === 'pageTokenHoverEnd') {
        setActiveHover({});
      }
    };
    try { chrome.runtime.onMessage.addListener(onMessage); } catch { /* not an extension page */ }
    return () => { try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* ignore */ } };
  }, []);

  // Close the per-block action menu on an outside click or Escape.
  useEffect(() => {
    if (!menuBlockId) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest?.('.lpv-page-block-menu')) return;
      setMenuBlockId(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuBlockId(null);
    };
    document.addEventListener('mousedown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuBlockId]);

  const copyBlock = useCallback((text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
  }, []);

  const speakBlock = useCallback((text: string) => {
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      speechSynthesis.cancel();
      void loadSpeechSettings().then((speech) => {
        applySpeechToUtterance(utterance, l2Code, speech);
        speechSynthesis.speak(utterance);
      });
    } catch (err) {
      logwarn('[PAGE] block speak failed', err);
    }
  }, [l2Code]);

  useEffect(() => {
    const blockId = lookup?.blockId;
    if (!blockId) return;
    const element = blockElements.current.get(blockId);
    if (!element) {
      logwarn('[PAGE] lookup target is not in translation snapshot', {
        blockId,
        token: lookup?.token?.text,
        blocks: blocks.length,
      });
      return;
    }
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Keep the current-line marker on the block the learner is reading until
    // they tap a different token (matching the subtitles active-cue behavior,
    // which does not auto-clear). No timer here — a clear would make the
    // indicator flash in and out.
    setHighlightedBlockId(blockId);
    // Also highlight the translation SENTENCE containing the looked-up token, so
    // a click keeps both block + sentence emphasis (apps/web reader parity).
    setActiveHover({ [blockId]: { tokenOffset: lookup?.tokenOffset ?? null, sentenceIndex: lookup?.sentenceIndex ?? 0 } });
  }, [blocks, lookup?.blockId, lookup?.token?.text, lookup?.sentenceIndex]);

  // Render a block's translation as sentence spans so the SENTENCE containing a
  // clicked source token can be highlighted (matches apps/web's SegmentedTranslation).
  // Falls back to a plain paragraph when there's no active token or the alignment fails.
  const renderTranslationValue = (block: PageBlock, value: string) => {
    const hoverInfo = activeHover[block.id];
    if (!hoverInfo) return <p className="lpv-page-translation-result">{value}</p>;
    const map = buildSentenceMap(block.text, value);
    if (!map) return <p className="lpv-page-translation-result">{value}</p>;
    let activePair = -1;
    if (hoverInfo.tokenOffset != null) {
      const idx = sentenceIndexAt(map, hoverInfo.tokenOffset);
      activePair = idx != null ? idx : -1;
    } else {
      activePair = Math.min(Math.max(0, hoverInfo.sentenceIndex), map.pairs.length - 1);
    }
    const pair = activePair >= 0 ? map.pairs[activePair] : undefined;
    const activeTrIndex = pair ? map.tr.findIndex((seg) => seg.start === pair.tr.start) : -1;
    return (
      <p className="lpv-page-translation-result">
        {map.tr.map((seg, i) => (
          <span
            key={i}
            className={i === activeTrIndex ? 'lpv-page-translation-sentence is-active' : 'lpv-page-translation-sentence'}
          >
            {value.slice(seg.start, seg.end)}
          </span>
        ))}
      </p>
    );
  };

  if (!owner) return <div className="lpv-ui-empty-state"><Button variant="outline" size="sm" onClick={onRequireLogin}>{t('login')}</Button></div>;
  if(loadedOwner.current!==owner)return null;
  if (!canTranslate) {
    // l1 === l2: translating a page into its own language is meaningless.
    return <div className="lpv-ui-empty-state" role="status"><p>{t('pageUnavailable')}</p></div>;
  }
  if (status === 'loading' || status === 'idle') {
    return <div className="lpv-ui-empty-state" role="status" aria-live="polite"><span className="lpv-ui-spinner" aria-hidden="true" /><p>{t('loadingSubtitles')}</p></div>;
  }
  if (status === 'error') {
    return <div className="lpv-ui-empty-state" role="alert"><p>{error || t('pageUnavailable')}</p><Button variant="outline" size="sm" onClick={loadSnapshot}>{t('retry')}</Button></div>;
  }
  if (status === 'empty') {
    return <div className="lpv-ui-empty-state" role="status"><p>{t('noReadableContent')}</p><Button variant="outline" size="sm" onClick={loadSnapshot}>{t('retry')}</Button></div>;
  }

  return (
    <div ref={scrollRef} className="lpv-page-translation-scroll" role="region" aria-label={t('pageTranslation')}>
      {blocks.map((block) => {
        const isPending = pending.has(block.id);
        const hasFailed = failed.has(block.id);
        const value = translated.get(block.id);
        return (
          <article
            key={block.id}
            data-block-id={block.id}
            ref={(element) => {
              if (element) blockElements.current.set(block.id, element);
              else blockElements.current.delete(block.id);
            }}
            className={`lpv-page-translation-block ${highlightedBlockId === block.id ? 'is-highlighted' : ''}`}
          >
            {/* SPEC-135 EXT-18: per-block actions tucked into a "…" menu beside
                the translation so the text stays uncluttered. */}
            <div className="lpv-page-block-menu">
              <button
                type="button"
                className="lpv-page-block-menu-trigger"
                aria-haspopup="menu"
                aria-expanded={menuBlockId === block.id}
                aria-label={t('actions')}
                title={t('actions')}
                onClick={(event) => {
                  event.stopPropagation();
                  setMenuBlockId((current) => (current === block.id ? null : block.id));
                }}
              >
                <Ellipsis size={14} />
              </button>
              {menuBlockId === block.id && (
                <div className="lpv-page-block-menu-dropdown" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { copyBlock(block.text); setMenuBlockId(null); }}
                  >{t('copy')}</button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { speakBlock(block.text); setMenuBlockId(null); }}
                  >{t('speak')}</button>
                  {onExplainBlock && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { onExplainBlock(block.text); setMenuBlockId(null); }}
                    >{t('explain')}</button>
                  )}
                </div>
              )}
            </div>
            {value ? (
              renderTranslationValue(block, value)
            ) : hasFailed ? (
              <div className="lpv-page-translation-failed">
                <p>{t('failedToLoadSubtitles')}</p>
                <button className="lpv-page-translation-retry" onClick={() => queueBlock(block.id,true)}>{t('retry')}</button>
              </div>
            ) : (
              <div className="lpv-page-translation-skeleton" aria-busy={isPending || undefined} aria-label={isPending ? t('translating') : undefined}>
                {skeletonWidths(block.text).map((width, index) => (
                  <span key={index} style={{ width: `${width}%` }} />
                ))}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
};
