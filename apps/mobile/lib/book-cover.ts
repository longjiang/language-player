import * as FileSystem from 'expo-file-system/legacy';
import { LIBRARY_DIR } from '@/lib/epub-store';
import { renderPdfCover } from '@/lib/pdf-reader';

/** Keep a durable copy before the EPUB package's temporary directory is removed. */
export async function persistBookCover(id: string, uri: string, pdf: boolean, cover?: string | null) {
  if (pdf) return renderPdfCover(uri, id);
  if (!cover?.startsWith('file://')) return cover ?? null;
  const ext = /\.([a-zA-Z0-9]+)$/.exec(cover)?.[1] ?? 'jpg';
  const dest = `${LIBRARY_DIR}${id.replace(/\.epub$/i, '')}_cover.${ext}`;
  try {
    await FileSystem.copyAsync({ from: cover, to: dest });
    return dest;
  } catch {
    return null;
  }
}
