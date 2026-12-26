import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { CloudDownload, Image as ImageIcon, Upload } from 'lucide-react-native';
import { baseCode } from '@langplayer/utils';
import { dashboardShelfImageId, firstDashboardShelfImage } from '@langplayer/shared';
import { useAuth } from '@/contexts/AuthContext';
import { listShelf } from '@/lib/shelf-sync';
import { getGalleryPreview, discardGalleryPreview } from '@/lib/image-gallery-preview-cache';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import {
  loadImageGallery,
  saveImageGallery,
  type PersistedImageEntry,
} from '@/lib/image-reader-store';
import { stageDashboardImageAssets } from '@/lib/image-reader-handoff';
import { log, logwarn } from '@/lib/logger';
import { ICON_MUTED, ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetSkeleton } from './widget-state';
import { OfflinePreviewMessage, useRemotePreviewAction } from './preview-state';
import { useDashboardPreview } from './use-dashboard-preview';
import type { DashboardWidgetProps } from './widget-types';

interface GalleryState {
  l2: string;
  owner: string | null;
  status: 'loading' | 'ready' | 'error';
  entries: PersistedImageEntry[];
}

/**
 * Image Reader — a 1×1, title-less tile showing the most recent image, with
 * side arrows for the current L2's recent images (SPEC-146). Empty shows a
 * picker placeholder that hands the chosen assets to the full reader's existing
 * import/OCR/shelf pipeline through the native photo picker.
 */
export function ImageReaderWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
  const [state, setState] = useState<GalleryState | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [pickError, setPickError] = useState<string | null>(null);
  const wide = size?.cols === 2;
  const scopeReady = !authLoading;

  useEffect(() => {
    if (!scopeReady) return;
    let cancelled = false;
    setState((prev) =>
      prev?.l2 === l2Code && prev.owner === userId && prev.status === 'ready'
        ? prev
        : { l2: l2Code, owner: userId, status: 'loading', entries: [] },
    );
    loadImageGallery(l2Code)
      .then((gallery) => {
        if (cancelled) return;
        const entries = (gallery?.entries ?? [])
          .filter((entry) => !!entry.uri)
          .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
        setState({ l2: l2Code, owner: userId, status: 'ready', entries });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        log('[LP Mobile] dashboard image widget could not load local gallery', { l2: l2Code, err: String(err) });
        setState((prev) =>
          prev?.l2 === l2Code && prev.owner === userId && prev.status === 'ready' && prev.entries.length
            ? prev
            : { l2: l2Code, owner: userId, status: 'error', entries: [] },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [l2Code, refreshToken, retryKey, scopeReady, userId]);

  const current = scopeReady && state?.l2 === l2Code && state.owner === userId ? state : null;
  const loadCloud = useCallback(async () => {
    const item = firstDashboardShelfImage((await listShelf('image')).items, l2Code);
    return item ? [{ sha256: item.sha256, title: item.title }] : [];
  }, [l2Code]);
  const cloudEnabled = !!userId && current?.status === 'ready' && current.entries.length === 0;
  const preview = useDashboardPreview({
    feed: 'image-reader',
    enabled: cloudEnabled,
    refreshToken,
    load: loadCloud,
    // Image tiles use the shared private owner/SHA byte cache; other
    // dashboard feeds retain their existing preview mechanism.
    prepare: (items) => ({items,previews:[]}),
  });
  const cloud = cloudEnabled ? preview.items[0] : undefined;
  const remoteAction = useRemotePreviewAction(preview.offline);

  const openImage = async (entry: PersistedImageEntry) => {
    try {
      const gallery = await loadImageGallery(l2Code);
      const entries = (gallery?.entries?.length ? gallery.entries : [entry])
        .map((item) => ({ ...item, dataUrl: null }));
      await saveImageGallery(l2Code, { entries, currentId: entry.id });
    } catch (err) {
      logwarn('[LP Mobile] dashboard image widget could not remember the selected image', {
        err: String(err),
      }); // non-info-level: caught persistence error — stack trace needed
    }
    // Deep-link the tap: the reader's default landing is its shelf, so a plain
    // push would show the gallery instead of the tapped image.
    router.push(`/(tabs)/(reading)/image-reader?image=${encodeURIComponent(entry.id)}` as any);
  };

  const pickImages = useCallback(async () => {
    setPickError(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.9,
      });
      if (res.canceled || !res.assets?.length) return;
      stageDashboardImageAssets(l2Code, res.assets.map((asset) => ({
        uri: asset.uri,
        fileName: asset.fileName,
        mimeType: asset.mimeType ?? undefined,
      })));
      router.push('/(tabs)/(reading)/image-reader' as any);
    } catch (err) {
      logwarn('[LP Mobile] dashboard image widget picker failed', { err: String(err) }); // non-info-level: caught picker error — stack trace needed
      setPickError(t('msg.failed_to_load_images'));
    }
  }, [l2Code, t]);

  return (
    <DashboardWidgetShell
      id="image-reader"
      title={t('title.image_reader')}
      hideHeading
      bodyClassName="min-h-0"
    >
      {current?.status === 'ready' && (current.entries.length > 0 || !!cloud) && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('action.upload')} onPress={() => void pickImages()}
          hitSlop={6} className="absolute right-2 top-2 z-10 h-8 w-8 items-center justify-center rounded-full bg-card/95">
          <Upload size={16} color={ICON_MUTED} />
        </Pressable>
      )}
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" columns={wide ? 2 : 1} />
      ) : current.status === 'error' ? (
        <WidgetErrorState compact onRetry={() => setRetryKey((key) => key + 1)} />
      ) : cloudEnabled && preview.loading ? (
        <WidgetSkeleton variant="strip" columns={wide ? 2 : 1} />
      ) : cloudEnabled && preview.offlineEmpty ? (
        <OfflinePreviewMessage />
      ) : cloudEnabled && preview.error ? (
        <WidgetErrorState compact onRetry={preview.retry} />
      ) : cloud ? (
        <CloudImageCard
          key={`${userId}:${cloud.sha256}`}
          owner={userId}
          sha256={cloud.sha256}
          label={cloud.title || t('title.image_reader')}
          onlineOnlyLabel={t('msg.online_only')}
          connectionLabel={t('dashboard.online_preview_requires_connection')}
          savedLabel={t('dashboard.saved_preview')}
          offline={preview.offline}
          saved={preview.saved}
          cachedUri={preview.images[cloud.sha256]}
          onPress={() => remoteAction(() => router.push({
            pathname: '/(tabs)/(reading)/image-reader',
            params: { image: dashboardShelfImageId(cloud.sha256) },
          }))}
        />
      ) : current.entries.length === 0 ? (
        <Pressable
          onPress={() => void pickImages()}
          accessibilityRole="button"
          accessibilityLabel={t('action.select_images')}
          className="h-full flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-muted-foreground/30 px-3"
          testID="dashboard-image-picker"
        >
          <ImageIcon size={26} color={ICON_MUTED} />
          <Text className="text-center text-[11px] leading-snug text-muted-foreground" numberOfLines={2}>
            {t('action.select_images')}
          </Text>
          <View className="flex-row items-center gap-1 rounded-md border border-border bg-background px-2 py-1">
            <Upload size={12} color={ICON_MUTED} />
            <Text className="text-[11px] font-medium text-foreground">{t('action.upload')}</Text>
          </View>
          {pickError && (
            <Text className="text-center text-[10px] leading-snug text-destructive" numberOfLines={2}>
              {pickError}
            </Text>
          )}
        </Pressable>
      ) : (
        <WidgetCarousel
          items={current.entries}
          stateKey={`image-reader:${l2Code}`}
          ariaLabel={t('title.image_reader')}
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems) => (
            <View className={`h-full w-full flex-row ${pageItems.length > 1 ? 'gap-0.5' : ''}`}>
              {pageItems.map((entry) => {
                const label = entry.title || entry.name || t('title.image_reader');
                return (
                  <Pressable
                    key={entry.id}
                    onPress={() => void openImage(entry)}
                    accessibilityRole="link"
                    accessibilityLabel={label}
                    className="h-full flex-1 overflow-hidden"
                  >
                    <Image source={{ uri: entry.uri }} className="h-full w-full" resizeMode="cover" />
                  </Pressable>
                );
              })}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}


