'use client';

import { useState } from 'react';
import { Moon, Plus, RotateCcw, Sun } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { feedback, focusRing, interactivePanel, panel, segment } from '@/components/ui/presentation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { Switch } from '@/components/ui/switch';
import { LevelFilter } from '@/components/video/level-filter';
import { TabbedPanel } from '@/components/tabbed-panel';
import { NoteBadge } from '@/components/note-popup';
import {
  DESIGN_WORKBENCH_BUTTON_SIZES,
  DESIGN_WORKBENCH_BUTTON_VARIANTS,
  type ExplorePillSelection,
  type VisualTheme,
} from '@langplayer/shared';
import {
  levelBgClass,
  levelSubtleClass,
} from '@/lib/level-colors';

// Each palette owns its own sandbox. Use the same components and CSS as
// Explore without mounting the feed, its search handlers or settings writers.
function ThemePreview({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<ExplorePillSelection>(0);
  const [exclude, setExclude] = useState(false);
  const Icon = theme === 'dark' ? Moon : Sun;
  const headingId = `design-preview-${theme}`;

  return (
    <section
      aria-labelledby={headingId}
      data-web-theme={theme}
      className="min-w-0 rounded-2xl border border-border bg-background p-3 text-foreground sm:p-4"
    >
      <h3 id={headingId} className="mb-3 flex items-center gap-2 font-semibold">
        <Icon aria-hidden className="size-5 text-highlight-foreground" />
        {t(theme === 'dark' ? 'setting.dark' : 'setting.light')}
      </h3>
      <div className={`space-y-4 p-4 ${panel}`}>
        <SearchField
          value={query}
          onChange={event => setQuery(event.target.value)}
          onClear={() => setQuery('')}
          clearLabel={t('action.clear')}
          placeholder={t('placeholder.search')}
        />
        <div role="group" aria-label={t('label.level')}>
          <LevelFilter selection={level} onChange={setLevel} compact />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <label className="flex min-w-0 flex-1 basis-44 cursor-pointer items-center gap-3 text-sm">
            <Switch checked={exclude} onCheckedChange={setExclude} />
            {t('filter.exclude_music_and_entertainment')}
          </label>
          <Button type="button" size="sm" onClick={() => {
            setQuery('');
            setLevel(0);
            setExclude(false);
          }}>
            <RotateCcw aria-hidden className="size-4" />
            {t('action.reset')}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Controls section: the app's existing control primitives in their states. */
export function ControlsSection() {
  const t = useT();
  const [checked, setChecked] = useState(true);
  const [search, setSearch] = useState('');
  const [step, setStep] = useState(0);
  const [tab, setTab] = useState<'notes' | 'sample'>('notes');
  const sample = t('label.sample');

  return (
    <section aria-labelledby="design-controls">
      <h2 id="design-controls" className="text-xl font-bold">
        {t('label.controls')}
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <ThemePreview theme="light" />
        <ThemePreview theme="dark" />
      </div>
      <div className={`mt-4 space-y-6 p-4 sm:p-6 ${panel}`}>
        <div>
          <h3 className="text-sm font-semibold">{t('label.buttons')}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {DESIGN_WORKBENCH_BUTTON_VARIANTS.map((variant) => (
              <Button key={variant} variant={variant}>
                {sample}
              </Button>
            ))}
            <Button disabled>{sample}</Button>
            {DESIGN_WORKBENCH_BUTTON_SIZES.map((size) =>
              size === 'icon' ? (
                <Button key={size} size="icon" aria-label={sample}>
                  <Plus className="h-4 w-4" />
                </Button>
              ) : (
                <Button key={size} size={size}>
                  {sample}
                </Button>
              ),
            )}
          </div>
        </div>

        <div className="grid gap-3">
          <button type="button" className={`p-4 text-start active:bg-muted ${interactivePanel} ${focusRing}`}>
            <span className="block font-semibold">{sample}</span>
            <span className="text-sm text-muted-foreground">{t('label.controls')}</span>
          </button>
          <button type="button"
            className={`min-h-11 rounded-lg border border-muted-foreground/80 px-4 text-sm font-semibold text-highlight-foreground hover:bg-muted active:bg-highlight ${feedback} ${focusRing}`}>
            {sample}
          </button>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.inputs')}</h3>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Input placeholder={sample} aria-label={sample} />
            <Input placeholder={sample} aria-label={sample} disabled />
            <SearchField
              value={search}
              onChange={e => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              clearLabel={t('action.clear')}
              type="text"
              placeholder={t('placeholder.search')}
              aria-label={t('placeholder.search')}
              wrapperClassName="flex-1"
            />
            <SearchField
              value=""
              onClear={() => {}}
              clearLabel={t('action.clear')}
              type="text"
              placeholder={t('placeholder.search')}
              aria-label={t('placeholder.search')}
              disabled
              wrapperClassName="flex-1"
            />
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.tabs')}</h3>
          <div className="mt-2 flex rounded-lg bg-muted p-1">
            {[t('title.i_speak'), t('title.i_learning')].map((label, index) => (
              <button key={index} type="button" aria-pressed={step === index}
                onClick={() => setStep(index)}
                className={`min-h-11 flex-1 rounded-md px-2 text-sm ${segment(step === index)}`}>
                {label}
              </button>
            ))}
          </div>
          <TabbedPanel
            tabs={[
              { key: 'notes', label: t('label.notes') },
              { key: 'sample', label: sample },
            ]}
            activeTab={tab}
            onTabChange={setTab}
            className="mt-2"
            contentClassName="p-2"
          >
            <span className="text-sm text-foreground">{sample}</span>
          </TabbedPanel>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.badges')}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <NoteBadge id={1} onClick={() => {}} />
            <NoteBadge id={2} onClick={() => {}} muted />
            <span
              className={`rounded px-1.5 py-0.5 text-xs font-bold text-primary-foreground ${levelBgClass(4)}`}
            >
              4
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${levelSubtleClass(4)}`}
            >
              4
            </span>
            <span
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium text-primary-foreground ${levelBgClass(4)}`}
            >
              4
            </span>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.sample')}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-2 text-sm">
              <Switch
                checked={checked}
                onCheckedChange={setChecked}
                aria-label={sample}
              />
              {sample}
            </span>
            <span className="flex items-center gap-2 text-sm">
              <Switch checked disabled aria-label={sample} />
              {sample}
            </span>
            <span className="flex items-center gap-2 text-sm">
              <Switch checked={false} disabled aria-label={sample} />
              {sample}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
