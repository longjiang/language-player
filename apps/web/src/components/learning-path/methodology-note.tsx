'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { translateText } from '@/lib/translate';
import { log } from '@/lib/logger';

/**
 * The one-paragraph "how these hours were estimated" note (SPEC-129).
 *
 * Deliberately not a translations.csv key: the source is English, and when the
 * UI is another language the note is translated by the existing LLM endpoint
 * once and cached for 30 days. Offline (or on any failure) it stays English.
 */
const SOURCE_NOTE =
  'Estimated from FSI: 88 weeks × 35 h/week ≈ 3,080 h to C1, halved for each level below and doubled for C2. Sources: Red & North (2016); Jackson & Kaplan (1999).';

const CACHE_PREFIX = 'lp.learningPath.note.v1.';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function MethodologyNote() {
  const { l1 } = useLanguage();
  const locale = l1.code;
  const [note, setNote] = useState(SOURCE_NOTE);

  useEffect(() => {
    setNote(SOURCE_NOTE);
    if (locale === 'en') return;

    let cancelled = false;
    const cacheKey = `${CACHE_PREFIX}${locale}`;

    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw) as { text?: unknown; ts?: unknown };
        if (
          typeof cached.text === 'string' &&
          typeof cached.ts === 'number' &&
          Date.now() - cached.ts < CACHE_TTL_MS
        ) {
          setNote(cached.text);
          return;
        }
      }
    } catch {
      // Corrupted cache — fall through to the English source.
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    translateText(SOURCE_NOTE, locale, 'en').then((translated) => {
      if (cancelled || !translated || translated === SOURCE_NOTE) return;
      setNote(translated);
      try {
        window.localStorage.setItem(
          cacheKey,
          JSON.stringify({ text: translated, ts: Date.now() }),
        );
      } catch {
        // Quota/private mode — the translation still shows this visit.
      }
      log('learning path methodology note translated', { locale });
    });

    return () => {
      cancelled = true;
    };
  }, [locale]);

  return <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{note}</p>;
}
