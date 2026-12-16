/**
 * SPEC-065 — the read side of EPUB progress sync: the payload shape and the
 * pure mapping from a remote row onto local `EpubMeta` fields.
 *
 * Split out of `lib/epub-sync.ts` only to keep the dependency direction one-way:
 * `sync-engine.ts` applies pulled rows through these helpers, while
 * `epub-sync.ts` imports the engine's outbox API for writes. Nothing here touches
 * the network, the outbox, or React — it is a pure module over `epub-store`
 * metadata, which is what makes it safe to call from the sync loop.
 */

import { pdfResumePage, type PortableEpubLocation } from '@langplayer/utils';
import type { EpubMeta } from '@/lib/epub-store';

/** Sync entity id registered in `packages/utils/src/sync-entities.ts`. */
export const EPUB_SYNC_ENTITY = 'epub_book';

/**
 * The whole-row payload of one book (SPEC-065 § Sync entity: `epub_book`).
 * Keys and types mirror the registry schema exactly.
 */
export interface EpubBookSyncPayload {
  /** SHA-256 hex of the EPUB bytes. */
  bookId: string;
  /** L2 primary subtag; '' for a legacy untagged book (schema is non-nullable). */
  l2: string;
  title: string;
  author: string;
  fileName: string;
  fileSize: number;
  location: PortableEpubLocation;
  totalChars: number;
  readChars: number;
  /** `min(1, readChars / totalChars)`, 0 when `totalChars` is 0. The server
   *  recomputes this rather than trusting it. */
  progress: number;
  lastReadAt: number;
  addedAt: number;
}

/**
 * The location sent for a book that has never been placed in the text yet.
 * `location` is a required object in the row schema, so it cannot be null; a
 * fresh import is genuinely at the first block, and `readChars`/`progress` carry
 * the real position for a book that has one.
 */
export const EMPTY_PORTABLE_LOCATION: PortableEpubLocation = {
  formatVersion: 1,
  spineIndex: 0,
  blockIndex: 0,
  offset: 0,
  chapterHref: null,
  chapterLabel: null,
  blockTextHash: null,
};

/** Whether a value is the portable-location shape this build can read. */
export function isPortableLocation(value: unknown): value is PortableEpubLocation {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<PortableEpubLocation>;
  return v.formatVersion === 1
    && typeof v.spineIndex === 'number'
    && typeof v.blockIndex === 'number'
    && typeof v.offset === 'number';
}

/**
 * Read the progress-bearing fields out of a pulled row.
 *
 * `readChars` is never taken raw across devices: web and mobile can compute
 * different `totalChars` for the same book (SPEC-065 § Conflict Semantics), so
 * the portable quantity is `progress`, applied to the LOCAL `totalChars`. The
 * remote `readChars` is only used when the local book has not been measured yet
 * (an import does not parse the spine).
 */
export function progressFieldsFromPayload(
  payload: Record<string, unknown>,
  localTotalChars: number,
): { readChars: number; location: PortableEpubLocation | null } {
  const progress = typeof payload.progress === 'number' && Number.isFinite(payload.progress)
    ? Math.max(0, Math.min(1, payload.progress))
    : null;
  const remoteReadChars = typeof payload.readChars === 'number' && Number.isFinite(payload.readChars)
    ? Math.max(0, payload.readChars)
    : null;
  const location = isPortableLocation(payload.location) ? payload.location : null;

  let readChars: number;
  if (progress !== null && localTotalChars > 0) {
    readChars = Math.min(localTotalChars, Math.round(progress * localTotalChars));
  } else if (remoteReadChars !== null) {
    readChars = localTotalChars > 0 ? Math.min(localTotalChars, remoteReadChars) : remoteReadChars;
  } else {
    readChars = 0;
  }
  return { readChars, location };
}

/**
 * The patch to apply to a local book when a remote row is newer than what the
 * device holds, or null when the row brings nothing usable.
 *
 * LWW is decided by the caller (the sync engine compares the row's
 * `updated_at`): this only maps fields.
 */
export function patchFromPayload(
  meta: EpubMeta,
  payload: Record<string, unknown>,
  updatedAt: number,
): Partial<EpubMeta> | null {
  const { readChars, location } = progressFieldsFromPayload(payload, meta.totalChars);
  const lastReadAt = typeof payload.lastReadAt === 'number' && Number.isFinite(payload.lastReadAt)
    ? payload.lastReadAt
    : meta.lastReadAt;
  const pdfPage = pdfResumePage(location);
  const patch: Partial<EpubMeta> = {
    syncUpdatedAt: updatedAt,
    // Keep the shelf honest: the newer row's title/author win (a rename on
    // another device), while file identity stays local.
    ...(typeof payload.title === 'string' && payload.title ? { title: payload.title } : {}),
    ...(typeof payload.author === 'string' && payload.author ? { author: payload.author } : {}),
    ...(pdfPage ? { pdfPage } : location ? { syncLocation: location } : {}),
    ...(readChars > 0 || meta.readChars === 0 ? { readChars } : {}),
    ...(lastReadAt > meta.lastReadAt ? { lastReadAt } : {}),
  };
  return patch;
}
