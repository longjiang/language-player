import { publicMetadata } from '@/lib/share-metadata';
import { headers } from 'next/headers';
import { getMessages, getTranslations } from 'next-intl/server';
import { NextIntlClientProvider } from 'next-intl';
import { Mail, MessageCircle, ArrowUpRight } from 'lucide-react';
import { resolveDocsL1 } from '@/lib/docs-locale';
import { DocsDirectory } from '../docs/docs-directory';
import { SupportFeedbackForm } from '@/components/support/support-feedback-form';
import { supportExtensionVersion } from '@langplayer/shared';
import { AskAiButton } from '@/components/docs/ask-ai-dialog';

import { SUPPORT_EMAIL as EMAIL, SUPPORT_DISCORD as DISCORD } from '@/lib/support-contact';

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ l1?: string }> }) {
  const { l1 } = await searchParams;
  return publicMetadata('/support', typeof l1 === 'string' ? l1 : undefined);
}

/** Public, L2-independent support page. Server-rendered even for guests. */
export default async function SupportPage({ searchParams }: {
  searchParams: Promise<{ l1?: string | string[]; source?: string | string[]; extensionVersion?: string | string[] }>;
}) {
  const [{ l1: query, source, extensionVersion }, requestHeaders] = await Promise.all([searchParams, headers()]);
  const l1 = resolveDocsL1(typeof query === 'string' ? query : undefined, requestHeaders.get('accept-language'));
  const [t, messages] = await Promise.all([getTranslations({ locale: l1 }), getMessages({ locale: l1 })]);
  return (
    <main lang={l1} dir={l1 === 'ar' ? 'rtl' : 'ltr'} className="mx-auto w-full max-w-2xl px-4 py-12 sm:py-16">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">{t('title.support')}</h1>
        <p className="mt-3 text-muted-foreground">{t('msg.contact_support')}</p>
      </header>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <a href={`mailto:${EMAIL}`} title={EMAIL} className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <Mail className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{t('action.email_support')}</h2>
            <p dir="ltr" className="mt-1 break-all text-sm text-primary underline underline-offset-2">{EMAIL}</p>
          </div>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
        <a href={DISCORD} className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <MessageCircle className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="flex-1 font-semibold">{t('label.discord_server')}</h2>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
      </section>
      <NextIntlClientProvider locale={l1} messages={messages} timeZone="UTC">
        <SupportFeedbackForm l1={l1} extension={source === 'extension'} extensionVersion={supportExtensionVersion(extensionVersion)} />
      </NextIntlClientProvider>
      <section className="mt-10">
        <NextIntlClientProvider locale={l1} messages={messages} timeZone="UTC">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">{t('title.documentation')}</h2>
            <AskAiButton className="flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90" />
          </div>
          <DocsDirectory l1={l1} />
        </NextIntlClientProvider>
      </section>
    </main>
  );
}
