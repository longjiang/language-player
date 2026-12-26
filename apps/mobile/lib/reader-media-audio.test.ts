import {beforeEach,expect,it,vi} from 'vitest';
import {configureSpeechAudio,resetReaderMediaAudio} from './reader-media-audio';
const mock=vi.hoisted(()=>({native:true,os:'ios',set:vi.fn(async()=>{})}));
vi.mock('expo-audio',()=>({setAudioModeAsync:mock.set}));
vi.mock('react-native',()=>({Platform:{get OS(){return mock.os;}}}));
vi.mock('../modules/reader-media/src',()=>({get readerMediaNative(){return mock.native?{}:null;}}));
vi.mock('@/lib/logger',()=>({speechLogger:{log:vi.fn()}}));
beforeEach(()=>{resetReaderMediaAudio();mock.set.mockClear();mock.native=true;mock.os='ios';});
it('enables exclusive iOS audio playback only for reader, restores ordinary mode on release',async()=>{
 await configureSpeechAudio(true);
 expect(mock.set).toHaveBeenLastCalledWith({playsInSilentMode:true,interruptionMode:'doNotMix',shouldPlayInBackground:true});
 resetReaderMediaAudio();
 expect(mock.set).toHaveBeenLastCalledWith({playsInSilentMode:true,interruptionMode:'mixWithOthers',shouldPlayInBackground:false});
 await configureSpeechAudio(false);
 expect(mock.set).toHaveBeenLastCalledWith(expect.objectContaining({interruptionMode:'mixWithOthers'}));
});
it('older build preserves ordinary mode; Android is foreground only',async()=>{
 mock.native=false;await configureSpeechAudio(true);
 expect(mock.set).toHaveBeenLastCalledWith(expect.objectContaining({interruptionMode:'mixWithOthers',shouldPlayInBackground:false}));
 mock.native=true;mock.os='android';await configureSpeechAudio(true);
 expect(mock.set).toHaveBeenLastCalledWith(expect.objectContaining({interruptionMode:'doNotMix',shouldPlayInBackground:false}));
});
