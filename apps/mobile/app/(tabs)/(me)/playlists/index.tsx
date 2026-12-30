import { MediaGridCell, mediaGridInsets } from '@/components/ui/media-grid-cell';
import { panel } from '@/components/ui/presentation';
import { usePalette } from '@/hooks/use-palette';
import { PageHeading } from '@/components/ui/page-heading';
import React, { useState } from 'react';
import { View, Text, Image, FlatList, ActivityIndicator, Alert } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { router } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { ListVideo, Plus, Trash2, Loader2 } from 'lucide-react-native';
import { ICON_MUTED, ICON_DESTRUCTIVE, PLACEHOLDER_COLOR } from '@/lib/theme-colors';
import type { Playlist } from '@langplayer/shared';
import * as Dialog from '@/components/ui/dialog';
import { PageContainer } from '@/components/layout/PageContainer';

function youtubeThumbnail(id: string): string {
  return `https://img.youtube.com/vi/${id}/mqdefault.jpg`;
}

export default function PlaylistsScreen() {
  const { l2Lang } = useLanguage();
  const { loaded, isSignedIn, getPlaylists, createPlaylist, deletePlaylist } = useUserLibraryContext();
  const t = useT();
  const colors = usePalette();
  const { width } = useResponsive();

  const l2Code = l2Lang?.code ?? '';
  const playlists = getPlaylists(l2Code);
  const numColumns = width < 640 ? 1 : width < 1024 ? 2 : 3;

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | number | null>(null);

  const openCreate = () => {
    setName('');
    setCreateOpen(true);
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    const playlist = await createPlaylist(l2Code, trimmed);
    setCreating(false);
    if (playlist) {
      setName('');
      setCreateOpen(false);
    }
  };

  const handleDelete = (playlist: Playlist) => {
    Alert.alert(
      t('action.delete_playlist'),
      t('msg.confirm_delete_playlist', { title: playlist.title }),
      [
        { text: t('action.cancel'), style: 'cancel' },
        {
          text: t('action.delete_playlist'),
          style: 'destructive',
          onPress: async () => {
            setDeletingId(playlist.id);
            await deletePlaylist(l2Code, playlist.id);
            setDeletingId(null);
          },
        },
      ],
    );
  };

  const renderNewButton = () => (
    <Button
      onPress={openCreate}
      variant="default"
    >
      <Plus size={16} color={colors.primaryForeground} />
      <Text className={buttonTextClass('default')}>{t('action.new_playlist')}</Text>
    </Button>
  );


  const createDialog = (
    <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
      <Dialog.Portal>
        <Dialog.Content keyboardAware>
          <Dialog.Title className="text-base font-bold text-foreground">{t('action.new_playlist')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            {t('msg.enter_playlist_name')}
          </Dialog.Description>
          <Input
            value={name}
            onChangeText={setName}
            placeholder={t('label.playlist_name')}
            placeholderTextColor={PLACEHOLDER_COLOR}
            autoFocus
            className="mt-3"
            onSubmitEditing={() => void handleCreate()}
            returnKeyType="done"
          />
          <View className="mt-4 flex-row justify-end gap-2">
            <Dialog.Close className="rounded-lg px-4 py-2.5">
              <Text className="text-sm text-muted-foreground">{t('action.cancel')}</Text>
            </Dialog.Close>
            <Button
              onPress={() => void handleCreate()}
              disabled={creating || !name.trim()}
              variant="default"
            >
              {creating ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Text className={buttonTextClass('default')}>{t('action.create')}</Text>
              )}
            </Button>
          </View>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );

  // ── Not authenticated ──
  if (!isSignedIn) {
    return (
      <PageContainer maxWidth="5xl">
        <PageHeading icon={ListVideo} title={t('title.playlists')} className="px-4 py-5" />
        <View className="flex-1 items-center justify-center px-8">
          <ListVideo size={40} color={ICON_MUTED} style={{ marginBottom: 12 }} />
          <Text className="text-center text-base text-muted-foreground">{t('msg.not_authenticated')}</Text>
        </View>
        {createDialog}
      </PageContainer>
    );
  }

  // ── Loading ──
  if (!loaded) {
    return (
      <PageContainer maxWidth="5xl">
        <PageHeading icon={ListVideo} title={t('title.playlists')} className="px-4 py-5" />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" className="text-primary" />
        </View>
      </PageContainer>
    );
  }

  // ── Empty ──
  if (playlists.length === 0) {
    return (
      <PageContainer maxWidth="5xl">
        <View className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-4">
          <PageHeading icon={ListVideo} title={t('title.playlists')} className="min-w-[150px] flex-1" />
          {renderNewButton()}
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <ListVideo size={40} color={ICON_MUTED} style={{ marginBottom: 12 }} />
          <Text className="text-center text-base text-muted-foreground">{t('msg.no_playlists')}</Text>
          <View className="mt-4">{renderNewButton()}</View>
        </View>
        {createDialog}
      </PageContainer>
    );
  }

  // ── List ──
  return (
    <PageContainer maxWidth="5xl">
      <View className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-4">
        <PageHeading icon={ListVideo} title={t('title.playlists')} className="min-w-[150px] flex-1" />
        {renderNewButton()}
      </View>
      <View className="flex-1">
        <FlatList
          data={playlists}
          keyExtractor={(item) => String(item.id)}
          key={`playlists-${numColumns}`}
          numColumns={numColumns}
          contentContainerStyle={{ ...mediaGridInsets, paddingBottom: 20 }}
          renderItem={({ item }) => {
            const first = item.videos[0];
            return (
              <MediaGridCell columns={numColumns}>
                <View className={panel + ' overflow-hidden'}>
                  <Pressable
                    onPress={() => router.push(`/(tabs)/(me)/playlists/${item.id}` as any)}
                    accessibilityRole="button"
                    className="active:bg-muted"
                  >
                    {/* Thumbnail or placeholder */}
                    <View className="relative aspect-video w-full bg-muted">
                      {first?.youtube_id ? (
                        <Image source={{ uri: youtubeThumbnail(first.youtube_id) }} className="h-full w-full" />
                      ) : (
                        <View className="flex-1 items-center justify-center">
                          <ListVideo size={24} color={ICON_MUTED} style={{ opacity: 0.4 }} />
                        </View>
                      )}
                      <View className="absolute bottom-2 right-2 rounded-md bg-foreground/95 px-1.5 py-0.5">
                        <Text className="text-xs font-semibold text-background">
                          {t('msg.playlist_video_count', { count: item.videos.length })}
                        </Text>
                      </View>
                    </View>

                    {/* Info */}
                    <View className="p-3">
                      <Text className="text-sm font-medium text-foreground" numberOfLines={2}>
                        {item.title}
                      </Text>
                    </View>
                  </Pressable>

                  {/* Delete */}
                  <Pressable
                    onPress={() => handleDelete(item)}
                    disabled={deletingId === item.id}
                    accessibilityRole="button"
                    accessibilityLabel={t('action.delete_playlist')}
                    className="absolute right-2 top-2 size-10 items-center justify-center rounded-xl bg-card/95 active:bg-muted"
                    hitSlop={8}
                  >
                    {deletingId === item.id ? (
                      <Loader2 size={16} color={colors.destructive} />
                    ) : (
                      <Trash2 size={16} color={colors.destructive} />
                    )}
                  </Pressable>
                </View>
              </MediaGridCell>
            );
          }}
        />
      </View>

      {createDialog}
    </PageContainer>
  );
}
