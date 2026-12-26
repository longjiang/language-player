import {interruptActiveReaderMedia} from '@/lib/reader-media-controls';
import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, Text, View } from 'react-native';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
  type RecordingStatus,
} from 'expo-audio';
import { RECORDING_MAX_SEC, formatDuration, type RecordStimulus } from '@langplayer/textbooks';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { TokenizedText } from '@/components/TokenizedText';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { log } from '@/lib/logger';
import { makeSyncId } from '@/lib/sync-db';
import {
  UploadError,
  deleteRecording,
  getRecordingUrl,
  listRecordings,
  uploadRecording,
  type RecordingRow,
} from '@/lib/user-files-client';
import { useTextbookTask } from './task-provider';
import { createRecordingCapture } from './recording-capture';

/**
 * The recorder for a `record` stimulus (SPEC-111, mobile).
 *
 * Mirrors the web control: idle → recording → saving → saved, with a preview,
 * a retry that reuses the recorded file, and a delete. The take is not graded;
 * `required` gates completion, and completion only counts a *stored* take
 * (SPEC-113's row), never the local file.
 *
 * 24 kHz mono AAC in an m4a container: speech at ~24 kbps, which keeps a
 * 30-minute take near 5 MB — far inside the kind's 32 MiB cap, on both platforms.
 * (The `LOW_QUALITY` preset is deliberately not used: on Android it records 3gp,
 * which the store's `task_recording` contract does not accept.)
 */
export const SPEECH_RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: '.m4a',
  sampleRate: 24000,
  numberOfChannels: 1,
  bitRate: 24000,
  android: {
    ...RecordingPresets.HIGH_QUALITY.android,
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
  },
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    extension: '.m4a',
    sampleRate: 24000,
  },
  web: { mimeType: 'audio/webm', bitsPerSecond: 24000 },
};

const RECORDED_MIME = 'audio/mp4';
const isAppInBackground = () => AppState.currentState === 'background';

