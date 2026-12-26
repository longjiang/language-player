'use client';
import { useTranslationOwner } from '@/hooks/use-translation-owner';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { translateText } from '@/lib/translate';
import { log } from '@/lib/logger';

/**
 * The one-paragraph "how these hours were estimated" note (SPEC-129).
 *
 * The method sentence is deliberately not a translations.csv key: the source is
 * English, and when the UI is another language it is translated by the existing
 * LLM endpoint once and cached for 30 days. Offline (or on any failure) it stays
 * English. The sources line is always English — citations and links do not
 * translate — and points at the DOI / the GURT PDF.
 */
const SOURCE_NOTE =
  'Estimated from FSI: 88 weeks × 35 h/week ≈ 3,080 h to C1, halved for each level below and doubled for C2.';

const RED_NORTH_URL = 'https://doi.org/10.1057/9781137528506_9';
const JACKSON_KAPLAN_URL = 'http://sealang.net/archives/sla/gurt_1999_07.pdf';

const CACHE_PREFIX = 'lp.learningPath.note.v2.';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function MethodologyNote() {
  const { l1 } = useLanguage();
  const locale = l1.code;
  const [note, setNote] = useState(SOURCE_NOTE);

  const ownerId=useTranslationOwner();
  const [noteOwner,setNoteOwner]=useState(ownerId);
  useEffect(() => {
    setNoteOwner(ownerId);
    setNote(SOURCE_NOTE);
    if (!ownerId || locale === 'en') return;

    let cancelled = false;
    const cacheKey = CACHE_PREFIX+JSON.stringify([ownerId,locale]);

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

    translateText(SOURCE_NOTE,locale,'en',ownerId,'ui-label').then((translated) => {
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
  }, [locale,ownerId]);

  return (
    <div className="mt-4 text-xs leading-relaxed text-muted-foreground">
      <p>{ownerId&&noteOwner===ownerId?note:SOURCE_NOTE}</p>
      <p className="mt-1">
        Sources:{' '}
        <a
          href={RED_NORTH_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Red &amp; North (2016, pp. 174–175)
        </a>
        {'; '}
        <a
          href={JACKSON_KAPLAN_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Jackson &amp; Kaplan (1999, p. 76)
        </a>
        .
      </p>
    </div>
  );
}
