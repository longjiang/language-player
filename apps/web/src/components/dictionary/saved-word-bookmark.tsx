import { Bookmark } from 'lucide-react';

/** One shape for vocabulary state. The fill follows the surrounding semantic
 * foreground, not a fixed black color, in either theme. */
export function SavedWordBookmark({ saved, className }: { saved: boolean; className?: string }) {
  return <Bookmark className={className} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />;
}
