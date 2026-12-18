'use client';
import { useState } from 'react';
import { contrastRatio, hslChannelsToRgb, lightSemantic, darkSemantic, DASHBOARD_PREVIEWS, type VisualTheme } from '@langplayer/shared';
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
    <section className="mb-6 space-y-3 bg-background py-3">
      <h2 className="text-xl font-semibold">{t('title.dashboard')}</h2>
      <p className="text-sm text-muted-foreground">{t('label.contrast_ratio')} · {ratio.toFixed(2)}:1</p>
      <div className="flex flex-wrap gap-2">
        <select className="rounded-lg border border-border bg-card p-2" aria-label={t('title.dashboard')} value={index} onChange={e => setIndex(Number(e.target.value))}>
          {DASHBOARD_PREVIEWS.map((p, i) => <option key={i} value={i}>{t(p.widget.titleKey)} {p.label}</option>)}
        </select>
        {labels.map((label, i) => <button type="button" key={i} aria-pressed={mode === i} onClick={() => setMode(i)}
          className="rounded-lg bg-card px-3 py-2 aria-pressed:font-semibold aria-pressed:text-level6-text">{label}</button>)}
      </div>
      <div className="overflow-x-auto py-2"><div style={{ width, height }}>{preview}</div></div>
    </section>
  );
}
