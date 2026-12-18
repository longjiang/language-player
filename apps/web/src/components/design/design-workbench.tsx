'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTheme } from 'next-themes';
import { useT } from '@/hooks/use-t';
import { useSettingsContext } from '@/providers/settings-provider';
import { Switch } from '@/components/ui/switch';
import {
  DESIGN_WORKBENCH_SECTIONS,
  type DesignWorkbenchSectionId,
  type VisualTheme,
} from '@langplayer/shared';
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
    color: <><DashboardGallery theme={mode} /><ColorSection theme={mode} /></>,
    'text-states': <TextStatesSection />,
    typography: <TypographySection />,
    controls: <ControlsSection />,
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">
              {t('title.design_workbench')}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {t('msg.design_workbench_desc')}
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span>{t('label.theme')}</span>
            <span className="text-muted-foreground">
              {dark ? t('setting.dark') : t('setting.light')}
            </span>
            <Switch
              checked={dark}
              onCheckedChange={(checked) =>
                setMode(checked ? 'dark' : 'light')
              }
              aria-label={t('label.theme')}
            />
          </div>
        </div>

        <div className="mt-8 space-y-10">
          {DESIGN_WORKBENCH_SECTIONS.map((section) => (
            <div key={section}>{sections[section]}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
