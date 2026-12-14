import { useEffect, useRef } from 'react';
import { BOOK_COVER_MAX_BYTES, syncBookCovers } from '@langplayer/shared';
import { uploadBookCover } from '@/lib/shelf-sync';
import { log } from '@/lib/logger';
import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { filePart } from '@/lib/form-data-part';

async function upload(hash: string, uri: string) {
  if (!uri.startsWith('file://')) return;
  const result = await manipulateAsync(uri, [{ resize: { width: 320 } }], {
    format: SaveFormat.JPEG, compress: 0.78,
  });
  const jpeg = new File(result.uri);
  try {
    if (jpeg.size > BOOK_COVER_MAX_BYTES) return;
    await uploadBookCover(hash, filePart({
      name: 'cover.jpg', type: 'image/jpeg', bytes: () => jpeg.bytes(),
    }));
  } finally {
    if (result.uri !== uri && jpeg.exists) jpeg.delete();
  }
}

export function useBookCovers(covers: { sha256: string; uri: string }[]) {
  const attempts = useRef(new Map<string, number>());
  useEffect(() => {
    let cancelled = false;
    void syncBookCovers(covers, attempts.current, async (hash, uri) => {
      try {
        await upload(hash, uri);
      } catch (error) {
        log('[LP Mobile] Shelf: cover upload failed', hash.slice(0, 12), String(error));
      }
    }, () => cancelled);
    return () => { cancelled = true; };
  }, [covers]);
}
