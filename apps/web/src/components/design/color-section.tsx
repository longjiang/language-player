'use client';

import { Check, X } from 'lucide-react';
import { panel } from '@/components/ui/presentation';
import { useT } from '@/hooks/use-t';
import {
  VISUAL_STATE_PAIRS,
  VISUAL_STATES,
  pairUsesRawColor,
  resolveVisualPair,
  rgbToCss,
  VISUAL_STATE_LABEL_KEYS,
  type VisualStatePair,
  type VisualTheme,
} from '@langplayer/shared';

function classHint(pair: VisualStatePair): string {
  return [pair.foreground.asClass, pair.background.asClass]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Color section: every required web state pair with its current rendered
 * colors, computed WCAG ratio, and pass/fail result. Raw-color pairs are
 * tagged so the Task 4 migration list stays visible while reviewing.
 */
export function ColorSection({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const webPairs = VISUAL_STATE_PAIRS.filter((pair) => pair.platform === 'web');

  return (
    <section aria-labelledby="design-color">
      <h2 id="design-color" className="text-xl font-bold">
        {t('label.color')}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('label.contrast_ratio')} · WCAG 2.1 AA (4.5:1 / 3:1)
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {VISUAL_STATES.map((state) => {
          const pairs = webPairs.filter((pair) => pair.state === state.id);
          if (pairs.length === 0) return null;

          return (
            <div key={state.id} className={`min-w-0 ${panel} ${pairs.length > 2 ? 'md:col-span-full' : pairs.length === 2 ? 'xl:col-span-2' : ''}`}>
              <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">
                {t(VISUAL_STATE_LABEL_KEYS[state.id])}
              </h3>
              <ul className={`grid p-1 ${pairs.length > 2 ? 'md:grid-cols-2 xl:grid-cols-3' : pairs.length === 2 ? 'xl:grid-cols-2' : ''}`}>
                {pairs.map((pair) => {
                  const resolved = resolveVisualPair(pair, theme);
                  const raw = pairUsesRawColor(pair);
                  return (
                    <li
                      key={pair.id}
                      className="flex min-w-0 items-center gap-2 rounded-xl p-2 text-sm hover:bg-muted/50 sm:gap-2 sm:p-2.5"
                      title={pair.sources.join('\n')}
                    >
                      <span
                        aria-hidden
                        className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg font-semibold ring-1 ring-inset ring-foreground/10"
                        style={{
                          backgroundColor: rgbToCss(resolved.background),
                          color: rgbToCss(resolved.foreground),
                        }}
                      >
                        Aa
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">
                          {pair.label}
                        </span>
                        <code className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {classHint(pair)}
                        </code>
                      </span>
                      <span className="shrink-0 text-end" dir="ltr">
                        <span className="block font-mono text-xs font-semibold">
                          {resolved.ratio.toFixed(2)}:1
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          ≥ {resolved.required}:1
                        </span>
                      </span>
                      <span
                        role="img"
                        aria-label={
                          resolved.passes ? t('label.passed') : t('label.failed')
                        }
                        className={
                          resolved.passes
                            ? 'rounded-full bg-level7/10 p-1 text-level7-text'
                            : 'text-destructive'
                        }
                      >
                        {resolved.passes ? (
                          <Check className="h-4 w-4" aria-hidden />
                        ) : (
                          <X className="h-4 w-4" aria-hidden />
                        )}
                      </span>
                      {raw && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {t('label.raw_color')}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
