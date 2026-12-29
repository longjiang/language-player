/**
 * PDF page → reading-text helpers for the mobile reader (SPEC-089 / ADR-0061).
 *
 * The native module (`modules/pdf-render`) only rasterises: it knows nothing
 * about Vision, the shelf, or the reader. This module is the seam that turns a
 * rendered page into the markdown the paginated reader consumes, and the first
 * page into a shelf cover.
 *
 * Vision behaviour deliberately mirrors the image reader (SPEC-090):
 *   - `IMAGE_OCR_PROMPT`, the shared PDF-page prompt (it lives in
 *     `packages/shared`);
 *   - a hard timeout, so the spinner can never hang forever;
 *   - the production payload budget — a body around 2.5 MiB or more fails
 *     behind the front end while localhost accepts it, so an oversized page is
 *     re-rendered smaller instead of being "blank in Release".
 */
import * as FileSystem from 'expo-file-system/legacy';
import { OfflineModeError } from '@/lib/offline-mode';
import { isRecognitionOffline, honorStalePdfTextOffline } from '@/lib/reader-recognition-state';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { cachedPdfPage, IMAGE_OCR_PROMPT, lookupPdfPage, pdfOcrRequest, type PdfOcrIdentity } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { LIBRARY_DIR } from '@/lib/epub-store';
import { log } from '@/lib/logger';
import {
  isPdfRenderAvailable,
  getMarkablePdfPageText,
  renderPdfPage,
  type PdfRenderOptions,
} from '../modules/pdf-render/src';

// Re-exported so app code (hooks, screens) never reaches into `modules/`
// directly: this file is the one place that knows the native module's shape.
export { canMarkPdfWords, getMarkablePdfPageText, getPdfPageTextSpanBounds, canLookupPdfWord, canSelectPdfRange, closePdf, lookupPdfWord, openPdf, renderPdfPage, selectPdfRange } from '../modules/pdf-render/src';
export type { PdfPageTextSpan, PdfEmbeddedRange, PdfEmbeddedWord, PdfInfo, PdfOutlineNode } from '../modules/pdf-render/src';

/** One `/vision` call must not spin forever (the image reader uses the same). */
export const PDF_OCR_TIMEOUT_MS = 90_000;

/** The production front end drops bodies at roughly this size (SPEC-090). */
const MAX_PAYLOAD_BYTES = 2_000_000;

/** Pages are sent at this long edge: enough for body text, well under budget. */
const OCR_MAX_DIM = 1600;

export function isPdfFileName(name: string): boolean {
  return /\.pdf$/i.test(name);
}

/**
 * True when the stored bytes are a PDF, whatever the file is called.
 *
 * The extension is not reliable: a PDF uploaded to the account shelf under the
 * ebook mime is downloaded back as `<sha>.epub`, so an extension-only check
 * sends real PDFs through the EPUB parser (JSZip then fails with "Can't find
 * end of central directory"). `%PDF-` is the only honest signal short of
 * parsing; base64 of it starts `JVBERi`.
 */
export async function isPdfFile(uri: string): Promise<boolean> {
  try {
    const head = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length: 8,
    });
    return head.startsWith('JVBERi');
  } catch {
    return false;
  }
}

/** True when this build can render PDFs at all (i.e. it is not Expo Go). */
export function canRenderPdf(): boolean {
  return isPdfRenderAvailable();
}

