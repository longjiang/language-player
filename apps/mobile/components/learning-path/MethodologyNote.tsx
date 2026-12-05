import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLanguage } from '@/contexts/LanguageContext';
import { getConnectivity } from '@/lib/connectivity';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';

/**
 * The "how these hours were estimated" note (SPEC-129), mobile.
 *
 * English source; when the UI is another language it is translated by the
 * existing LLM endpoint once and cached in AsyncStorage for 30 days. Offline or
 * in Offline Mode it stays English.
 */
const SOURCE_NOTE =
  'Estimated from FSI: 88 weeks × 35 h/week ≈ 3,080 h to C1, halved for each level below and doubled for C2. Sources: Red & North (2016); Jackson & Kaplan (1999).';

const CACHE_PREFIX = 'lp.learningPath.note.v1.';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function MethodologyNote() {
  const { l1Lang } = useLanguage();
  const locale = l1Lang.code;
  const [note, setNote] = useState(SOURCE_NOTE);

  useEffect(() => {
    setNote(SOURCE_NOTE);
    if (locale === 'en') return;

    let cancelled = false;
    const cacheKey = `${CACHE_PREFIX}${locale}`;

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
        const response = await fetch(`${PYTHON_API_URL}/translate?${params}`, {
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
  }, [locale]);

  return (
    <Text className="mt-4 text-xs leading-relaxed text-muted-foreground">{note}</Text>
  );
}
