/**
 * SimpleMarkdown — lightweight markdown-to-HTML renderer for the extension.
 *
 * Handles: bold, italic, code blocks, inline code, headers, lists, tables.
 * Used by both DictionaryCard (word explain) and TranscriptApp (line explain).
 */

import React, { useCallback } from 'react';
import { sentenceContaining } from '@langplayer/utils';

/** Class on each tappable word inside a backticked L2 span (SPEC-135 AC-25). */
const WORD_CLASS = 'lpv-ai-word';

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** Escaped HTML entities, kept out of the word wrap (`&amp;` in halves is text). */
const HTML_ENTITY = /(&(?:amp|lt|gt|quot|#\d+|#x[0-9a-fA-F]+);)/;

type WordSegment = { segment: string };
type WordSegmenter = { segment(input: string): Iterable<WordSegment> };

/**
 * `Intl.Segmenter` tells us where words actually end, which whitespace splitting
 * cannot do for zh/ja (no spaces). Typed structurally so this file does not
 * depend on the TS lib that carries the real `Intl.Segmenter` types.
 */
const wordSegmenter: WordSegmenter | null = (() => {
  const ctor = (Intl as unknown as {
    Segmenter?: new (locale?: string, options?: { granularity: string }) => WordSegmenter;
  }).Segmenter;
  if (!ctor) return null;
  try {
    return new ctor(undefined, { granularity: 'word' });
  } catch {
    return null;
  }
})();

/**
 * Wrap every word inside one backticked span in `<span class="lpv-ai-word">`, so
 * a click resolves the word under the pointer (SPEC-135 AC-25).
 *
 * The prompt ticks whole example sentences as well as single words
 * (`prompt.explain_ticks`), and the click used to hand the entire span to the
 * lookup: the lemmatizer split it into tokens, no token equalled the span, and
 * the fallback opened the FIRST token — clicking "figure" in an example sentence
 * opened "Cette". Wrapping the words makes the clicked surface form the lookup
 * input, which is what web's `TokenizedText` does.
 *
 * `content` is already HTML-escaped, so entities are passed through untouched.
 */
function wrapWords(content: string): string {
  const wrapChunk = (chunk: string): string => {
    if (!wordSegmenter) {
      return chunk.replace(/[^\s]+/gu, (run) =>
        HAS_LETTER_OR_DIGIT.test(run) ? `<span class="${WORD_CLASS}">${run}</span>` : run,
      );
    }
    let out = '';
    for (const { segment } of wordSegmenter.segment(chunk)) {
      out += HAS_LETTER_OR_DIGIT.test(segment)
        ? `<span class="${WORD_CLASS}">${segment}</span>`
        : segment;
    }
    return out;
  };
  // `split` with a capturing group alternates text / entity, so even indices are
  // the text to wrap and odd ones are entities to keep whole.
  return content
    .split(HTML_ENTITY)
    .map((part, index) => (index % 2 === 1 ? part : wrapChunk(part)))
    .join('');
}

/** Convert basic markdown to HTML. */
export function renderMarkdown(text: string): string {
  let html = text
    // Escape HTML entities first
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Code blocks (``` ... ```)
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>');
  // Inline code (`...`) — a backticked L2 span, word-wrapped for per-word lookup
  html = html.replace(/`([^`]+)`/g, (_match, content: string) => `<code>${wrapWords(content)}</code>`);
  // Bold (**...**)
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic (*...*) — careful not to match **
  html = html.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');
  // Headers
  html = html.replace(/^#### (.+)$/gm, '<h5>$1</h5>');
  html = html.replace(/^### (.+)$/gm, '<h4>$1</h4>');
  html = html.replace(/^## (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^# (.+)$/gm, '<h2>$1</h2>');
  // Horizontal rule
  html = html.replace(/^---$/gm, '<hr/>');

  // Tables — convert markdown tables to HTML
  html = html.replace(/(?:^\|.+\|$\n?)+/gm, (tableBlock) => {
    const rows = tableBlock.trim().split('\n');
    // Filter out separator rows like |---|---|
    const dataRows = rows.filter(r => !/^\|[\s\-:]+\|[\s\-:|]+\|$/.test(r));
    if (dataRows.length === 0) return tableBlock;
    const cells = dataRows.map(row =>
      '<tr>' + row.split('|').filter(c => c.trim()).map(c =>
        '<td>' + c.trim() + '</td>'
      ).join('') + '</tr>'
    );
    return '<table>' + cells.join('') + '</table>';
  });

  // Unordered list items
  html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
  // Wrap consecutive <li> in <ul>
  html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');
  // Paragraphs (double newline)
  html = html.replace(/\n\n/g, '</p><p>');
  // Single newline → line break
  html = html.replace(/\n/g, '<br/>');

  // Wrap in paragraph if not already wrapped
  if (!/^<(h[2-5]|table|ul|pre|hr|p)/.test(html)) {
    html = '<p>' + html + '</p>';
  }

  return html;
}

export const Markdown: React.FC<{
  text: string;
  /** SPEC-135 EXT-25/AC-25: make inline-code L2 spans tappable (backticked words
   *  in an AI explanation open that word's dictionary entry). The callback
   *  receives the word under the pointer, never the whole ticked span. */
  onCodeClick?: (text: string, snippet: string) => void;
}> = React.memo(({ text, onCodeClick }) => {
  const handleClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!onCodeClick) return;
    const target = event.target as HTMLElement;
    // Resolve the clicked WORD, not its containing span: a sentence-length tick
    // would otherwise be looked up as a sentence (see `wrapWords`).
    const wordEl = target.closest?.(`code .${WORD_CLASS}`);
    const word = wordEl?.textContent?.trim();
    if (!word) return;
    const code = wordEl?.closest('code');
    let snippet = word;
    if (wordEl && code?.textContent) {
      try {
        const range = document.createRange();
        range.selectNodeContents(code);
        range.setEndBefore(wordEl);
        const offset = range.toString().length;
        snippet = sentenceContaining(code.textContent, offset, undefined) || word;
        // A malformed/giant backtick span is not an entire AI response to
        // persist. Fall back to the selected word if no bounded sentence.
        if (!snippet.includes(word) || snippet.length > 1000) snippet = word;
      } catch { /* selected token is an honest snippet fallback */ }
    }
    event.stopPropagation();
    onCodeClick(word, snippet);
  }, [onCodeClick]);
  return (
    <div
      className={`lpv-markdown${onCodeClick ? ' lpv-markdown-interactive' : ''}`}
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }}
    />
  );
});
Markdown.displayName = 'Markdown';
