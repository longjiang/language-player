'use client';

import React, { useMemo, useState } from 'react';
import { createAssetResolver, type ImageMapStimulus } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { useLanguage } from '@/providers/language-provider';
import { TokenizedText } from '@/components/tokenized-text';
import { useTextbookTask } from './task-provider';
import { BlankField } from './blank-field';

/**
 * An image with interactive blanks and their labels positioned over it.
 *
 * A ➊'s map is drawn **without** city names or `( )` brackets: each leader line ends where
 * its name belongs, and a pin carries the name and the blank that answers it. The label is
 * far-end anchored — the group is right-aligned at the line's end, so the blank sits
 * nearest the line and the name to its left, and no group can run off the right edge of
 * the image.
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
            return (
              <span
                key={pin.blankId}
                // Right edge at the leader line's end; the group grows leftwards, which
                // keeps the right-edge pins (北京, 上海, 哈尔滨) inside the frame.
                className="absolute flex items-center gap-1.5 whitespace-nowrap"
                style={{
                  left: `${pin.x}%`,
                  // Clamped so a label whose line ends right at the top or bottom edge is
                  // not half-clipped by the frame's `overflow-hidden`.
                  top: `clamp(1.25rem, ${pin.y}%, calc(100% - 1.25rem))`,
                  transform: 'translate(-100%, -50%)',
                }}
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
