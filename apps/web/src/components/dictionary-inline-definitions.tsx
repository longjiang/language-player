'use client';

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clipPopupDefinitionRuns, popupDefinitionRuns } from '@langplayer/utils';

interface Props {
  definitions: readonly string[];
  partOfSpeech?: string;
  moreLabel: string;
  lessLabel: string;
}

const partOfSpeechClass = 'text-xs italic text-muted-foreground';
const actionClass = 'ms-1 inline-block max-w-full align-baseline text-sm font-medium leading-none text-highlight-foreground hover:underline [overflow-wrap:anywhere]';

export function DictionaryInlineDefinitions({ definitions, partOfSpeech, moreLabel, lessLabel }: Props) {
  const runs = useMemo(() => popupDefinitionRuns(definitions), [definitions]);
  const text = runs.map(run => run.text).join('');
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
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

    const write = (length?: number) => {
      const visible = length === undefined ? runs : clipPopupDefinitionRuns(runs, length);
      content.replaceChildren(...visible.map(run => {
        if (!run.number) return document.createTextNode(run.text);
        const number = document.createElement('strong');
        number.className = 'font-bold';
        number.textContent = run.text;
        return number;
      }));
      if (length !== undefined) content.append('…');
    };

    const update = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(box).lineHeight);
      if (!Number.isFinite(lineHeight) || box.clientWidth === 0) return;
      const limit = 3 * lineHeight + 1;
      write();
      action.style.display = 'none';
      if (!text || box.getBoundingClientRect().height <= limit) {
        setPreview(null);
        return;
      }

      const characters = Array.from(text);
      action.style.removeProperty('display');
      let low = 0;
      let high = characters.length - 1;
      let best = 0;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const length = characters.slice(0, middle).join('').trimEnd().length;
        write(length);
        if (box.getBoundingClientRect().height <= limit) {
          best = length;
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
  }, [runs, text, partOfSpeech, moreLabel]);

  if (!text && !partOfSpeech) return null;
  const collapsed = !expanded && preview !== null;
  const visible = collapsed ? clipPopupDefinitionRuns(runs, preview) : runs;
  const prefix = partOfSpeech && <em className={partOfSpeechClass}>{partOfSpeech}{text ? '\u00a0' : ''}</em>;
  return (
    <div ref={root} className="relative min-w-0 leading-relaxed [overflow-wrap:anywhere]">
      <div className={!expanded ? 'line-clamp-3' : undefined}>
        {prefix}{visible.map((run, i) => run.number
          ? <strong className="font-bold" key={i}>{run.text}</strong>
          : <Fragment key={i}>{run.text}</Fragment>)}{collapsed && '…'}
        {preview !== null && (
          <button type="button" aria-expanded={expanded} className={actionClass} onClick={e => { e.stopPropagation(); setExpanded(value => !value); }}>
            {expanded ? lessLabel : moreLabel}
          </button>
        )}
      </div>
      <div ref={ruler} aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0">
        {prefix}<span ref={rulerText} />
        <span ref={rulerAction} className={actionClass}>{moreLabel}</span>
      </div>
    </div>
  );
}
