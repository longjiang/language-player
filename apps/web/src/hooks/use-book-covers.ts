import { useEffect, useRef } from 'react';
import { BOOK_COVER_MAX_BYTES, syncBookCovers } from '@langplayer/shared';
import { uploadBookCover } from '@/lib/shelf-sync';
import { log } from '@/lib/logger';

async function upload(hash: string, uri: string) {
  if (!uri.startsWith('data:image/') && !uri.startsWith('blob:')) return;
  const image = new Image();
  image.src = uri;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
  if (jpeg && jpeg.size <= BOOK_COVER_MAX_BYTES) await uploadBookCover(hash, jpeg);
}

export function useBookCovers(covers: { sha256: string; uri: string }[]) {
  const attempts = useRef(new Map<string, number>());
  useEffect(() => {
    let cancelled = false;
    void syncBookCovers(covers, attempts.current, async (hash, uri) => {
      try {
        await upload(hash, uri);
      } catch (error) {
        log('[LP Web] Shelf: cover upload failed', hash.slice(0, 12), String(error));
      }
    }, () => cancelled);
    return () => { cancelled = true; };
  }, [covers]);
}
