import { notFound } from 'next/navigation';
import { DesignWorkbench } from '@/components/design/design-workbench';
import { isDesignWorkbenchEnabled } from '@/lib/design-workbench-gate';

/**
 * Dev-only Design Workbench (SPEC-142 Task 2).
 *
 * A production build returns the not-found response and never renders the
 * Workbench. The About link is gated by the same helper.
 */
export default function DesignWorkbenchPage() {
  if (!isDesignWorkbenchEnabled()) notFound();
  return <DesignWorkbench />;
}
