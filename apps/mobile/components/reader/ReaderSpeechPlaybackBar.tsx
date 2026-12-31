import { ContextHelp } from '@/components/docs/ContextHelp';
import { useReducedMotion } from '@/hooks/use-ui-motion';
import { useStudyListening } from '@/lib/study-time';
import {useReaderMediaSession} from '@/hooks/use-reader-media-session';
import type {ReaderMediaMetadata} from '@/lib/reader-media-coordinator';
import React,{useEffect,useRef,useState} from 'react';
import { Animated,Easing,ScrollView,View } from 'react-native';
import Toast from 'react-native-toast-message';
import { ChevronLeft,ChevronRight,Pause,Play,Speech,X } from 'lucide-react-native';
import { readerSpeechLimitMessage, type ReaderPlayback } from '@langplayer/utils';
import { Pressable } from '@/components/ui/pressable';
import * as Dialog from '@/components/ui/dialog';
import { VoicePicker } from '@/components/VoicePicker';
import { useT } from '@/hooks/use-t';
import { useSpeech } from '@/hooks/use-speech';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useAuth } from '@/contexts/AuthContext';
import { giggyReaderPilot,useReaderVoice,useReaderAvailability,getReaderLimitError } from '@/lib/giggy-reader';
import { VoiceAvatar } from './VoiceAvatar';
import { ICON_MUTED,ICON_PRIMARY } from '@/lib/theme-colors';
import { readerLogger } from '@/lib/logger';

function LoadingRing(){
  const reduce = useReducedMotion();
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    spin.setValue(0);
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(spin, {
      toValue: 1, duration: 850, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [spin, reduce]);
  return <Animated.View pointerEvents="none" style={{position:'absolute',width:42,height:42,borderRadius:21,borderWidth:2,borderColor:'rgba(128,128,128,.25)',borderTopColor:ICON_PRIMARY,transform:[{rotate:spin.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']})}]}}/>;
}
export function ReaderSpeechPlaybackBar({language,playback,onClose,onInteract,mediaMetadata}:{language:string;playback:ReaderPlayback;onClose?:()=>void;onInteract?:()=>void;mediaMetadata?:ReaderMediaMetadata}){
  const t=useT();const {user}=useAuth();
  const offline=useEffectiveOffline();const enhanced=!offline&&giggyReaderPilot(language);const voice=useReaderVoice(user?.id,language);
  const availability=useReaderAvailability(user?.id,language);
  const avatar=enhanced&&availability.cloudAvailable?voice:null;
  const speech=useSpeech(language);
  const [settingsOpen,setSettingsOpen]=useState(false);
  useStudyListening(language,!!playback.state?.playing&&!playback.audioLoading&&!playback.waiting&&!settingsOpen);
  useReaderMediaSession(playback,{enabled:!settingsOpen,metadata:mediaMetadata});
  const expected=useRef<typeof playback.state>(null);
  const change=(open:boolean)=>{if(open)playback.pause();else speech.stop();setSettingsOpen(open);};
  const move=(direction:-1|1)=>{const current=expected.current??playback.state;expected.current=null;playback.move(direction,false,current);};
  const limitNotified=useRef(false);
  useEffect(()=>{if(enhanced&&playback.state&&availability.usageLimited&&!limitNotified.current){limitNotified.current=true;const error=getReaderLimitError(user?.id,language),u=error?.usage;Toast.show({type:"error",text1:t(readerSpeechLimitMessage(error?.limitReason)),...(u&&error?.limitReason==='account_24h'?{text2:t('reader_voice.quota_used',{used:u.used,limit:u.limit})}:{})});}if(!availability.usageLimited)limitNotified.current=false;},[enhanced,availability.usageLimited,playback.state,t,user?.id,language]);
  if(!playback.state)return null;
  const playing=playback.state.playing;
  const loading=playing&&(playback.audioLoading||playback.waiting);
  return <>
    {/* The pill owns its whole visible region, including gaps and disabled
        controls. Deepest enabled Pressables claim first; the View only becomes
        responder for otherwise-unclaimed touches. Guard both touch edges so
        a late/unmount retarget cannot escape to the reader's blank-tap surface. */}
    <View accessible={false} collapsable={false} pointerEvents="auto"
      onStartShouldSetResponder={() => true}
      onTouchStart={() => { readerLogger.log('[Reader] speech pill touch start'); onInteract?.(); }}
      onTouchEnd={() => { readerLogger.log('[Reader] speech pill touch end'); onInteract?.(); }}
      onTouchCancel={() => { readerLogger.log('[Reader] speech pill touch cancel'); onInteract?.(); }}
      className="flex-row items-center gap-1 rounded-full border border-border bg-card p-1">
      {([
        [Speech,'setting.speech',()=>change(true),false],
        [ChevronLeft,'action.previous',()=>move(-1),playback.waiting],
        [playing?Pause:Play,playing?'action.pause':'action.play',playback.toggle,false],
        [ChevronRight,'action.next',()=>move(1),playback.waiting],
        [X,'action.close',onClose??playback.close,false],
      ] as const).map(([Icon,label,onPress,disabled],i)=><Pressable key={i} accessibilityRole="button" accessibilityLabel={t(label)} accessibilityState={{disabled,busy:i===2&&loading}} disabled={disabled}
        className={`h-11 w-11 items-center justify-center rounded-full active:bg-muted ${i===0&&!avatar?'bg-muted':''}`}
        onPressIn={()=>{onInteract?.();expected.current=playback.state;}} onPress={()=>{onInteract?.();readerLogger.log(`[Reader] speech control ${label}`);onPress();}}>
        {i===2&&loading&&<LoadingRing/>}
        {i===0&&avatar?<VoiceAvatar voice={avatar}/>:<Icon size={22} color={ICON_MUTED}/>}
      </Pressable>)}
    </View>
    <Dialog.Root open={settingsOpen} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Content containerClassName="px-4" className="max-h-[90%]">
          <View className="flex-row items-center justify-between">
            <View className="flex-1"><Dialog.Title>{enhanced?t('reader_voice.title'):t('setting.speech')}</Dialog.Title></View>
            <ContextHelp article="reading/read-aloud" />
            <Dialog.Close asChild><Pressable accessibilityRole="button" accessibilityLabel={t('action.close')} className="h-11 w-11 items-center justify-center rounded-full"><X size={20} color={ICON_MUTED}/></Pressable></Dialog.Close>
          </View>
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{flexShrink:1}}><VoicePicker hideHeading scope="reader" languageCode={language}/></ScrollView>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}
