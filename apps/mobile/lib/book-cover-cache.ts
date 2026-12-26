/** SPEC-130: immutable owner-authorized book cover bytes. */
import { BOOK_COVER_MAX_BYTES } from '@langplayer/shared';
import { bookCoverUrl } from './shelf-sync';
import { PYTHON_API_URL } from './api-url';
import { createPrivatePreviewCache } from './private-preview-cache';

const cache = createPrivatePreviewCache({
  directory:'book-covers-v1', suffix:'.jpg', maxEntries:256, maxBytes:32*1024*1024,
  maxEntryBytes:BOOK_COVER_MAX_BYTES, mimeTypes:['image/jpeg'],
  sign:bookCoverUrl,
  validUrl:(url,id)=>url.origin===new URL(PYTHON_API_URL).origin && url.pathname==='/files/'+encodeURIComponent(id),
  validBytes:bytes=>bytes.length>=5 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255
    && bytes[bytes.length-2]===255 && bytes[bytes.length-1]===217,
});
export const getBookCover=cache.get;
export const discardBookCover=cache.discard;
export const revokeBookCover=cache.revoke;
export const pruneBookCovers=cache.prune;
export const clearBookCovers=cache.clear;
