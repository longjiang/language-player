import {useEffect,useRef} from 'react';
import {AppState,Platform} from 'react-native';
import {useIsFocused} from 'expo-router';
import {useAuth} from '@/contexts/AuthContext';
import {readerMediaControls} from '@/lib/reader-media-controls';
import {safeReaderMediaMetadata,type ReaderMediaControls,type ReaderMediaMetadata} from '@/lib/reader-media-coordinator';

let serial=0;
const instance=Date.now().toString(36);
interface Options {enabled:boolean;metadata?:ReaderMediaMetadata}
/** Media ownership lives as long as the actual visible continuous-reading
 * controller (including its paused state), not an individual audio player. */
export function useReaderMediaSession(playback:ReaderMediaControls,{enabled,metadata}:Options){
  const {user}=useAuth();
  const focused=useIsFocused();
  const token=useRef('');
  if(!token.current)token.current=`lp-reading-${instance}-${++serial}`;
  const current=useRef(playback);current.current=playback;
  const account=useRef(user?.id);
  const suppressed=useRef(false);
  const awaitingPause=useRef(false);
  const hasState=!!playback.state;
  const playing=playback.state?.playing??false;
  const safe=safeReaderMediaMetadata(metadata);

  useEffect(()=>{
    if(account.current!==user?.id){
      account.current=user?.id;
      suppressed.current=true;
      awaitingPause.current=!!current.current.state?.playing;
      readerMediaControls.release(token.current);
      current.current.close();
    }
  },[user?.id]);
  useEffect(()=>{
    if(!focused&&current.current.state){
      readerMediaControls.release(token.current);
      current.current.close();
    }
  },[focused]);
  useEffect(()=>{
    if(!hasState){suppressed.current=false;awaitingPause.current=false;}
    if(!hasState||!enabled||!focused||(Platform.OS==='android'&&(AppState.currentState==='background'||AppState.currentState==='inactive'))){
      if(hasState&&!enabled){suppressed.current=true;awaitingPause.current=playing;}
      readerMediaControls.release(token.current);
      return;
    }
    if(suppressed.current){
      if(!playing){awaitingPause.current=false;return;}
      if(awaitingPause.current)return;
      suppressed.current=false;
    }
    if(!playing&&!readerMediaControls.owns(token.current))return;
    readerMediaControls.claim({
      token:token.current,getPlayback:()=>current.current,
      onSuppressed:()=>{suppressed.current=true;awaitingPause.current=!!current.current.state?.playing;},
      metadata:safe,playing,
    });
  },[hasState,enabled,focused,playing,safe.title,safe.coverUri]);
  useEffect(()=>{
    if(Platform.OS!=='android')return;
    const subscription=AppState.addEventListener('change',state=>{
      if(state!=='active'&&readerMediaControls.owns(token.current)){
        // Foreground-only Android media session; no service/automatic resume.
        readerMediaControls.interruptActive();
      }
    });
    return()=>subscription.remove();
  },[]);
  useEffect(()=>()=>readerMediaControls.release(token.current),[]);
}
