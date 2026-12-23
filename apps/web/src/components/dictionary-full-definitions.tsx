'use client';

import { useState } from 'react';

interface Props {
  definitions: readonly string[];
  partOfSpeech?: string | null;
  collapsible?: boolean;
  moreLabel: string;
  lessLabel: string;
}

const INITIAL_MEANINGS = 5;

/** Keep the ordered meanings readable without pushing the entry's tool tabs
 * below a long scrolling list. Unlike the popup's measured three-line flow,
 * the detail card preserves complete numbered meanings. */
export function DictionaryFullDefinitions({ definitions, partOfSpeech, collapsible = false, moreLabel, lessLabel }: Props) {
  const [expanded, setExpanded] = useState(false);
  if (!definitions.length) return null;
  const canExpand = collapsible && definitions.length > INITIAL_MEANINGS;
  const visible = canExpand && !expanded ? definitions.slice(0, INITIAL_MEANINGS) : definitions;
  return (
    <div className="mb-6 rounded-lg bg-muted/40 p-4">
      {partOfSpeech && <p className="mb-2 text-xs italic text-muted-foreground">{partOfSpeech}</p>}
      <ul className="space-y-1.5">
        {visible.map((def, i) => (
          <li key={i} className="flex items-start gap-2 text-sm leading-relaxed">
            {definitions.length > 1 && <span className="shrink-0 text-sm text-muted-foreground">{i + 1}.</span>}
            <span className="min-w-0 [overflow-wrap:anywhere]">{def}</span>
          </li>
        ))}
      </ul>
      {canExpand && (
        <button type="button" aria-expanded={expanded}
          className="mt-2 min-h-11 px-1 text-sm font-medium text-highlight-foreground hover:underline"
          onClick={() => setExpanded(value => !value)}>
          {expanded ? lessLabel : `${moreLabel} (${definitions.length - INITIAL_MEANINGS})`}
        </button>
      )}
    </div>
  );
}
