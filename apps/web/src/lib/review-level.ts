import { useEffect, useState } from 'react';
import { getProgress } from '@langplayer/api-client';
import { storedLanguageLevels, switcherLevelLabel } from '@langplayer/shared';

export function reviewLevel(progress: unknown, language: string) {
  const level = storedLanguageLevels(progress)[language];
  return {
    language,
    source: 'progress',
    assessment: null,
    status: level ? 'recorded' : 'unknown',
    level: level ?? null,
    label: level ? switcherLevelLabel(level, language) : null,
  };
}

export function useReviewLevel(owner: string | null, language: string) {
  const [result, setResult] = useState<{ owner: string; language: string; value: object }>();
  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    const publish = (value: object) => {
      if (!cancelled) setResult({ owner, language, value });
    };
    getProgress()
      .then(({ progress }) => publish(reviewLevel(progress, language)))
      .catch(() => publish({ language, status: 'unavailable', level: null }));
    return () => {
      cancelled = true;
    };
  }, [owner, language]);
  return result && result.owner === owner && result.language === language
    ? result.value
    : { language, status: owner ? 'loading' : 'unavailable', level: null };
}
