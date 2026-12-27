'use client';

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SavedWordContext } from '@langplayer/shared';
import { buildPlaybackVideoFromContext, describeSavedWordSource, formatSavedSourceDate, formatSavedSourceEpisode, legacySavedSourceLabel, clipSavedContextEmphasis, savedContextDisplayForm, splitSavedContextEmphasis } from '@langplayer/shared';
import { ArrowUpRight, BookOpen, ChevronRight, Clapperboard, FileText, Globe, Image, LoaderCircle, NotebookPen, Play } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { SubsSearchPlaybackModal } from '@/components/video/subs-search-playback-modal';
import { youtubeThumbnail } from '@/lib/video-service';
import { getBookCover, peekBookCover, invalidateBookCover } from '@/lib/book-cover-session-cache';
import { shelfFileUrl, invalidateShelfFileUrl } from '@/lib/shelf-sync';
import { DashboardPreviewProvider, DashboardPreviewImage } from '@/components/dashboard/offline-preview';
import { prepareInternalSourcePath, resolveWebInternal, sourceOwner } from '@/lib/saved-source-navigation';

interface SavedWordSourceProps { context: SavedWordContext; date: number; className?: string; showDate?: boolean; review?:boolean; compactSentence?:string; occurrenceForm?:string; storedForms?:readonly string[] }
const icons = {note:NotebookPen, epub:BookOpen, pdf:FileText, image:Image, web:Globe, youtube:Play, 'external-video':Clapperboard};
const brand = {
  netflix: {file:'netflix.svg',bg:'#000',label:'Netflix'},
  'prime-video': {file:'prime-video-white.svg',bg:'#1399E3',label:'Prime Video'},
  'disney-plus': {file:'disney-plus-white.svg',bg:'#07134A',label:'Disney+'},
} as const;
const labelKey = {note:'title.notes_reader',epub:'title.epub_reader',image:'title.image_reader',web:'title.web_reader',youtube:'title.video','external-video':'title.video'} as const;

/** A single two-line metadata flow. Fit the title before truncating metadata;
 * the full title and metadata remain available to assistive technology. */
function SourceTextFlow({title,metadata,icons}:{title:string;metadata:string;icons:ReactNode}) {
  const ref=useRef<HTMLSpanElement>(null);
  const [visibleTitle,setVisibleTitle]=useState(title);
  useLayoutEffect(()=>{
    const node=ref.current;
    if(!node)return;
    let lastWidth=-1;
    const fit=()=>{
      const width=node.clientWidth;
      if(width<=0||width===lastWidth)return;
      lastWidth=width;
      // Measure the same inline flow in an inert copy, excluding any image
      // requests. The icon wrappers retain their declared dimensions.
      const probe=node.cloneNode(true) as HTMLSpanElement;
      probe.querySelectorAll('img').forEach(img=>img.removeAttribute('src'));
      probe.setAttribute('aria-hidden','true');
      Object.assign(probe.style,{position:'absolute',visibility:'hidden',pointerEvents:'none',width:width+'px',display:'block',maxHeight:'none',overflow:'visible',webkitLineClamp:'unset'});
      const titleNode=probe.querySelector('[data-source-title]');
      if(!titleNode)return;
      node.parentElement?.appendChild(probe);
      try{
        const limit=2*parseFloat(getComputedStyle(node).lineHeight)+1;
        if(!Number.isFinite(limit)){setVisibleTitle(title);return;}
        titleNode.textContent=title;
        if(probe.getBoundingClientRect().height<=limit){setVisibleTitle(title);return;}
        const units=Array.from(title);let low=0,high=units.length;
        while(low<high){const mid=Math.ceil((low+high)/2);titleNode.textContent=units.slice(0,mid).join('').trimEnd()+'…';if(probe.getBoundingClientRect().height<=limit)low=mid;else high=mid-1;}
        setVisibleTitle(units.slice(0,low).join('').trimEnd()+'…');
      }finally{probe.remove();}
    };
    fit();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(fit);observer.observe(node);
    return()=>observer.disconnect();
  },[title,metadata,icons]);
  const label=[title,metadata].filter(Boolean).join(' · ');
  return <span ref={ref} className="min-w-0 flex-1 text-xs leading-4 font-normal text-muted-foreground line-clamp-2 break-words" aria-label={label} title={label}>
    {icons}<span data-source-title>{visibleTitle}</span>{metadata&&<> · {metadata}</>}
  </span>;
}

