import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image as RasterImage, Linking, Alert, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { Pressable } from '@/components/ui/pressable';
import { Clapperboard, NotebookPen, BookOpen, Play, Image, FileText, Globe, Type, ChevronRight, ArrowUpRight, LoaderCircle, Link2Off, Bookmark } from 'lucide-react-native';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { buildPlaybackVideoFromContext, describeSavedWordSource, formatSavedSourceDate, formatSavedSourceEpisode } from '@langplayer/shared';
import type { SavedWordContext } from '@langplayer/shared';
import { SubsSearchPlaybackModal } from '@/components/video/SubsSearchPlaybackModal';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { loadSavedSourceCandidates } from '@/lib/saved-source-candidates';
import { fitSavedSourceFlow } from '@/lib/saved-source-flow';
import { bookCoverUrl } from '@/lib/shelf-sync';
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

/** One muted source text flow in both presentations. Leading icons occupy
 * the start of the flow, never a separate metadata line. */
function SourceFlow({title,location,date,icons,accessibilityName}:{
  title:string;location?:string|null;date:string;icons:React.ReactNode;accessibilityName:string;
}){
  const {fontScale}=useWindowDimensions();
  const [width,setWidth]=useState(0);
  const budget=width>0?Math.max(12,Math.floor(width/(6.8*Math.max(1,fontScale)))*2):80;
  const visible=fitSavedSourceFlow(title,location,date,budget);
  return <View className="min-w-0 flex-1 flex-row items-start gap-1">
    {icons}
    <Text className="min-w-0 flex-1 text-xs font-normal text-muted-foreground" numberOfLines={2} ellipsizeMode="tail"
      onLayout={e=>setWidth(e.nativeEvent.layout.width)} accessibilityLabel={[accessibilityName,location,date].filter(Boolean).join(' · ')}>
      {visible}
    </Text>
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
  const t=useT();
  const { user }=useAuth();
  const { l2Lang }=useLanguage();
  const owner=user?.id;
  const [playing,setPlaying]=useState(false);
  const [destination,setDestination]=useState<ReaderDestination|null>(null);
  const [pending,setPending]=useState(false);
  const [resolving,setResolving]=useState(false);
  const [failed,setFailed]=useState(false);
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const actionRef=useRef(0);
  const source=useMemo(()=>describeSavedWordSource(context),[context]);
  const playbackVideo=useMemo(()=>buildPlaybackVideoFromContext(context),[context]);
  const [thumb,setThumb]=useState<string|null>(null);
  const [thumbLoading,setThumbLoading]=useState(false);
  const [loadedThumb,setLoadedThumb]=useState<string|null>(null);
  const [faviconFailed,setFaviconFailed]=useState(false);
  useEffect(()=>setFaviconFailed(false),[source.url]);
  const favicon=source.kind==='web'&&source.url?(()=>{try{const u=new URL(source.url!);return u.protocol==='https:'||u.protocol==='http:'?'https://'+u.hostname+'/favicon.ico':null;}catch{return null;}})():null;
  const legacyUnknown=source.kind==='text'&&!context?.source&&!!context?.textTitle&&!context?.youtube_id&&!context?.videoTitle;
  const local=legacyUnknown||source.kind==='note'||source.kind==='epub'||source.kind==='pdf'||source.kind==='image';
  const serializedCtx=JSON.stringify(context??null);
  const contextRef=useRef(context);contextRef.current=context;
  // Resolve metadata, not bytes. An explicitly identified or legacy-unique
  // resource can link; ambiguous or missing titles remain informational.
  useEffect(()=>{
    let alive=true;
    setPlaying(false);setPending(false);setFailed(false);setDestination(null);
    ++actionRef.current;
    if(!owner||!local||!contextRef.current){setResolving(false);return;}
    const ctx=contextRef.current;
    setResolving(true);
    void loadSavedSourceCandidates(ctx,owner,l2Lang.code).then(candidates=>{
      if(alive && ownerRef.current===owner){setDestination(resolveMobileDestination(ctx,candidates));setResolving(false);}
    }).catch(()=>{if(alive){setResolving(false);setFailed(true);}});
    return ()=>{alive=false;++actionRef.current;};
  },[serializedCtx,owner,l2Lang.code,local]);
  useEffect(()=>{
    let active=true;
    setThumb(null);setThumbLoading(false);
    if(!review&&!compact)return;
    if(source.kind==='youtube'){
      const r=source.source?.resource;
      const id=r?.kind==='youtube'?r.videoId:contextRef.current?.youtube_id;
      if(id&&/^[a-zA-Z0-9_-]{11}$/.test(id))setThumb(videoCoverUrl(id));
    }else if(destination?.coverUri)setThumb(destination.coverUri);
    else if(destination?.coverFileId){setThumbLoading(true);void bookCoverUrl(destination.coverFileId).then(uri=>{if(active&&ownerRef.current===owner){setThumb(uri);setThumbLoading(false);}},()=>{if(active)setThumbLoading(false);});}
    return()=>{active=false;};
  },[review,compact,owner,destination,source.kind,serializedCtx]);
  if(!context || (!source.showAttribution&&!destination))return compact?<View className="mt-2">{compactSentence}</View>:null;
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
    if(pending||resolving)return;
    if(playbackVideo){setPlaying(true);return;}
    if(source.url){
      try{await Linking.openURL(source.url);}catch{Alert.alert(t('msg.could_not_open_link'));}
      return;
    }
    if(!destination||!owner||!context)return;
    const request=++actionRef.current;
    setPending(true);setFailed(false);
    try {
      const candidates=await loadSavedSourceCandidates(context,owner,l2Lang.code,true);
      if(request!==actionRef.current||ownerRef.current!==owner)return;
      const fresh=resolveMobileDestination(context,candidates);
      if(!fresh){setDestination(null);setFailed(true);return;}
      const token=enqueueSavedSourceIntent(owner,l2Lang.code,context,fresh);
      const path=fresh.kind==='note'?'/(tabs)/(reading)':fresh.kind==='image'?'/(tabs)/(reading)/image-reader':'/(tabs)/(reading)/epub';
      router.push({pathname:path,params:{savedSource:token}} as any);
    }catch{if(request===actionRef.current)setFailed(true);}
    finally{if(request===actionRef.current)setPending(false);}
  }
  const visiblePosition=source.provider==='netflix'?episode:position;
  const thumbEligible=(review||compact)&&['epub','pdf','image','youtube'].includes(kind);
  const skeleton=thumbEligible&&(resolving||thumbLoading||!!thumb&&loadedThumb!==thumb);
  const thumbnail=(thumb||skeleton)?<View style={{width:kind==='youtube'?56:24,height:32,borderRadius:3,overflow:'hidden'}} accessibilityElementsHidden>
    {skeleton&&<View className="absolute inset-0 rounded bg-muted-foreground/25" />}
    {thumb&&<RasterImage source={{uri:thumb}} resizeMode="contain" onLoad={()=>setLoadedThumb(thumb)} onError={()=>{setThumb(null);setThumbLoading(false);}} style={{width:'100%',height:'100%',opacity:loadedThumb===thumb?1:0}}/>}
  </View>:null;
  const flowIcons=<>
    {!thumb&&!skeleton&&!(kind==='external-video'&&mark)&&<ReaderSourceIcon kind={kind}/>}
    {mark&&<View style={{width:18,height:18,borderRadius:9,backgroundColor:mark.color,alignItems:'center',justifyContent:'center'}}>
      <RasterImage source={mark.asset} resizeMode="contain" style={{width:Math.min(15,mark.width),height:12}} accessibilityElementsHidden/>
    </View>}
    {favicon&&!faviconFailed&&<RasterImage source={{uri:favicon}} onError={()=>setFaviconFailed(true)} style={{width:13,height:13,borderRadius:2}} accessibilityElementsHidden/>}
  </>;
  const flow=review?<View className="flex-1 min-w-0">
    <View className="flex-row items-center gap-1">{flowIcons}<Text className="flex-1 min-w-0 text-xs font-normal text-foreground" numberOfLines={1} ellipsizeMode="tail">{title}</Text></View>
    {(visiblePosition||dateLabel)&&<Text className="text-xs font-normal text-muted-foreground" numberOfLines={1}>{[visiblePosition,dateLabel].filter(Boolean).join(' · ')}</Text>}
  </View>:<SourceFlow title={title} location={visiblePosition} date={dateLabel} icons={flowIcons} accessibilityName={`${label}: ${title}`}/>;
  if(compact){
    const icon=thumbnail;
    const sourceDetails=<View className="min-w-0 flex-1">
      {flow}
      {failed&&<Text className="text-xs text-muted-foreground">{t('msg.could_not_open_link')}</Text>}
    </View>;
    return <View className="relative mt-2 gap-1" style={{paddingEnd:canOpen?20:0}} testID="compact-saved-source">
      {compactSentence}
      <View className="flex-row items-start gap-2" testID="compact-saved-source-details">
        {icon}
        <View className="flex-1 min-w-0 gap-0.5">
          {canOpen?<Pressable className="flex-row items-center gap-1" onPress={event=>{event.stopPropagation?.();void open();}}
            accessibilityRole="button" accessibilityLabel={`${label}: ${title}${visiblePosition?', '+visiblePosition:''}`}
            accessibilityState={{busy:pending||resolving,disabled:pending||resolving}} disabled={pending||resolving}>
            {sourceDetails}
          </Pressable>:sourceDetails}
        </View>
      </View>
      {canOpen&&<Pressable accessibilityElementsHidden importantForAccessibility="no" accessible={false}
        style={{position:'absolute',end:0,top:0,bottom:0,width:20,alignItems:'center',justifyContent:'center'}}
        onPress={event=>{event.stopPropagation?.();void open();}} disabled={pending||resolving}>
        <ChevronRight size={13} color={ICON_MUTED}/>
      </Pressable>}
      {playbackVideo&&playing&&<SubsSearchPlaybackModal videos={[playbackVideo]} index={0} onIndexChange={i=>setPlaying(i!==null)}
        highlightTerms={context.form?[context.form]:[]} autoplay={false}/>}
    </View>;
  }
  const Action=pending||resolving?LoaderCircle:!canOpen?Link2Off:source.url?ArrowUpRight:playbackVideo?null:ChevronRight;
  const body=(
    <>
      <View className="flex-row items-start gap-1.5">
        {flow}
        {Action&&<Action size={15} color={canOpen?ICON_PRIMARY:ICON_MUTED}/>}
      </View>
      {!canOpen&&!resolving&&<Text className="text-xs text-muted-foreground">{t('msg.saved_source_unavailable')}</Text>}
      {failed&&canOpen&&<Text className="text-xs text-muted-foreground">{t('msg.could_not_open_link')}</Text>}
    </>
  );
  const content=thumbnail?<View className="flex-row items-start gap-2">{thumbnail}<View className="flex-1">{body}</View></View>:body;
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
