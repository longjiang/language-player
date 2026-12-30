import React, { useState, useCallback, useMemo } from 'react';
import { Text, View, Platform, AppState } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import { router } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useSavedWordsContext } from '@/contexts/SavedWordsContext';
import { useSyncStatus } from '@/contexts/SyncStatusContext';
import { useT } from '@/hooks/use-t';
import { baseCode, countSavedWordsToday, useLocalDayWindow } from '@langplayer/utils';
import { useUserLibraryCounts } from '@langplayer/api-client';
import { confirmLogoutIfOffline } from '@/lib/logout-guard';
import { usePalette } from '@/hooks/use-palette';
import { e2e } from '@/lib/e2e';
import { AboutDialog } from '@/components/about/AboutDialog';
import { useSettingsDialog } from '@/contexts/SettingsDialogContext';

function subscribeDayResume(refresh: () => void) {
  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active') refresh();
  });
  return () => subscription.remove();
}

export function UserMenu() {
  const colors = usePalette();
  const { user, logout, loading } = useAuth();
  const { l1Lang, l2Lang } = useLanguage();
  const { collectionCounts } = useUserLibraryContext();
  const { savedWords, collectionCountReady } = useSavedWordsContext();
  const { day, refresh: refreshLocalDay } = useLocalDayWindow(subscribeDayResume);
  const roster = savedWords[l2Lang.code];
  const savedWordsCount = useMemo(() => collectionCountReady ? countSavedWordsToday(roster ?? [], day) : null, [collectionCountReady, roster, day]);
  const { status } = useSyncStatus();
  const { counts: remoteCounts, refresh: refreshCounts } = useUserLibraryCounts({
    ownerId: loading ? null : user?.id ?? null, l2: baseCode(l2Lang.code),
    enabled: !status.effectiveOffline,
  });
  const t = useT();
  const { openSettings } = useSettingsDialog();
  const [aboutOpen, setAboutOpen] = useState(false);

  const initial = user?.email?.charAt(0)?.toUpperCase() ?? '?';
  const displayName = user
    ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email
    : null;

  const handleLogout = useCallback(() => {
    confirmLogoutIfOffline(t, status.effectiveOffline, () => {
      void logout().then(() => router.replace('/login' as any));
    });
  }, [t, status.effectiveOffline, logout, openSettings]);

  const handleAction = useCallback(
    (event: string) => {
      switch (event) {
        case 'profile':
          router.push('/(tabs)/(me)/profile' as any);
          break;
        case 'settings':
          // Settings is a modal (ADR-0042) — open it in place, no navigation.
          openSettings();
          break;
        case 'sync':
          openSettings('sync');
          break;
        case 'history':
          router.push('/(tabs)/(media)/watch-history' as any);
          break;
        case 'playlists':
          router.push('/(tabs)/(me)/playlists' as any);
          break;
        case 'liked':
          router.push('/(tabs)/(me)/liked-videos' as any);
          break;
        case 'channels':
          router.push('/(tabs)/(media)/my-channels' as any);
          break;
        case 'saved-words':
          router.push('/(tabs)/(vocab)/saved-words' as any);
          break;
        case 'support':
          router.push('/(tabs)/(me)/support' as any);
          break;
        case 'about':
          setAboutOpen(true);
          break;
        case 'login':
          router.push('/login' as any);
          break;
        case 'logout':
          handleLogout();
          break;
      }
    },
    [handleLogout, openSettings],
  );

  // Native UIMenu/PopupMenu. `imageColor` must be set or New-Arch iOS 26 tints
  // SF Symbols transparent (react-native-menu#1034/#1200).
  const sf = (name: string) => (Platform.OS === 'ios' ? name : undefined);
  const item = (
    id: string,
    title: string,
    symbol: string,
    destructive = false,
  ) => ({
    id,
    title,
    image: sf(symbol),
    imageColor: colors.mutedForeground,
    ...(destructive ? { attributes: { destructive: true } } : {}),
  });

  // SPEC-053: preserve native sync state in the account menu without a
  // dedicated header control. Include counts and state text, not color alone.
  const { effectiveOffline, syncing, pendingCount, errorCount } = status;
  const badgeCount = pendingCount + errorCount;
  const statusParts = [
    errorCount > 0 ? `${t('msg.needs_attention')}: ${errorCount}` : null,
    effectiveOffline ? t('label.offline') : syncing ? t('msg.syncing') : null,
    pendingCount > 0 ? t('msg.pending_changes', { count: pendingCount }) : null,
    !effectiveOffline && !syncing && badgeCount === 0 ? t('msg.synced') : null,
  ].filter(Boolean);
  const syncSummary = statusParts.join(' · ');
  const syncLabel = `${t('title.sync_status')} — ${syncSummary}`;
  const syncItem = {
    ...item(
      'sync',
      Platform.OS === 'ios' ? t('title.sync_status') : syncLabel,
      errorCount > 0 ? 'exclamationmark.icloud' : effectiveOffline ? 'icloud.slash' : syncing ? 'icloud.and.arrow.up' : 'icloud',
    ),
    // Native menu subtitles are iOS-only; Android has the same text in title.
    ...(Platform.OS === 'ios' ? { subtitle: syncSummary } : {}),
  };

  const countLabel = (title: string, count: number | null | undefined) =>
    typeof count === 'number' && Number.isFinite(count) && count > 0 ? `${title} · ${count.toLocaleString(l1Lang.code)}` : title;

  const loggedInItems = [
    item('profile', displayName ?? t('title.profile'), 'person.crop.circle'),
    item('settings', t('title.settings'), 'gearshape'),
    syncItem,
    item('history', countLabel(t('title.watch_history'), remoteCounts.watchHistory), 'clock'),
    item('playlists', countLabel(t('title.playlists'), collectionCounts.playlists), 'list.bullet'),
    item('liked', countLabel(t('title.liked_videos'), collectionCounts.likedVideos), 'heart'),
    item('channels', countLabel(t('title.my_channels'), remoteCounts.myChannels), 'tv'),
    item('saved-words', countLabel(t('title.saved_words'), savedWordsCount), 'bookmark'),
    item('support', t('title.support'), 'lifepreserver'),
    item('about', t('title.about'), 'info.circle'),
    item('logout', t('action.log_out'), 'arrow.right.square', true),
  ];
  const loggedOutItems = [
    item('login', t('action.log_in'), 'person.crop.circle.badge.check'),
    syncItem,
    item('support', t('title.support'), 'lifepreserver'),
    item('history', t('title.watch_history'), 'clock'),
    item('playlists', t('title.playlists'), 'list.bullet'),
    item('liked', t('title.liked_videos'), 'heart'),
    item('channels', t('title.my_channels'), 'tv'),
    item('saved-words', t('title.saved_words'), 'bookmark'),
    item('about', t('title.about'), 'info.circle'),
  ];

  return (
    <>
      <MenuView
        onOpenMenu={() => { refreshLocalDay(); refreshCounts(); }}
        onPressAction={({ nativeEvent }) => handleAction(nativeEvent.event)}
        actions={user ? loggedInItems : loggedOutItems}
      >
        <Pressable
          className="size-11 items-center justify-center rounded-full active:bg-muted"
          accessibilityRole="button"
          accessibilityLabel={`${displayName ?? t('a11y.menu')} · ${syncLabel}`}
          {...e2e('header-user-menu')}
        >
          <View className="size-8 items-center justify-center rounded-full border border-highlight-foreground/25 bg-highlight">
            <Text className="text-sm font-bold text-highlight-foreground">{initial}</Text>
          </View>
          {(badgeCount > 0 || effectiveOffline || syncing) && (
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              className={badgeCount > 0
                ? 'absolute right-1 top-1 h-4 min-w-4 items-center justify-center rounded-full border border-background bg-destructive px-1'
                : 'absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full border border-background bg-muted-foreground'}
            >
              {badgeCount > 0 && (
                <Text className="text-[10px] font-bold leading-3 text-destructive-foreground">
                  {badgeCount > 99 ? '99+' : badgeCount}
                </Text>
              )}
            </View>
          )}
        </Pressable>
      </MenuView>
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </>
  );
}