/** The compact saved occurrence retains its two-line preview until explicitly
 * expanded. An unclamped probe remeasures the same styled literal spans. */
function CompactSavedContextSentence({text,form,lang}:{text:string;form:string;lang:string}) {
  const t=useT();
  const id=useId();
  const root=useRef<HTMLDivElement>(null);
  const ruler=useRef<HTMLDivElement>(null);
  const rulerText=useRef<HTMLSpanElement>(null);
  const rulerAction=useRef<HTMLSpanElement>(null);
  const [preview,setPreview]=useState<{length:number;fallback:boolean}|null>(null);
  const [expanded,setExpanded]=useState(false);
  const sentenceStyle='text-sm leading-snug font-normal italic text-foreground [overflow-wrap:anywhere]';
  const actionStyle='ms-1 inline-block max-w-full align-baseline text-sm leading-none not-italic font-medium text-highlight-foreground hover:underline [overflow-wrap:anywhere]';
  const more=t('action.show_more'),less=t('action.show_less');
  const runs=useMemo(()=>splitSavedContextEmphasis(text,form),[text,form]);
  useLayoutEffect(()=>{
    const box=ruler.current, content=rulerText.current, action=rulerAction.current, container=root.current;
    if(!box||!content||!action||!container)return;
    const write=(length?:number)=>{
      const visible=length===undefined?runs:clipSavedContextEmphasis(runs,length);
      content.replaceChildren(...visible.map(run=>{
        if(!run.emphasis)return document.createTextNode(run.text);
        const bold=document.createElement('b');
        bold.className='font-bold';bold.textContent=run.text;
        return bold;
      }));
      if(length!==undefined)content.append('…');
    };
    const measure=()=>{
      const lineHeight=parseFloat(getComputedStyle(box).lineHeight);
      if(!Number.isFinite(lineHeight)||lineHeight<=0||box.clientWidth===0)return;
      const limit=2*lineHeight+1;
      write();action.style.display='none';
      if(box.getBoundingClientRect().height<=limit){setPreview(null);setExpanded(false);return;}
      const characters=Array.from(text);
      let low=0,high=characters.length-1,best:number|null=null;
      action.style.removeProperty('display');
      while(low<=high){
        const middle=Math.floor((low+high)/2),length=characters.slice(0,middle).join('').trimEnd().length;
        write(length);
        if(box.getBoundingClientRect().height<=limit){best=length;low=middle+1;}else high=middle-1;
      }
      const next={length:best??0,fallback:best===null};
      setPreview(previous=>previous?.length===next.length&&previous.fallback===next.fallback?previous:next);
    };
    measure();
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(measure):undefined;
    observer?.observe(container);
    window.addEventListener('resize',measure);
    document.fonts?.addEventListener?.('loadingdone',measure);
    return()=>{
      observer?.disconnect();
      window.removeEventListener('resize',measure);
      document.fonts?.removeEventListener?.('loadingdone',measure);
    };
  },[runs,text,lang,more]);
  const collapsed=!expanded&&preview!==null;
  const visible=collapsed?clipSavedContextEmphasis(runs,preview.length):runs;
  return <div className="flex min-w-0 flex-col gap-1.5 pb-1">
    <span aria-hidden className="block h-px w-6 self-start bg-muted-foreground/40"/>
    <div ref={root} className="relative min-w-0">
      <p id={id} lang={lang} dir="auto" data-testid="compact-saved-context-sentence"
        className={sentenceStyle+(!expanded&&!preview?.fallback?' line-clamp-2':'')} title={text}>
        {visible.map((part,index)=>part.emphasis?<b key={index} className="font-bold">{part.text}</b>:<Fragment key={index}>{part.text}</Fragment>)}
        {collapsed&&'…'}
        {preview!==null&&<button type="button" aria-expanded={expanded} aria-controls={id} className={actionStyle}
          onClick={event=>{event.stopPropagation();setExpanded(value=>!value);}}>{expanded?less:more}</button>}
      </p>
      <div ref={ruler} aria-hidden="true" lang={lang} dir="auto" data-testid="compact-saved-context-probe"
        className={sentenceStyle+' invisible pointer-events-none absolute inset-x-0 top-0'}>
        <span ref={rulerText}/><span ref={rulerAction} className={actionStyle}>{more}</span>
      </div>
    </div>
  </div>;
}

