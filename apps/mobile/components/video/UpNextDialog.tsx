import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Text, View, useWindowDimensions } from 'react-native';
import type { YouTubeVideo } from '@langplayer/shared';
import { Button, buttonTextClass } from '@/components/ui/button';
import * as Dialog from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { VideoCard } from './VideoCard';

const SECONDS = 15;

// Clip each rotating semicircle to its own half of the track.
function CountdownRing({ remaining }: { remaining: number }) {
  const degrees = remaining / SECONDS * 360;
  return (
    <View className="h-14 w-14 items-center justify-center">
      <View className="absolute inset-0 rounded-full border-4 border-muted" />
      {[0, 1].map(side => (
        <View key={side} className="absolute inset-0" style={{ transform: [{ rotate: `${side * 180}deg` }] }}>
          <View className="absolute right-0 h-14 w-7 overflow-hidden">
            <View className="absolute right-0 h-14 w-14" style={{
              transform: [{ rotate: `${Math.max(0, Math.min(180, degrees - side * 180))}deg` }],
            }}>
              <View className="h-14 w-7 overflow-hidden">
                <View className="h-14 w-14 rounded-full border-4 border-primary" />
              </View>
            </View>
          </View>
        </View>
      ))}
      <Text className="text-lg font-semibold text-foreground">{remaining}</Text>
    </View>
  );
}

interface Props {
  video: YouTubeVideo;
  onCancel: () => void;
  onNext: () => void;
}

export function UpNextDialog({ video, onCancel, onNext }: Props) {
  const t = useT();
  const { height } = useWindowDimensions();
  const [remaining, setRemaining] = useState(SECONDS);
  const finished = useRef(false);
  const finish = useCallback((advance: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onCancel();
    if (advance && AppState.currentState === 'active') onNext();
  }, [onCancel, onNext]);

  useEffect(() => {
    const deadline = Date.now() + SECONDS * 1000;
    const timer = setInterval(() => {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 0) finish(true);
      else setRemaining(left);
    }, 250);
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') finish(false);
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [finish]);

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) finish(false); }}>
      <Dialog.Portal>
        <Dialog.Content className="w-[90%] max-w-sm gap-3 bg-card p-4">
          <View className="flex-row items-center justify-between">
            <Dialog.Title className="text-lg font-semibold text-foreground">{t('title.up_next')}</Dialog.Title>
            <CountdownRing remaining={remaining} />
          </View>
          <VideoCard video={video} layout={height < 540 ? 'list' : 'card'}
            showActionsMenu={false} onQueueSelect={() => finish(true)} />
          <View className="flex-row gap-3">
            <Button variant="outline" className="flex-1" onPress={() => finish(false)}>
              <Text className={buttonTextClass('outline')}>{t('action.cancel')}</Text>
            </Button>
            <Button className="flex-1" onPress={() => finish(true)}>
              <Text className={buttonTextClass('default')}>{t('player.next_video')}</Text>
            </Button>
          </View>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
