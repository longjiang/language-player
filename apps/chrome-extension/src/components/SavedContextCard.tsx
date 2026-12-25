/** SPEC-153: unified saved-context card. Provenance and navigation are
 * independent of sentence lookup; snippet-only contexts show no source row. */
import React, { useEffect, useRef, useState } from 'react';
import type { SavedWordContext, SavedSourceProvider } from '@langplayer/shared';
import { describeSavedWordSource, faviconUrl, formatSavedSourceDate, formatSavedSourceEpisode } from '@langplayer/shared';
import { BookOpen, NotebookPen, FileText, Image, Globe, Clapperboard, SourcePlay, Type, SourceChevronRight } from './Icons';
import { extensionSourceDestination, sourceTimeLabel } from '../saved-source';
import { t } from '../i18n';
import { extensionBookMetadata, legacySourceEligible, matchExtensionLegacySource } from '../legacy-source-inventory';
import { sentenceContaining } from '@langplayer/utils';

const icons: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  note: NotebookPen, epub: BookOpen, pdf: FileText, image: Image, web: Globe, youtube: SourcePlay, 'external-video': Clapperboard, text: Type,
};
const typeKeys: Record<string, string> = {
  note: 'sourceNote', image: 'sourceImage', web: 'sourceWeb', youtube: 'sourceVideo', 'external-video': 'sourceExternalVideo', text: 'sourceText',
};
const providers: Partial<Record<SavedSourceProvider, { name: string; file: string; color: string }>> = {
  netflix: { name: 'Netflix', file: 'netflix.svg', color: '#000000' },
  'prime-video': { name: 'Prime Video', file: 'prime-video-white.svg', color: '#1399e3' },
  'disney-plus': { name: 'Disney+', file: 'disney-plus-white.svg', color: '#07134a' },
};
const providerNames: Partial<Record<SavedSourceProvider, string>> = { hulu: 'Hulu', max: 'Max' };
function typeLabel(kind: string): string {
  return kind === 'epub' ? 'EPUB' : kind === 'pdf' ? 'PDF' : t(typeKeys[kind] || 'sourceText');
}
function ProviderMark({ provider }: { provider?: SavedSourceProvider }) {
  if (!provider) return null;
  const brand = providers[provider];
  if (!brand) return null;
  let src: string;
  try { src = chrome.runtime.getURL('src/platform-icons/' + brand.file); } catch { return null; }
  return <span className="lpv-source-provider" style={{ backgroundColor: brand.color }} aria-hidden="true">
    <img alt="" src={src} />
  </span>;
}
function HighlightForm({ text, form }: { text: string; form?: string }) {
  if (!form) return <>{text}</>;
  return <>{text.split(form).map((part, i, parts) => <React.Fragment key={i}>{part}{i < parts.length - 1 && <span className="lpv-dict-saved-hit">{form}</span>}</React.Fragment>)}</>;
}
function InteractiveSentence({ context, locale, onLookupWord }: {
  context: SavedWordContext; locale: string;
  onLookupWord?: (word: string, snippet: string, source: SavedWordContext) => void;
}) {
  const text = context.text || context.form;
  if (!onLookupWord) return <HighlightForm text={text} form={context.form} />;
  let segments: { segment: string; index: number; isWordLike?: boolean }[];
  try {
    const Segmenter = (Intl as unknown as { Segmenter: new (locale: string, options: { granularity: string }) => {
      segment: (text: string) => Iterable<{ segment: string; index: number; isWordLike?: boolean }>
    } }).Segmenter;
    segments = [...new Segmenter(locale, { granularity: 'word' }).segment(text)];
  } catch {
    segments = [...text.matchAll(/[\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+/gu)]
      .map(m => ({ segment: m[0], index: m.index ?? 0, isWordLike: /[\p{L}\p{N}]/u.test(m[0]) }));
  }
  const hits: number[] = []; const form = context.form;
  if (form) for (let offset = text.indexOf(form); offset !== -1; offset = text.indexOf(form, offset + form.length)) hits.push(offset);
  return <>{segments.map(s => {
    const marked = hits.some(start => s.index < start + form.length && s.index + s.segment.length > start);
    return s.isWordLike ? <button
      type="button" key={s.index} className={'lpv-saved-context-word' + (marked ? ' lpv-dict-saved-hit' : '')}
      onClick={event => {
        event.stopPropagation();
        onLookupWord(s.segment, sentenceContaining(text, s.index, locale) || text, context);
      }}>{s.segment}</button>
      : <React.Fragment key={s.index}>{s.segment}</React.Fragment>;
  })}</>;
}
export function SavedContextCard({ context, timestamp, wordId, l1Code, l2Code, glyphLang, onLookupWord, ownerId }: {
  context: SavedWordContext; timestamp: number; wordId: string; l1Code: string; l2Code: string; glyphLang: string; ownerId?: string | null;
  onLookupWord?: (word: string, snippet: string, source: SavedWordContext) => void;
}) {
  const [directOpen, setDirectOpen] = useState(false);
  const initialInfo = describeSavedWordSource(context);
  const matchKey = ownerId && legacySourceEligible(context) ? JSON.stringify([ownerId,l2Code,context.textTitle,context.readerKind]) : null;
  const [matched, setMatched] = useState<{key:string; match: Awaited<ReturnType<typeof matchExtensionLegacySource>>} | null>(null);
  useEffect(() => {
    let active = true;
    if (matchKey && ownerId) void matchExtensionLegacySource(context,ownerId,l2Code).then(match => {
      if (active) setMatched({key:matchKey,match});
    });
    return () => { active = false; };
  }, [matchKey, ownerId, l2Code]);
  const legacyMatch = matchKey && matched?.key === matchKey ? matched.match : null;
  const info = legacyMatch ? {...initialInfo, kind:legacyMatch.candidate.kind, showAttribution:true, title:initialInfo.title??context.textTitle, pageHint:legacyMatch.pageHint} : initialInfo;
  const Icon = icons[info.kind] || Type;
  const label = typeLabel(info.kind);
  const date = formatSavedSourceDate(timestamp);
  const destination = extensionSourceDestination(context, l1Code, l2Code, wordId, timestamp, !!legacyMatch);
  const cue = info.provider === 'netflix' ? undefined : sourceTimeLabel(context);
  const location = info.source?.location;
  const page = location?.kind === 'page' ? location.page : info.pageHint;
  const secondary = [label, info.provider ? providers[info.provider]?.name || providerNames[info.provider] : undefined, cue || (page ? t('sourcePage') + ' ' + page : undefined), date].filter(Boolean).join(' · ');
  const chapter = info.kind === 'epub' && location?.kind === 'epub' ? location.portable.chapterLabel : null;
  const external = info.kind === 'external-video';
  const episode = external ? formatSavedSourceEpisode(info.source) : '';
  const locator = external ? episode || cue : chapter || (page ? t('sourcePage') + ' ' + page : cue);
  const compactDetail = [locator,date].filter(Boolean).join(' · ');
  const videoId = info.source?.resource.kind === 'youtube' ? info.source.resource.videoId : context.youtube_id;
  const strongBook = info.source?.resource;
  const bookKey = ownerId && (strongBook&&(strongBook.kind==='epub'||strongBook.kind==='pdf')&&'sha256' in strongBook || legacyMatch?.candidate.kind==='epub'||legacyMatch?.candidate.coverFileId) ? JSON.stringify([ownerId,l2Code,strongBook,legacyMatch?.candidate.id,legacyMatch?.candidate.coverFileId]) : null;
  const [bookCover,setBookCover]=useState<{key:string;url:string|null;title?:string}|null>(null);
  const thumbRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let active=true, requested=false;
    if(!bookKey||!ownerId)return;
    const request=()=>{
      if(requested||!active)return;
      requested=true;
      void extensionBookMetadata(context,ownerId,l2Code).then(meta=>{if(active)setBookCover({key:bookKey,url:meta?.url??null,title:meta?.title});});
    };
    const thumb=thumbRef.current;
    if(!thumb||typeof IntersectionObserver==='undefined'){request();return()=>{active=false;};}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();request();}
    });
    observer.observe(thumb);
    return()=>{active=false;observer.disconnect();};
  },[bookKey,ownerId,l2Code]);
  const title=(bookKey&&bookCover?.key===bookKey?bookCover.title:undefined)||info.title||label;
  const thumb = info.kind === 'youtube' && videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? 'https://i.ytimg.com/vi/' + videoId + '/mqdefault.jpg' : bookKey&&bookCover?.key===bookKey?bookCover.url??undefined:undefined;
  const [failedThumb,setFailedThumb] = useState<string|null>(null);
  // Only the validated web source's hostname, never the actual article path,
  // query, fragment or private resource data. The site's own favicon is
  // optional and may fail, leaving the generic globe intact.
  let favicon: string | undefined;
  if (info.kind === 'web' && info.url) {
    try { favicon = faviconUrl(new URL(info.url).hostname); } catch { /* optional mark */ }
  }
  // External streaming time is an honest cue hint, not a guaranteed seek.
  // Only an exact verified player can apply a seek after the normal tab opens.
  const unavailable = !destination ? t('sourceUnavailable') : undefined;
  const handleSourceClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.stopPropagation();
    // Ordinary anchors handle all resources and unsupported/cue-less external
    // sources. A verified media ID may opt in to a best-effort seek on a new
    // tab; the extension background verifies the actual destination again.
    if (directOpen || !destination?.externalVideo || !destination.provider || !destination.mediaId ||
      destination.cueMs === undefined || destination.provider === 'netflix' ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setDirectOpen(true); // subsequent clicks fall back to the safe plain link
    chrome.runtime.sendMessage({
      action: 'openSavedSourceVideo',
      url: destination.url,
      provider: destination.provider,
      mediaId: destination.mediaId,
      cueMs: destination.cueMs,
    }).then(result => {
      if (!result?.opened) window.open(destination.url, '_blank', 'noopener,noreferrer');
    }).catch(() => { /* The ordinary link remains available for retry. */ });
  };
  const sentence = <div className="lpv-saved-context-text" dir="auto"><InteractiveSentence context={context} locale={l2Code} onLookupWord={onLookupWord} /></div>;
  // Snippets have just their interactive sentence. Resource contexts use
  // one compact horizontal row; source navigation never wraps word buttons.
  if (!info.showAttribution) return <div className="lpv-dict-saved-context-card" lang={glyphLang}>{sentence}</div>;
  const showThumb = !!thumb && failedThumb !== thumb;
  const titleContents = <>
    <span className="lpv-source-flow">
      {!showThumb && (external && info.provider && providers[info.provider] ? <ProviderMark provider={info.provider} /> : <Icon size={14} className="lpv-source-icon"/>)}
      {favicon && <img className="lpv-source-favicon" src={favicon} alt="" width={12} height={12} loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} />}
      <span className="lpv-source-title" dir="auto">{title}</span>
      {compactDetail && <> · <span className="lpv-source-detail">{compactDetail}</span></>}
      {unavailable && <> · <span className="lpv-source-status">{unavailable}</span></>}
    </span>
    {destination && <SourceChevronRight size={14} className="lpv-source-chevron"/>}
  </>;
  return <div className={'lpv-dict-saved-context-card' + (destination ? ' lpv-source-actionable' : '')} lang={glyphLang}>
    {sentence}
    <div className="lpv-saved-resource-row" ref={thumbRef}>
      {showThumb && <span className="lpv-source-thumb" aria-hidden="true">
        <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedThumb(thumb!)}/>
      </span>}
      <div className="lpv-source-body">
        {destination ? <a className="lpv-source-title-link" href={destination.url} target="_blank" rel="noopener noreferrer"
          title={[title,compactDetail].filter(Boolean).join(' · ')} aria-label={[t('sourceOpen'), title, compactDetail, secondary].filter(Boolean).join(' · ')}
          onClick={handleSourceClick}>{titleContents}</a>
          : <div className="lpv-source-title-link" title={[title,compactDetail,unavailable].filter(Boolean).join(' · ')} aria-label={[title,compactDetail,unavailable].filter(Boolean).join(' · ')}>{titleContents}</div>}
      </div>
    </div>
  </div>;
}
