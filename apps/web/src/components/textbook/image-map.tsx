'use client';

import React, { useMemo, useState } from 'react';
import { createAssetResolver, type ImageMapStimulus } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { useLanguage } from '@/providers/language-provider';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useTextbookTask } from './task-provider';
import { BlankField } from './blank-field';

/**
 * An image with interactive blanks and their labels positioned over it.
 *
 * A ➊'s map is drawn **without** city names, `( )` brackets or leader lines: it is the
 * country and ten dots. A pin carries the dot's name and the blank that answers it, and
 * `placement` says which side of the dot the pair goes on — above, below, or to the right —
 * so a label can be kept where there is room instead of pinned to a line that a narrow
 * screen squeezes.
 *
 * A label is tokenized L2 text, so a word can be looked up before it is answered; the
 * blank is the compact `cell` printing the workbook gives a picture-set answer. The
 * brackets were the workbook's; the cell is its own affordance and does not need them.
 *
 * Pin coordinates are percentages, so the map scales without re-authoring: a student's
 * zoom setting changes the rendered size but not the layout.
 */
export function ImageMap({ map }: { map: ImageMapStimulus }) {
  const ctx = useTextbookTask();
  const { l2 } = useLanguage();
  const resolve = useMemo(() => createAssetResolver(ASSET_BASE_URL), []);
  const [broken, setBroken] = useState(false);
  const blanks = ctx?.task.blanks ?? {};

  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-border bg-muted/20">
      {broken ? (
        // A missing map must not hide the exercise: the labels and blanks still render in a
        // list so the task stays answerable.
        <ul className="flex flex-wrap gap-x-6 gap-y-3 p-4">
          {map.pins.map((pin) => {
            const blank = blanks[pin.blankId];
            if (!blank) return null;
            return (
              <li key={pin.blankId} className="flex items-center gap-1.5">
                {pin.label && (
                  <span className="text-sm text-foreground">
                    <TokenizedText text={pin.label} l2Code={l2.code} inline />
                  </span>
                )}
                <BlankField blank={blank} variant="cell" />
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolve(map.image)}
            alt={map.alt ?? ''}
            onError={() => setBroken(true)}
            className="block h-auto w-full"
          />
          {map.pins.map((pin) => {
            const blank = blanks[pin.blankId];
            if (!blank) return null;
            const placement = pin.placement ?? 'above';
            // The group is placed relative to the dot: centred above it, centred below it,
            // or starting to its right and vertically centred on it. `10px` is the gap that
            // keeps the text off the dot itself.
            const transform =
              placement === 'below'
                ? 'translate(-50%, 10px)'
                : placement === 'right'
                  ? 'translate(10px, -50%)'
                  : 'translate(-50%, calc(-100% - 10px))';
            return (
              <span
                key={pin.blankId}
                data-placement={placement}
                className="absolute flex items-center gap-1.5 whitespace-nowrap"
                style={{ left: `${pin.x}%`, top: `${pin.y}%`, transform }}
              >
                {pin.label && (
                  // A chip, not bare text: a label that lands on the map has to stay
                  // readable against the greens, and a look-up must still reach the word.
                  <span className="rounded bg-background/90 px-1.5 py-0.5 text-sm leading-normal text-foreground shadow-sm">
                    <TokenizedText text={pin.label} l2Code={l2.code} inline />
                  </span>
                )}
                <BlankField blank={blank} variant="cell" />
              </span>
            );
          })}
        </>
      )}
    </div>
  );
}
