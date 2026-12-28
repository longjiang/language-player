'use client';
import { useEffect, useState } from 'react';
import { parseReaderSpeechUsage, type ReaderSpeechUsage } from '@langplayer/utils';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { useT } from '@/hooks/use-t';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';

export function ReaderSpeechUsagePanel({locale,refreshKey}:{locale:string;refreshKey?:boolean}) {
  const owner=useTranslationOwner(), t=useT();
  const [snapshot,setSnapshot]=useState<{owner:string;usage:ReaderSpeechUsage|null}>();
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!owner)return;
    const controller=new AbortController();
    const load=async()=>{
      try {
        const response=await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/usage`,{signal:controller.signal,cache:'no-store'},owner);
        const usage=response.ok?parseReaderSpeechUsage(await response.json()):null;
        if(!controller.signal.aborted)setSnapshot({owner,usage});
      } catch {if(!controller.signal.aborted)setSnapshot({owner,usage:null});}
    };
    void load();
    const timer=setInterval(load,60_000);
    return()=>{controller.abort();clearInterval(timer);};
  },[owner,refresh,refreshKey]);
  if(!owner)return null;
  const current=snapshot?.owner===owner?snapshot:undefined;
  const usage=current?.usage;
  const format=(n:number)=>n.toLocaleString(locale);
  return <section aria-label={t('reader_voice.quota_title')} className="rounded-lg border border-border bg-muted/25 p-3 space-y-1.5">
    <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium">{t('reader_voice.quota_title')}</span><button type="button" className="text-xs text-primary hover:underline" onClick={()=>setRefresh(n=>n+1)}>{t('action.refresh')}</button></div>
    {usage?<><div className="text-sm font-medium">{t('reader_voice.quota_used',{used:format(usage.used),limit:format(usage.limit)})}</div>
      <div role="progressbar" aria-label={t('reader_voice.quota_title')} aria-valuemin={0} aria-valuemax={usage.limit} aria-valuenow={Math.min(usage.used,usage.limit)} className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-primary" style={{width:`${Math.min(100,100*usage.used/usage.limit)}%`}}/></div>
      <p className="text-xs text-muted-foreground">{t('reader_voice.quota_remaining',{count:format(usage.remaining)})}</p>
      {usage.next_release_at&&usage.next_release_credits>0&&<p className="text-xs text-muted-foreground">{t('reader_voice.quota_next',{count:format(usage.next_release_credits),time:new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(usage.next_release_at))})}</p>}</>:<p role="status" className="text-xs text-muted-foreground">{t(current?'reader_voice.quota_unavailable':'msg.loading')}</p>}
  </section>;
}
