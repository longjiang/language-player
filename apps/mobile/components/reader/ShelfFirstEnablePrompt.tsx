/**
 * The first-enable dialog for the reader shelf (SPEC-130 § First enable,
 * revised 2026-12-05).
 *
 * Ported from `apps/web/src/components/reader/shelf-first-enable-prompt.tsx`.
 *
 * Books and images are two separate dialogs and two separate processes, so this
 * component takes the plan and needs no knowledge of which kind it is showing.
 * The screen owns the lists because only it knows what is on the local shelf and
 * what the server will accept.
 *
 * The dialog cannot be dismissed: there is no close control, the overlay press
 * is a no-op, and Android's back press is swallowed by the primitive's own
 * `BackHandler` (which calls a controlled `open` with no change handler, so
 * nothing closes). The only ways out are the two actions. That is deliberate —
 * an unanswered prompt leaves the shelf half-unsynced with no way to tell.
 *
 * Each action does exactly what its list says: `onUploadAll` uploads the items
 * in `upload`, `onRemoveAll` removes the items in `remove`. Nothing outside the
 * two lists is touched.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PRODUCT_VERSION } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { Button, buttonTextClass } from '@/components/ui/button';
import * as Dialog from '@/components/ui/dialog';
import { log } from '@/lib/logger';
import { ICON_MUTED } from '@/lib/theme-colors';
import {
  formatSize,
  groupByLanguage,
  type ShelfCandidate,
  type ShelfRemoval,
} from '@/lib/shelf-plan';

/** Answer per account, per kind: books and images are separate processes. */
export type FirstEnableKind = 'books' | 'images';

/**
 * Which shelf this dialog is about. Books and images are separate processes
 * with separate pools, and they read differently ("your books" vs "your
 * images"), so the copy is chosen here rather than by the caller.
 */
export type FirstEnableSubject = 'books' | 'images';

const DECISION_PREFIX = 'lp-shelf-first-enable';

function decisionKey(kind: FirstEnableKind): string {
  return `${DECISION_PREFIX}:${kind}`;
}

/** Whether this kind still needs its dialog. Defaults to false while the
 *  answer is unknown (`useFirstEnable` waits for the read), so a slow storage
 *  read can never flash a dialog the user already answered. */
export async function showFirstEnable(kind: FirstEnableKind): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(decisionKey(kind))) === null;
  } catch (err) {
    // Private mode or blocked storage: do not trap the user behind a dialog
    // that can never record its answer.
    log(`[LP Mobile] Shelf: could not read the first-enable answer (${String(err)})`);
    return false;
  }
}

export async function rememberFirstEnable(
  kind: FirstEnableKind,
  decision = 'answered',
): Promise<void> {
  try {
    await AsyncStorage.setItem(decisionKey(kind), decision);
  } catch (err) {
    // Private mode — the dialog asks again next time.
    log(`[LP Mobile] Shelf: could not record the first-enable answer (${String(err)})`);
  }
}

/**
 * Reactive form of `showFirstEnable`, so the dialog unmounts once answered.
 *
 * `loaded` is false until the stored answer has been read: the screens render
 * nothing for this dialog before then, because `needed: false` is a valid "no"
 * and a premature decision would latch the shelf for the whole mount.
 */
