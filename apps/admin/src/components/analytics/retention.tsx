'use client';

import { ACQUISITION_SOURCES } from '@langplayer/shared';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useT } from '@/hooks/use-t';
import { fetchRetention, type RetentionReport } from '@/lib/analytics-api';

function Rate({ count, total }: { count: number | null; total: number | null }) {
  return (
    <td className="px-3 py-3 text-right">
      {count === null || !total ? (
        '—'
      ) : (
        <>
          <strong className="font-semibold">{((100 * count) / total).toFixed(1)}%</strong>
          <div className="text-xs text-muted-foreground">
            {count} / {total}
          </div>
        </>
      )}
    </td>
  );
}

const platforms = { web: 'Web', ios: 'iOS', android: 'Android', extension: 'Chrome Extension' };
const initial = { platform: '', language: '', acquisition: '' };

export function Retention() {
  const t = useT();
  const [filters, setFilters] = useState(initial);
  const [data, setData] = useState<RetentionReport>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetchRetention(filters, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, [filters]);

  function update(next: Partial<typeof initial>) {
    setStatus('loading');
    setFilters({ ...filters, ...next });
  }

  function filter(key: keyof typeof filters, label: string, options: string[]) {
    return (
      <label className="grid gap-1 text-xs text-muted-foreground">
        {label}
        <select
          className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
          value={filters[key]}
          onChange={(event) => update({ [key]: event.target.value })}
        >
          <option value="">{t('label.all')}</option>
          {options.map((value) => {
            const source = ACQUISITION_SOURCES.find((item) => item.value === value);
            const text =
              key === 'platform'
                ? platforms[value as keyof typeof platforms]
                : key === 'language'
                  ? value
                  : t(source?.labelKey ?? 'label.unknown');
            return (
              <option key={value} value={value}>
                {text}
              </option>
            );
          })}
        </select>
      </label>
    );
  }

  const week = t('retention.week');
  const month = t('retention.month');
  const activated = t('retention.activated');
  const days = t('label.days');
  return (
    <Card className="mt-6 min-w-0">
      <CardHeader>
        <CardTitle>{t('retention.title')}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('retention.window')} · UTC. {t('retention.rule')}
        </p>
        <div className="flex flex-wrap items-end gap-3 pt-2">
          {filter('platform', t('retention.platform'), Object.keys(platforms))}
          {filter('language', t('label.language'), data?.languages ?? [])}
          {filter('acquisition', t('label.acquisition_source'), data?.channels ?? [])}
          <Button variant="outline" onClick={() => update(initial)}>
            {t('action.clear_filters')}
          </Button>
          <Button variant="outline" onClick={() => update({})}>
            {t('action.refresh')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('retention.scope')}</p>
      </CardHeader>
      <CardContent aria-live="polite">
        {status === 'loading' ? (
          <p>{t('msg.loading')}</p>
        ) : status === 'error' ? (
          <div role="alert">
            {t('error.loading_failed')}{' '}
            <Button variant="outline" onClick={() => update({})}>
              {t('action.retry')}
            </Button>
          </div>
        ) : !data?.rows.length ? (
          <p>{t('docs.no_results')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th rowSpan={2} className="text-left">
                    {t('retention.cohort')} · UTC
                  </th>
                  <th colSpan={4} scope="colgroup" className="bg-muted px-3 py-2 text-center">
                    {t('label.new_signups')}
                  </th>
                  <th colSpan={2} scope="colgroup" className="bg-primary/10 px-3 py-2 text-center">
                    {activated}
                  </th>
                </tr>
                <tr>
                  <th className="p-3">#</th>
                  {[
                    [activated, '0–6'],
                    [week, '7–13'],
                    [month, '28–34'],
                    [week, '7–13'],
                    [month, '28–34'],
                  ].map(([label, range], index) => (
                    <th key={index} scope="col" className="p-3">
                      {label}
                      <br />
                      {days} {range}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.start} className="border-t border-border hover:bg-muted/50">
                    <th scope="row" className="text-left font-medium">
                      {row.start} – {row.finish >= data.asOf ? '…' : row.finish}
                    </th>
                    <td className="px-3">{row.signups}</td>
                    <Rate count={row.activated} total={row.signups} />
                    <Rate count={row.week} total={row.signups} />
                    <Rate count={row.month} total={row.signups} />
                    <Rate count={row.week_active} total={row.activated} />
                    <Rate count={row.month_active} total={row.activated} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
