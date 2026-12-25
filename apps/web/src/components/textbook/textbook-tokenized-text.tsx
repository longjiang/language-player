'use client';
import type { ComponentProps } from 'react';
import { TokenizedText } from '@/components/tokenized-text';
import { snippetContext } from '@/lib/saved-source-navigation';

/** Textbook snippets remain self-contained; do not store the entire lesson. */
export function TextbookTokenizedText(props:ComponentProps<typeof TokenizedText>) {
  return <TokenizedText {...props} context={props.context??snippetContext('textbook','Textbook')} />;
}