/** Render one page (1-based) to an image data URL for `/vision`. */
export async function renderPdfPageDataUrl(
  uri: string,
  page: number,
  options: PdfRenderOptions,
): Promise<string> {
  const rendered = await renderPdfPage(uri, page, options);
  const base64 = await FileSystem.readAsStringAsync(rendered.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const mime = options.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${base64}`;
}

/**
 * Convert one PDF page to markdown via DeepSeek Vision (`POST /vision`,
 * cached by account, file hash, page and prompt when signed in).
 *
 * Throws on timeout, a non-OK response, or an empty body — the caller renders
 * an error state with a Retry button rather than web's silent blank page.
 */
export type SourcePageRaster = (page: number, options: PdfRenderOptions) => Promise<{ uri: string }>;
export async function ocrPdfPage(uri: string, page: number, opts?: { fresh?: boolean; digest?: string; background?: () => boolean; renderSource?: SourcePageRaster }) {
  const dir = FileSystem.cacheDirectory;
  const offline = isRecognitionOffline();
  if (opts?.background && !opts.background()) return '';
  let embedded: string | null = null;
  if (!offline && !opts?.renderSource) {
    try { embedded = await getMarkablePdfPageText(uri, page); } catch { /* Text extraction is optional. */ }
  }
  if (opts?.background && !opts.background()) return '';
  const request = pdfOcrRequest(embedded);
  return cachedPdfPage(opts?.digest ?? '', page, !!opts?.fresh, {
    read: async (key) => {
      if (!dir) return null;
      const raw = await FileSystem.readAsStringAsync(dir + key);
      return isRecognitionOffline() ? honorStalePdfTextOffline(raw) : raw;
    },
    write: (key, value) => dir ? FileSystem.writeAsStringAsync(dir + key, value) : Promise.resolve(),
  }, identity => recognizePdfPage(uri, page, { ...opts, identity, prompt: request.prompt }), {
    lookup: (identity) => {
      if (isRecognitionOffline()) return Promise.reject(new OfflineModeError());
      return lookupPage(identity, request.prompt);
    },
    background: opts?.background,
    cacheRevision: offline && !opts?.renderSource ? 'v2-embedded' : request.cacheRevision,
    allowLegacyOfflineCache: offline && !opts?.renderSource,
  });
}

async function recognizePdfPage(
  uri: string,
  page: number,
  opts?: { fresh?: boolean; identity?: PdfOcrIdentity; prompt?: string; background?: () => boolean; renderSource?: SourcePageRaster },
): Promise<string> {
  if (isRecognitionOffline()) throw new OfflineModeError();
  const started = Date.now();

  const dataUrl = async (options: PdfRenderOptions) => {
    if (!opts?.renderSource) return renderPdfPageDataUrl(uri, page, options);
    const rendered = await opts.renderSource(page, options);
    const b64 = await FileSystem.readAsStringAsync(rendered.uri, { encoding: FileSystem.EncodingType.Base64 });
    return `data:image/${options.format === 'jpeg' ? 'jpeg' : 'png'};base64,${b64}`;
  };
  // PNG first: for a text page it is both sharper and smaller than JPEG (the
  // device spike measured 74 KB vs 276 KB at 1131x1600), and it is lossless.
  let payload = await dataUrl({ maxDimension: OCR_MAX_DIM, format: 'png' });
  log(`[pdf] page ${page} rendered png ${Math.round(payload.length / 1024)} KB (${Date.now() - started} ms)`);
  if (payload.length > MAX_PAYLOAD_BYTES) {
    // A dense page can still exceed the budget; step down instead of sending a
    // body the front end will reject.
    payload = await dataUrl({ maxDimension: OCR_MAX_DIM, format: 'jpeg', quality: 85 });
    log(`[pdf] page ${page} fell back to jpeg ${Math.round(payload.length / 1024)} KB`);
    if (payload.length > MAX_PAYLOAD_BYTES) {
      payload = await dataUrl({ maxDimension: 1200, format: 'jpeg', quality: 80 });
      log(`[pdf] page ${page} fell back to jpeg@1200 ${Math.round(payload.length / 1024)} KB`);
    }
  }

  if (opts?.background && !opts.background()) return '';
  if (isRecognitionOffline()) throw new OfflineModeError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PDF_OCR_TIMEOUT_MS);
  try {
    const res = await (opts?.identity ? authenticatedFetch : fetch)(`${PYTHON_API_URL}/vision${opts?.background ? "/pdf" : ""}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: payload,
        ...opts?.identity,
        prompt: opts?.prompt ?? IMAGE_OCR_PROMPT,
        // Re-recognize: ask again and replace the cached answer, so the
        // corrected page stays corrected on the next open.
        ...(opts?.fresh ? { refresh: true } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Keep HTTP status in diagnostics, not the reader error state.
      throw Object.assign(new Error(`Vision request failed (HTTP ${res.status})`), { status: res.status });
    }
    const data = (await res.json().catch((error) => {
      if (controller.signal.aborted) throw error;
      return null;
    })) as { response?: unknown } | null;
    const md = typeof data?.response === 'string' ? data.response : '';
    if (!md.trim()) throw new Error('Vision returned no text for this page');
    log(`[pdf] page ${page} OCR ok chars=${md.length} total=${Date.now() - started} ms`);
    return md;
  } catch (err) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error(`Vision timed out after ${Math.round(PDF_OCR_TIMEOUT_MS / 1000)}s`), { name: 'TimeoutError' });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Render page 1 as the shelf cover and persist it next to the book.
 *
 * Returns a `file://` URI, or null when the page cannot be rendered (a locked
 * or damaged PDF) — the shelf then shows the placeholder icon, exactly like a
 * cover-less EPUB.
 */
export async function renderPdfCover(uri: string, id: string): Promise<string | null> {
  try {
    const rendered = await renderPdfPage(uri, 1, { maxDimension: 600, format: 'jpeg', quality: 80 });
    const dest = `${LIBRARY_DIR}${id.replace(/\.(pdf|epub)$/i, '')}_cover.jpg`;
    await FileSystem.copyAsync({ from: rendered.uri, to: dest });
    log(`[pdf] cover rendered for ${id}`);
    return dest;
  } catch (err) {
    log(`[pdf] cover render failed for ${id}: ${(err as Error)?.message ?? err}`);
    return null;
  }
}


async function lookupPage(identity: PdfOcrIdentity, prompt: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const md = await lookupPdfPage(identity, async body => {
      const res = await authenticatedFetch(`${PYTHON_API_URL}/vision/pdf`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('PDF lookup HTTP ' + res.status);
      return res.json();
    }, prompt);
    log('[LP Mobile] PDF server cache', { page: identity.pdf_page, hit: md !== null });
    return md;
  } finally {
    clearTimeout(timeout);
  }
}
