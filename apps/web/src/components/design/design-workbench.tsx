'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Blocks, Moon, Sun } from 'lucide-react';
import { PageHeading } from '@/components/ui/page-heading';
import { panel } from '@/components/ui/presentation';
import { useTheme } from 'next-themes';
import { useT } from '@/hooks/use-t';
import { useSettingsContext } from '@/providers/settings-provider';
import { Switch } from '@/components/ui/switch';
import {
  DESIGN_WORKBENCH_SECTIONS,
  type DesignWorkbenchSectionId,
  type VisualTheme,
} from '@langplayer/shared';
import { SectionLinks } from './section-links';
import { DashboardGallery } from './dashboard-gallery';
import { ColorSection } from './color-section';
import { TextStatesSection } from './text-states-section';
import { TypographySection } from './typography-section';
import { ControlsSection } from './controls-section';

/**
 * Dev-only Design Workbench (SPEC-142 Task 2).
 *
 * The theme switch drives the app's real theme setting (the same path the
 * display settings use), so the real components and the computed ratios
 * always describe the same theme.
 */
export function DesignWorkbench() {
  const t = useT();
  const { resolvedTheme, setTheme } = useTheme();
  const { updateDisplay } = useSettingsContext();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const dark = mounted && resolvedTheme === 'dark';
  const mode: VisualTheme = dark ? 'dark' : 'light';

  const setMode = (next: VisualTheme) => {
    updateDisplay({ theme: next });
    setTheme(next);
  };

  const sections: Record<DesignWorkbenchSectionId, ReactNode> = {
    dashboard: <DashboardGallery theme={mode} />,
    color: <ColorSection theme={mode} />,
    'text-states': <TextStatesSection />,
    typography: <TypographySection />,
    controls: <ControlsSection />,
  };

  return (
    <div className="lp-workspace mx-auto max-w-7xl px-4 py-5 sm:py-8">
      <PageHeading icon={Blocks} description={t('msg.design_workbench_desc')}>
        {t('title.design_workbench')}
      </PageHeading>

      <div className="grid items-start gap-5 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
        <div className={`min-w-0 p-2 lg:sticky lg:top-20 ${panel}`}>
          <div className="mb-2 flex items-center gap-2 border-b border-border px-3 pb-3 pt-1.5 text-sm font-semibold">
            {dark ? <Moon aria-hidden className="size-4" /> : <Sun aria-hidden className="size-4" />}
            <span className="me-auto">{dark ? t('setting.dark') : t('setting.light')}</span>
            <Switch
              checked={dark}
              onCheckedChange={checked => setMode(checked ? 'dark' : 'light')}
              aria-label={t('label.theme')}
            />
          </div>
          <SectionLinks />
        </div>
        <div className="min-w-0 space-y-10 pb-16 [&_h2]:scroll-mt-20">
          {DESIGN_WORKBENCH_SECTIONS.map(section => (
            <div key={section}>{sections[section]}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
