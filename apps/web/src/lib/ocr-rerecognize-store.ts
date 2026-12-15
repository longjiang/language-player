/**
 * Per-device forced-OCR budget for PDF pages (SPEC-089 § Re-recognize).
 *
 * The image reader keeps its counter on the gallery entry; PDF pages have no
 * persisted page record, so their counters live in localStorage. Nothing here
 * is uploaded or synced: the limit is per device, as requested.
 */

import { OCR_RERECOGNIZE_LIMIT } from '@langplayer/shared';
import { log } from '@/lib/logger';

const STORAGE_KEY = 'lp_pdf_ocr_rerecognize_v1';

type Counts = Record<string, number>;

/** In-memory fallback (and mirror), so a hardened/throwing localStorage still
 *  enforces the cap for this session. */
let memory: Counts = {};
let warned = false;

function warnOnce(err: unknown): void {
  if (warned) return;
  warned = true;
  log('[LP Web] re-recognize budget storage unavailable; using memory', String(err));
}

function readCounts(): Counts {
  if (typeof window === 'undefined') return memory;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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

function writeCounts(counts: Counts): void {
  memory = counts;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(counts));
  } catch (err) {
    warnOnce(err);
  }
}

const keyFor = (bookId: string, page: number) => `${bookId}:${page}`;

export function getPdfReRecognizeCount(bookId: string, page: number): number {
  const used = readCounts()[keyFor(bookId, page)];
  return typeof used === 'number' && used > 0 ? used : 0;
}

/** Count one forced OCR attempt before it is sent. */
export function consumePdfReRecognize(bookId: string, page: number): {
  allowed: boolean;
  used: number;
} {
  const counts = readCounts();
  const key = keyFor(bookId, page);
  const used = counts[key] ?? 0;
  if (used >= OCR_RERECOGNIZE_LIMIT) return { allowed: false, used };
  counts[key] = used + 1;
  writeCounts(counts);
  return { allowed: true, used: used + 1 };
}