export function useFirstEnable(kind: FirstEnableKind): {
  needed: boolean;
  loaded: boolean;
  answer: () => void;
} {
  const [needed, setNeeded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    void showFirstEnable(kind).then((show) => {
      if (cancelled) return;
      setNeeded(show);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [kind]);
  const answer = useCallback(() => {
    void rememberFirstEnable(kind);
    setNeeded(false);
  }, [kind]);
  return { needed, loaded, answer };
}

/** The copy for one subject: title, intro, plan (Pro / free) and consequence. */
const COPY = {
  books: {
    titleKey: 'title.sync_your_shelf',
    introKey: 'msg.sync_shelf_intro',
    planProKey: 'msg.sync_shelf_plan_pro',
    planFreeKey: 'msg.sync_shelf_plan_free',
    consequenceKey: 'msg.sync_shelf_consequence',
  },
  images: {
    titleKey: 'title.sync_your_images',
    introKey: 'msg.sync_images_intro',
    planProKey: 'msg.sync_images_plan_pro',
    planFreeKey: 'msg.sync_images_plan_free',
    consequenceKey: 'msg.sync_images_consequence',
  },
} as const;

export interface ShelfFirstEnablePromptProps {
  /** Books or images — decides every noun in the copy. */
  subject: FirstEnableSubject;
  /** Items that would be uploaded. */
  uploading: ShelfCandidate[];
  /** Items that would be removed, each with the rule that disqualified it. */
  removing: ShelfRemoval[];
  /** False while the lists are still being computed (images downscale first). */
  ready: boolean;
  /** Plan facts for the copied sentence. */
  isPro: boolean;
  limit: number;
  proLimit: number;
  /** The byte cap in whole MB, as the copy states it. */
  maxMb: number;
  onUploadAll: () => Promise<void>;
  onRemoveAll: () => Promise<void>;
  /** Called after either action succeeds, so the caller can stop rendering it. */
  onAnswered: () => void;
}

export function ShelfFirstEnablePrompt({
  subject,
  uploading,
  removing,
  ready,
  isPro,
  limit,
  proLimit,
  maxMb,
  onUploadAll,
  onRemoveAll,
  onAnswered,
}: ShelfFirstEnablePromptProps) {
  const t = useT();
  const copy = COPY[subject];
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  /**
   * Nothing to decide: no item qualifies for upload and nothing is being
   * removed. There is no question to ask, so the dialog does not appear — and
   * the answer is recorded, which stops the caller re-computing the lists on
   * every launch (for images that means re-downscaling the whole gallery).
   */
  const nothingToDo = ready && uploading.length === 0 && removing.length === 0;
  useEffect(() => {
    if (nothingToDo) onAnswered();
  }, [nothingToDo, onAnswered]);

  const handleUpload = useCallback(async () => {
    setBusy('upload');
    try {
      await onUploadAll();
      onAnswered();
    } finally {
      setBusy(null);
    }
  }, [onUploadAll, onAnswered]);

  const handleRemove = useCallback(async () => {
    setBusy('remove');
    try {
      await onRemoveAll();
      onAnswered();
    } finally {
      setBusy(null);
    }
  }, [onRemoveAll, onAnswered]);

  if (nothingToDo) return null;

  return (
    <Dialog.Root open>
      {/* No overlay dismissal: the only ways out are the two actions. */}
      <Dialog.Portal overlay={false}>
        <Dialog.Overlay closeOnPress={false} />
        <Dialog.Content
          className="max-h-[92%] max-w-lg"
          containerClassName="px-4"
        >
          <Dialog.Title>{t(copy.titleKey)}</Dialog.Title>

          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: 12 }}
            showsVerticalScrollIndicator
          >
            <Text className="text-sm text-foreground">
              {t(copy.introKey, { version: PRODUCT_VERSION })}
            </Text>
            <Text className="text-sm text-muted-foreground">
              {isPro
                ? t(copy.planProKey, { n: proLimit, size: maxMb })
                : t(copy.planFreeKey, { n: limit, size: maxMb, pro: proLimit })}
            </Text>
            {removing.length > 0 && (
              <Text className="text-sm text-destructive">{t(copy.consequenceKey)}</Text>
            )}

            {!ready ? (
              <View className="flex-row items-center gap-2 py-6">
                <ActivityIndicator size="small" color={ICON_MUTED} />
                <Text className="text-sm text-muted-foreground">{t('msg.loading')}</Text>
              </View>
            ) : (
              <>
                {uploading.length > 0 && (
                  <View className="gap-1">
                    <Text className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t('msg.sync_shelf_will_upload')}
                    </Text>
                    <View className="rounded-md border border-border bg-muted/30 p-2">
                      {groupByLanguage(uploading).map(([l2, rows]) => (
                        <View key={l2} className="mb-2 last:mb-0">
                          <Text className="text-xs font-medium text-foreground">{l2}</Text>
                          {rows.map((item) => (
                            <View
                              key={item.id}
                              className="flex-row items-baseline justify-between gap-2"
                            >
                              <Text
                                className="flex-1 text-xs text-muted-foreground"
                                numberOfLines={1}
                                accessibilityLabel={item.name}
                              >
                                {item.name}
                              </Text>
                              <Text className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                {formatSize(item.byteSize)}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ))}
                    </View>
                  </View>
                )}

                {removing.length > 0 && (
                  <View className="gap-1">
                    <Text className="text-xs font-semibold uppercase tracking-wide text-destructive">
                      {t('msg.sync_shelf_will_remove')}
                    </Text>
                    <View className="rounded-md border border-destructive/30 bg-destructive/5 p-2">
                      {groupByLanguage(removing).map(([l2, rows]) => (
                        <View key={l2} className="mb-2 last:mb-0">
                          <Text className="text-xs font-medium text-foreground">{l2}</Text>
                          {rows.map((item) => (
                            <View key={item.id} className="mb-1 last:mb-0">
                              <View className="flex-row items-baseline justify-between gap-2">
                                <Text
                                  className="flex-1 text-xs text-muted-foreground"
                                  numberOfLines={1}
                                  accessibilityLabel={item.name}
                                >
                                  {item.name}
                                </Text>
                                <Text className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                  {formatSize(item.byteSize)}
                                </Text>
                              </View>
                              <Text className="text-xs text-destructive">
                                {item.reason === 'limit'
                                  ? t('msg.sync_shelf_reason_limit')
                                  : t('msg.sync_shelf_reason_size', { size: maxMb })}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ))}
                    </View>
                  </View>
                )}
              </>
            )}

            {confirmRemove ? (
              <View className="gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
                <Text className="text-xs text-destructive">
                  {t('msg.first_sync_confirm_delete')}
                </Text>
                <View className="flex-row justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => setConfirmRemove(false)}
                    disabled={busy !== null}
                  >
                    <Text className={buttonTextClass('outline')}>{t('action.cancel')}</Text>
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onPress={() => void handleRemove()}
                    disabled={busy !== null}
                  >
                    {busy === 'remove' && <ActivityIndicator size="small" color={ICON_MUTED} />}
                    <Text className={buttonTextClass('destructive')}>{t('action.remove_all')}</Text>
                  </Button>
                </View>
              </View>
            ) : (
              <View className="flex-row justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => setConfirmRemove(true)}
                  disabled={busy !== null}
                >
                  <Text className={buttonTextClass('outline')}>{t('action.remove_all')}</Text>
                </Button>
                <Button
                  size="sm"
                  onPress={() => void handleUpload()}
                  disabled={busy !== null || !ready || uploading.length === 0}
                >
                  {busy === 'upload' && <ActivityIndicator size="small" color={ICON_MUTED} />}
                  <Text className={buttonTextClass('default')}>{t('action.upload_all')}</Text>
                </Button>
              </View>
            )}
          </ScrollView>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
