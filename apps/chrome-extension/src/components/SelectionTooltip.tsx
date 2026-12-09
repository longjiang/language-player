/**
 * Selection tooltip (SPEC-135 EXT-25; SPEC-033 web parity).
 *
 * Web shows Copy · Read aloud · Look up above a text selection and opens the
 * dictionary only when the learner chooses "Look up". The extension used to
 * open the dictionary on every selection, so copying or re-tuning a selection
 * always interrupted with a popup.
 */

import React, { useEffect, useRef } from 'react';
import { t } from '../i18n';

export interface SelectionTooltipProps {
  /** Viewport rect of the native selection. */
  rect: { x: number; y: number; width: number; height: number };
  text: string;
  l2Code: string;
  onCopy: () => void;
  onReadAloud: () => void;
  onLookUp: () => void;
  onDismiss: () => void;
}

export const SelectionTooltip: React.FC<SelectionTooltipProps> = ({
  rect,
  l2Code,
  onCopy,
  onReadAloud,
  onLookUp,
  onDismiss,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onDismiss();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [onDismiss]);

  const left = Math.min(Math.max(8, rect.x), Math.max(8, window.innerWidth - 280));
  const top = Math.min(rect.y + rect.height + 8, Math.max(8, window.innerHeight - 52));

  return (
    <div
      ref={ref}
      className="lpv-selection-tooltip"
      style={{ left, top }}
      role="toolbar"
      aria-label={t('actions')}
      data-l2={l2Code}
    >
      <button type="button" className="lpv-selection-tooltip-btn" onClick={onCopy}>{t('copy')}</button>
      <button type="button" className="lpv-selection-tooltip-btn" onClick={onReadAloud}>{t('readAloud')}</button>
      <button type="button" className="lpv-selection-tooltip-btn is-primary" onClick={onLookUp}>{t('lookUp')}</button>
    </div>
  );
};
