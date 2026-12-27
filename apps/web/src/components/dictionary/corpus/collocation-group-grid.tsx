import type { ReactNode, Ref } from 'react';
import { COLLOCATION_COLUMN_GAP, collocationMinimumWidth } from '@langplayer/shared';

/** CSS measures the actual content box even when a popup/side panel is narrow.
 * The half-width floor caps auto-fill at two tracks on very wide displays.
 */
export function CollocationGroupGrid({children, textScale = 1, dir, containerRef}: {
  children: ReactNode; textScale?: number; dir?: 'rtl' | 'ltr'; containerRef?: Ref<HTMLDivElement>;
}) {
  const gap = COLLOCATION_COLUMN_GAP;
  const minimum = collocationMinimumWidth(textScale);
  return (
    <div ref={containerRef} dir={dir} data-collocation-grid
      className="grid min-w-0 items-start [overflow-wrap:anywhere]"
      style={{columnGap: gap, gridTemplateColumns: `repeat(auto-fill,minmax(min(100%,max(${minimum}px,calc((100% - ${gap}px) / 2))),1fr))`}}>
      {children}
    </div>
  );
}
