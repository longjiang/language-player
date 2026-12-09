import React from 'react';

/**
 * Render a translated sentence that wraps its links in tags, on the native
 * client.
 *
 * The web app uses next-intl's `t.rich`, which the mobile `useT` does not have
 * (it is a plain react-intl formatter). Rather than duplicate the sentence in
 * two keys, mobile parses the same CSV message:
 *
 *   "Saved words sync to the <webapp>web app</webapp> and the <ext>extension</ext>."
 *
 * Each named tag becomes whatever the caller renders for that phrase, so a
 * translator can move the linked phrase anywhere in the sentence without the
 * code position breaking. Unknown tags are emitted literally (visible, not
 * silently dropped), which makes a missing renderer obvious in review.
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
      render ? (
        <React.Fragment key={key++}>{render(chunks)}</React.Fragment>
      ) : (
        match[0]
      ),
    );
    last = tag.lastIndex;
  }

  if (last < message.length) parts.push(message.slice(last));
  return parts;
}
