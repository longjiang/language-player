'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';

/**
 * Language home — redirects to the current pair's dashboard (SPEC-146).
 * This page serves as a redirect target for language selection and login.
 */
export default function LanguageDashboard() {
  const { l1, l2 } = useLanguage();
  const router = useRouter();

  useEffect(() => {
    router.replace(`/${l1.code}/${l2.code}/dashboard`);
  }, [l1.code, l2.code, router]);

  return null;
}