export function RecordField({ stimulus }: { stimulus: RecordStimulus }) {
  const ctx = useTextbookTask();
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const promptTranslation = useInstructionTranslation(
    stimulus.prompt ?? '',
    l1Lang.code,
    l2Lang.code,
    getL2(l2Lang.code).display.translation,
  );
  const { token } = useAuth();

  const taskId = ctx?.task.id ?? '';
  const slot = stimulus.slotId?.trim() || 'task';
  const maxSeconds = stimulus.maxDurationSec ?? RECORDING_MAX_SEC;

  const [phase, setPhase] = useState<'idle' | 'recording' | 'uploading' | 'saved' | 'pending' | 'error'>(
    'idle',
  );
  const [errorCode, setErrorCode] = useState<'permission' | 'capture' | 'upload' | null>(null);
  const [stored, setStored] = useState<{ row: RecordingRow; url: string } | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const lastUriRef = useRef<string | null>(null);
  const durationRef = useRef(0);
  const [capture] = useState(createRecordingCapture);
  const [finalizedUri, setFinalizedUri] = useState<string | null>(null);

  const finishCapture = useCallback((uri: string | null) => {
    if (!capture.complete()) return;
    if (uri) {
      setFinalizedUri(uri);
    } else {
      setErrorCode('capture');
      setPhase('idle');
    }
  }, [capture]);
  const onRecorderStatus = useCallback((status: RecordingStatus) => {
    if (status.isFinished) {
      finishCapture(status.hasError ? null : status.url);
    }
  }, [finishCapture]);
  const recorder = useAudioRecorder(SPEECH_RECORDING, onRecorderStatus);
  const recorderState = useAudioRecorderState(recorder, 500);

  const player = useAudioPlayer(previewUri ?? stored?.url ?? undefined);
  const playerStatus = useAudioPlayerStatus(player);

  const stopAndSave = useCallback(async () => {
    if (!capture.requestStop()) return;
    try {
      durationRef.current = recorder.getStatus().durationMillis || durationRef.current;
      await recorder.stop();
      // Manual iOS stop can finish without a delegate event. Android emits a
      // completion event that distinguishes MediaRecorder stop errors from files.
      if (Platform.OS === 'ios') finishCapture(recorder.uri);
    } catch (err) {
      log('[LP Mobile] Recorder stop failed', err);
      finishCapture(null);
    }
  }, [capture, finishCapture, recorder]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') void stopAndSave();
    });
    return () => subscription.remove();
  }, [stopAndSave]);

  // Stop at the task's own limit, not only when the student taps Stop.
  useEffect(() => {
    if (phase !== 'recording') return;
    if (recorderState.durationMillis >= maxSeconds * 1000) {
      void stopAndSave();
    }
  }, [phase, recorderState.durationMillis, maxSeconds, stopAndSave]);

  // A paused recorder can expose a URI already. Wait for a completed file.
  useEffect(() => {
    const uri = finalizedUri;
    if (!uri) return;
    if (lastUriRef.current === uri) return;
    lastUriRef.current = uri;
    setPreviewUri(uri);
    if (!token) {
      setPhase('pending');
      return;
    }
    const fileId = makeSyncId();
    setPhase('uploading');
    setErrorCode(null);
    void uploadRecording({
      uri,
      fileId,
      mime: RECORDED_MIME,
      fileName: `${fileId}.m4a`,
      taskId,
      slot,
      durationMs: durationRef.current,
      token,
    })
      .then(async () => {
        const url = await getRecordingUrl(fileId, token);
        setStored(
          url
            ? {
                row: {
                  fileId,
                  kind: 'task_recording',
                  ownerType: 'task',
                  ownerId: taskId,
                  slot,
                  mime: RECORDED_MIME,
                  byteSize: 0,
                  durationMs: durationRef.current,
                  createdAt: Date.now(),
                },
                url,
              }
            : null,
        );
        setPhase('saved');
      })
      .catch((err) => {
        const status = err instanceof UploadError ? err.status : 0;
        log('[LP Mobile] Recording upload failed', status);
        setErrorCode('upload');
        setPhase('error');
      });
  }, [finalizedUri, token, taskId, slot]);

  // A take already on the server: show it when the task opens.
  useEffect(() => {
    if (!taskId) return;
    if (!token) {
      // Signed out there is no take to load — say so, rather than looking like one was lost.
      log('[LP Mobile] Recording: no token, nothing loaded', { taskId, slot });
      return;
    }
    let cancelled = false;
    void listRecordings(taskId, token).then(async (rows) => {
      const row = rows.find((candidate) => candidate.slot === slot);
      if (!cancelled) {
        log('[LP Mobile] Recording: load', {
          taskId,
          slot,
          rows: rows.length,
          matched: Boolean(row),
          fileId: row?.fileId ?? null,
        });
      }
      if (!row || cancelled) return;
      const url = await getRecordingUrl(row.fileId, token);
      log('[LP Mobile] Recording: resolved', {
        taskId,
        slot,
        fileId: row.fileId,
        playable: Boolean(url),
      });
      if (!cancelled && url) setStored({ row, url });
    });
    return () => {
      cancelled = true;
    };
  }, [token, taskId, slot]);

  const start = useCallback(async () => {
    if (!capture.begin()) return;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        capture.reset();
        setErrorCode('permission');
        return;
      }
      interruptActiveReaderMedia();
      await setAudioModeAsync({
        allowsRecording: true,
        shouldPlayInBackground: false,
        playsInSilentMode: true,
        allowsBackgroundRecording: false,
      });
      if (isAppInBackground()) {
        capture.reset();
        return;
      }
      await recorder.prepareToRecordAsync();
      if (isAppInBackground()) {
        // Do not start an unattended take if preparation crossed an app switch.
        // Android tears down the prepared recorder even when stop reports no audio.
        await recorder.stop();
        capture.reset();
        return;
      }
      setPreviewUri(null);
      setFinalizedUri(null);
      lastUriRef.current = null;
      durationRef.current = 0;
      setErrorCode(null);
      recorder.record();
      capture.started();
      setPhase('recording');
    } catch (err) {
      capture.reset();
      log('[LP Mobile] Could not start recording', err);
      setErrorCode('capture');
    }
  }, [capture, recorder]);

  const stop = useCallback(() => {
    void stopAndSave();
  }, [stopAndSave]);

  const retry = useCallback(() => {
    const uri = lastUriRef.current;
    if (!uri || !token) return;
    const fileId = makeSyncId();
    setPhase('uploading');
    setErrorCode(null);
    void uploadRecording({
      uri,
      fileId,
      mime: RECORDED_MIME,
      fileName: `${fileId}.m4a`,
      taskId,
      slot,
      durationMs: durationRef.current,
      token,
    })
      .then(async () => {
        const url = await getRecordingUrl(fileId, token);
        if (url) {
          setStored({
            row: {
              fileId,
              kind: 'task_recording',
              ownerType: 'task',
              ownerId: taskId,
              slot,
              mime: RECORDED_MIME,
              byteSize: 0,
              durationMs: durationRef.current,
              createdAt: Date.now(),
            },
            url,
          });
        }
        setPhase('saved');
      })
      .catch((err) => {
        log('[LP Mobile] Recording retry failed', err instanceof UploadError ? err.status : 0);
        setErrorCode('upload');
        setPhase('error');
      });
  }, [token, taskId, slot]);

  const remove = useCallback(async () => {
    if (stored && token) await deleteRecording(stored.row.fileId, token);
    setStored(null);
    setPreviewUri(null);
    setFinalizedUri(null);
    lastUriRef.current = null;
    setPhase('idle');
  }, [stored, token]);

  const elapsed = recorderState.durationMillis;
  const hasTake = Boolean(previewUri || stored);

  return (
    <View className="gap-3 rounded-lg border border-border bg-card p-4">
      {stimulus.prompt ? (
        <View className="gap-0.5">
          {/* The prompt is L2 exercise text, so it is tokenized like the instructions;
              its L1 translation follows when the display setting asks for one. */}
          <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={stimulus.prompt} l2Code={l2Lang.code} />
          {promptTranslation ? (
            <Text className="text-sm text-muted-foreground">{promptTranslation}</Text>
          ) : null}
        </View>
      ) : null}

      <View className="flex-row flex-wrap items-center gap-3">
        {phase !== 'recording' ? (
          <Pressable
            onPress={() => void start()}
            disabled={phase === 'uploading'}
            className="rounded-md bg-primary px-4 py-2 active:opacity-80"
          >
            <Text className="text-sm font-medium text-primary-foreground">
              {hasTake ? t('task.rerecord') : t('task.record')}
            </Text>
          </Pressable>
        ) : (
          <Pressable onPress={stop} className="rounded-md border border-border px-4 py-2 active:opacity-80">
            <Text className="text-sm font-medium text-foreground">{t('task.stop_recording')}</Text>
          </Pressable>
        )}

        {phase === 'recording' ? (
          <Text className="font-mono text-sm text-foreground">
            {formatDuration(elapsed)} / {formatDuration(maxSeconds * 1000)}
          </Text>
        ) : null}

        {phase === 'uploading' ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator size="small" />
            <Text className="text-sm text-muted-foreground">{t('task.recording_uploading')}</Text>
          </View>
        ) : null}

        {phase === 'saved' ? (
          <Text className="text-sm text-muted-foreground">{t('task.recording_saved')}</Text>
        ) : null}

        {phase === 'pending' ? (
          <Text className="text-sm text-muted-foreground">{t('task.recording_upload_pending')}</Text>
        ) : null}

        {phase === 'error' ? (
          <Pressable onPress={retry} className="rounded-md border border-border px-3 py-1.5 active:opacity-80">
            <Text className="text-sm text-foreground">{t('task.recording_retry')}</Text>
          </Pressable>
        ) : null}

        {stored ? (
          <Pressable
            onPress={() => void remove()}
            className="rounded-md border border-border px-3 py-1.5 active:opacity-80"
          >
            <Text className="text-sm text-foreground">{t('task.delete_recording')}</Text>
          </Pressable>
        ) : null}
      </View>

      {(previewUri || stored?.url) && phase !== 'recording' ? (
        <Pressable
          onPress={() => {
            if (playerStatus.playing) player.pause();
            else {
              interruptActiveReaderMedia();
              player.play();
            }
          }}
          className="rounded-md border border-border px-3 py-2 active:opacity-80"
        >
          <Text className="text-sm text-foreground">
            {playerStatus.playing ? t('task.stop_recording') : t('task.play_my_recording')}
          </Text>
        </Pressable>
      ) : null}

      {errorCode === 'permission' ? (
        <Text className="text-sm text-muted-foreground">{t('task.recording_permission_denied')}</Text>
      ) : null}
      {phase === 'recording' ? (
        <Text className="text-sm text-muted-foreground">{t('task.recording_keep_screen_open')}</Text>
      ) : null}
      {errorCode === 'capture' ? (
        <Text className="text-sm text-muted-foreground">{t('task.recording_capture_failed')}</Text>
      ) : null}
      {errorCode === 'upload' ? (
        <Text className="text-sm text-muted-foreground">{t('task.recording_upload_failed')}</Text>
      ) : null}
    </View>
  );
}
