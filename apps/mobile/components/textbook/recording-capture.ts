/** Serialize user Stop, time limit, and lifecycle events for a single take. */
export function createRecordingCapture() {
  let phase: 'idle' | 'preparing' | 'recording' | 'stopping' = 'idle';
  return {
    begin() {
      if (phase !== 'idle') return false;
      phase = 'preparing';
      return true;
    },
    started() {
      phase = 'recording';
    },
    requestStop() {
      if (phase !== 'recording') return false;
      phase = 'stopping';
      return true;
    },
    complete() {
      if (phase !== 'recording' && phase !== 'stopping') return false;
      phase = 'idle';
      return true;
    },
    reset() {
      phase = 'idle';
    },
  };
}
