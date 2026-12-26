import React,{useEffect,useMemo,useRef} from 'react';
import { View } from 'react-native';
import { Portal } from '@rn-primitives/portal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { readerSpeechSentences,useReaderPlayback } from '@langplayer/utils';
import { useSpeech } from '@/hooks/use-speech';
import { ReaderSpeechPlaybackBar } from './ReaderSpeechPlaybackBar';
let activeClose:(()=>void)|null=null;
export function claimStandaloneTextSpeech(close:()=>void){if(activeClose!==close)activeClose?.();activeClose=close;}
export function releaseStandaloneTextSpeech(close:()=>void){if(activeClose===close)activeClose=null;}
export function dismissStandaloneTextSpeech(){activeClose?.();activeClose=null;}
let nextId=0;
export function StandaloneTextSpeech({text,language,onClose}:{text:string;language:string;onClose:()=>void}){
 const speech=useSpeech(language,true);
 const playback=useReaderPlayback(speech.speak,speech.stop,language);
 const {updatePage,start,detach,close}=playback;
 const blocks=useMemo(()=>readerSpeechSentences('standalone',text),[text]);
 const hadState=useRef(false);
 const [name]=React.useState(()=>`lp-standalone-speech-${++nextId}`);
 const insets=useSafeAreaInsets();
 useEffect(()=>{
  if(!blocks.length){onClose();return;}
  // Defer initial start by one tick; the StrictMode cleanup can cancel before
  // the first paid request and native menu dismissal can finish.
  const timer=setTimeout(()=>{updatePage({page:1,ready:true,blocks});start(blocks[0]!.id);},0);
  return()=>{clearTimeout(timer);detach();};
 },[blocks,updatePage,start,detach,onClose]);
 useEffect(()=>{if(playback.state)hadState.current=true;else if(hadState.current)onClose();},[playback.state,onClose]);
 if(!playback.state)return null;
 return <Portal name={name}><View pointerEvents="box-none" className="absolute inset-x-0 z-[70] items-center" style={{bottom:insets.bottom+64}}><ReaderSpeechPlaybackBar language={language} playback={playback} onClose={()=>{close();onClose();}}/></View></Portal>;
}
