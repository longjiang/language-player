import React from 'react';
import { DesignWorkbench } from '@/components/design/design-workbench';
import { isDesignWorkbenchEnabled } from '@/lib/design-workbench-gate';

/**
 * Dev-only Design Workbench route (SPEC-142 Task 3).
 *
 * Non-development builds render nothing; the About link is gated by the
 * same helper.
 */
export default function DesignWorkbenchRoute() {
  if (!isDesignWorkbenchEnabled()) return null;
  return <DesignWorkbench />;
}
