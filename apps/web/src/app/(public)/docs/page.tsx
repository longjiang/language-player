import { publicMetadata } from '@/lib/share-metadata';
import { headers } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { resolveDocsL1 } from '@/lib/docs-locale';
import { DocPageHeading } from './doc-page-heading';
import { DocsDirectory } from './docs-directory';
import { AskAiButton } from '@/components/docs/ask-ai-dialog';

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ l1?: string }> }) {
  const { l1 } = await searchParams;
  return publicMetadata('/docs', typeof l1 === 'string' ? l1 : undefined);
}



interface Props {
  searchParams: Promise<{ l1?: string }>;
}

export default async function DocsPage(props: Props) {
  const searchParams = await props.searchParams;
  const headerList = await headers();
  const l1 = resolveDocsL1(searchParams.l1, headerList.get('accept-language'));

  const messages = await getMessages({ locale: l1 });

  return (
    <main lang={l1} dir={l1 === 'ar' ? 'rtl' : 'ltr'} className="mx-auto w-full max-w-2xl px-4 py-10 sm:py-12">
      <NextIntlClientProvider locale={l1} messages={messages} timeZone="UTC">
        <header className="mb-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <DocPageHeading />
          <AskAiButton className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" />
        </header>
        <DocsDirectory l1={l1} />
      </NextIntlClientProvider>
    </main>
  );
}
