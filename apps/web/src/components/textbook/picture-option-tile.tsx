'use client';

import React, { useMemo, useState } from 'react';
import { createAssetResolver } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { TokenizedText } from '@/components/tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { RetryIcon } from './retry-icon';

/**
 * One option in a picture set or a dialog bank: its picture (when it has one), its letter
 * and its label — a pickable option in the dialog at a blank, or a plain tile in the
 * printed reference grid.
 *
 * Extracted because two surfaces show the same option — the reference grid the workbook
 * prints (E ➊/➋'s vocabulary), and the modal a blank opens (SPEC-095 §Picture choices) —
 * and the fallback behaviour is the part that must not drift between them: a picture that
 * fails to load degrades to a labelled tile, and carries an **inline retry** that
 * re-requests just that image (SPEC-095 §States). In the dialog the tile stays pickable
 * either way, because the letter is the answer; on the reference grid it is not a control
 * at all.
 *
 * **The picture picks; the caption teaches.** A pictured option keeps the picture as its
 * pick control and its tokenized caption outside the button. A bank with no pictures does
 * not come here at all: its options are one per row (`TextOptionRow`), with a bordered
 * marker as the only control. The word-tile branch below is the fallback for a *mixed*
 * bank — one whose `optionImages` covers only some items — so a text-only item in a
 * pictured bank still renders as a single tile instead of a broken picture. In that
 * fallback the word is tokenized inside the tile; a token's tap stops at the token, so a
 * look-up cannot answer the question either way.
 *
 * `interactive={false}` is the printed reference grid (E ➊/➋): the same picture/word and
 * tokenized caption, with no pick control at all. A reference tile has nothing to choose,
 * so rendering it as a disabled button would announce an unavailable action that does not
 * exist. A failed picture still degrades to a labelled tile with an inline retry on both.
 *
 * `TokenizedText` is `inline` here: a caption inherits the tile's own size instead of the
 * reader's block-text scale, so tokenizing the caption does not resize the grid.
 */
