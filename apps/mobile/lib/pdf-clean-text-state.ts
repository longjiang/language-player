import { parseMarkdownBlocks, type ContentBlock } from '@/lib/parse-markdown';

export interface PdfCleanTextPage {
  document: string;
  page: number;
  markdown: string;
  blocks: ContentBlock[];
}

export class UnrenderablePdfTextError extends Error {
  constructor() {
    super('PDF recognition returned no renderable content');
    this.name = 'UnrenderablePdfTextError';
  }
}

/** Page ownership is explicit, so switching through Page View cannot render a
 * previous recognition result under the current source's page number. */
export function matchingPdfCleanText<T extends PdfCleanTextPage>(result: T | null, document: string, page: number): T | null {
  return result?.document === document && result.page === page ? result : null;
}

/** Treat nonempty markdown which parses to just whitespace or separators as
 * a failed conversion. A clean text result is published only when renderable.
 * Preserve block identity for single-page pagination when revisiting a page. */
export function parsePdfCleanText(document: string, page: number, markdown: string): PdfCleanTextPage {
  if (!markdown.trim()) throw new UnrenderablePdfTextError();
  let blocks: ContentBlock[];
  try {
    blocks = parseMarkdownBlocks(markdown);
  } catch {
    throw new UnrenderablePdfTextError();
  }
  const renderable = blocks.some(block => {
    switch (block.kind) {
      case 'text':
      case 'code':
      case 'html':
        return !!block.text.trim();
      case 'image':
        return !!block.uri.trim();
      case 'table':
        return [...block.header, ...block.rows.flat()].some(cell => !!cell.trim());
      case 'hr':
        return false;
    }
  });
  if (!renderable) throw new UnrenderablePdfTextError();
  return { document, page, markdown, blocks };
}
