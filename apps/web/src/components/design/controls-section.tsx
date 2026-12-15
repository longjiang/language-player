'use client';

import { useState } from 'react';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { NoteBadge } from '@/components/note-popup';
import {
  levelBgClass,
  levelPillClass,
  levelSubtleClass,
} from '@/lib/level-colors';

// Same classes as the reader search input
// (apps/web/src/components/reader/reader-search-panel.tsx:172) until an Input
// primitive exists.
const INPUT_CLASS =
  'h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

/** Controls section: the app's existing control primitives in their states. */
export function ControlsSection() {
  const t = useT();
  const [checked, setChecked] = useState(true);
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
            <Button>{sample}</Button>
            <Button variant="secondary">{sample}</Button>
            <Button variant="outline">{sample}</Button>
            <Button variant="ghost">{sample}</Button>
            <Button variant="destructive">{sample}</Button>
            <Button variant="link">{sample}</Button>
            <Button disabled>{sample}</Button>
            <Button size="sm">{sample}</Button>
            <Button size="lg">{sample}</Button>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.inputs')}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder={t('placeholder.search')}
              aria-label={t('placeholder.search')}
              className={INPUT_CLASS}
            />
            <input
              type="text"
              placeholder={t('placeholder.search')}
              aria-label={t('placeholder.search')}
              disabled
              className={`${INPUT_CLASS} opacity-50`}
            />
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('label.tabs')}</h3>
          <Tabs defaultValue="notes" className="mt-2">
            <TabsList>
              <TabsTrigger value="notes">{t('label.notes')}</TabsTrigger>
              <TabsTrigger value="sample">{sample}</TabsTrigger>
            </TabsList>
            <TabsContent value="notes" className="pt-2">
              {sample}
            </TabsContent>
            <TabsContent value="sample" className="pt-2">
              {sample}
            </TabsContent>
          </Tabs>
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
              data-state="on"
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${levelPillClass(4)}`}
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
