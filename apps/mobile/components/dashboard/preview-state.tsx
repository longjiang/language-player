import React, { useEffect, useState } from 'react';
import { Alert, Image, Text } from 'react-native';
import { useT } from '@/hooks/use-t';
import { WidgetMessage } from './widget-state';

export function PreviewCue({ saved, offline }: { saved: boolean; offline?: boolean }) {
  const t = useT();
  if (!saved) return null;
  return (
    <Text accessibilityLiveRegion="polite" numberOfLines={2} className="px-2 py-0.5 text-[11px] text-muted-foreground">
      {t('dashboard.saved_preview')}{offline ? ` · ${t('dashboard.online_preview_requires_connection')}` : ''}
    </Text>
  );
}

export function OfflinePreviewMessage() {
  const t = useT();
  return <WidgetMessage compact message={t('dashboard.offline_preview_unavailable')} />;
}

export function useRemotePreviewAction(offline: boolean) {
  const t = useT();
  return (open: () => void) => {
    if (offline) Alert.alert(t('dashboard.online_preview_requires_connection'));
    else open();
  };
}

export function PreviewThumbnail({ uri, label, fallback }: { uri?: string; label: string; fallback?: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  if (!uri || failed) return fallback ?? null;
  return <Image source={{ uri }} accessibilityLabel={label} className="h-full w-full" resizeMode="cover" onError={() => setFailed(true)} />;
}
