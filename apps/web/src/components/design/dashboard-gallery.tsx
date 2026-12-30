'use client';
import { useState } from 'react';
import { contrastRatio, hslChannelsToRgb, lightSemantic, darkSemantic, DASHBOARD_PREVIEWS, type VisualTheme } from '@langplayer/shared';
import { Button } from '@/components/ui/button';
import { panel } from '@/components/ui/presentation';
import { useT } from '@/hooks/use-t';
import { ReviewCaughtUp } from '../dashboard/review-widget';
import { renderWidget } from '../dashboard/render-widget';
import { DashboardWidgetShell } from '../dashboard/widget-shell';
import { WidgetSkeleton, WidgetMessage } from '../dashboard/widget-state';

export function DashboardGallery({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState(0);
  const { widget, size, skeleton } = DASHBOARD_PREVIEWS[index]!;
  const palette = theme === 'dark' ? darkSemantic : lightSemantic;
  const ratio = contrastRatio(hslChannelsToRgb(palette.background), hslChannelsToRgb(palette.card));
  const width = size.cols * 176 - 12;
  const height = size.rows * 176 - 12;
  const collection = widget.id === 'channels' || widget.id === 'books';
  const words = widget.id === 'saved-words';
  const labels = [t('label.tokenized_text_preview'), t('msg.loading'), t('msg.no_results')];
  const preview = mode === 0 ? renderWidget(widget.id, 0, undefined, size) : (
    <DashboardWidgetShell id={widget.id} title={t(widget.titleKey)} compact={size.cols === 1}>
      {mode === 1 ? <WidgetSkeleton variant={skeleton}
        columns={collection ? 4 : words && size.rows === 2 ? 3 : 2}
        rows={collection ? size.rows : words ? size.rows + 2 : undefined} /> : widget.id === 'review'
        ? <ReviewCaughtUp wide={size.cols === 2} /> : <WidgetMessage message={t('msg.no_results')} />}
    </DashboardWidgetShell>
  );
  return (
    <section aria-labelledby="design-dashboard" className={`grid min-w-0 md:grid-cols-[17rem_minmax(0,1fr)] ${panel}`}>
      <div className="min-w-0 space-y-4 p-4 sm:p-5">
        <h2 id="design-dashboard" className="text-xl font-bold">{t('title.dashboard')}</h2>
        <select
          className="lp-field h-10 w-full rounded-lg border px-3 text-sm focus-visible:outline-highlight-foreground"
          aria-label={t('title.dashboard')}
          value={index}
          onChange={event => setIndex(Number(event.target.value))}
        >
          {DASHBOARD_PREVIEWS.map((p, i) => (
            <option key={i} value={i}>{t(p.widget.titleKey)} {p.label}</option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1.5">
          {labels.map((label, i) => (
            <Button key={i} type="button" variant={mode === i ? 'default' : 'outline'}
              size="sm" aria-pressed={mode === i} onClick={() => setMode(i)}
              className="h-auto min-h-9 whitespace-normal">
              {label}
            </Button>
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-4 rounded border border-border bg-background" aria-hidden />
          <span className="-ms-2 size-4 rounded border border-border bg-card" aria-hidden />
          {t('label.contrast_ratio')}
          <bdi className="font-semibold tabular-nums text-foreground">{ratio.toFixed(2)}:1</bdi>
        </p>
      </div>
      <div className="flex min-h-0 min-w-0 items-center overflow-x-auto rounded-b-2xl border-t border-border bg-background px-2 py-4 md:rounded-b-none md:rounded-e-2xl md:border-s md:border-t-0">
        <div className="mx-auto shrink-0" style={{ width, height }}>{preview}</div>
      </div>
    </section>
  );
}
