'use client';

/**
 * The level step (SPEC-127 / onboarding).
 *
 * One question — "what level are you?" — asked twice in the product: as the
 * second step of onboarding, and whenever a learner switches to an L2 that has
 * no level yet. The test is offered next to it; the levels themselves live in
 * `progress[l2].level`, which every difficulty surface reads.
 */

import Link from 'next/link';
import { useState } from 'react';
import { LanguageLevelSelect } from '@/components/language-level-select';
import { Button } from '@/components/ui/button';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { languageName } from '@/lib/language-data';
import { supportsLevelTest } from '@langplayer/shared';
import { setLevelTestReturnTo } from '@/lib/level-test';

interface LevelSetupProps {
  l1: string;
  l2: string;
  /** Called with the chosen level, or undefined when the learner skips. */
  onDone: (level?: number) => void;
  /** Onboarding uses "Continue"; the switch prompt uses "Save". */
  primaryLabelKey?: string;
}

export function LevelSetup({ l1, l2, onDone, primaryLabelKey = 'action.continue' }: LevelSetupProps) {
  const t = useT();
  const { level, setLevel } = useProgress(l2);
  const [selected, setSelected] = useState<number | undefined>(level);

  const choose = (next: number) => {
    setSelected(next);
    setLevel(next);
  };

  return (
    <div className="mx-auto w-full max-w-xl rounded-xl border border-border bg-card p-6 text-center">
      <h1 className="text-2xl font-semibold text-foreground">{t('level_setup.title')}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {t('msg.set_level_for_recommendations', { l2: languageName(l2, l1) })}
      </p>

      <div className="mx-auto mt-5 max-w-xs text-left">
        <LanguageLevelSelect l2Code={l2} value={selected} onChange={choose} />
      </div>

      {supportsLevelTest(l2) && (
        <Link
          href={`/${l1}/${l2}/level-test`}
          onClick={() => setLevelTestReturnTo(`/${l1}/${l2}/explore`)}
          className="mt-3 inline-block text-sm text-primary underline-offset-2 hover:underline"
        >
          {t('level_test.cta_profile')}
        </Link>
      )}

      <div className="mt-6 flex flex-col-reverse justify-center gap-2 sm:flex-row">
        <Button variant="ghost" onClick={() => onDone(undefined)}>
          {t('action.skip')}
        </Button>
        <Button onClick={() => onDone(selected)} disabled={selected === undefined}>
          {t(primaryLabelKey)}
        </Button>
      </div>
    </div>
  );
}
