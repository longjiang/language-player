/**
 * Per-device forced-OCR budget for PDF pages (SPEC-089 § Re-recognize).
 *
 * The image reader keeps its counter on the gallery entry; PDF pages have no
 * persisted page record, so their counters live in AsyncStorage. Nothing here
 * is uploaded or synced: the limit is per device, as requested.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { OCR_RERECOGNIZE_LIMIT } from '@langplayer/shared';
import { log } from '@/lib/logger';

const STORAGE_KEY = 'lp_pdf_ocr_rerecognize_v1';

type Counts = Record<string, number>;

/** In-memory fallback (and mirror), so a storage failure still enforces the cap
 *  for this session. */
let memory: Counts = {};
let warned = false;

function warnOnce(err: unknown): void {
  if (warned) return;
  warned = true;
  log('[image-reader] re-recognize budget storage unavailable; using memory', String(err));
}

async function readCounts(): Promise<Counts> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return memory;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memory = parsed as Counts;
    }
  } catch (err) {
    warnOnce(err);
  }
  return memory;
}

async function writeCounts(counts: Counts): Promise<void> {
  memory = counts;
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(counts));
  } catch (err) {
    warnOnce(err);
  }
}

const keyFor = (bookId: string, page: number) => `${bookId}:${page}`;

export async function getPdfReRecognizeCount(bookId: string, page: number): Promise<number> {
  const used = (await readCounts())[keyFor(bookId, page)];
  return typeof used === 'number' && used > 0 ? used : 0;
}

/** Count one forced OCR attempt before it is sent. */
export async function consumePdfReRecognize(bookId: string, page: number): Promise<{
  allowed: boolean;
  used: number;
}> {
  const counts = await readCounts();
  const key = keyFor(bookId, page);
  const used = counts[key] ?? 0;
  if (used >= OCR_RERECOGNIZE_LIMIT) return { allowed: false, used };
  counts[key] = used + 1;
  await writeCounts(counts);
  return { allowed: true, used: used + 1 };
}
