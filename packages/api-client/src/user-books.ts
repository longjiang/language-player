import { apiClient } from './client';
import type { ShelfItem, ShelfKind, ShelfResponse } from '@langplayer/shared';

/**
 * The reader shelf API (SPEC-130).
 *
 * Bytes never move through these calls: `/books/init` decides whether an upload
 * is needed, the file itself goes through the SPEC-113 store (`/files/*`), and
 * `/books/<sha256>/complete` then writes the shelf row. Responses are already
 * unwrapped by the shared apiClient.
 */

export interface ShelfInitResponse {
  duplicate: boolean;
  upload: boolean;
  /** Present when `duplicate` — the row the upload resolved to. */
  item?: ShelfItem;
  count?: number;
  limit?: number;
  isPro?: boolean;
}

export interface ShelfCompleteBody {
  kind: ShelfKind;
  mime: string;
  total: number;
  byteSize: number;
  l2: string;
  title?: string;
  author?: string;
  ocrMarkdown?: string | null;
  addedAt: number;
}

export function useUserBooks() {
  return {
    init: (body: {
      kind: ShelfKind;
      sha256: string;
      l2: string;
      byteSize?: number;
      title?: string;
      author?: string;
      addedAt?: number;
    }) => apiClient.post<ShelfInitResponse>('/books/init', body),

    complete: (sha256: string, body: ShelfCompleteBody) =>
      apiClient.post<{ item: ShelfItem }>(`/books/${sha256}/complete`, body),

    list: (kind?: ShelfKind) =>
      apiClient.get<ShelfResponse>('/books', {
        params: kind ? { kind } : undefined,
      }),

    url: (sha256: string, kind: ShelfKind) =>
      apiClient.get<{
        url: string;
        expiresAt: number;
        mime: string;
        byteSize: number;
      }>(`/books/${sha256}/url`, { params: { kind } }),

    update: (
      sha256: string,
      body: {
        kind: ShelfKind;
        title?: string;
        author?: string;
        ocrMarkdown?: string;
        lastOpenedAt?: number;
      },
    ) => apiClient.put<{ item: ShelfItem }>(`/books/${sha256}`, body),

    remove: (sha256: string, kind: ShelfKind) =>
      apiClient.delete<{ deleted: boolean }>(`/books/${sha256}`, {
        params: { kind },
      }),

    downgrade: () =>
      apiClient.post<{ removed: ShelfItem[]; kept: number }>('/books/downgrade', {}),
  };
}
