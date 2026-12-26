import {readerMediaNative} from '../modules/reader-media/src';
import {createReaderMediaCoordinator} from './reader-media-coordinator';
import {resetReaderMediaAudio,ensureReaderMediaAudio} from './reader-media-audio';

export const readerMediaControls=createReaderMediaCoordinator(readerMediaNative,resetReaderMediaAudio,ensureReaderMediaAudio);
/** Starting actual unrelated audio releases/interrupts the previous reading
 * owner before it can issue another paid sentence or intercept media keys. */
export function interruptActiveReaderMedia(){
  readerMediaControls.interruptActive();
}
