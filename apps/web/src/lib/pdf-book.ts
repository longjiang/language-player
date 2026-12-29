'use client';

/**
 * Web PDF support via pdf.js (client-side). Renders page images (cover,
 * thumbnails, the page the vision model OCRs), the PDF outline (TOC), and
 * page counts. The reading content itself is produced by DeepSeek Vision
 * from a rendered page image (see POST /vision).
 */

import { PYTHON_API_URL } from '@/lib/api-url';
import * as pdfjs from 'pdfjs-dist';
import { getAuthTokens } from '@/lib/auth-tokens';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { IMAGE_OCR_PROMPT, lookupPdfPage, type PdfOcrIdentity } from '@langplayer/shared';
import { log, logwarn } from '@/lib/logger';
import { downscaleImage } from '@/lib/downscale-image';
import { pdfZoomRasterScale } from './pdf-zoom-raster';
import { buildPdfPageWordMap, type PdfPageWordMap, type PdfTextRun } from './pdf-page-words';

// ESM worker, bundled as an asset by Next.js.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export interface PdfOutlineItem {
  /** Outline entry label. */
  title: string;
  /** 1-based page number the entry points to. */
  page: number;
  children?: PdfOutlineItem[];
}

export interface PdfInfo {
  pageCount: number;
  /** Nested outline (bookmarks) — the PDF's table of contents. */
  outline: PdfOutlineItem[];
  /** Title from the PDF metadata, if any. */
  title?: string;
  author?: string;
}

async function openDoc(data: ArrayBuffer) {
  try {
    // pdf.js runs in a worker and transfers the passed `data` to it via
    // postMessage with a transfer list, which DETACHES the caller's
    // ArrayBuffer (its bytes become the worker's). Callers keep their buffer
    // afterwards — e.g. addBook renders the cover here and then saves the
    // SAME buffer through IndexedDB (saveEpub). Storing a detached buffer
    // throws "DataCloneError: An ArrayBuffer is detached". Copy it up front
    // so pdf.js transfers its own copy and the caller's buffer is untouched.
    const copy = data.slice(0);
    return await pdfjs.getDocument({ data: copy }).promise;
  } catch (err) {
    logwarn('[LP Web] PDF parse failed', (err as Error)?.message ?? err);
    throw err;
  }
}

/** Resolve an outline destination to a 1-based page number. */
async function destPage(
  doc: pdfjs.PDFDocumentProxy,
  dest: unknown,
): Promise<number | null> {
  try {
    const resolved = await doc.getDestination(dest as string);
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const first = resolved[0] as { num?: number } | null;
    if (first && typeof first === 'object' && typeof first.num === 'number') {
      const idx = await doc.getPageIndex(first as never);
      return idx + 1;
    }
    return null;
  } catch {
    return null;
  }
}

/** The outline items pdf.js returns (not exported as a named type). */
type PdfOutlineRaw = {
  title: string;
  dest: unknown;
  items?: PdfOutlineRaw[];
};

async function walkOutline(
  doc: pdfjs.PDFDocumentProxy,
  items: PdfOutlineRaw[],
): Promise<PdfOutlineItem[]> {
  const out: PdfOutlineItem[] = [];
  for (const item of items) {
    const page = await destPage(doc, item.dest);
    const node: PdfOutlineItem = { title: item.title, page: page ?? 1 };
    if (item.items && item.items.length > 0) {
      node.children = await walkOutline(doc, item.items);
    }
    out.push(node);
  }
  return out;
}

/** Page count + outline + metadata title. */
export async function pdfInfo(data: ArrayBuffer): Promise<PdfInfo> {
  const doc = await openDoc(data);
  try {
    const [outline, meta] = await Promise.all([
      doc.getOutline(),
      doc.getMetadata().catch(() => null),
    ]);
    const info: PdfInfo = {
      pageCount: doc.numPages,
      outline: outline && outline.length > 0 ? await walkOutline(doc, outline) : [],
    };
    const md = (meta as { info?: { Title?: string; Author?: string } } | null)?.info;
    if (md?.Title) info.title = md.Title;
    if (md?.Author) info.author = md.Author;
    return info;
  } finally {
    void doc.destroy();
  }
}

/** Render one page to a PNG data URL (the cover, thumbnails, vision input). */
export async function renderPdfPage(
  data: ArrayBuffer,
  pageNumber: number,
  scale = 1.5,
): Promise<string> {
  const doc = await openDoc(data);
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d context unavailable');
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/png');
  } finally {
    void doc.destroy();
  }
}

