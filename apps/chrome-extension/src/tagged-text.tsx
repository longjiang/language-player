import React from 'react';

/**
 * Render a translated sentence whose links are wrapped in tags, in the
 * extension's React tree:
 *
 *   "Review your words on the <web>web</web> or in the <mobile>app</mobile>."
 *
 * The sentence is one CSV row, so a translator can move the linked phrases
 * without the code position breaking. Unknown tags are rendered literally so a
 * missing renderer is visible rather than silently swallowed.
 */
export function renderTaggedText(
  message: string,
  renderers: Record<string, (chunks: string) => React.ReactNode>,
): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tag = /<([a-zA-Z][\w-]*)>(.*?)<\/\1>/gs;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tag.exec(message)) !== null) {
    if (match.index > last) parts.push(message.slice(last, match.index));
    const name = match[1] ?? '';
    const chunks = match[2] ?? '';
    const render = renderers[name];
    parts.push(
      render ? <React.Fragment key={key++}>{render(chunks)}</React.Fragment> : match[0],
    );
    last = tag.lastIndex;
  }

  if (last < message.length) parts.push(message.slice(last));
  return parts;
}
