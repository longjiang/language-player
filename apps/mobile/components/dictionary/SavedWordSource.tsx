import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image as RasterImage, Linking, Alert } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useColorScheme } from 'nativewind';
import { Pressable } from '@/components/ui/pressable';
import { Clapperboard, NotebookPen, BookOpen, Play, Image, FileText, Globe, Type, ChevronRight, ArrowUpRight, LoaderCircle, Bookmark } from 'lucide-react-native';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { buildPlaybackVideoFromContext, describeSavedWordSource, legacySavedSourceLabel, formatSavedSourceDate, formatSavedSourceEpisode, semanticColorsForMobile } from '@langplayer/shared';
import type { SavedWordContext } from '@langplayer/shared';
import { SubsSearchPlaybackModal } from '@/components/video/SubsSearchPlaybackModal';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { loadSavedSourceCandidates } from '@/lib/saved-source-candidates';
import { formatSavedSourceMetadataLine } from '@/lib/saved-source-flow';
import { getBookCover } from '@/lib/book-cover-cache';
import { getGalleryPreview, discardGalleryPreview } from '@/lib/image-gallery-preview-cache';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { enqueueSavedSourceIntent, resolveMobileDestination, type ReaderDestination } from '@/lib/saved-source-navigation';

const providerMarks = {
  netflix: {asset:require('@/assets/source-providers/netflix.png'), color:'#000000', label:'Netflix', width:15},
  'prime-video': {asset:require('@/assets/source-providers/prime-video-white.png'),color:'#1399E3',label:'Prime Video',width:21},
  'disney-plus': {asset:require('@/assets/source-providers/disney-plus-white.png'),color:'#07134A',label:'Disney+',width:21},
} as const;
function providerMark(provider?:string){
  if(!provider || !(provider in providerMarks))return null;
  return providerMarks[provider as keyof typeof providerMarks];
}
function providerName(provider?:string){
  return providerMark(provider)?.label ?? (provider==='hulu'?'Hulu':provider==='max'?'Max':null);
}
export function ReaderSourceIcon({ kind }: { kind?: SavedWordContext['readerKind'] | 'youtube' | 'external-video' | 'text' }) {
  const Icon = kind === 'image' ? Image : kind === 'epub' ? BookOpen
    : kind === 'web' ? Globe : kind === 'note' ? NotebookPen : kind === 'pdf' ? FileText
    : kind === 'youtube' ? Play : kind === 'external-video' ? Clapperboard : Type;
  return <Icon size={16} color={ICON_MUTED} fill={kind==='youtube'?ICON_MUTED:'none'} strokeWidth={1.8} />;
}
export function SavedContextCaption(){
  const t=useT();
  return <View className="mb-1 flex-row items-center gap-1" accessible accessibilityLabel={t('label.context_sentence')}>
    <Bookmark size={12} color={ICON_MUTED} />
    <Text className="text-xs text-muted-foreground">{t('label.context_sentence')}</Text>
  </View>;
}

interface SavedWordSourceProps {
  context?: SavedWordContext | null;
  date?: number;
  locale?: string;
  review?: boolean;
  compactSentence?: React.ReactNode;
}

