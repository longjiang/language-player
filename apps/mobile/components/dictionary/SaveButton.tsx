import React, { useOptimistic, useTransition } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Bookmark, BookmarkCheck } from 'lucide-react-native';
import type { DictionaryEntry, SavedWordContext } from '@langplayer/shared';
import { Button, buttonTextClass } from '@/components/ui/button';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/hooks/use-t';
import { useColorScheme } from 'nativewind';
import { semanticColorsForMobile, createSavedEntrySnapshot, findSavedEntryId } from '@langplayer/shared';

interface SaveButtonProps {
  entry: DictionaryEntry;
  context?: SavedWordContext;
  popupIcon?: boolean;
}

export function SaveButton({ entry, context, popupIcon = false }: SaveButtonProps) {
  const router = useRouter();
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const { l1Lang, l2Lang } = useLanguage();
  const { savedWords, saveWord, removeWord, loaded } = useSavedWords();
  const [pending, startTransition] = useTransition();
  const persistedId = findSavedEntryId(savedWords[l2Lang.code] ?? [], entry.id, l2Lang.code);
  const [saved, showSaved] = useOptimistic(!!persistedId);
  const disabled = pending || authLoading || !loaded;
  const variant = popupIcon ? 'ghost' : saved ? 'secondary' : 'outline';
  const Icon = saved ? BookmarkCheck : Bookmark;
  const { colorScheme } = useColorScheme();
  const colors = semanticColorsForMobile(colorScheme === 'dark' ? 'dark' : 'light');
  const color = saved && !popupIcon ? colors.secondaryForeground : colors.foreground;

  function handlePress() {
    if (disabled) return;
    if (!saved && !user) {
      router.push('/login');
      return;
    }
    // Keep the spinner urgent while the shared state and local outbox update.
    startTransition(async () => {
      showSaved(!saved);
      if (saved) {
        await removeWord(l2Lang.code, persistedId ?? entry.id);
        return;
      }
      await saveWord(l2Lang.code, {
        id: entry.id,
        entrySnapshot: createSavedEntrySnapshot(entry.id, l2Lang.code, l1Lang.code, entry),
        head: entry.head,
        dictionaryId: entry.dictionary?.id ?? '',
        entryId: entry.id,
        ...(context ? { context: context as unknown as Record<string, unknown> } : {}),
        ...(context?.form ? { forms: [context.form] } : {}),
      });
    });
  }

  return (
    <Button
      variant={variant}
      size={popupIcon ? "icon" : "sm"}
      className={popupIcon ? "h-11 w-11 shrink-0" : "gap-1.5"}
      onPress={handlePress}
      disabled={disabled}
      hitSlop={popupIcon ? undefined : 8}
      accessibilityRole="button"
      accessibilityState={{ busy: pending, disabled }}
      accessibilityLabel={saved ? t('action.remove_from_saved') : t('action.save_word')}
    >
      {pending ? <ActivityIndicator size="small" color={color} style={{ width: 16 }} /> : <Icon size={popupIcon ? 20 : 16} color={color} fill={popupIcon && saved ? color : undefined} />}
      {!popupIcon && (
        <Text className={buttonTextClass(variant)}>
          {saved ? t('label.saved') : t('action.save_word')}
        </Text>
      )}
    </Button>
  );
}
