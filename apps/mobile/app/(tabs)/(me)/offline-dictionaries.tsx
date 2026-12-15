import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, ScrollView, Alert, Platform, Linking } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { SearchBar } from '@/components/ui/search-bar';
import { useRouter } from 'expo-router';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { SUPPORTED_L2S, TOKENIZER_CONFIG, POPULAR_L2S, getAppsSrcUrl } from '@langplayer/shared';
import enLocale from '@langplayer/shared/locales/en.json';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { Download, Trash2, CheckCircle2, AlertTriangle, RefreshCw, MoreVertical } from 'lucide-react-native';
import { log, logwarn } from '@/lib/logger';
import { getAllBandMeta, getBandMeta, openDictionaryDB } from '@/lib/dictionary-db';
import type { StoredBandMeta } from '@/lib/band-sidecar';
import { renderTaggedText } from '@/lib/tagged-text';

// ── Language name lookup ─────────────────────

const enLangNames = (enLocale as any)?.lang ?? {};

function getLanguageName(code: string, localeNames?: Record<string, string>): string {
  return localeNames?.[code] ?? enLangNames[code] ?? code.toUpperCase();
}

// ── Native language names ────────────────────
// Used for search matching (e.g., "français" for fr, "日本語" for ja).
// Covers the most commonly learned languages.
const NATIVE_LANG_NAMES: Record<string, string> = {
  af: 'Afrikaans', ar: 'العربية', ca: 'Català', de: 'Deutsch',
  el: 'Ελληνικά', en: 'English', es: 'Español', fi: 'Suomi',
  fr: 'Français', ga: 'Gaeilge', hi: 'हिन्दी', hr: 'Hrvatski',
  hu: 'Magyar', id: 'Bahasa Indonesia', it: 'Italiano',
  ja: '日本語', ko: '한국어', nl: 'Nederlands', no: 'Norsk',
  pl: 'Polski', pt: 'Português', ro: 'Română', ru: 'Русский',
  sr: 'Српски', sv: 'Svenska', sw: 'Kiswahili', th: 'ไทย',
  tr: 'Türkçe', vi: 'Tiếng Việt',
  'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', zh: '中文',
};

/** Check if a language code matches a search query.
 *  Matches against English name, native name, ISO code, and locale name. */
function langMatchesSearch(code: string, query: string, localeLangNames: Record<string, string>): boolean {
  const q = query.toLowerCase();
  if (code.toLowerCase().includes(q)) return true;
  if ((enLangNames[code] ?? '').toLowerCase().includes(q)) return true;
  if ((NATIVE_LANG_NAMES[code] ?? '').toLowerCase().includes(q)) return true;
  if ((localeLangNames[code] ?? '').toLowerCase().includes(q)) return true;
  return false;
}

// ── Types ────────────────────────────────────

interface LangStatus {
  totalEntries: number;
  freqCount: number;
  downloaded: number;
  capped: boolean;
  version: string;
  /** SPEC-137: current band sidecar version the server advertises. */
  bandVersion?: string;
  hasBands?: boolean;
  hasHsk?: boolean;
  checked: boolean;
}

// ── Popular target languages — see ARCH-021 / ADR-0030 for the data-driven
// ordering. ──
const POPULAR_LANGUAGES = POPULAR_L2S;

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Whether a language has local tokenizer support once its offline data is
 *  downloaded. Dict-segmentation languages (zh, th, km, etc.) segment using
 *  the offline dictionary's own headword list, so the dictionary download IS
 *  the tokenizer download — no standalone pack is needed.
 *  Languages without any strategy (Category E, ~146 langs) fall back to regex
 *  word-split + surface-as-lemma — text cannot be made interactive offline.
 *  See ARCH-018 for the per-language taxonomy. */
function hasLocalTokenizer(l2: string): boolean {
  const config = TOKENIZER_CONFIG[l2];
  if (!config) return false;
  return Boolean(
    config.snowballCode ||
      config.hasLemmaTable ||
      config.needsKuromoji ||
      config.needsDictSegmentation ||
      config.usesArabicStem,
  );
}

// ── Main Screen ──────────────────────────────