/** SPEC-153: one unboxed attribution row, independent of token lookup. */
export function SavedWordSource({ context, date, locale='en', review=false, compactSentence }: SavedWordSourceProps) {
  const compact=compactSentence!==undefined;
  const {colorScheme}=useColorScheme();
  const reviewColors=semanticColorsForMobile(colorScheme==='dark'?'dark':'light');
  const t=useT();
  const { user }=useAuth();
  const { l2Lang }=useLanguage();
  const owner=user?.id;
  const [playing,setPlaying]=useState(false);
  const [resolved,setResolved]=useState<{key:string;value:ReaderDestination|null}|null>(null);
  const [pending,setPending]=useState(false);
  const [resolving,setResolving]=useState(false);
  const [failed,setFailed]=useState(false);
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const actionRef=useRef(0);
  const openingBook = useRef(false);
  useFocusEffect(React.useCallback(() => { openingBook.current = false; }, []));
  const source=useMemo(()=>describeSavedWordSource(context),[context]);
  const playbackVideo=useMemo(()=>buildPlaybackVideoFromContext(context),[context]);
  const [preview,setPreview]=useState<{key:string;uri:string|null;loading:boolean;cachedImageSha?:string}|null>(null);
  const [decoded,setDecoded]=useState<{key:string;uri:string}|null>(null);
  const [faviconFailed,setFaviconFailed]=useState(false);
  useEffect(()=>setFaviconFailed(false),[source.url]);
  const favicon=source.kind==='web'&&source.url?(()=>{try{const u=new URL(source.url!);return u.protocol==='https:'||u.protocol==='http:'?'https://'+u.hostname+'/favicon.ico':null;}catch{return null;}})():null;
  const legacyUnknown=source.kind==='text'&&!context?.source&&!!context?.textTitle&&!context?.youtube_id&&!context?.videoTitle;
  const local=legacyUnknown||source.kind==='note'||source.kind==='epub'||source.kind==='pdf'||source.kind==='image';
  const serializedCtx=JSON.stringify(context??null);
  const resolutionKey=JSON.stringify([owner,l2Lang.code,serializedCtx]);
  const destination=resolved?.key===resolutionKey?resolved.value:null;
  // A reused card or changed owner must not display the previous source's bytes.
  const previewKey=JSON.stringify([resolutionKey,review,compact,destination]);
  const previewKeyRef=useRef(previewKey);previewKeyRef.current=previewKey;
  const currentPreview=preview?.key===previewKey?preview:null;
  const thumb=currentPreview?.uri??null;
  const thumbLoading=currentPreview?.loading??false;
  const loadedThumb=decoded?.key===previewKey?decoded.uri:null;
  const contextRef=useRef(context);contextRef.current=context;
  // Resolve metadata, not bytes. An explicitly identified or legacy-unique
  // resource can link; ambiguous or missing titles remain informational.
  useEffect(()=>{
    let alive=true;
    setPlaying(false);setPending(false);setFailed(false);setResolved(null);
    ++actionRef.current;
    if(!owner||!local||!contextRef.current){setResolving(false);return;}
    const ctx=contextRef.current;
    setResolving(true);
    void loadSavedSourceCandidates(ctx,owner,l2Lang.code).then(candidates=>{
      if(alive && ownerRef.current===owner){setResolved({key:resolutionKey,value:resolveMobileDestination(ctx,candidates)});setResolving(false);}
    }).catch(()=>{if(alive){setResolving(false);setFailed(true);}});
    return ()=>{alive=false;++actionRef.current;};
  },[serializedCtx,owner,l2Lang.code,local,resolutionKey]);
  useEffect(()=>{
    let active=true;
    function show(uri:string|null,loading=false,cachedImageSha?:string){
      if(active&&ownerRef.current===owner&&previewKeyRef.current===previewKey)setPreview({key:previewKey,uri,loading,cachedImageSha});
    }
    show(null);setDecoded(null);
    if(!review&&!compact)return;
    // Notes have a static glyph, never a fetched or loading thumbnail.
    if(source.kind==='note'||destination?.kind==='note')return;
    if(source.kind==='youtube'){
      const r=source.source?.resource;
      const id=r?.kind==='youtube'?r.videoId:contextRef.current?.youtube_id;
      if(id&&/^[a-zA-Z0-9_-]{11}$/.test(id))show(videoCoverUrl(id));
    }else if(destination?.coverUri)show(destination.coverUri);
    else if(destination?.kind==='image'&&destination.cloud&&destination.sha256){
      // Online-only image rows have a stable image SHA, not an ebook cover ID.
      // Reuse the bounded owner-private gallery cache (no gallery entry or OCR).
      const sha=destination.sha256;
      show(null,true);
      void getGalleryPreview(owner,sha).then(uri=>show(uri,false,uri?sha:undefined),()=>show(null));
    }else if(destination?.coverFileId){show(null,true);void getBookCover(owner,destination.coverFileId).then(uri=>show(uri),()=>show(null));}
    return()=>{active=false;};
  },[review,compact,owner,destination,source.kind,serializedCtx,previewKey]);
  // SPEC-153: a legacy untyped title is not evidence of a resource, but it
  // remains useful provenance. While lookup is pending or unresolved, show
  // only the original label; a unique authorized destination uses normal UI.
  const legacyLabel=legacySavedSourceLabel(context);
  if(legacyLabel&&!destination){
    const labelRow=<View className="flex-row items-center gap-1" testID="legacy-saved-source-label">
      <View accessibilityElementsHidden importantForAccessibility="no"><FileText size={16} color={reviewColors.mutedForeground} strokeWidth={1.8}/></View>
      <Text className="min-w-0 shrink text-xs font-normal text-muted-foreground" numberOfLines={1} ellipsizeMode="tail" accessibilityLabel={legacyLabel}>{legacyLabel}</Text>
    </View>;
    return compact?<View className="mt-2.5 gap-3">{compactSentence}{labelRow}</View>:
      <View className={review?"mt-2 rounded-lg bg-muted/50 p-2":"mt-2"}>{labelRow}</View>;
  }
  if(!context || (!source.showAttribution&&!destination))return compact?<View className="mt-2.5">{compactSentence}</View>:null;
  const kind=destination?.kind??source.kind;
  const mark=providerMark(source.provider), provider=providerName(source.provider);
  const label=kind==='note'?t('title.notes_reader'):kind==='epub'?'EPUB':kind==='pdf'?'PDF':
    kind==='image'?t('title.image_reader'):kind==='web'?t('title.web_reader'):kind==='youtube'?t('title.videos'):provider??t('title.videos');
  const title=(kind==='epub'?destination?.displayTitle:undefined)||source.title||context.textTitle||label;
  const dateLabel=formatSavedSourceDate(date);
  const episode=formatSavedSourceEpisode(source.source);
  const loc=source.source?.location;
  const timestamp=loc?.kind==='cue'?loc.startMs/1000:context.starttime;
  const position=typeof timestamp==='number'&&Number.isFinite(timestamp)&&timestamp>=0?
    `${Math.floor(timestamp/60)}:${String(Math.floor(timestamp%60)).padStart(2,'0')}`:
    loc?.kind==='page'?t('msg.pdf_page',{page:String(loc.page)}):
    loc?.kind==='epub'?(loc.portable.pdfPage?t('msg.pdf_page',{page:String(loc.portable.pdfPage)}):loc.portable.chapterLabel):(destination?.pageHint??source.pageHint)?t('msg.pdf_page',{page:String(destination?.pageHint??source.pageHint)}):null;
  const canOpen=!!playbackVideo||!!source.url||!!destination;
  async function open(){
    if(pending||resolving||openingBook.current)return;
    if(playbackVideo){setPlaying(true);return;}
    if(source.url){
      try{await Linking.openURL(source.url);}catch{Alert.alert(t('msg.could_not_open_link'));}
      return;
    }
    if(!destination||!owner||!context)return;
    const request=++actionRef.current;
    setPending(true);setFailed(false);
    try {
      // Books revalidate inside the destination so a slow shelf read is covered.
      const book = destination.kind === 'epub' || destination.kind === 'pdf';
      const candidates=book ? null : await loadSavedSourceCandidates(context,owner,l2Lang.code,true);
      if(request!==actionRef.current||ownerRef.current!==owner)return;
      const fresh=candidates ? resolveMobileDestination(context,candidates) : destination;
      if(!fresh){setResolved(null);setFailed(true);return;}
      const token=enqueueSavedSourceIntent(owner,l2Lang.code,context,fresh);
      const path=fresh.kind==='note'?'/(tabs)/(reading)':fresh.kind==='image'?'/(tabs)/(reading)/image-reader':'/(tabs)/(reading)/epub';
      router.push({pathname:path,params:{savedSource:token}} as any);
      openingBook.current = book;
    }catch{if(request===actionRef.current)setFailed(true);}
    finally{if(request===actionRef.current)setPending(false);}
  }
  const visiblePosition=source.provider==='netflix'?episode:position;
  const thumbEligible=(review||compact)&&['epub','pdf','image','youtube'].includes(kind);
  const skeleton=thumbEligible&&(resolving||thumbLoading||!!thumb&&loadedThumb!==thumb);
  const coverPlaceholder=(review||compact)&&(kind==='epub'||kind==='pdf')&&!canOpen&&!thumb&&!skeleton;
  const notePlaceholder=(review||compact)&&kind==='note';
  const imagePlaceholder=(review||compact)&&kind==='image'&&!thumb&&!skeleton;
  const thumbnail=(thumb||skeleton||coverPlaceholder||notePlaceholder||imagePlaceholder)?<View style={{width:kind==='youtube'?56:24,height:32,borderRadius:3,overflow:'hidden'}} accessibilityElementsHidden>
    {skeleton&&<View className="absolute inset-0 rounded bg-muted-foreground/25" />}
    {imagePlaceholder&&<View className="flex-1 rounded bg-muted-foreground/15" testID="saved-source-image-placeholder"/>}
    {coverPlaceholder&&<View className="flex-1 items-center justify-center rounded bg-muted-foreground/15" testID="saved-source-book-placeholder">
      <BookOpen size={15} color={reviewColors.mutedForeground} strokeWidth={1.8}/>
    </View>}
    {notePlaceholder&&<View className="flex-1 items-center justify-center rounded bg-muted-foreground/15" testID="saved-source-note-placeholder">
      <NotebookPen size={15} color={reviewColors.mutedForeground} strokeWidth={1.8}/>
    </View>}
    {!notePlaceholder&&thumb&&<RasterImage key={previewKey} source={{uri:thumb}} resizeMode="contain"
      onLoad={()=>{if(previewKeyRef.current===previewKey)setDecoded({key:previewKey,uri:thumb});}}
      onError={()=>{
        if(previewKeyRef.current!==previewKey)return;
        if(owner&&ownerRef.current===owner&&currentPreview?.cachedImageSha)void discardGalleryPreview(owner,currentPreview.cachedImageSha);
        setPreview(previous=>previous?.key===previewKey&&previous.uri===thumb?{key:previewKey,uri:null,loading:false}:previous);
      }} style={{width:'100%',height:'100%',opacity:loadedThumb===thumb?1:0}}/>}
  </View>:null;
  const flowIcons=<>
    {!thumb&&!skeleton&&!coverPlaceholder&&!notePlaceholder&&!imagePlaceholder&&!(kind==='external-video'&&mark)&&<ReaderSourceIcon kind={kind}/>}
    {mark&&<View style={{width:18,height:18,borderRadius:9,backgroundColor:mark.color,alignItems:'center',justifyContent:'center'}}>
      <RasterImage source={mark.asset} resizeMode="contain" style={{width:Math.min(15,mark.width),height:12}} accessibilityElementsHidden/>
    </View>}
    {favicon&&!faviconFailed&&<RasterImage source={{uri:favicon}} onError={()=>setFaviconFailed(true)} style={{width:13,height:13,borderRadius:2}} accessibilityElementsHidden/>}
  </>;
  const meta=formatSavedSourceMetadataLine(visiblePosition,dateLabel);
  const flow=<View className="flex-1 min-w-0">
    <View className="flex-row items-center gap-1">
      {flowIcons}
      <Text className={`min-w-0 text-xs font-normal ${review?'flex-1 text-foreground':'shrink text-muted-foreground'}`}
        numberOfLines={1} ellipsizeMode="tail" accessibilityLabel={`${label}: ${title}`} testID="saved-source-title">{title}</Text>
      {compact&&canOpen&&<View className="shrink-0" accessibilityElementsHidden importantForAccessibility="no">
        <ChevronRight size={13} color={ICON_MUTED}/>
      </View>}
    </View>
    {!!meta&&<Text className="text-xs font-normal text-muted-foreground" numberOfLines={1} ellipsizeMode="tail"
      accessibilityLabel={meta} testID="saved-source-location-date">{meta}</Text>}
  </View>;
  if(compact){
    const sourceDetails=<>
      {thumbnail}
      <View className="min-w-0 flex-1">
        {flow}
        {failed&&canOpen&&<Text className="text-xs text-muted-foreground">{t('msg.could_not_open_link')}</Text>}
      </View>
    </>;
    return <View className="mt-2.5 gap-3" testID="compact-saved-source">
      {compactSentence}
      {canOpen?<Pressable className="flex-row items-start gap-2" testID="compact-saved-source-details"
        onPress={event=>{event.stopPropagation?.();void open();}}
        accessibilityRole="button" accessibilityLabel={[label,title,visiblePosition,dateLabel].filter(Boolean).join(' · ')}
        accessibilityState={{busy:pending||resolving,disabled:pending||resolving}} disabled={pending||resolving}>
        {sourceDetails}
      </Pressable>:<View className="flex-row items-start gap-2" testID="compact-saved-source-details">{sourceDetails}</View>}
      {playbackVideo&&playing&&<SubsSearchPlaybackModal videos={[playbackVideo]} index={0} onIndexChange={i=>setPlaying(i!==null)}
        highlightTerms={context.form?[context.form]:[]} autoplay={false}/>}
    </View>;
  }
  const Action=pending||resolving?LoaderCircle:!canOpen?null:source.url?ArrowUpRight:playbackVideo?null:ChevronRight;
  const status=<>
    {failed&&canOpen&&<Text className="text-xs text-muted-foreground">{t('msg.could_not_open_link')}</Text>}
  </>;
  const body=(
    <>
      <View className="flex-row items-start gap-1.5">
        {flow}
        {Action&&<Action size={15} color={canOpen?ICON_PRIMARY:ICON_MUTED}/>}
      </View>
      {status}
    </>
  );
  const content=review?<View className="flex-row items-center gap-2" testID="review-saved-source-content">
    {thumbnail}
    <View className="min-w-0 flex-1">
      {flow}
      {status}
    </View>
    {Action&&<View className="shrink-0 self-center" accessibilityElementsHidden importantForAccessibility="no" testID="review-saved-source-action">
      <Action size={15} color={canOpen?reviewColors.foreground:reviewColors.mutedForeground}/>
    </View>}
  </View>:thumbnail?<View className="flex-row items-start gap-2">{thumbnail}<View className="flex-1">{body}</View></View>:body;
  return (
    <View className="mt-2">
      {canOpen?
        <Pressable onPress={event=>{event.stopPropagation?.();void open();}} accessibilityRole="button" accessibilityLabel={`${label}: ${title}${visiblePosition?', '+visiblePosition:''}`} accessibilityState={{busy:pending||resolving,disabled:pending||resolving}} disabled={pending||resolving} className={review?"self-stretch rounded-lg bg-muted/50 p-2 active:opacity-70":"self-stretch py-0.5 active:opacity-70"}>
          {content}
        </Pressable>:<View className={review?"rounded-lg bg-muted/50 p-2":undefined}>{content}</View>}
      {playbackVideo&&playing&&<SubsSearchPlaybackModal videos={[playbackVideo]} index={0} onIndexChange={i=>setPlaying(i!==null)} highlightTerms={context.form?[context.form]:[]} autoplay={false}/>}
    </View>
  );
}