function CloudImageCard({ owner, sha256, label, onlineOnlyLabel, connectionLabel, savedLabel, offline, saved, cachedUri, onPress }: {
  owner?: string | null;
  sha256: string;
  label: string;
  onlineOnlyLabel: string;
  connectionLabel: string;
  savedLabel: string;
  offline: boolean;
  saved: boolean;
  cachedUri?: string;
  onPress: () => void;
}) {
  const [uri, setUri] = useState<string | null>(null);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [urlFailed, setUrlFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailedUri(null); setUrlFailed(false); setUri(null);
    void getGalleryPreview(owner,sha256,!offline).then(
      (url) => { if (active) { setUri(url);setUrlFailed(!url); } },
      () => { if (active) setUrlFailed(true); },
    );
    return () => { active = false; };
  }, [owner,offline,sha256]);
  const displayed = uri && uri !== failedUri ? uri : cachedUri;
  const hasImage = !!displayed && displayed !== failedUri;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${label}, ${offline ? connectionLabel : onlineOnlyLabel}`}
      onPress={onPress} className="relative h-full flex-1 overflow-hidden bg-muted"
      testID="dashboard-image-cloud-preview">
      {hasImage ? (
        <>
          <Image source={{ uri: displayed }} className="h-full w-full" resizeMode="cover"
            onError={() => {setFailedUri(displayed);if(owner && displayed===uri)void discardGalleryPreview(owner,sha256);}} />
          <View pointerEvents="none" className="absolute left-1 top-1 rounded-full bg-black/60 p-1">
            <CloudDownload size={14} color={ICON_ON_PRIMARY} />
          </View>
          {saved && <Text numberOfLines={2} className="absolute bottom-1 left-1 right-1 rounded bg-card/95 px-1 py-0.5 text-[10px] text-foreground">
            {savedLabel}
          </Text>}
        </>
      ) : (
        <View className="h-full items-center justify-center gap-1 px-2">
          <CloudDownload size={22} color={ICON_MUTED} />
          {(offline || urlFailed || failedUri) && <Text numberOfLines={2} className="text-center text-xs text-muted-foreground">
            {label} · {offline ? connectionLabel : onlineOnlyLabel}
          </Text>}
        </View>
      )}
    </Pressable>
  );
}
