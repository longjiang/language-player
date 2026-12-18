import type { DashboardWidgetSize } from '@langplayer/shared';

/** Props the dashboard page passes to every widget implementation. */
export interface DashboardWidgetProps {
  refreshToken?: number;
  profileLevel?: number;
  /** The footprint chosen by the auto-fill packer for this render. */
  size?: DashboardWidgetSize;
}
