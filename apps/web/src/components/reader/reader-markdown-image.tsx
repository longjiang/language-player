'use client';

import React, { createContext, useContext } from 'react';
import { useT } from '@/hooks/use-t';

export interface ReaderImageTarget {
  url: string;
  alt?: string;
  link?: string;
}

/** Link href of the nearest Markdown anchor wrapping a rendered image. */
export const ReaderImageLinkContext = createContext<string | undefined>(undefined);

type ReaderMarkdownImageProps = React.ImgHTMLAttributes<HTMLImageElement> & {
  node?: unknown;
  onImageClick?: (image: ReaderImageTarget) => void;
};

/** Markdown `<img>` element that opens the reader's image action dialog. */
export function ReaderMarkdownImage({
  src,
  alt,
  className,
  node,
  onClick,
  onKeyDown,
  onImageClick,
  referrerPolicy = 'no-referrer',
  ...props
}: ReaderMarkdownImageProps) {
  void node;
  const t = useT();
  const link = useContext(ReaderImageLinkContext);
  if (!src) return null;
  const clickable = Boolean(onImageClick);
  const target: ReaderImageTarget = {
    url: String(src),
    ...(alt ? { alt } : {}),
    ...(link ? { link } : {}),
  };
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      src={String(src)}
      alt={alt ?? ''}
      referrerPolicy={referrerPolicy}
      className={`${className ?? ''} ${clickable ? 'cursor-pointer' : ''}`.trim()}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? t('action.open_image') : undefined}
      title={clickable ? t('action.open_image') : undefined}
      onClick={clickable ? (event) => {
        event.preventDefault();
        event.stopPropagation();
        onImageClick?.(target);
      } : onClick}
      onKeyDown={clickable ? (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onImageClick?.(target);
      } : onKeyDown}
    />
  );
}