export function PictureOptionTile({
  item,
  selected,
  disabled,
  used,
  interactive = true,
  onPick,
  className,
}: {
  /**
   * The option as a tile shows it: `letter` is what a pick records — a `pictureSet`'s letter, or
   * a bank's own item — and `image` is optional, because a bank's options may be words alone.
   */
  item: { letter: string; label: string; image?: string };
  /** The current answer names this option. */
  selected?: boolean;
  disabled?: boolean;
  /**
   * Another blank has already used this option, and the bank does not allow reuse.
   *
   * Dimmed and struck through, still tappable — the same treatment the pool gave a spent word
   * (`WordBank`). It is not `disabled`: a student may be moving the answer from one blank to
   * the other, and the pool never made it impossible either.
   */
  used?: boolean;
  /**
   * Whether the tile is a control. The dialog's options are; E ➊/➋'s printed vocabulary is
   * not — it shows the picture and its caption to learn from, and has nothing to choose.
   * Defaults to true so every existing pick site stays a pick site.
   */
  interactive?: boolean;
  onPick?: (letter: string) => void;
  className?: string;
}) {
  const t = useT();
  const { l2 } = useLanguage();
  const resolve = useMemo(() => createAssetResolver(ASSET_BASE_URL), []);
  const [broken, setBroken] = useState(false);
  // Bumping a token re-requests the image with a different query string, which is what
  // makes the browser fetch it again instead of serving the cached failure.
  const [retryToken, setRetryToken] = useState(0);

  // An option with no picture at all is not a failed load: it shows its word and offers no
  // retry, because there is nothing to re-request.
  const hasPicture = Boolean(item.image);
  const url = item.image ? resolve(item.image) : '';
  const src = retryToken === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${retryToken}`;
  const placeholder = broken || !hasPicture;

  // The accessible name of the pick control. A word option's letter is the word itself when
  // it has no separate label, so it is not repeated.
  const pickLabel = `${item.label ? `${item.letter}. ${item.label}` : item.letter}`;

  const cardClass = `flex h-full w-full flex-col justify-between gap-1.5 rounded-lg border p-2 transition-colors ${
    selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
  } ${used ? 'opacity-60' : ''}`;

  /** The word option's content: a bold letter marker when there is a label, plus the word. */
  const wordContents = (
    <span
      className={`flex flex-wrap items-baseline gap-x-1 text-sm ${
        used ? 'text-muted-foreground line-through' : 'text-foreground'
      }`}
    >
      {/* The letter is part of the button's accessible name, so it is decoration here
          rather than a second reading of it. */}
      {item.label && (
        <span className="font-semibold text-primary" aria-hidden>
          {item.letter}
        </span>
      )}
      <TokenizedText text={item.label || item.letter} l2Code={l2.code} inline />
    </span>
  );

  // A word option's only border is the tile's. The word is tokenized inside it — a token's
  // tap stops at the token, so looking a word up never reaches the pick control around it.
  if (!hasPicture) {
    if (!interactive) {
      return (
        <div className={className ?? 'relative'}>
          <div data-used={used ? 'true' : undefined} className={`${cardClass} text-left`}>
            {wordContents}
          </div>
        </div>
      );
    }

    return (
      <div className={className ?? 'relative'}>
        <button
          type="button"
          data-used={used ? 'true' : undefined}
          // `aria-disabled` rather than `disabled`: a disabled button suppresses clicks in
          // its children, which would make the option's own words un-lookable in a
          // read-only (worked-example) dialog. The tap is ignored instead.
          onClick={disabled ? undefined : () => onPick?.(item.letter)}
          aria-pressed={selected}
          aria-disabled={disabled ? true : undefined}
          aria-label={pickLabel}
          className={`${cardClass} text-left ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
        >
          {wordContents}
        </button>
      </div>
    );
  }

  /** The picture (or its labelled fallback), shared by the pickable and reference tiles. */
  const pictureContents = (
    <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden">
      {placeholder ? (
        <span className="px-2 text-center text-xs text-muted-foreground">{item.label}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          // `contain`, never `cover`: the sets mix aspect ratios (a wide plane, a tall
          // scooter), and a cropped option is a different picture from the one the answer
          // names. The box keeps its size and the picture letterboxes inside it.
          className="h-full w-full object-contain"
        />
      )}
    </span>
  );

  return (
    <div className={className ?? 'relative'}>
      {/* The retry is a sibling of the tile, not a child: nesting a button inside one
          is invalid, and the tile must stay pickable even when its picture is missing. */}
      {broken && hasPicture && (
        <button
          type="button"
          onClick={() => {
            setBroken(false);
            setRetryToken((n) => n + 1);
          }}
          aria-label={t('action.retry')}
          title={t('action.retry')}
          className="absolute right-1 top-1 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-sm"
        >
          <RetryIcon />
        </button>
      )}

      <div
        data-used={used ? 'true' : undefined}
        // `h-full` and `justify-between`: the dialog lays its choices out in a grid, and a row's
        // tiles must share its height — a two-line statement (C) next to one-line ones (A, B)
        // otherwise leaves A and B as visibly shorter boxes. The writing sits at the top and the
        // statement at the bottom, so the row's text lines up however many lines each takes.
        className={cardClass}
      >
        {/* A picture tile is a picture that picks, with its caption outside the button. The
            caption stays tokenized: a word can be looked up without picking the option.

            A reference tile (E ➊/➋'s printed vocabulary) is the same picture and caption
            without a control: there is nothing there to pick. */}
        {interactive ? (
          <button
            type="button"
            onClick={() => onPick?.(item.letter)}
            disabled={disabled}
            aria-pressed={selected}
            aria-label={pickLabel}
            className={`block w-full overflow-hidden rounded bg-muted/50 ${
              disabled ? 'cursor-default' : 'cursor-pointer'
            }`}
          >
            {pictureContents}
          </button>
        ) : (
          <div className="block w-full overflow-hidden rounded bg-muted/50">{pictureContents}</div>
        )}

        <span
          className={`flex flex-wrap items-baseline gap-x-1 text-sm ${
            used ? 'text-muted-foreground line-through' : 'text-foreground'
          }`}
        >
          {/* The letter is part of the button's accessible name, so it is decoration
              here rather than a second reading of it. */}
          <span className="font-semibold text-primary" aria-hidden>
            {item.letter}
          </span>
          <TokenizedText text={item.label} l2Code={l2.code} inline />
        </span>
      </div>
    </div>
  );
}