export default function OfflineDictionariesScreen() {
  const t = useT();
  const router = useRouter();
  const { l1Lang, l2Lang } = useLanguage();
  const {
    getDownloadState,
    startDownload,
    cancelDownload,
    deleteDictionary,
    isOfflineAvailable,
    getDownloadedCount,
    updateBandData,
  } = useDictionaryContext();

  const l1IsEn = l1Lang.code === 'en';
  const currentL2 = l2Lang.code;

  // Search state
  const [searchQuery, setSearchQuery] = useState('');

  // Get locale language names for search matching
  const localeLangNames = useMemo(() => {
    try {
      const { getLocaleMessages } = require('@/contexts/IntlProvider');
      const msgs = getLocaleMessages(l1Lang.code);
      return (msgs?.lang ?? {}) as Record<string, string>;
    } catch {
      return {} as Record<string, string>;
    }
  }, [l1Lang.code]);

  // Server-side availability statuses
  const [statuses, setStatuses] = useState<Map<string, LangStatus>>(new Map());
  // Downloaded languages (checked on mount)
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set());
  const [downloadedCounts, setDownloadedCounts] = useState<Map<string, number>>(new Map());
  // Installed band sidecar versions, for the "update available" indicator.
  const [bandMetas, setBandMetas] = useState<Map<string, StoredBandMeta>>(new Map());
  const [bandUpdating, setBandUpdating] = useState<Set<string>>(new Set());

  // ── Load downloaded status on mount ──
  useEffect(() => {
    (async () => {
      log('[OfflineDict] 🔍 checking already-downloaded dicts...');
      const dl = new Set<string>();
      const counts = new Map<string, number>();
      for (const l2 of SUPPORTED_L2S) {
        try {
          if (await isOfflineAvailable(l2)) {
            dl.add(l2);
            counts.set(l2, await getDownloadedCount(l2));
          }
        } catch {}
      }
      log('[OfflineDict] 📋 downloaded dicts found:', dl.size, '—', [...dl].join(', ') || '(none)');
      setDownloaded(dl);
      setDownloadedCounts(counts);
      try {
        const db = await openDictionaryDB();
        const metas = await getAllBandMeta(db);
        setBandMetas(new Map(metas.map((meta) => [meta.l2, meta])));
        log('[OfflineDict] 📦 band sidecar versions:', metas.length);
      } catch (e: any) {
        logwarn('[OfflineDict] band metadata load failed:', e?.message ?? e);
      }
    })();
  }, []);

  // ── Load server availability in ONE request (instead of 210) ──
  useEffect(() => {
    (async () => {
      const fetchStart = Date.now();
      log('[OfflineDict] 🌐 GET /dictionary/download/languages (batch)');
      try {
        const baseUrl = require('@/lib/api-url').PYTHON_API_URL;
        const res = await fetch(`${baseUrl}/dictionary/download/languages`);
        const data = await res.json();
        const langs = (data.languages ?? {}) as Record<string, {
          totalEntries: number;
          freqCount: number;
          downloaded: number;
          capped: boolean;
          version: string;
          bandVersion?: string;
          hasBands?: boolean;
          hasHsk?: boolean;
        }>;
        const count = Object.keys(langs).length;
        log('[OfflineDict] ✅ batch response —', count, 'languages — took', Date.now() - fetchStart, 'ms');
        log('[OfflineDict] 📋 available:', Object.keys(langs).sort().join(', '));

        const next = new Map<string, LangStatus>();
        for (const [l2, info] of Object.entries(langs)) {
          next.set(l2, {
            totalEntries: info.totalEntries,
            freqCount: info.freqCount,
            downloaded: info.downloaded,
            capped: info.capped,
            version: info.version,
            bandVersion: info.bandVersion,
            hasBands: info.hasBands,
            hasHsk: info.hasHsk,
            checked: true,
          });
        }
        // Mark remaining SUPPORTED_L2S as unavailable
        for (const l2 of SUPPORTED_L2S) {
          if (!next.has(l2)) {
            next.set(l2, { totalEntries: 0, freqCount: 0, downloaded: 0, capped: false, version: '', checked: true });
          }
        }
        setStatuses(next);
      } catch (e: any) {
        log('[OfflineDict] ❌ batch request failed:', e?.message ?? e);
      }
    })();
  }, []);

  // ── Actions ──

  const handleDownload = async (l2: string) => {
    log('[OfflineDict] 🚀 handleDownload — l2:', l2, '— timestamp:', Date.now());
    try {
      await startDownload(l2);
      // Move from available → downloaded immediately on success
      setDownloaded((prev) => new Set(prev).add(l2));
      const count = await getDownloadedCount(l2);
      setDownloadedCounts((prev) => new Map(prev).set(l2, count));
      await refreshBandMeta(l2);
      log('[OfflineDict] ✅ handleDownload finished — l2:', l2, 'count:', count);
    } catch (e: any) {
      const wasCancelled = e?.message === 'Download cancelled';
      log('[OfflineDict]', wasCancelled ? '🛑 cancelled' : '❌ failed', '— l2:', l2, wasCancelled ? '' : `error: ${e?.message ?? e}`);
      // A failed re-download may have removed the previous dictionary (the
      // context deletes the new file when post-install steps fail), so
      // re-check disk instead of trusting the stale "downloaded" state.
      const stillAvailable = await isOfflineAvailable(l2).catch(() => false);
      setDownloaded((prev) => {
        const next = new Set(prev);
        if (stillAvailable) next.add(l2);
        else next.delete(l2);
        return next;
      });
      if (stillAvailable) {
        const count = await getDownloadedCount(l2).catch(() => 0);
        setDownloadedCounts((prev) => new Map(prev).set(l2, count));
      }
    }
  };

  /** Re-read the installed band sidecar version for one language. */
  const refreshBandMeta = async (l2: string): Promise<void> => {
    try {
      const db = await openDictionaryDB();
      const meta = await getBandMeta(db, l2);
      setBandMetas((prev) => {
        const next = new Map(prev);
        if (meta) next.set(l2, meta);
        else next.delete(l2);
        return next;
      });
    } catch (e: any) {
      logwarn('[OfflineDict] band metadata refresh failed:', e?.message ?? e);
    }
  };

  const handleUpdateBand = async (l2: string) => {
    if (bandUpdating.has(l2)) return;
    log('[OfflineDict] 🔄 updating band data — l2:', l2);
    setBandUpdating((prev) => new Set(prev).add(l2));
    try {
      const ok = await updateBandData(l2);
      await refreshBandMeta(l2);
      if (!ok) {
        Alert.alert(t('msg.level_data_update_failed'));
      }
    } finally {
      setBandUpdating((prev) => {
        const next = new Set(prev);
        next.delete(l2);
        return next;
      });
    }
  };

  const handleCancel = (l2: string) => {
    log('[OfflineDict] 🛑 handleCancel — l2:', l2);
    cancelDownload(l2);
  };

  const handleDelete = (l2: string) => {
    log('[OfflineDict] 🗑 handleDelete prompt — l2:', l2);
    Alert.alert(
      `${t('action.delete')} ${getLanguageName(l2, localeLangNames)}`,
      t('msg.confirm_delete_dictionary', { lang: getLanguageName(l2, localeLangNames) }),
      [
        { text: t('action.cancel'), style: 'cancel' },
        {
          text: t('action.delete'),
          style: 'destructive',
          onPress: async () => {
            await deleteDictionary(l2);
            setDownloaded((prev) => {
              const next = new Set(prev);
              next.delete(l2);
              return next;
            });
          },
        },
      ],
    );
  };

  const handleDeleteAll = () => {
    Alert.alert(
      t('action.delete_all'),
      t('msg.confirm_delete_all_dictionaries'),
      [
        { text: t('action.cancel'), style: 'cancel' },
        {
          text: t('action.delete_all'),
          style: 'destructive',
          onPress: async () => {
            for (const l2 of downloaded) {
              await deleteDictionary(l2);
            }
            setDownloaded(new Set());
          },
        },
      ],
    );
  };

  // ── Render helpers ──

  const renderLanguageRow = (l2: string, isDownloaded: boolean) => {
    const state = getDownloadState(l2);
    const status = statuses.get(l2);
    const isDownloading = state.status === 'downloading';
    const isFailed = state.status === 'failed';
    const name = getLanguageName(l2, localeLangNames);
    // SPEC-137: the band sidecar refreshes independently of the dictionary.
    const installedBand = bandMetas.get(l2);
    const bandUpdateAvailable =
      isDownloaded &&
      !!status?.bandVersion &&
      installedBand?.version !== status.bandVersion;
    const isUpdatingBand = bandUpdating.has(l2);

    return (
      <View key={l2} className="mb-2 rounded-lg border border-border bg-card p-3">
        {/* Header row */}
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <Text className="text-sm font-semibold text-foreground">{name}</Text>
            <Text className="text-xs text-muted-foreground">{l2}</Text>
          </View>

          {isDownloading ? (
            <Pressable
              onPress={() => handleCancel(l2)}
              className="rounded-md bg-destructive/10 px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-destructive">{t('action.cancel')}</Text>
            </Pressable>
          ) : isDownloaded && state.status !== 'downloading' ? (
            <View className="flex-row gap-1">
              <Pressable
                onPress={() => handleDownload(l2)}
                className="rounded-md bg-muted px-2 py-1.5"
              >
                <RefreshCw size={14} color={ICON_MUTED} />
              </Pressable>
              <Pressable
                onPress={() => handleDelete(l2)}
                className="rounded-md bg-destructive/10 px-2 py-1.5"
              >
                <Trash2 size={14} color={ICON_MUTED} />
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => handleDownload(l2)}
              className="rounded-md bg-primary/10 px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-primary">{t('action.download')}</Text>
            </Pressable>
          )}
        </View>

        {/* Word count / saved status */}
        {isDownloaded && (
          <View className="mt-1 flex-row items-center gap-1">
            <CheckCircle2 size={12} color={ICON_MUTED} />
            <Text className="text-xs text-muted-foreground">
              {t('label.downloaded')} · {t('label.words', { count: downloadedCounts.get(l2) ?? 0 })}
            </Text>
          </View>
        )}
        {/* SPEC-137: word-level data update (sidecar only, not the dictionary) */}
        {isDownloaded && bandUpdateAvailable && (
          <View className="mt-1 flex-row items-center gap-1.5">
            <RefreshCw size={11} color={ICON_MUTED} />
            <Text className="flex-1 text-xs text-muted-foreground">
              {t('msg.level_data_update_available')}
            </Text>
            <Pressable
              onPress={() => handleUpdateBand(l2)}
              disabled={isUpdatingBand}
              className="rounded-md bg-primary/10 px-2 py-1"
            >
              <Text className="text-xs font-medium text-primary">
                {isUpdatingBand ? t('msg.updating_level_data') : t('action.update')}
              </Text>
            </Pressable>
          </View>
        )}
        {!isDownloaded && status?.checked && status.totalEntries > 0 && (
        <Text className="mt-1 text-xs text-muted-foreground">
          {t('label.words', { count: status.downloaded })}
          {status.capped ? ` · ~${formatSize(status.downloaded * 80)}` : ` · ~${formatSize(status.totalEntries * 80)}`}
        </Text>
        )}
        {!isDownloaded && !status?.checked && (
          <Text className="mt-1 text-xs text-muted-foreground">{t('msg.checking')}</Text>
        )}

        {/* Tokenizer unavailable warning */}
        {!isDownloading && !isFailed && !hasLocalTokenizer(l2) && (
          <View className="mt-1 flex-row items-center gap-1">
            <AlertTriangle size={11} color={ICON_MUTED} />
            <Text className="text-xs text-muted-foreground">{t('msg.cannot_make_text_interactive_offline')}</Text>
          </View>
        )}

        {/* Progress bar */}
        {isDownloading && (
          <View className="mt-2">
            <View className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <View
                className="h-full rounded-full bg-primary"
                style={{ width: `${state.progress}%` }}
              />
            </View>
            <Text className="mt-0.5 text-xs text-muted-foreground">
              {state.phase === 'insert' ? (
                t('label.download_progress', { downloaded: String(state.downloaded), total: String(state.total) })
              ) : state.phase === 'dictionary' || state.phase === 'lemma' || state.phase === 'tokenizer' ? (
                t('log.downloading')
              ) : (
                t('log.processing')
              )}
            </Text>
          </View>
        )}

        {/* Error state */}
        {isFailed && (
          <View className="mt-1 flex-row items-center gap-1">
            <AlertTriangle size={12} color={ICON_MUTED} />
            <Pressable onPress={() => handleDownload(l2)}>
              <Text className="text-xs text-destructive">
                {state.error ?? t('msg.download_failed')}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  };

  // ── Group + sort languages ──
  const downloadedList = SUPPORTED_L2S.filter((l2) => downloaded.has(l2));

  // Filter downloaded list by search
  const filteredDownloaded = useMemo(() => {
    const q = searchQuery.trim();
    if (q.length === 0) return downloadedList;
    return downloadedList.filter((l2) => langMatchesSearch(l2, q, localeLangNames));
  }, [downloadedList, searchQuery, localeLangNames]);

  // Available: not downloaded. Filter by search. Popular first, then rest.
  const { availablePopular, availableRest, isSearching } = useMemo(() => {
    let list = SUPPORTED_L2S.filter((l2) => !downloaded.has(l2));
    const searching = searchQuery.trim().length > 0;
    if (searching) {
      const q = searchQuery.trim();
      list = list.filter((l2) => langMatchesSearch(l2, q, localeLangNames));
    }
    // Sort: current L2 first, then alphabetical by English name
    const sorted = [...list].sort((a, b) => {
      if (a === currentL2) return -1;
      if (b === currentL2) return 1;
      return (enLangNames[a] ?? a).localeCompare(enLangNames[b] ?? b);
    });
    // Split into popular + rest
    const popularSet = new Set(POPULAR_LANGUAGES);
    const popular = sorted.filter((l2) => popularSet.has(l2));
    const rest = sorted.filter((l2) => !popularSet.has(l2));
    return { availablePopular: popular, availableRest: rest, isSearching: searching };
  }, [downloaded, searchQuery, currentL2, localeLangNames]);

  return (
    <ScrollView className="flex-1 bg-background">
      {/* Header */}
      <View className="flex-row items-start justify-between px-4 pt-6 pb-1">
        <View className="flex-1">
          <Text className="text-3xl font-bold text-foreground">{t('title.offline_dictionaries')}</Text>
          <Text className="mt-1 text-sm text-muted-foreground">
            {t('msg.offline_dictionaries_desc')}
          </Text>
          {/* SPEC-133 B3 — the multi-surface account, explained where the
              learner is doing offline work. Both phrases open the matching
              /get-apps section; no button, no dismissal. */}
          <Text className="mt-2 text-sm text-muted-foreground">
            {renderTaggedText(t('promo.syncs_everywhere'), {
              webapp: (chunks) => (
                <Text
                  className="underline"
                  onPress={() => void Linking.openURL(getAppsSrcUrl('mobile-about', 'web'))}
                >
                  {chunks}
                </Text>
              ),
              ext: (chunks) => (
                <Text
                  className="underline"
                  onPress={() => void Linking.openURL(getAppsSrcUrl('mobile-about', 'extension'))}
                >
                  {chunks}
                </Text>
              ),
            })}
          </Text>
        </View>
        {downloadedList.length > 0 && (
          <MenuView
            onPressAction={({ nativeEvent }) => {
              if (nativeEvent.event === 'delete-all') handleDeleteAll();
            }}
            actions={[
              {
                id: 'delete-all',
                title: t('action.delete_all'),
                attributes: { destructive: true },
                image: Platform.OS === 'ios' ? 'trash' : undefined,
              },
            ]}
          >
            <Button
              variant="ghost"
              size="icon"
              className="-mt-1"
              hitSlop={6}
              accessibilityRole="button"
            >
              <MoreVertical size={20} color={ICON_MUTED} />
            </Button>
          </MenuView>
        )}
      </View>

      {/* L1≠en callout */}
      {!l1IsEn && (
        <View className="mx-4 mt-4">
          <Text className="text-s text-warning">
            <Text className="font-semibold">⚠ {t('msg.offline_definitions_english')}</Text>
            {' '}{t('msg.offline_definitions_english_desc', { l1: l1Lang.name })}
          </Text>
        </View>
      )}

      {/* Search bar */}
      <View className="mx-4 mt-4">
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('placeholder.search_languages')}
        />
      </View>

      {/* Downloaded section */}
      {filteredDownloaded.length > 0 && (
        <View className="mt-5 px-4">
          {filteredDownloaded.map((l2) => renderLanguageRow(l2, true))}
        </View>
      )}

      {/* Available section */}
      <View className="mt-2 px-4">
        {availablePopular.length > 0 || availableRest.length > 0 ? (
          <>
            {!isSearching && availablePopular.length > 0 && (
              <View className="mb-1">
                <Text className="text-s mb-2 font-semibold text-muted-foreground uppercase tracking-wide">{t('msg.popular_languages')}</Text>
              </View>
            )}
            {availablePopular.map((l2) => renderLanguageRow(l2, false))}
            {!isSearching && availableRest.length > 0 && availablePopular.length > 0 && (
              <View className="my-2">
                <Text className="text-s font-semibold text-muted-foreground mb-2">{t('msg.all_languages')}</Text>
              </View>
            )}
            {availableRest.map((l2) => renderLanguageRow(l2, false))}
          </>
        ) : (
          <Text className="text-xs text-muted-foreground text-center py-4">
            {searchQuery.trim() ? t('msg.no_languages_match') : t('msg.all_languages_downloaded')}
          </Text>
        )}
      </View>


    </ScrollView>
  );
}
