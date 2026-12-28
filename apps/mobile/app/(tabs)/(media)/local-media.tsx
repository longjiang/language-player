import { useLanguage } from '@/contexts/LanguageContext';
import { useStudySurface } from '@/lib/study-time';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useLocalMedia } from '@/hooks/use-local-media';
import type { SubtitleLine } from '@langplayer/shared';
import { findActiveLineIndex } from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { ICON_ON_PRIMARY, ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';
import { Play, Pause, SkipBack, SkipForward, Upload, FileText, X, FileVideo, FileAudio, TriangleAlert } from 'lucide-react-native';

export default function LocalMediaScreen() {
  const t = useT();
  const {l2Lang}=useLanguage();
  const localMedia = useLocalMedia();
  const { width: screenWidth, isLg } = useResponsive();
  const hasSubtitles = localMedia.subtitleLines.length > 0;
  const contentWidth = Math.min(screenWidth, 1280);
  const asideWidth = 320;
  // The lg+ row adds px-4 (32pt total) and gap-6 (24pt) around the player column.
  const playerWidth = isLg && hasSubtitles ? contentWidth - 32 - asideWidth - 24 : contentWidth;
  const videoHeight = (playerWidth / 16) * 9;

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(true);
  useStudySurface(localMedia.isAudio?'listening':'video',l2Lang.code,!!localMedia.mediaUri,true,{position:currentTime,playing:!paused&&!buffering});

  const player = useVideoPlayer(
    localMedia.mediaUri ? { uri: localMedia.mediaUri } : null,
    (p) => {
      if (localMedia.savedPosition > 0) {
        p.seekBy(localMedia.savedPosition);
      }
      p.play();
    },
  );

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Time polling
  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setCurrentTime(player.currentTime);
      setDuration(player.duration);
    }, 500);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [player]);

  // Auto-save position every 5 seconds
  useEffect(() => {
    if (!localMedia.hasMedia) return;
    const interval = setInterval(() => {
      if (player.currentTime > 0) {
        localMedia.savePosition(player.currentTime);
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [localMedia.hasMedia, localMedia.savePosition, player]);

  // Listen to player events
  useEffect(() => {
    const onPlaying = player.addListener('playingChange', (p) => {
      setPaused(!p.isPlaying);
    });
    const onStatus = player.addListener('statusChange', (p) => {
      setBuffering(p.status === 'loading');
    });
    return () => {
      onPlaying.remove();
      onStatus.remove();
    };
  }, [player]);

  const handlePlayPause = useCallback(() => {
    if (paused) { player.play(); setPaused(false); }
    else { player.pause(); setPaused(true); }
  }, [paused, player]);

  const handleRewind = useCallback(() => player.seekBy(-2), [player]);

  const handlePrevLine = useCallback(() => {
    if (localMedia.subtitleLines.length === 0) { player.seekBy(-3); return; }
    // Always seek to the previous line (the line before the currently active
    // one) — never to the start of the current line. When already on the first
    // line (or before it) there is no previous line, so fall back to a rewind.
    const prevIndex = findActiveLineIndex(localMedia.subtitleLines.map((l) => l.starttime), currentTime) - 1;
    const prev = prevIndex >= 0 ? localMedia.subtitleLines[prevIndex] : null;
    if (prev) {
      player.seekBy(prev.starttime - currentTime);
    } else {
      player.seekBy(-3);
    }
  }, [currentTime, localMedia.subtitleLines, player]);

  const handleNextLine = useCallback(() => {
    if (localMedia.subtitleLines.length === 0) { player.seekBy(3); return; }
    for (let i = 0; i < localMedia.subtitleLines.length; i++) {
      if (localMedia.subtitleLines[i]!.starttime > currentTime + 0.5) {
        player.seekBy(localMedia.subtitleLines[i]!.starttime - currentTime);
        return;
      }
    }
    player.seekBy(3);
  }, [currentTime, localMedia.subtitleLines, player]);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const progress = duration > 0 ? currentTime / duration : 0;

  // ── File bar (matches web's CustomMediaUpload compact bar) ──
  const FileBar = () => (
    <View className="flex-row items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
      {localMedia.isAudio ? (
        <FileAudio size={16} color={ICON_MUTED} />
      ) : (
        <FileVideo size={16} color={ICON_MUTED} />
      )}
      <Text className="flex-1 truncate text-sm font-medium text-foreground" numberOfLines={1}>
        {localMedia.fileName ?? t('label.untitled_video')}
      </Text>
      <Button
        onPress={localMedia.loadCaptions}
        variant="ghost"
        size="sm"
      >
        <FileText size={14} color={ICON_MUTED} />
        <Text className="text-xs font-medium text-foreground">
          {hasSubtitles ? `${localMedia.subtitleLines.length} captions` : 'Add captions'}
        </Text>
      </Button>
      <Button
        onPress={localMedia.clear}
        variant="ghost"
        size="icon"
      >
        <X size={14} color={ICON_MUTED} />
      </Button>
    </View>
  );

  // ── Player ──
  const PlayerSection = () => (
    <View>
      {/* Video mode: full VideoView */}
      {!localMedia.isAudio && (
        <View className="relative w-full bg-black" style={{ height: videoHeight }}>
          <VideoView
            player={player}
            style={{ width: '100%', height: '100%' }}
            nativeControls={false}
          />
          {buffering && (
            <View className="absolute inset-0 items-center justify-center bg-black/50">
              <ActivityIndicator size="large" color={ICON_ON_PRIMARY} />
            </View>
          )}
        </View>
      )}

      {/* Audio mode: styled card matching web's HTML5Player audio UI */}
      {localMedia.isAudio && (
        <View className="mx-4 items-center justify-center rounded-xl border border-border bg-card px-4 py-10">
          <Text className="mb-3 text-5xl">🎵</Text>
          <Text className="mb-3 text-sm font-medium text-muted-foreground" numberOfLines={1}>
            {localMedia.fileName ?? t('label.untitled_video')}
          </Text>
          {buffering && (
            <ActivityIndicator size="small" color={ICON_MUTED} />
          )}
        </View>
      )}

      {/* Progress bar */}
      <Pressable
        className="h-1 bg-muted"
        onPress={(e) => {
          const pct = e.nativeEvent.locationX / playerWidth;
          player.seekBy(pct * duration - currentTime);
        }}
      >
        <View className="h-full bg-primary" style={{ width: `${progress * 100}%` }} />
      </Pressable>

      {/* Controls — matching web's VideoControlBar */}
      <View className="flex-row items-center justify-between border-b border-border px-4 py-2">
        <Text className="text-xs text-muted-foreground">
          {formatTime(currentTime)} / {formatTime(duration)}
        </Text>
        <View className="flex-row items-center gap-3">
          <Pressable onPress={handlePrevLine} className="rounded p-1 active:bg-muted">
            <SkipBack size={20} className="text-foreground" />
          </Pressable>
          <Pressable onPress={handlePlayPause} className="rounded-full bg-primary p-2 active:bg-primary/80">
            {paused ? <Play size={20} color={ICON_ON_PRIMARY} /> : <Pause size={20} color={ICON_ON_PRIMARY} />}
          </Pressable>
          <Pressable onPress={handleRewind} className="rounded p-1 active:bg-muted">
            <SkipForward size={20} className="text-foreground" />
          </Pressable>
        </View>
        <View className="w-16" />
      </View>
    </View>
  );

  const subtitlesList = hasSubtitles ? (
    <View className="px-4 py-3">
      {localMedia.subtitleLines.map((line, i) => {
        const isActive = currentTime >= line.starttime &&
          (i + 1 < localMedia.subtitleLines.length
            ? currentTime < localMedia.subtitleLines[i + 1]!.starttime
            : true);
        return (
          <Pressable
            key={i}
            onPress={() => player.seekBy(line.starttime - currentTime)}
            className={`mb-2 rounded-lg px-3 py-2 ${isActive ? 'bg-primary/10 border border-primary/30' : ''}`}
          >
            <Text className={`text-sm ${isActive ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
              {line.line}
            </Text>
            <Text className="mt-0.5 text-xs text-muted-foreground">{formatTime(line.starttime)}</Text>
          </Pressable>
        );
      })}
    </View>
  ) : null;

  return (
    <PageContainer maxWidth="7xl">
      <Text className="px-4 py-5 mb-4 text-xl font-bold text-foreground">{t('title.local_media')}</Text>

      {/* A file/state that can no longer be read (the remembered file was
          deleted, or the pick could not be copied into the sandbox). The upload
          area below is the recovery: pick the file again. */}
      {localMedia.error && (
        <View className="mx-4 mb-3 flex-row items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
          <TriangleAlert size={16} color={ICON_DESTRUCTIVE} />
          <Text className="flex-1 text-xs text-destructive">
            {t(localMedia.error)}
          </Text>
          <Pressable onPress={localMedia.clearError} className="rounded p-1 active:bg-muted">
            <X size={14} color={ICON_MUTED} />
          </Pressable>
        </View>
      )}

      {/* Upload state — matches web's dashed border upload area */}
      {!localMedia.hasMedia && (
        <View className="mx-4 flex-1 items-center justify-center rounded-xl border-2 border-dashed border-muted-foreground/30 p-10">
          <Upload size={48} className="mb-4 text-muted-foreground/40" />
          <Text className="mb-2 text-sm text-muted-foreground">{t('msg.drop_media_here')}</Text>
          <Text className="mb-4 text-xs text-muted-foreground/60">{t('msg.supported_media_formats')}</Text>
          <Button
            onPress={localMedia.openFile}
            variant="outline"
          >
            <Upload size={16} className="text-foreground" />
            <Text className={buttonTextClass('outline')}>{t('action.browse')}</Text>
          </Button>
        </View>
      )}

      {/* Media loaded — file bar + player + subtitles */}
      {localMedia.hasMedia && (
        isLg && hasSubtitles ? (
          /* lg + captions: player column and transcript each scroll independently
             (matches web's lg:overflow-y-auto columns). */
          <View className="flex-1">
            <View className="flex-1 flex-row gap-6 min-h-0 px-4">
              <View className="min-w-0 flex-1">
                <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
                  <View className="px-4 pb-2">
                    <FileBar />
                  </View>
                  <PlayerSection />
                </ScrollView>
              </View>
              <View className="min-h-0" style={{ width: asideWidth }}>
                <ScrollView className="flex-1">{subtitlesList}</ScrollView>
              </View>
            </View>
          </View>
        ) : (
          /* Stacked with captions, or full-width without captions: the whole
             page scrolls so controls below the player stay reachable (web parity). */
          <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 20 }}>
            <View className="px-4 pb-2">
              <FileBar />
            </View>
            <PlayerSection />
            {subtitlesList}
          </ScrollView>
        )
      )}
    </PageContainer>
  );
}
