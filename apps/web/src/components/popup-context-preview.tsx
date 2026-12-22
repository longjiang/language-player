'use client';

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { popupContextExcerpt, popupContextFocus, popupContextShrinkOverflow, type PopupContextRange } from '@langplayer/utils';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useT } from '@/hooks/use-t';

function measureLines(element: HTMLElement): PopupContextRange[] | undefined {
  const node = element.firstChild;
  if (!node || node.nodeType !== 3 || typeof document.createRange !== 'function') return;
  const range = document.createRange();
  if (typeof range.getBoundingClientRect !== 'function') return;
  const text = node.textContent ?? '';
  const lines: PopupContextRange[] = [];
  let lineTop: number | undefined;
  let start = 0;
  let offset = 0;
  for (const character of text) {
    range.setStart(node, offset);
    range.setEnd(node, offset + character.length);
    const { top } = range.getBoundingClientRect();
    if (lineTop !== undefined && Math.abs(top - lineTop) > 2) {
      lines.push({ start, end: offset });
      start = offset;
    }
    offset += character.length;
    lineTop = top;
  }
  if (offset > start) lines.push({ start, end: offset });
  return lines;
}

export function PopupContextPreview({ source, surface, target, translation, l2Code, wrapSource, translationControl, children }: {
  source: string;
  surface: string;
  target?: PopupContextRange;
  translation?: string;
  l2Code: string;
  wrapSource: (content: ReactNode) => ReactNode;
  translationControl?: ReactNode;
  children: (excerpt: string, start: number, collapsed: boolean, focus?: PopupContextRange) => ReactNode;
}) {
  const t = useT();
  const glyphLang = useGlyphLang(l2Code);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [sourceRange, setSourceRange] = useState<PopupContextRange | undefined>();
  const [translationOverflow, setTranslationOverflow] = useState(false);
  const sourceProbe = useRef<HTMLDivElement>(null);
  const sourceSlot = useRef<HTMLDivElement>(null);
  const translationProbe = useRef<HTMLParagraphElement>(null);
  const previewFocus = useMemo(() => popupContextFocus(source, surface, target), [source, surface, target]);

  useLayoutEffect(() => {
    let current = true;
    const measure = () => {
      if (!current) return;
      const node = sourceProbe.current;
      if (node && sourceSlot.current) {
        const tokenized = sourceSlot.current.querySelector<HTMLElement>('span[lang]');
        const font = tokenized && getComputedStyle(tokenized.querySelector<HTMLElement>(':scope > span') ?? tokenized);
        if (font) {
          node.style.fontFamily = font.fontFamily;
          node.style.fontSize = font.fontSize;
          node.style.fontWeight = font.fontWeight;
          node.style.letterSpacing = font.letterSpacing;
          node.style.lineHeight = font.lineHeight;
        }
        const lines = measureLines(node);
        if (lines?.length) {
          let range = popupContextExcerpt(source, lines, previewFocus);
          if (range.start > 0 || range.end < source.length) {
            // The two original lines may wrap again after the literal markers
            // are inserted. Measure the decorated candidate and trim edge
            // context (never the focus) until it fits.
            const probeText = node.firstChild as Text;
            try {
              while (true) {
                probeText.data = (range.start > 0 ? '…' : '') + source.slice(range.start, range.end) + (range.end < source.length ? '…' : '');
                const candidateLines = measureLines(node);
                if (!candidateLines || candidateLines.length <= 2) break;
                const nextRange = popupContextShrinkOverflow(source, range, previewFocus);
                if (nextRange.start === range.start && nextRange.end === range.end) break;
                range = nextRange;
              }
            } finally {
              probeText.data = source;
            }
          }
          setSourceRange(previous => previous?.start === range.start && previous.end === range.end ? previous : range);
        }
      }
      const probe = translationProbe.current;
      const lines = probe ? measureLines(probe) : undefined;
      setTranslationOverflow(!!lines && lines.length > 2);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    if (sourceSlot.current) observer?.observe(sourceSlot.current);
    if (translationProbe.current) observer?.observe(translationProbe.current);
    const fontObserver = typeof MutationObserver === 'function' ? new MutationObserver(measure) : undefined;
    if (sourceSlot.current) fontObserver?.observe(sourceSlot.current, { attributes: true, attributeFilter: ['style', 'class'], subtree: true });
    void document.fonts?.ready.then(measure);
    return () => { current = false; observer?.disconnect(); fontObserver?.disconnect(); };
  }, [source, previewFocus, translation, glyphLang]);

  const start = expanded || !sourceRange ? 0 : sourceRange.start;
  const excerpt = expanded || !sourceRange ? source : source.slice(start, sourceRange.end);
  const clipped = !!sourceRange && (sourceRange.start > 0 || sourceRange.end < source.length);
  const measureSupported = typeof Range !== 'undefined' && typeof Range.prototype.getBoundingClientRect === 'function';
  return (
    <div id={id} className="relative min-w-0 space-y-2">
      {wrapSource(
        <div className="relative min-w-0">
          {measureSupported && <div aria-hidden ref={sourceProbe} lang={glyphLang} dir="auto"
            className="pointer-events-none invisible absolute inset-x-0 top-0 whitespace-pre-wrap break-words">{source}</div>}
          <div ref={sourceSlot} className="min-w-0">
            {children((!expanded && sourceRange && start > 0 ? '…' : '') + excerpt + (!expanded && sourceRange && sourceRange.end < source.length ? '…' : ''), start - (!expanded && start > 0 ? 1 : 0), clipped && !expanded, previewFocus)}
          </div>
        </div>,
      )}
      {translation !== undefined && (!clipped || expanded) && (
        <div className="relative min-w-0">
          {measureSupported && <p aria-hidden ref={translationProbe} dir="auto"
            className="pointer-events-none invisible absolute inset-x-0 top-0 break-words text-sm leading-relaxed">{translation}</p>}
          <p aria-live="polite" dir="auto" className={'break-words text-sm leading-relaxed text-muted-foreground ' + (expanded ? '' : 'line-clamp-2')}>
            {translation}
          </p>
        </div>
      )}
      {(clipped || translationOverflow || translationControl) && (
        <div className="flex items-center justify-between gap-2 py-1 text-sm text-muted-foreground">
          <div>
            {(clipped || translationOverflow) && (
              <button type="button" aria-expanded={expanded} aria-controls={id}
                className="text-sm font-medium text-highlight-foreground hover:underline" onClick={() => setExpanded(value => !value)}>
                {t(expanded ? 'action.show_less' : 'action.show_more')}
              </button>
            )}
          </div>
          {translationControl}
        </div>
      )}
    </div>
  );
}
