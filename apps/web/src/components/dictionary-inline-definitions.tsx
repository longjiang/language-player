'use client';

import { useLayoutEffect, useRef, useState } from 'react';

interface Props {
  definitions: readonly string[];
  moreLabel: string;
  lessLabel: string;
}

const actionClass = 'ms-1 inline-block max-w-full align-baseline text-xs font-medium leading-none text-highlight-foreground [overflow-wrap:anywhere]';

export function DictionaryInlineDefinitions({ definitions, moreLabel, lessLabel }: Props) {
  const text = definitions.map((definition, i) => definitions.length > 1 ? `${i + 1}. ${definition}` : definition).join(' · ');
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const rulerText = useRef<HTMLSpanElement>(null);
  const rulerAction = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const container = root.current;
    const box = ruler.current;
    const content = rulerText.current;
    const action = rulerAction.current;
    if (!container || !box || !content || !action) return;

    const update = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(box).lineHeight);
      if (!Number.isFinite(lineHeight) || box.clientWidth === 0) return;
      const limit = 3 * lineHeight + 1;
      content.textContent = text;
      action.style.display = 'none';
      if (box.getBoundingClientRect().height <= limit) {
        setPreview(null);
        return;
      }

      const characters = Array.from(text);
      action.style.removeProperty('display');
      let low = 0;
      let high = characters.length - 1;
      let best = '';
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const candidate = characters.slice(0, middle).join('').replace(/[\s·]+$/u, '') + '…';
        content.textContent = candidate;
        if (box.getBoundingClientRect().height <= limit) {
          best = candidate;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      setPreview(best);
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    observer?.observe(container);
    window.addEventListener('resize', update);
    document.fonts?.addEventListener('loadingdone', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      document.fonts?.removeEventListener('loadingdone', update);
    };
  }, [text, moreLabel]);

  if (!text) return null;
  return (
    <div ref={root} className="relative min-w-0 leading-relaxed [overflow-wrap:anywhere]">
      <div className={preview === null && !expanded ? 'line-clamp-3' : undefined}>
        {expanded || preview === null ? text : preview}
        {preview !== null && (
          <button type="button" aria-expanded={expanded} className={actionClass} onClick={() => setExpanded(value => !value)}>
            {expanded ? lessLabel : moreLabel}
          </button>
        )}
      </div>
      <div ref={ruler} aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0">
        <span ref={rulerText} />
        <span ref={rulerAction} className={actionClass}>{moreLabel}</span>
      </div>
    </div>
  );
}
