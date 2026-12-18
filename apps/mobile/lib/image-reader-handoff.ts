/**
 * One-way handoff for images picked from the dashboard's empty Image Reader
 * widget (SPEC-146 § Empty, loading, error and account states).
 *
 * The widget accepts a native photo-library pick. The chosen assets wait here
 * while the screen navigates to the image reader, which drains the queue and
 * feeds them through its own `entryFromAsset` → `append` pipeline (validation,
 * size limits, downscale, OCR, shelf upload). This mirrors the web widget's
 * staged IndexedDB handoff without inventing a second import path.
 */
export interface PendingImageAsset {
  uri: string;
  fileName?: string | null;
  mimeType?: string;
}

const pending = new Map<string, PendingImageAsset[]>();
const listeners = new Set<() => void>();

function keyFor(l2: string): string {
  return (l2 || 'untagged').toLowerCase();
}

export function stageDashboardImageAssets(
  l2: string,
  assets: readonly PendingImageAsset[],
): void {
  if (assets.length === 0) return;
  const key = keyFor(l2);
  const current = pending.get(key) ?? [];
  pending.set(key, [...current, ...assets.map((asset) => ({ ...asset }))]);
  for (const listener of listeners) listener();
}

/** Take (and clear) everything staged for this L2. */
export function takeDashboardImageAssets(l2: string): PendingImageAsset[] {
  const key = keyFor(l2);
  const items = pending.get(key) ?? [];
  if (items.length > 0) pending.delete(key);
  return items;
}

/** Fired when new assets are staged — a mounted reader drains on this too. */
export function subscribeDashboardImageHandoff(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