export function SavedWordSource({context,date,className='',showDate=true,review=false,compactSentence,occurrenceForm,storedForms}:SavedWordSourceProps) {
  const { l1,l2 }=useLanguage();const t=useT();
  const {data:session,status}=useSession();
  const owner=sourceOwner(session);
  const info=useMemo(()=>describeSavedWordSource(context),[context]);
  const video=useMemo(()=>buildPlaybackVideoFromContext(context),[context]);
  const [playing,setPlaying]=useState(false);
  const [resolved,setResolved]=useState<Awaited<ReturnType<typeof resolveWebInternal>>>(null);
  const [pending,setPending]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const lastBookTap = useRef(-Infinity);
  const [cloudCover,setCloudCover]=useState<{owner:string;id:string;url:string}|null>(null);
  const [cloudImage,setCloudImage]=useState<{key:string;url:string|null;loading:boolean}|null>(null);
  const [failedThumb,setFailedThumb]=useState<string|null>(null);
  const [loadedThumb,setLoadedThumb]=useState<string|null>(null);
  const [failedCover,setFailedCover]=useState<string|null>(null);
  const [resolveKey,setResolveKey]=useState('');
  const legacyUnknown=info.kind==='text'&&context?.source===undefined&&!!context?.textTitle?.trim();
  const internal=['note','epub','pdf','image'].includes(info.kind)||legacyUnknown;
  const key=JSON.stringify([owner,l2.code,context?.source,context?.readerKind,context?.textTitle]);
  useEffect(()=>{
    let alive=true;
    setBlocked(false);setResolved(null);setResolveKey('');
    if((!info.showAttribution&&!legacyUnknown) || !internal || status==='loading') return;
    setPending(true);
    void resolveWebInternal(context,l2.code,owner).then(result=>{
      if(alive){setResolved(result);setResolveKey(key);}
    }).catch(()=>{if(alive)setResolveKey(key);}).finally(()=>{if(alive)setPending(false);});
    return()=>{alive=false;};
  },[context,info.showAttribution,legacyUnknown,internal,owner,l2.code,status,key]);
  const coverId=resolveKey===key&&(resolved?.kind==='epub'||resolved?.kind==='pdf')?resolved.coverFileId:undefined;
  useEffect(()=>{
    if(!coverId||owner==='anonymous'||resolved?.coverUrl||(!review&&compactSentence==null))return;
    let active=true;
    setFailedCover(null);
    void getBookCover(owner,coverId).then(url=>{if(active)setCloudCover({owner,id:coverId,url});},()=>{if(active)setFailedCover(JSON.stringify([owner,coverId]));});
    return()=>{active=false;};
  },[owner,coverId,resolved?.coverUrl,review,compactSentence==null]);
  const cloudImageId=resolveKey===key&&resolved?.kind==='image'&&resolved.cloudOnly&&owner!=='anonymous'?resolved.sha256:undefined;
  const cloudImageKey=JSON.stringify([owner,cloudImageId]);
  const imagePreview=cloudImage?.key===cloudImageKey?cloudImage:null;
  useEffect(()=>{
    if(!cloudImageId||(!review&&compactSentence==null))return;
    let active=true;
    setCloudImage({key:cloudImageKey,url:null,loading:true});
    void shelfFileUrl(cloudImageId,'image',owner).then(
      url=>{if(active)setCloudImage({key:cloudImageKey,url,loading:false});},
      ()=>{if(active)setCloudImage({key:cloudImageKey,url:null,loading:false});},
    );
    return()=>{active=false;};
  },[cloudImageId,cloudImageKey,owner,review,compactSentence==null]);
  const kind=legacyUnknown&&resolved&&resolveKey===key?resolved.kind:info.kind;
  const targetForm=compactSentence?savedContextDisplayForm(compactSentence,occurrenceForm,context.form,storedForms):'';
  const plainSentence=compactSentence&&<CompactSavedContextSentence
    key={JSON.stringify([compactSentence,targetForm,l2.code])}
    text={compactSentence} form={targetForm} lang={l2.code}/>;
  if(kind==='text'){
    const label=legacySavedSourceLabel(context);
    if(!label)return plainSentence||null;
    // Until an authorized unique resource matches, the stored label is all
    // we know. It never implies a book, page, date row or action.
    const row=<span className={`flex w-full min-w-0 items-center gap-1.5 text-xs leading-4 font-normal text-muted-foreground ${review?'rounded-lg bg-muted/50 p-2':''} ${className}`} title={label}>
      <FileText aria-hidden className="size-3.5 shrink-0"/>
      <span className="min-w-0 truncate">{label}</span>
    </span>;
    return compactSentence==null?row:<div className="flex min-w-0 flex-col gap-2 text-xs leading-4">{plainSentence}{row}</div>;
  }
  if(!info.showAttribution&&!legacyUnknown)return plainSentence||null;
  const Icon=icons[kind];
  const mark=info.provider && info.provider in brand ? brand[info.provider as keyof typeof brand]:undefined;
  const available=!!(internal && resolved && resolveKey===key);
  const busy=internal&&(pending||resolveKey!==key);
  const link=info.url&&kind==='web'&&info.source?.location?.kind==='web'&&info.source.location.fragment?
    info.url+'#'+info.source.location.fragment.replace(/^#/,""):info.url;
  const favicon=kind==='web'&&link ? (()=>{try{return `https://${new URL(link).hostname}/favicon.ico`;}catch{return null;}})():null;
  const sourceLabel=kind==='pdf'?'PDF':t(labelKey[kind]);
  const title=(kind==='epub'&&available?resolved?.displayTitle:undefined)??info.title??context.textTitle??sourceLabel;
  const dateText=showDate?formatSavedSourceDate(date):'';
  const pos=info.source?.location;
  const page=pos?.kind==='page'?pos.page:info.pageHint??resolved?.pageHint;
  const cue=pos?.kind==='cue'?pos.startMs/1000:context.starttime;
  const time=typeof cue==='number'&&Number.isFinite(cue)&&cue>=0 ? [Math.floor(cue/60),String(Math.floor(cue%60)).padStart(2,'0')].join(':'):'';
  const host=kind==='web'&&link?(()=>{try{return new URL(link).hostname;}catch{return '';}})():'';
  const place=page?String(page):pos?.kind==='epub'?pos.portable.chapterLabel??'':time||host;
  const thumb=(review||compactSentence!=null)&&(kind==='youtube'&&video&&/^[A-Za-z0-9_-]{11}$/.test(video.youtube_id)?youtubeThumbnail(video.youtube_id):available&&['epub','pdf','image'].includes(kind)?(resolved?.coverUrl??(coverId?(peekBookCover(owner,coverId)??(cloudCover?.owner===owner&&cloudCover.id===coverId?cloudCover.url:undefined)):undefined)):undefined);
  const showThumb=!!thumb&&failedThumb!==thumb;
  const thumbEligible=(review||compactSentence!=null)&&['epub','pdf','image','youtube'].includes(kind);
  const skeleton=thumbEligible&&((!thumb&&!!coverId&&failedCover!==JSON.stringify([owner,coverId]))||(showThumb&&loadedThumb!==thumb));
  const bookPlaceholder=thumbEligible&&(kind==='epub'||kind==='pdf')&&!showThumb&&!skeleton;
  const notePlaceholder=(review||compactSentence!=null)&&kind==='note';
  const imagePlaceholder=thumbEligible&&kind==='image'&&!showThumb&&!skeleton;
  const episode=formatSavedSourceEpisode(info.source);
  const displayPlace=kind==='external-video'?(info.provider==='netflix'?episode:time):place;
  const metadata=[displayPlace&&(page?t('msg.pdf_page',{page:String(page)}):displayPlace),dateText].filter(Boolean).join(' · ');
  const imageFallback=<span data-testid="saved-source-image-placeholder" className={`absolute inset-0 rounded ${imagePreview?.loading?'animate-pulse bg-muted-foreground/25':'bg-muted-foreground/15'}`}/>;
  const thumbnail=(showThumb||skeleton||bookPlaceholder||notePlaceholder||imagePlaceholder)?<span aria-hidden className={`relative flex h-8 shrink-0 items-center justify-center overflow-hidden rounded ${kind==='youtube'?'w-14':'w-6'} ${bookPlaceholder||notePlaceholder?'bg-muted':''}`}>
    {bookPlaceholder&&<BookOpen className="size-3.5 text-muted-foreground"/>}
    {notePlaceholder&&<NotebookPen className="size-3.5 text-muted-foreground"/>}
    {skeleton&&<span className="absolute inset-0 animate-pulse rounded bg-muted-foreground/25"/>}
    {imagePlaceholder&&(cloudImageId?<DashboardPreviewProvider owner={owner} l1={l1.code} l2={l2.code}>
      <DashboardPreviewImage key={cloudImageKey} id={`image-reader:${cloudImageId}`} src={imagePreview?.url??null}
        persist preferSaved className="absolute inset-0 h-full w-full object-contain" fallback={imageFallback}
        onMissing={()=>{if(imagePreview?.url)invalidateShelfFileUrl(owner,cloudImageId,'image',imagePreview.url);}}/>
    </DashboardPreviewProvider>:imageFallback)}
    {showThumb&&<img alt="" src={thumb || undefined} referrerPolicy="no-referrer" onLoad={()=>setLoadedThumb(thumb||null)} onError={()=>{setFailedThumb(thumb||null);if(coverId&&thumb)invalidateBookCover(owner,coverId,thumb);}} className={`absolute inset-0 h-full w-full object-contain ${loadedThumb===thumb?'opacity-100':'opacity-0'}`}/>}
  </span>:null;
  const layout=(row:ReactNode)=>compactSentence==null?row:<div className="flex min-w-0 flex-col gap-2 text-xs leading-4">{plainSentence}<div className="flex items-start gap-2">{thumbnail}<div className="flex min-w-0 flex-1 flex-col">{row}</div></div></div>;
  const inlineIcons=<>
    {!showThumb&&!skeleton&&!bookPlaceholder&&!notePlaceholder&&!imagePlaceholder&&!(kind==='external-video'&&mark)&&<Icon aria-hidden className="me-1 inline-block size-3.5 shrink-0 align-[-2px]" fill={kind==='youtube'?'currentColor':'none'}/>}
    <span className="sr-only">{sourceLabel}</span>
    {favicon&&<img src={favicon} alt="" loading="lazy" referrerPolicy="no-referrer" className="me-1 inline-block size-3.5 shrink-0 align-[-2px] object-contain" onError={e=>{e.currentTarget.hidden=true;}}/>}
    {mark&&<span className="me-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full align-[-3px]" style={{background:mark.bg}} title={mark.label}><img alt="" src={'/img/platforms/'+mark.file} className="max-h-3 max-w-[13px] object-contain"/><span className="sr-only">{mark.label}</span></span>}
  </>;
  const contents=<span className="flex w-full min-w-0 flex-1 items-center gap-2">
    {compactSentence==null&&thumbnail}
    {review?<span className="min-w-0 flex-1 text-xs leading-4 font-normal" title={[title,metadata].filter(Boolean).join(' · ')}>
      <span className="block truncate text-foreground">{inlineIcons}{title}</span>
      {metadata&&<span className="block truncate text-muted-foreground">{metadata}</span>}
    </span>:compactSentence!=null?<span className="flex min-w-0 flex-1 flex-col text-xs leading-4 font-normal text-muted-foreground" title={[title,metadata].filter(Boolean).join(' · ')} aria-label={[title,metadata].filter(Boolean).join(' · ')}>
      <span className="flex min-w-0 items-center">{inlineIcons}<span className="min-w-0 truncate font-normal">{title}</span>{(video||link||available)&&<ChevronRight aria-hidden className="ms-0.5 size-3.5 shrink-0 rtl:rotate-180"/>}</span>
      {metadata&&<span className="truncate font-normal">{metadata}</span>}
    </span>:<SourceTextFlow title={title} metadata={metadata} icons={inlineIcons}/>}
  </span>;
  const base='flex w-full max-w-full min-w-0 items-center gap-1.5 text-left text-xs leading-4 font-normal text-muted-foreground'+(review?' rounded-lg bg-muted/50 p-2':'');
  if(video)return layout(<><button type="button" className={base+' hover:text-foreground '+className} onClick={e=>{e.stopPropagation();setPlaying(true);}} title={title} aria-label={t('action.watch')+' '+[title,metadata].filter(Boolean).join(' · ')}>{contents}</button>
    <SubsSearchPlaybackModal videos={[video]} index={playing?0:null} onIndexChange={i=>setPlaying(i!==null)} highlightTerms={context.form?[context.form]:[]} autoplay={false}/>
  </>);
  if(link)return layout(<a href={link} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()} className={base+' hover:text-foreground '+className} aria-label={[title,metadata].filter(Boolean).join(' · ')}>{contents}{compactSentence==null&&<ArrowUpRight aria-hidden className={`h-4 w-4 shrink-0 ${review?'text-foreground':''}`}/>}</a>);
  if(available)return layout(<button type="button" className={base+' hover:text-foreground '+className} onClick={e=>{
    e.stopPropagation();
    const book = resolved?.kind === 'pdf' || resolved?.kind === 'epub';
    if (book && performance.now() - lastBookTap.current < 500) return;
    const path=prepareInternalSourcePath(resolved!,context,owner,l1.code,l2.code);
    if(!path){setBlocked(true);return;}
    // Synchronous user gesture; detach browser opener without losing access
    // to the result (noopener window.open returns null even on success).
    const newTab=window.open(book ? path : 'about:blank','_blank');
    if(!newTab){setBlocked(true);return;}
    newTab.opener=null;
    if (book) lastBookTap.current = performance.now();
    else newTab.location.replace(path);
    setBlocked(false);
  }} title={title} aria-label={[title,metadata].filter(Boolean).join(' · ')}>{contents}{compactSentence==null&&<ChevronRight aria-hidden className={`h-4 w-4 shrink-0 rtl:rotate-180 ${review?'text-foreground':''}`}/>}{blocked&&<span role="status">{t('msg.saved_source_unavailable')}</span>}</button>);
  return layout(<span className={base+' '+className}>{contents}{busy&&<LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin"/>}</span>);
}
