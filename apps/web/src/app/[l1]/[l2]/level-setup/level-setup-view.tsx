'use client';

import { useRouter } from 'next/navigation';
import { LevelSetup } from '@/components/level-setup';

export function LevelSetupView({ l1, l2 }: { l1: string; l2: string }) {
  const router = useRouter();
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-8">
      <LevelSetup
        l1={l1}
        l2={l2}
        primaryLabelKey="action.save"
        onDone={() => router.replace(`/${l1}/${l2}/dashboard`)}
      />
    </div>
  );
}
