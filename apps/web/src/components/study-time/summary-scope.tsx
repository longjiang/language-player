'use client';
import { useSession } from 'next-auth/react';
import { DashboardPreviewProvider } from '@/components/dashboard/offline-preview';
import type { ReactNode } from 'react';

/** Standalone Study Time and Learning Path pages use the same cache lease
 * as the dashboard without changing their own layout or level model. */
export function StudySummaryScope({ l1, l2, children }: { l1: string; l2: string; children: ReactNode }) {
  const { data, status } = useSession();
  const owner = status === 'loading' ? undefined : status === 'authenticated' ? data?.user?.id : null;
  return <DashboardPreviewProvider l1={l1} l2={l2} owner={owner}>{children}</DashboardPreviewProvider>;
}
