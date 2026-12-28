import React,{useEffect,useState} from 'react';
import {Text,View} from 'react-native';
import {Pressable} from '@/components/ui/pressable';
import {parseReaderSpeechUsage,type ReaderSpeechUsage} from '@langplayer/utils';
import {useAuth} from '@/contexts/AuthContext';
import {useLanguage} from '@/contexts/LanguageContext';
import {useT} from '@/hooks/use-t';
import {authenticatedFetch} from '@/lib/authenticated-fetch';
import {PYTHON_API_URL} from '@/lib/api-url';

export function ReaderSpeechUsagePanel({refreshKey}:{refreshKey?:boolean}){
  const {user}=useAuth(),owner=user?.id,{l1Lang}=useLanguage(),locale=l1Lang?.code??'en',t=useT();
  const [snapshot,setSnapshot]=useState<{owner:string;usage:ReaderSpeechUsage|null}>();
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!owner)return;
    const controller=new AbortController();
    const load=async()=>{
      try{
        const response=await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/usage`,{signal:controller.signal});
        const usage=response.ok?parseReaderSpeechUsage(await response.json()):null;
        if(!controller.signal.aborted)setSnapshot({owner,usage});
      }catch{if(!controller.signal.aborted)setSnapshot({owner,usage:null});}
    };
    void load();const timer=setInterval(load,60_000);
    return()=>{controller.abort();clearInterval(timer);};
  },[owner,refresh,refreshKey]);
  if(!owner)return null;
  const current=snapshot?.owner===owner?snapshot:undefined,usage=current?.usage;
  const format=(n:number)=>n.toLocaleString(locale);
  return <View className="rounded-lg border border-border bg-muted/25 p-3 gap-1.5">
    <View className="flex-row items-center justify-between gap-3"><Text className="text-sm font-medium text-foreground flex-1">{t('reader_voice.quota_title')}</Text><Pressable accessibilityRole="button" onPress={()=>setRefresh(n=>n+1)}><Text className="text-xs text-primary">{t('action.refresh')}</Text></Pressable></View>
    {usage?<><Text className="text-sm font-medium text-foreground">{t('reader_voice.quota_used',{used:format(usage.used),limit:format(usage.limit)})}</Text>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={t('reader_voice.quota_title')} accessibilityValue={{min:0,max:usage.limit,now:Math.min(usage.used,usage.limit)}} className="h-2 rounded-full bg-muted overflow-hidden"><View className="h-full bg-primary rounded-full" style={{width:`${Math.min(100,100*usage.used/usage.limit)}%`}}/></View>
      <Text className="text-xs text-muted-foreground">{t('reader_voice.quota_remaining',{count:format(usage.remaining)})}</Text>
      {usage.next_release_at&&usage.next_release_credits>0&&<Text className="text-xs text-muted-foreground">{t('reader_voice.quota_next',{count:format(usage.next_release_credits),time:new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(usage.next_release_at))})}</Text>}
    </>:<Text accessibilityLiveRegion="polite" className="text-xs text-muted-foreground">{t(current?'reader_voice.quota_unavailable':'msg.loading')}</Text>}
  </View>;
}
