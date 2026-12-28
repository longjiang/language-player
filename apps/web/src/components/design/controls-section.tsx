'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { Switch } from '@/components/ui/switch';
import { TabbedPanel } from '@/components/tabbed-panel';
import { NoteBadge } from '@/components/note-popup';
import {
  DESIGN_WORKBENCH_BUTTON_SIZES,
  DESIGN_WORKBENCH_BUTTON_VARIANTS,
} from '@langplayer/shared';
import {
  levelBgClass,
  levelSubtleClass,
} from '@/lib/level-colors';

/** Controls section: the app's existing control primitives in their states. */
export function ControlsSection() {
  const t = useT();
  const [checked, setChecked] = useState(true);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'notes' | 'sample'>('notes');
  const sample = t('label.sample');

  return (
    <section aria-labelledby="design-controls">
      <h2 id="design-controls" className="text-xl font-semibold">
        {t('label.controls')}
      </h2>
      <div className="mt-4 space-y-6">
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

        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" className="rounded-xl border border-border bg-card p-4 text-start transition-all hover:border-primary/30 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="block font-semibold text-foreground">{t('label.sample')}</span>
            <span className="block text-sm text-muted-foreground">{t('label.controls')}</span>
          </button>
          <button type="button" className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold text-highlight-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {sample}
          </button>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.inputs')}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2">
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
