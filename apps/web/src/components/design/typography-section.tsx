'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/hooks/use-t';
import {
  READER_DEFAULT_LEADING,
  readerLeadingPx,
} from '@/lib/reader-layout';
import {
  VISUAL_RUBY_SAMPLE,
  VISUAL_SAMPLE_SENTENCES,
} from '@langplayer/shared';

const TYPE_SCALE = [
  { id: 'xs', className: 'text-xs' },
  { id: 'sm', className: 'text-sm' },
  { id: 'base', className: 'text-base' },
  { id: 'lg', className: 'text-lg' },
  { id: 'xl', className: 'text-xl' },
  { id: '2xl', className: 'text-2xl' },
  { id: '3xl', className: 'text-3xl' },
  { id: '4xl', className: 'text-4xl' },
  { id: '5xl', className: 'text-5xl' },
] as const;

interface ComputedMetrics {
  fontSize: string;
  lineHeight: string;
  ratio: string | null;
}

/**
 * Typography section: the type scale with the values the browser actually
 * computed (not the token values), plus multi-script line samples.
 */
export function TypographySection() {
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<Record<string, ComputedMetrics>>({});
  const rubyLeadingPx = readerLeadingPx(0, READER_DEFAULT_LEADING);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const next: Record<string, ComputedMetrics> = {};
    root.querySelectorAll<HTMLElement>('[data-type-step]').forEach((node) => {
      const step = node.dataset.typeStep;
      if (!step) return;
      const style = getComputedStyle(node);
      const fontPx = parseFloat(style.fontSize);
      const linePx =
        style.lineHeight === 'normal' ? NaN : parseFloat(style.lineHeight);
      next[step] = {
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        ratio:
          Number.isFinite(fontPx) && fontPx > 0 && Number.isFinite(linePx)
            ? (linePx / fontPx).toFixed(2)
            : null,
      };
    });
    setMetrics(next);
  }, []);

  useEffect(() => {
    measure();
    let alive = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (alive) measure();
      });
    }
    return () => {
      alive = false;
    };
  }, [measure]);

  return (
    <section aria-labelledby="design-typography">
      <h2 id="design-typography" className="text-xl font-semibold">
        {t('label.typography')}
      </h2>
      <div ref={rootRef} className="mt-4 space-y-3">
        {TYPE_SCALE.map((step) => {
          const m = metrics[step.id];
          return (
            <div
              key={step.id}
              className="rounded-md border border-border px-3 py-2"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span
                  data-type-step={step.id}
                  className={`${step.className} font-medium`}
                >
                  {VISUAL_SAMPLE_SENTENCES[0].text}
                </span>
                <code className="text-xs text-muted-foreground">
                  {step.className}
                </code>
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                {m
                  ? `font-size: ${m.fontSize} · ${t('label.line_height')}: ${
                      m.lineHeight
                    }${m.ratio ? ` (×${m.ratio})` : ''}`
                  : `${t('label.computed')}…`}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6">
        <h3 className="text-sm font-semibold">{t('label.sample')}</h3>
        <div className="mt-2 space-y-2">
          {VISUAL_SAMPLE_SENTENCES.map((sample) => (
            <p
              key={sample.id}
              lang={sample.lang}
              dir={sample.lang === 'ar' ? 'rtl' : undefined}
              className="text-base"
            >
              {sample.text}
            </p>
          ))}
          <div>
            <p
              lang={VISUAL_RUBY_SAMPLE.lang}
              className="text-base leading-relaxed"
            >
              <ruby>
                {VISUAL_RUBY_SAMPLE.text}
                <rt>{VISUAL_RUBY_SAMPLE.reading}</rt>
              </ruby>
            </p>
            <code className="text-[10px] text-muted-foreground">
              ja · ruby · reader leading {rubyLeadingPx}px
            </code>
          </div>
        </div>
      </div>
    </section>
  );
}
