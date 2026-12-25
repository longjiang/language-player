'use client';
import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {useSession} from 'next-auth/react';
import {Loader2} from 'lucide-react';
import {buildPlaybackVideoFromContext,describeSavedWordSource} from '@langplayer/shared';
import {useLanguage} from '@/providers/language-provider';
import {useSavedWordsContext} from '@/providers/saved-words-provider';
import {normalizeInstances} from '@/hooks/use-saved-words';
import {prepareInternalSourcePath,resolveWebInternal,sourceOwner} from '@/lib/saved-source-navigation';
import {useT} from '@/hooks/use-t';

/** Extension source links contain only an opaque saved dictionary ID and
 * occurrence timestamp. Resolve against the current authenticated owner's
 * saved records; never receive a private quote in the URL. */
export default function SavedSourcePage(){
 const {l1,l2}=useLanguage();const t=useT();const params=useSearchParams();
 const {data:session,status}=useSession();
 const owner=sourceOwner(session);const ownerRef=useRef(owner);ownerRef.current=owner;
 const {loaded,cloudHydrated,getSavedWords}=useSavedWordsContext();
 const [failed,setFailed]=useState(false);const started=useRef(false);
 const wordId=params.get('wordId');const timestamp=Number(params.get('timestamp'));
 useEffect(()=>{
  if(status==='loading'||!loaded||started.current)return;
  if(status!=='authenticated'){setFailed(true);return;}
  if(!cloudHydrated)return;
  started.current=true;
  if(!wordId||wordId.length>256||!Number.isSafeInteger(timestamp)||timestamp<=0){setFailed(true);return;}
  const rows=getSavedWords(l2.code).filter(word=>word.id===wordId);
  const occurrences=rows.flatMap(normalizeInstances).filter(i=>i.timestamp===timestamp);
  if(occurrences.length!==1){setFailed(true);return;}
  const ctx=occurrences[0]!.context;
  const info=describeSavedWordSource(ctx);
  if(!info.showAttribution && !(ctx.source===undefined && ctx.textTitle?.trim())){setFailed(true);return;}
  const video=buildPlaybackVideoFromContext(ctx);
  if(video && /^[A-Za-z0-9_-]{11}$/.test(video.youtube_id)){
    const time=video.subs_l2?.[0]?.starttime??0;
    window.location.replace(`/${l1.code}/${l2.code}/watch/${video.youtube_id}?t=${Math.max(0,time)}`);
    return;
  }
  // External URLs never receive private context. This route is for internal
  // sources; extension external links can open the already validated URL.
  void resolveWebInternal(ctx,l2.code,owner).then(result=>{
    if(ownerRef.current!==owner||!result){setFailed(true);return;}
    const path=prepareInternalSourcePath(result,ctx,owner,l1.code,l2.code);
    if(!path){setFailed(true);return;}
    window.location.replace(path);
  }).catch(()=>setFailed(true));
 },[loaded,cloudHydrated,status,owner,getSavedWords,l1.code,l2.code,wordId,timestamp]);
 return <div className="flex min-h-[50vh] items-center justify-center p-4 text-sm text-muted-foreground" role="status">
  {failed?t('msg.saved_source_unavailable'):<Loader2 className="size-6 animate-spin" aria-label={t('msg.loading')}/>}
 </div>;
}
