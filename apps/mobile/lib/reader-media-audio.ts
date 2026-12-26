import {Platform} from 'react-native';
import {setAudioModeAsync} from 'expo-audio';
import {readerMediaNative} from '../modules/reader-media/src';
import {speechLogger} from '@/lib/logger';
let readerConfigured=false;
/** Exclusive focus only when a compatible native media bridge is available;
 * old binaries and ordinary pronunciation/preview retain existing behavior. */
export async function configureSpeechAudio(continuous:boolean, force=false){
  const reader=continuous&&!!readerMediaNative;
  if(Platform.OS!=='ios'&&!force&&!reader&&!readerConfigured)return;
  readerConfigured=reader;
  await setAudioModeAsync({
    playsInSilentMode:true,
    interruptionMode:reader?'doNotMix':'mixWithOthers',
    shouldPlayInBackground:reader&&Platform.OS==='ios',
  });
}
export function resetReaderMediaAudio(){
  if(!readerConfigured)return;
  readerConfigured=false;
  void setAudioModeAsync({playsInSilentMode:true,interruptionMode:'mixWithOthers',shouldPlayInBackground:false})
    .catch(error=>speechLogger.log('reader audio mode reset failed',error));
}

/** Ensure a newly claimed real reader keeps exclusive focus after transfer. */
export function ensureReaderMediaAudio(){
  if(!readerMediaNative||readerConfigured)return;
  void configureSpeechAudio(true).catch(error=>speechLogger.log('reader audio session setup failed',error));
}
