'use client';
import { useStudySurface } from '@/lib/study-time';

/**
 * Study → Level Test (SPEC-127).
 *
 * The shell around the run: the intro, the item on screen, the pause/error
 * states, and the result. All psychometrics live in `use-level-test` and the
 * shared estimator; this file is the surface.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { formatNumericLevel, primaryScale } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { useLevelTest } from '@/hooks/use-level-test';
import { LevelTestResultView } from './level-test-result';
import { loadLevelTestHistory, canImportLevelTestHistory, importLevelTestHistory, refreshLevelTestHistory, takeLevelTestReturnTo, type StoredLevelTestResult } from '@/lib/level-test';

export function LevelTestView() {
  const { data, status } = useSession();
  const { l2 } = useLanguage();
  if (status === 'loading') return null;
  const userId = data?.user?.id;
  // Apply the page inset once across every phase and history branch. The
  // inner max-width columns still own centering/width on tablets and desktop.
  return (
    <div className="w-full min-w-0 px-4 sm:px-6">
      <LevelTestAccountView key={JSON.stringify([userId, l2.code])} userId={userId} />
    </div>
  );
}
function LevelTestAccountView({ userId }: { userId?: string }) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const l2Code = baseCode(l2.code);
  const { level: appliedLevel, setLevel } = useProgress(l2Code);
  const controller = useLevelTest({
    userId,
    l2: l2Code,
    l1: l1.code,
    l2Name: l2.name,
    l1Name: l1.name,
    startBand: appliedLevel,
  });
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [history, setHistory] = useState<StoredLevelTestResult[] | null>(null);
  const [selectedResult, setSelectedResult] = useState<StoredLevelTestResult | null>(null);
  const [canImport, setCanImport] = useState(false);
  const historyOpen = history !== null;
  useStudySurface('lesson',l2Code,!!controller.item&&!historyOpen&&controller.phase!=='finished'&&controller.phase!=='paused'&&controller.phase!=='error');
  useEffect(() => {
    if (!userId) return;
    const retry = () => { void refreshLevelTestHistory(l2Code, userId).then(results => setHistory(previous => previous === null ? null : results)); };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [l2Code, userId]);
  useEffect(() => {
    if (!historyOpen) return;
    let active = true;
    setCanImport(!!userId && canImportLevelTestHistory(l2Code));
    void refreshLevelTestHistory(l2Code, userId).then(results => { if (active) setHistory(results); });
    return () => { active = false; };
  }, [historyOpen, l2Code, userId, controller.result]);
  useEffect(() => { setHistory(null); setSelectedResult(null); }, [l2Code]);
  const itemStartedAt = useRef<number>(Date.now());
  const answeredRef = useRef<string | null>(null);

  useEffect(() => {
    itemStartedAt.current = Date.now();
    answeredRef.current = null;
  }, [controller.item?.id]);

  const scaleId = primaryScale(l2Code);
  const label = (numeric: number) => formatNumericLevel(numeric, scaleId).short;

  const onAnswer = useCallback(
    (choiceId: string) => {
      if (!controller.item || answeredRef.current === controller.item.id) return;
      answeredRef.current = controller.item.id;
      controller.answer(choiceId, Date.now() - itemStartedAt.current);
    },
    [controller],
  );

  const onApply = useCallback(
    (level: number) => {
      setLevel(level);
      toast.success(t('level_test.applied_toast', { level: label(level) }));
      // Onboarding and the switch prompt send the learner here *as a step*;
      // applying the level finishes that step. From the Study menu there is no
      // target and the result screen stays put.
      const target = takeLevelTestReturnTo();
      if (target) router.replace(target);
    },
    [label, router, setLevel, t],
  );

  const onSeeWords = useCallback(
    (level: number) => {
      const rung = controller.result?.ladder.find((entry) => entry.numeric === level);
      const params = new URLSearchParams();
      if (rung) params.set('level', rung.value);
      router.push(`/${l1.code}/${l2.code}/word-list?${params.toString()}`);
    },
    [controller.result, l1.code, l2.code, router],
  );

  const openHistory = () => setHistory(loadLevelTestHistory(l2Code, userId));
  const historyButton = (
    <Button variant="outline" size="sm" className="h-auto min-h-11 whitespace-normal text-center" onClick={openHistory}>
      {t('level_test.past_scores')}
    </Button>
  );

  if (history !== null) {
    const currentHistory = history.filter((result) => result.l2 === l2Code);
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 py-6">
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => selectedResult ? setSelectedResult(null) : setHistory(null)}>
            {t('action.back')}
          </Button>
          <h2 className="text-lg font-semibold">{t('level_test.past_scores')}</h2>
        </div>
        {!selectedResult && userId && canImport && (
          <Button variant="outline" onClick={() => {
            setCanImport(false);
            void importLevelTestHistory(l2Code, userId).then(results => setHistory(previous => previous === null ? null : results));
          }}>{t('level_test.import_device_history')}</Button>
        )}
        {selectedResult && selectedResult.l2 === l2Code ? (
          <div>
          <p className="text-center text-xs text-muted-foreground">{new Date(selectedResult.completedAt).toLocaleString(l1.code)}</p>
          <LevelTestResultView
            key={selectedResult.completedAt}
            result={selectedResult}
            l2Code={l2Code}
            l1Code={l1.code}
            appliedLevel={appliedLevel}
            onApply={onApply}
            onSeeWords={onSeeWords}
            onRetake={controller.start}
            readOnly
          />
          </div>
        ) : currentHistory.length ? (
          <ul className="space-y-2">
            {currentHistory.map((result, index) => (
              <li key={result.completedAt + index}>
                <Button variant="outline" className="h-auto w-full justify-between gap-2 whitespace-normal py-3" onClick={() => setSelectedResult(result)}>
                  <span>{new Date(result.completedAt).toLocaleString(l1.code)}</span>
                  <span>{label(result.level)}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-center text-muted-foreground">{t('msg.no_results')}</p>}
      </div>
    );
  }

  // ── Result ──
  if (controller.phase === 'finished' && controller.result) {
    return (
      <LevelTestResultView
        result={controller.result}
        l2Code={l2Code}
        l1Code={l1.code}
        appliedLevel={appliedLevel}
        onApply={onApply}
        onSeeWords={onSeeWords}
        onRetake={controller.start}
        onHistory={openHistory}
      />
    );
  }

  // ── Intro ──
  if (controller.phase === 'idle') {
    return (
      <div className="mx-auto w-full max-w-xl space-y-6 py-8 text-center">
        <h1 className="text-2xl font-semibold text-foreground">{t('title.level_test')}</h1>
        <p className="text-sm text-muted-foreground">{t('level_test.intro_body')}</p>
        <p className="text-xs text-muted-foreground">{t('level_test.intro_meta')}</p>

        <div className="flex flex-col gap-2">
          {controller.hasDeviceRun && !controller.hasSavedRun && (
            <Button size="lg" variant="outline" onClick={controller.resumeDevice}>
              {t('level_test.resume_device_test')}
            </Button>
          )}
          {controller.hasSavedRun && (
            <Button size="lg" onClick={controller.resume}>
              {t('level_test.resume')}
            </Button>
          )}
          <Button
            size="lg"
            variant={controller.hasSavedRun ? 'outline' : 'default'}
            onClick={controller.start}
          >
            {controller.hasSavedRun ? t('level_test.start_over') : t('level_test.start')}
          </Button>
          {historyButton}
        </div>
      </div>
    );
  }

  // ── Paused / error ──
  if (controller.phase === 'paused' || controller.phase === 'error') {
    return (
      <div className="mx-auto w-full max-w-xl space-y-4 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          {controller.phase === 'paused' ? t('level_test.paused') : t('level_test.generating_failed')}
        </p>
        <div className="flex justify-center gap-2">
          <Button onClick={controller.retryItem}>{t('action.retry')}</Button>
          <Button variant="outline" onClick={controller.skipItem}>
            {t('action.skip')}
          </Button>
        </div>
      </div>
    );
  }

  // ── Running / loading ──
  const progress = Math.min(controller.total, controller.answered + 1);
  return (
    <div className="mx-auto w-full max-w-xl space-y-6 py-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{t('level_test.progress', { current: progress, total: controller.total })}</span>
          {confirmQuit ? (
            <span className="flex items-center gap-2">
              <span className="text-foreground">{t('level_test.quit_confirm')}</span>
              <button className="underline" onClick={controller.quit}>
                {t('level_test.quit')}
              </button>
              <button className="underline" onClick={() => setConfirmQuit(false)}>
                {t('action.cancel')}
              </button>
            </span>
          ) : (
            <button className="underline" onClick={() => setConfirmQuit(true)}>
              {t('level_test.quit')}
            </button>
          )}
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded bg-muted">
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${Math.round((controller.answered / controller.total) * 100)}%` }}
          />
        </div>
      </div>

      {controller.item && controller.item.choices ? (
        <>
          <h2 className="text-center text-2xl font-semibold text-foreground">
            {t('level_test.choose_prompt', { word: controller.item.head })}
          </h2>
          {controller.item.pronunciation && (
            <p className="text-center text-sm text-muted-foreground">
              {controller.item.pronunciation}
            </p>
          )}
          <div className="space-y-2" role="radiogroup" aria-label={controller.item.head}>
            {controller.item.choices.map((choice, index) => (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={false}
                onClick={() => onAnswer(choice.id)}
                className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left text-sm text-foreground transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="text-xs text-muted-foreground">{index + 1}</span>
                <span>{choice.text}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t('level_test.generating')}</p>
        </div>
      )}
    </div>
  );
}