/** One lazy document per open Page View, reused by zoom renders only. */
export function createPdfZoomRenderer(data: ArrayBuffer) {
  let documentPromise: ReturnType<typeof openDoc> | undefined;
  let disposed = false;
  return {
    async render(pageNumber: number, quality: number, signal: AbortSignal): Promise<Blob | null> {
      if (signal.aborted || disposed) return null;
      const doc = await (documentPromise ??= openDoc(data));
      if (signal.aborted || disposed) return null;
      const page = await doc.getPage(pageNumber);
      if (signal.aborted || disposed) return null;
      const base = page.getViewport({ scale: 1 });
      const scale = pdfZoomRasterScale(base.width, base.height, quality);
      // No reason to draw again if the budget cannot improve on the base raster.
      if (scale <= 1.5) return null;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const render = page.render({ canvasContext: ctx, viewport });
      const cancel = () => render.cancel();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        await render.promise;
        if (signal.aborted || disposed) return null;
        return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      } finally {
        signal.removeEventListener('abort', cancel);
        canvas.width = canvas.height = 0;
      }
    },
    dispose() {
      disposed = true;
      void documentPromise?.then(doc => doc.destroy()).catch(() => {});
    },
  };
}

/**
 * Convert one rendered page image to markdown via DeepSeek Vision. Used by
 * the PDF reader when a page thumbnail is tapped. Results are cached
 * server-side by the /vision endpoint.
 */
export async function pdfPageToMarkdown(
  dataUrl: string,
  opts?: { fresh?: boolean; identity?: PdfOcrIdentity; prompt?: string; background?: () => boolean },
): Promise<string> {
  // Downscale the rendered page before /vision to cap token usage.
  const payload = await downscaleImage(dataUrl);
  if (opts?.background && !opts.background()) return '';
  log('[LP Web] pdf page → markdown', { chars: dataUrl.length, downscaled: payload.length });
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new DOMException('Browser is offline', 'OfflineModeError');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await (opts?.identity ? authenticatedFetch : fetch)(`${PYTHON_API_URL}/vision${opts?.background ? "/pdf" : ""}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: payload,
        ...opts?.identity,
        // Shared Vision-OCR prompt (also used by the image reader) so the PDF
        // page-to-markdown path never drifts from the image OCR prompt.
        prompt: opts?.prompt ?? IMAGE_OCR_PROMPT,
        // Re-recognize: ask again and replace the cached answer, so the
        // corrected page/image stays corrected on the next open.
        ...(opts?.fresh ? { refresh: true } : {}),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { response?: string };
    log('[LP Web] pdf page → markdown', { chars: data.response?.length ?? 0 });
    return data.response ?? '';
  } catch (err) {
    if (controller.signal.aborted) throw new DOMException('PDF OCR timed out', 'TimeoutError');
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}


export async function lookupPage(identity: PdfOcrIdentity, prompt = IMAGE_OCR_PROMPT) {
  if (!getAuthTokens().accessToken) throw new Error('PDF lookup needs a session');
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
    log('[LP Web] PDF server cache', { page: identity.pdf_page, hit: md !== null });
    return md;
  } finally {
    clearTimeout(timeout);
  }
}

/** Current-page text only: no raster or upload, and independent of word-mark geometry. */
export async function readPdfEmbeddedText(data: ArrayBuffer, pageNumber: number): Promise<string> {
  const doc = await openDoc(data);
  try {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    return content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
  } finally {
    void doc.destroy();
  }
}

/** Local embedded text and geometry only: never renders or uploads an image. */
export async function readPdfPageWords(data: ArrayBuffer, pageNumber: number, locale: string): Promise<PdfPageWordMap> {
  const doc = await openDoc(data);
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.5 });
    const content = await page.getTextContent();
    const canvas = document.createElement('canvas').getContext('2d');
    const runs: PdfTextRun[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const style = content.styles[item.fontName];
      const [a, b, c, d, left, baseline] = pdfjs.Util.transform(viewport.transform, item.transform) as [number, number, number, number, number, number];
      const em = Math.hypot(c, d);
      const ascent = style?.ascent ?? (style?.descent != null ? 1 + style.descent : 0.82);
      const canPosition = item.dir === 'ltr' && !style?.vertical && a > 0 && Math.abs(b) < a * 0.08 && em > 0;
      const font = style?.fontFamily || 'sans-serif';
      runs.push({
        text: item.str,
        endOfLine: item.hasEOL,
        bounds: canPosition ? {
          x: left / viewport.width, y: (baseline - em * ascent) / viewport.height,
          width: item.width * viewport.scale / viewport.width, height: em / viewport.height,
        } : null,
        measure: (text) => {
          if (!canvas) return [...text].length;
          canvas.font = em + 'px ' + font;
          return canvas.measureText(text).width;
        },
      });
    }
    return buildPdfPageWordMap(runs, locale);
  } finally {
    void doc.destroy();
  }
}

export async function pdfBibliographicInfo(data: ArrayBuffer): Promise<{ bookTitle?: string; author?: string; pdfPageCount: number }> {
  const doc = await openDoc(data);
  try {
    const info = (await doc.getMetadata().catch(() => null))?.info as { Title?: string; Author?: string } | undefined;
    return { bookTitle: info?.Title?.trim() || undefined, author: info?.Author?.trim() || undefined, pdfPageCount: doc.numPages };
  } finally { void doc.destroy(); }
}
