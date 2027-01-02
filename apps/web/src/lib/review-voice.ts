import type { ReaderSpeechCallbacks, ReaderSpeechSession } from '@langplayer/utils';

type SpeechStatus = 'idle' | 'requested' | 'speaking' | 'completed' | 'interrupted' | 'unavailable';
type Speak = (text: string, language: string, rate: undefined, events: ReaderSpeechCallbacks, system: true) => ReaderSpeechSession | void;

/** Only the utterance owned by this connection can be stopped. */
export function createReviewVoice() {
  let generation = 0;
  let status: SpeechStatus = 'idle';
  let session: ReaderSpeechSession | undefined;
  function stop() {
    ++generation;
    session?.cancel();
    session = undefined;
    status = 'idle';
  }
  function play(speak: Speak, language: string, text: string) {
    if (!text.trim() || text.length > 1500) return false;
    stop();
    const request = generation;
    status = 'requested';
    function finish(result: SpeechStatus) {
      if (request !== generation) return;
      status = result;
      session = undefined;
      ++generation;
    }
    try {
      const handle = speak(text, language, undefined, {
        onBoundary: () => { if (request === generation) status = 'speaking'; },
        onDone: () => finish('completed'),
        onInterrupted: () => finish(status === 'requested' ? 'unavailable' : 'interrupted'),
      }, true);
      if (!handle) finish('unavailable');
      else if (request === generation) session = handle;
    } catch { finish('unavailable'); }
    return true;
  }
  return { stop, play, status: () => status };
}

export function questionStep(mode: string, revealed: boolean, started: boolean, blocked: boolean,
  slot?: {status: string; question?: {prompt: string; choices: string[]}}) {
  if (revealed) return {phase: 'revealed', nextAction: 'waitForLearner'};
  if (mode === 'recall') return {phase: 'front', nextAction: 'waitForRecall'};
  if (mode === 'choose' && slot?.status === 'error')
    return {phase: 'error', questionStatus: 'error', nextAction: 'askRetryOrSkip'};
  if (blocked || (mode === 'choose' && (slot || started) &&
    (!started || slot?.status !== 'ready' || !slot.question))) {
    return {phase: 'loading', questionStatus: slot?.status === 'retrying' ? 'retrying' : 'loading',
      nextAction: 'get_review_card'};
  }
  if (!started) return {phase: 'front', nextAction: 'start'};
  if (mode === 'choose' && slot?.question) {
    return {phase: 'test', questionStatus: 'ready', nextAction: 'waitForAnswer',
      question: slot.question.prompt, choices: [...slot.question.choices]};
  }
  return {phase: 'test', nextAction: 'waitForAnswer'};
}

/** Public task descriptors carry no answer key, readings or reconstructed glyphs. */
export function reviewTask(mode: string, kind: string | undefined, phoneticTiles: boolean, language: string) {
  const task = mode === 'choose' ? kind ?? 'pending' :
    mode === 'scrabble' && phoneticTiles ? 'assemble-reading' : mode;
  return {
    task,
    requiresVisibleScript: (language === 'zh' || language === 'yue') &&
      (task === 'pronunciation' || task === 'definition' || task === 'recall'),
    microphone: false,
    pronunciationAssessment: false,
    acceptsConfirmedNumber: mode === 'choose' && !!kind,
  };
}

export function confirmedChoice(choices: readonly string[], number: number) {
  if (!Number.isInteger(number) || number < 1 || number > choices.length) return null;
  const text = choices[number - 1];
  return text && choices.indexOf(text) === choices.lastIndexOf(text) ? text : null;
}
