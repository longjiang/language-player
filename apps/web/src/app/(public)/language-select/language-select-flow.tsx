'use client';

/**
 * Onboarding: languages first, then the level.
 *
 * The level step exists because the level is the input every difficulty surface
 * reads (video filter, hard-word highlight, recommendations, review ordering),
 * and it used to be asked only from the profile — after the learner had already
 * watched something. It is skipped when this L2 already has a level, so a
 * returning learner goes straight through.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LanguagePicker } from '@/components/language-picker';
import { LevelSetup } from '@/components/level-setup';
import { readStoredLevel } from '@/hooks/use-progress';

export function LanguageSelectFlow() {
  const router = useRouter();
  const [pair, setPair] = useState<{ l1: string; l2: string } | null>(null);

  function handleConfirm(l1: string, l2: string) {
    if (readStoredLevel(l2) !== undefined) {
      router.push(`/${l1}/${l2}/dashboard`);
      return;
    }
    setPair({ l1, l2 });
  }

  if (pair) {
    return (
      <LevelSetup
        l1={pair.l1}
        l2={pair.l2}
        onDone={() => router.push(`/${pair.l1}/${pair.l2}/dashboard`)}
      />
    );
  }

  return <LanguagePicker onConfirm={handleConfirm} showTitle />;
}
