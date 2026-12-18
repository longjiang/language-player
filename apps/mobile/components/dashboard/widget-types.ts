import type { DashboardWidgetSize } from '@langplayer/shared';

/** Props the mobile dashboard page passes to every widget implementation (mirrors web). */
export interface DashboardWidgetProps {
  refreshToken?: number;
  profileLevel?: number;
  /** The footprint chosen by the auto-fill packer for this render. */
  size?: DashboardWidgetSize;
}
