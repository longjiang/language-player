'use client';

import { useEffect, useState } from 'react';
import { CaseSensitive, LayoutDashboard, Palette, SlidersHorizontal, Type } from 'lucide-react';
import {
  DESIGN_WORKBENCH_LABELS,
  DESIGN_WORKBENCH_SECTIONS,
  type DesignWorkbenchSectionId,
} from '@langplayer/shared';
import { feedback, focusRing } from '@/components/ui/presentation';
import { useT } from '@/hooks/use-t';

const icons = {
  dashboard: LayoutDashboard, color: Palette, 'text-states': CaseSensitive,
  typography: Type, controls: SlidersHorizontal,
};

// Keep normal fragment links, history and keyboard navigation. A direct
// scroll or a deep link should identify the same section as a click.
function useCurrentSection() {
  const [current, setCurrent] = useState<DesignWorkbenchSectionId>('dashboard');
  useEffect(() => {
    const headings = DESIGN_WORKBENCH_SECTIONS.map(id => ({
      id, node: document.getElementById('design-' + id),
    }));
    const update = () => {
      // Focusing a control can scroll its heading a little below the sticky
      // header. Treat the top quarter of the viewport as the current section.
      const activeLine = Math.max(100, window.innerHeight / 4);
      let visible: DesignWorkbenchSectionId = 'dashboard';
      for (const { id, node } of headings) {
        const rect = node?.getBoundingClientRect();
        if (rect?.height && rect.top <= activeLine) visible = id;
      }
      setCurrent(visible);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return current;
}

export function SectionLinks() {
  const t = useT();
  const current = useCurrentSection();
  return (
    <nav aria-label={t('title.design_workbench')} className="flex flex-wrap gap-1 lg:flex-col">
      {DESIGN_WORKBENCH_SECTIONS.map(id => {
        const Icon = icons[id];
        return (
          <a key={id} href={`#design-${id}`}
            aria-current={id === current ? 'location' : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium aria-[current=location]:bg-muted aria-[current=location]:font-bold aria-[current=location]:text-highlight-foreground aria-[current=location]:ring-1 aria-[current=location]:ring-inset aria-[current=location]:ring-highlight-foreground hover:bg-muted hover:text-highlight-foreground ${feedback} ${focusRing}`}>
            <Icon className="size-4 shrink-0 text-highlight-foreground" aria-hidden />
            {t(DESIGN_WORKBENCH_LABELS[id])}
          </a>
        );
      })}
    </nav>
  );
}
