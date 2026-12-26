import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import React, { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLanguage } from '@/contexts/LanguageContext';
import { getConnectivity } from '@/lib/connectivity';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';

/**
 * The "how these hours were estimated" note (SPEC-129), mobile.
 *
 * English source; when the UI is another language the method sentence is
 * translated by the existing LLM endpoint once and cached in AsyncStorage for
 * 30 days. Offline or in Offline Mode it stays English. The sources line is
 * always English and links to the DOI / the GURT PDF.
 */
const SOURCE_NOTE =
  'Estimated from FSI: 88 weeks × 35 h/week ≈ 3,080 h to C1, halved for each level below and doubled for C2.';

const RED_NORTH_URL = 'https://doi.org/10.1057/9781137528506_9';
const JACKSON_KAPLAN_URL = 'http://sealang.net/archives/sla/gurt_1999_07.pdf';

const CACHE_PREFIX = 'lp.learningPath.note.v2.';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function openSource(url: string) {
  Linking.openURL(url).catch(() => {
    log('learning path source link failed', { url });
  });
}

export function MethodologyNote() {
  const translationFocused=useTranslationDemandActive();
  const { ownerId, fetcher } = useTranslationAccess('ui-label');
  const { l1Lang } = useLanguage();
  const locale = l1Lang.code;
  const [note, setNote] = useState(SOURCE_NOTE);

  useLayoutEffect(() => { setNote(SOURCE_NOTE); }, [ownerId]);
  useEffect(() => {
    setNote(SOURCE_NOTE);
    if (!translationFocused || !ownerId || locale === 'en') return;

    let cancelled = false;
    const cacheKey = `${CACHE_PREFIX}${ownerId}.${locale}`;

    (async () => {
      try {
        const raw = await AsyncStorage.getItem(cacheKey);
        if (raw) {
          const cached = JSON.parse(raw) as { text?: unknown; ts?: unknown };
          if (
            typeof cached.text === 'string' &&
            typeof cached.ts === 'number' &&
            Date.now() - cached.ts < CACHE_TTL_MS
          ) {
            if (!cancelled) setNote(cached.text);
            return;
          }
        }
      } catch {
        // Corrupted cache — fall through to the English source.
      }

      if (cancelled) return;
      if (getConnectivity() === 'offline' || isOfflineModeEnabled()) return;

      try {
        const params = new URLSearchParams({ text: SOURCE_NOTE, l1: locale, l2: 'en' });
        const response = await fetcher(`${PYTHON_API_URL}/translate?${params}`, {
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return;
        const data = (await response.json()) as { translated_text?: unknown };
        const translated =
          typeof data.translated_text === 'string' ? data.translated_text.trim() : '';
        if (!translated || translated === SOURCE_NOTE || cancelled) return;
        setNote(translated);
        try {
          await AsyncStorage.setItem(
            cacheKey,
            JSON.stringify({ text: translated, ts: Date.now() }),
          );
        } catch {
          // Storage full — the translation still shows this visit.
        }
        log('learning path methodology note translated', { locale });
      } catch {
        // Network/LLM failure: keep the English note.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [locale, ownerId, fetcher, translationFocused]);

  return (
    <View className="mt-4">
      <Text className="text-xs leading-relaxed text-muted-foreground">{ownerId ? note : SOURCE_NOTE}</Text>
      <Text className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Sources:{' '}
        <Text
          className="text-primary underline"
          onPress={() => openSource(RED_NORTH_URL)}
        >
          Red &amp; North (2016, pp. 174–175)
        </Text>
        {'; '}
        <Text
          className="text-primary underline"
          onPress={() => openSource(JACKSON_KAPLAN_URL)}
        >
          Jackson &amp; Kaplan (1999, p. 76)
        </Text>
        .
      </Text>
    </View>
  );
}
