import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { BookOpen, Mail, MessageCircle, ArrowUpRight } from 'lucide-react';
import { resolveDocsL1 } from '@/lib/docs-locale';

const EMAIL = 'support@zerotohero.ca';
const DISCORD = 'https://discord.gg/D7vKcuKXuA';

export const metadata: Metadata = {
  title: 'Language Player Support',
  description: 'Contact Language Player support by email or Discord, and browse the documentation.',
  alternates: { canonical: '/support' },
};

/** Public, L2-independent support page. Server-rendered even for guests. */
export default async function SupportPage({ searchParams }: {
  searchParams: Promise<{ l1?: string | string[] }>;
}) {
  const [{ l1: query }, requestHeaders] = await Promise.all([searchParams, headers()]);
  const l1 = resolveDocsL1(typeof query === 'string' ? query : undefined, requestHeaders.get('accept-language'));
  const t = await getTranslations({ locale: l1 });
  return (
    <main lang={l1} dir={l1 === 'ar' ? 'rtl' : 'ltr'} className="mx-auto w-full max-w-xl px-4 py-12 sm:py-16">
      <header className="mb-8">
        <p className="mb-2 text-sm font-semibold text-muted-foreground">Language Player</p>
        <h1 className="text-3xl font-bold tracking-tight">{t('action.contact_us')}</h1>
        <p className="mt-3 text-muted-foreground">{t('msg.contact_support')}</p>
      </header>
      <section className="space-y-3">
        <a href={`mailto:${EMAIL}`} className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <Mail className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{t('action.email_support')}</h2>
            <p dir="ltr" className="mt-1 break-all text-sm text-primary underline underline-offset-2">{EMAIL}</p>
          </div>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
        <a href={`/docs?l1=${encodeURIComponent(l1)}`} className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <BookOpen className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="flex-1 font-semibold">{t('title.docs')}</h2>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
        <a href={DISCORD} className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <MessageCircle className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="flex-1 font-semibold">{t('label.discord_server')}</h2>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
      </section>
    </main>
  );
}
