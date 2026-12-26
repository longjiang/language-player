import {useTranslationViewport,useMeasuredTranslationRows} from '@/components/TranslationDemandViewport';
import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view';
import React, { useEffect, useCallback, useState } from 'react';
import { View, Text, Modal } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Input } from '@/components/ui/input';
import { Globe, MoreHorizontal, PenLine, Trash2, X } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';
import type { VisitedSite } from '@/lib/reader-history';

interface VisitedSitesDialogProps {
  open: boolean;
  onClose: () => void;
  sites: VisitedSite[];
  languageLabel: string;
  showTranslation?: boolean;
  titleTranslations?: Record<string, string>;
  onVisibleTitles?: (titles:string[])=>void;
  totalHistoryLanguages: number;
  onLoad: (url: string) => void;
  onRename: (url: string, title: string) => Promise<void> | void;
  onDelete: (url: string) => Promise<void> | void;
  onClearLanguage: () => Promise<void> | void;
  onClearAll: () => Promise<void> | void;
}

/** Mobile web-reader visited-sites history dialog (web parity). */
export function VisitedSitesDialog({
  open,
  onClose,
  sites,
  languageLabel,
  showTranslation = false,
  titleTranslations,
  onVisibleTitles,
  totalHistoryLanguages,
  onLoad,
  onRename,
  onDelete,
  onClearLanguage,
  onClearAll,
}: VisitedSitesDialogProps) {
  const t = useT();
  const [editingUrl, setEditingUrl] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [menuUrl, setMenuUrl] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const viewport=useTranslationViewport();
  const scrollRef=useCallback((node:import('react-native-keyboard-controller').KeyboardAwareScrollViewRef|null)=>viewport.ref(node?.getNativeScrollRef()??null),[viewport.ref]);
  const demand=useMeasuredTranslationRows(open&&showTranslation&&!confirmingClear,viewport.viewport,80,10);
  const signature=JSON.stringify(demand.visible);
  useEffect(()=>{
    const urls=new Set(demand.visible);
    onVisibleTitles?.(open&&!confirmingClear?sites.filter(site=>urls.has(site.url)&&site.url!==editingUrl).map(site=>site.title):[]);
  },[signature,sites,open,confirmingClear,editingUrl,onVisibleTitles]);

  useEffect(() => {
    if (!open) {
      setEditingUrl(null);
      setMenuUrl(null);
      setConfirmingClear(false);
    }
  }, [open]);

  const commitRename = async (url: string) => {
    await onRename(url, editValue);
    setEditingUrl(null);
  };

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/40 px-4">
        <View className="max-h-[85%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
            <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
              {t('title.visited_sites')}
            </Text>
            <Pressable
              onPress={() => setConfirmingClear(true)}
              disabled={totalHistoryLanguages === 0 || confirmingClear}
              className={`rounded px-2 py-1 active:bg-muted ${totalHistoryLanguages === 0 || confirmingClear ? 'opacity-30' : ''}`}
              accessibilityRole="button"
              accessibilityLabel={t('action.clear')}
              accessibilityState={{ disabled: totalHistoryLanguages === 0 || confirmingClear }}
            >
              <Text className="text-xs font-medium text-primary">{t('action.clear')}</Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              className="rounded p-1 active:bg-muted"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
            >
              <X size={18} color={ICON_MUTED} />
            </Pressable>
          </View>

          {confirmingClear ? (
            <View className="p-4">
              <Text className="text-sm leading-5 text-muted-foreground">
                {t('msg.clear_history_prompt', {
                  language: languageLabel,
                  count: totalHistoryLanguages,
                })}
              </Text>
              <View className="mt-4 gap-2">
                <Pressable
                  onPress={async () => {
                    await onClearLanguage();
                    setConfirmingClear(false);
                  }}
                  disabled={sites.length === 0}
                  className={`items-center rounded-lg border border-border px-3 py-2 active:bg-muted ${sites.length === 0 ? 'opacity-30' : ''}`}
                  accessibilityRole="button"
                >
                  <Text className="text-sm text-foreground">{t('action.clear_this_language')}</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await onClearAll();
                    setConfirmingClear(false);
                  }}
                  className="items-center rounded-lg border border-destructive px-3 py-2 active:bg-muted"
                  accessibilityRole="button"
                >
                  <Text className="text-sm text-destructive">
                    {t('action.clear_all_languages', { count: totalHistoryLanguages })}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setConfirmingClear(false)}
                  className="items-center rounded-lg px-3 py-2 active:bg-muted"
                  accessibilityRole="button"
                >
                  <Text className="text-sm text-muted-foreground">{t('action.cancel')}</Text>
                </Pressable>
              </View>
            </View>
          ) : sites.length === 0 ? (
            <Text className="px-4 py-6 text-center text-sm text-muted-foreground">
              {t('msg.no_visited_sites')}
            </Text>
          ) : (
            <KeyboardAwareScrollView ref={scrollRef} onLayout={viewport.invalidate} onScroll={viewport.invalidate} scrollEventThrottle={80} className="max-h-[70vh]" style={{ flexGrow: 0, flexShrink: 1 }} bottomOffset={16} keyboardShouldPersistTaps="handled">
              <View className="p-2">
                {sites.map((site) => {
                  const isEditing = editingUrl === site.url;
                  return (
                    <View key={site.url} {...demand.rowProps(site.url)} className="relative">
                      {menuUrl !== null && (
                        <Pressable
                          onPress={() => setMenuUrl(null)}
                          className="absolute inset-0 z-10"
                        />
                      )}
                      {isEditing ? (
                        <View className="relative z-20 flex-row items-center gap-2 rounded-md px-2 py-1.5">
                          <Globe size={14} color={ICON_MUTED} />
                          <View className="min-w-0 flex-1">
                            <Input
                              autoFocus
                              value={editValue}
                              onChangeText={setEditValue}
                              onSubmitEditing={() => void commitRename(site.url)}
                              onBlur={() => void commitRename(site.url)}
                              placeholder={t('placeholder.enter_title')}
                              className="w-full"
                            />
                          </View>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => { setMenuUrl(null); onClose(); onLoad(site.url); }}
                          className="relative z-20 flex-row items-center gap-2 rounded-md px-2 py-1.5 active:bg-muted"
                        >
                          <Globe size={14} color={ICON_MUTED} />
                          <View className="min-w-0 flex-1">
                            <Text className="text-sm text-foreground" numberOfLines={1}>
                              {site.title}
                            </Text>
                            {!isEditing && showTranslation && titleTranslations?.[site.title] && (
                              <Text
                                className="text-xs text-primary/80 dark:text-highlight-foreground dark:opacity-80"
                                numberOfLines={1}
                              >
                                {titleTranslations[site.title]}
                              </Text>
                            )}
                            <Text className="text-[10px] text-muted-foreground/70" numberOfLines={1}>
                              {site.url}
                            </Text>
                            {site.visitedAt > 0 && (
                              <Text className="text-xs text-muted-foreground/70">
                                {new Date(site.visitedAt).toLocaleDateString()}
                              </Text>
                            )}
                          </View>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              setMenuUrl(menuUrl === site.url ? null : site.url);
                            }}
                            className="rounded p-1 active:bg-muted"
                            accessibilityLabel={t('action.more')}
                          >
                            <MoreHorizontal size={14} color={ICON_MUTED} />
                          </Pressable>
                        </Pressable>
                      )}

                      {menuUrl === site.url && !isEditing && (
                        <View className="absolute right-2 top-9 z-30 min-w-[120px] overflow-hidden rounded-lg border border-border bg-card py-1 shadow-lg" style={{ elevation: 8 }}>
                          <Pressable
                            onPress={() => { setMenuUrl(null); setEditingUrl(site.url); setEditValue(site.title || site.url); }}
                            className="flex-row items-center gap-2 px-3 py-2 active:bg-muted"
                          >
                            <PenLine size={12} color={ICON_MUTED} />
                            <Text className="text-sm text-foreground">{t('action.rename')}</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => { setMenuUrl(null); void onDelete(site.url); }}
                            className="flex-row items-center gap-2 px-3 py-2 active:bg-muted"
                          >
                            <Trash2 size={12} color={ICON_DESTRUCTIVE} />
                            <Text className="text-sm text-destructive">{t('action.delete')}</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            </KeyboardAwareScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}
