import { Metadata } from 'next';
import { headers } from 'next/headers';
import { resolveDocsL1 } from '@/lib/docs-locale';
import { DocPageHeading } from './doc-page-heading';
import { DocsDirectory } from './docs-directory';
import { AskAiButton } from '@/components/docs/ask-ai-dialog';

export const metadata: Metadata = {
  title: 'Documentation',
  description: 'Guides, reference, and FAQs for Language Player.',
};



interface Props {
  searchParams: Promise<{ l1?: string }>;
}

export default async function DocsPage(props: Props) {
  const searchParams = await props.searchParams;
  const headerList = await headers();
  const l1 = resolveDocsL1(searchParams.l1, headerList.get('accept-language'));

  return (
    <div className="flex flex-col items-center px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <DocPageHeading />
          <AskAiButton className="flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90" />
        </div>

        <DocsDirectory l1={l1} />
      </div>
    </div>
  );
}
