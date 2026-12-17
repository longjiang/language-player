import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';

/** A drag can end in a click on the row containing the selected words. */
export function canSeekTranscriptRow(row: HTMLElement): boolean {
  if (isReaderTapSuppressed()) return false;
  const selection = row.ownerDocument.getSelection();
  return !selection || selection.isCollapsed || !selection.rangeCount || !selection.getRangeAt(0).intersectsNode(row);
}
