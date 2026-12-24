/**
 * Typed JS surface for the local `PdfRender` module (ADR-0061).
 *
 * Native shape (`AsyncFunction`s):
 *   open(uri)   → { pageCount, title, outline }   — page indices 0-based
 *   render(uri, page, options)                    — 0-based page index
 *   close(uri)  → void
 *
 * The native side is 0-based because both platform APIs are (PDFKit `page(at:)`,
 * `PdfRenderer.openPage(index)`); this wrapper exposes **1-based** pages so the
 * EPUB/PDF reader speaks the same numbers as the web reader and `msg.pdf_page`
 * ("Page {page}").
 *
 * The module only exists in a build compiled from this repo (development builds,
 * TestFlight, App Store, Play). Expo Go has no such module, so every caller must
 * check `isPdfRenderAvailable()` first and hide PDF features when it is false.
 */
import { requireOptionalNativeModule } from 'expo-modules-core';

/** One PDF outline (bookmark) entry. `page` is 1-based. */
export interface PdfOutlineNode {
  title: string;
  page: number;
  children?: PdfOutlineNode[];
}

/** Page count + outline + metadata title, as `open()` reports it. */
export interface PdfInfo {
  pageCount: number;
  /** PDF metadata title when the document carries one; the reader still shows the file name. */
  title: string | null;
  author?: string | null;
  outline: PdfOutlineNode[];
}

export interface PdfRenderOptions {
  /** Pixels per PDF point when `maxDimension` is not given. Default 1 (72 dpi). */
  scale?: number;
  /**
   * Cap the rendered long edge in pixels. Takes precedence over `scale` and is
   * the OCR payload control: a page rendered at 1600 stays under the production
   * `/vision` body ceiling (SPEC-090). Default 0 = no cap.
   */
  maxDimension?: number;
  /** Output encoding. JPEG keeps a text page well under the payload budget. Default 'jpeg'. */
  format?: 'jpeg' | 'png';
  /** JPEG quality 1-100 (ignored for PNG). Default 80. */
  quality?: number;
}

export interface PdfRenderResult {
  /** `file://` URI in the app's cache/temporary directory. Delete with `closePdf()`. */
  uri: string;
  width: number;
  height: number;
}

export interface PdfEmbeddedWord {
  word: string;
  text: string;
  /** UTF-16 offset into the PDFKit page string. */
  offset: number;
  bounds: { x: number; y: number; width: number; height: number };
}

export interface PdfPageTextSpan {
  start: number;
  end: number;
}

export interface PdfEmbeddedRange {
  phrase: string;
  text: string;
  offset: number;
  bounds: PdfEmbeddedWord['bounds'][];
}

/** The native module's own shape (0-based, no conversion). */
interface NativePdfRenderModule {
  open(uri: string): Promise<{
    pageCount: number;
    title: string | null;
  author?: string | null;
    outline: { title: string; page: number; children?: unknown[] }[];
  }>;
  render(uri: string, page: number, options?: PdfRenderOptions): Promise<PdfRenderResult>;
  close(uri: string): Promise<void>;
  supportsTextRange?: boolean;
  supportsWordMarks?: boolean;
  markablePageText?(uri: string, page: number): Promise<string | null>;
  textSpanBounds?(uri: string, page: number, spans: PdfPageTextSpan[]): Promise<PdfEmbeddedWord['bounds'][]>;
  rangeAtPoints?(uri: string, page: number, x1: number, y1: number, x2: number, y2: number): Promise<PdfEmbeddedRange | null>;
  wordAtPoint?(uri: string, page: number, x: number, y: number): Promise<PdfEmbeddedWord | null>;
}

const native = requireOptionalNativeModule<NativePdfRenderModule>('PdfRender');

/** True when this build contains the native renderer (i.e. it is not Expo Go). */
export function isPdfRenderAvailable(): boolean {
  return native != null;
}

/** Convert a native outline tree (0-based pages) into the app's 1-based shape. */
function toOutline(
  nodes: { title: string; page: number; children?: unknown[] }[] | undefined,
): PdfOutlineNode[] {
  if (!nodes?.length) return [];
  return nodes.map((node) => {
    const children = toOutline(node.children as { title: string; page: number; children?: unknown[] }[] | undefined);
    return {
      title: node.title,
      page: node.page + 1,
      ...(children.length > 0 ? { children } : {}),
    };
  });
}

/** Open a PDF once per reading session. Throws on an unreadable or encrypted file. */
export async function openPdf(uri: string): Promise<PdfInfo> {
  if (!native) throw new Error('PdfRender native module is not available in this build');
  const info = await native.open(uri);
  return {
    pageCount: info.pageCount,
    title: info.title,
    author: info.author ?? null,
    outline: toOutline(info.outline),
  };
}

/** Render one page (1-based) to a file in the cache directory. */
export async function renderPdfPage(
  uri: string,
  page: number,
  options?: PdfRenderOptions,
): Promise<PdfRenderResult> {
  if (!native) throw new Error('PdfRender native module is not available in this build');
  if (!Number.isInteger(page) || page < 1) {
    throw new Error(`renderPdfPage expects a 1-based page number, got ${String(page)}`);
  }
  return native.render(uri, page - 1, options);
}

/** Release the document handle and delete the files rendered for it. */
export async function closePdf(uri: string): Promise<void> {
  await native?.close(uri);
}


/** Optional native method for supported platforms; older bundles need no shim. */
export function canLookupPdfWord(): boolean {
  return typeof native?.wordAtPoint === 'function';
}

export async function lookupPdfWord(uri: string, page: number, point: { x: number; y: number }) {
  return native?.wordAtPoint?.(uri, page - 1, point.x, point.y) ?? null;
}

export function canSelectPdfRange(): boolean {
  return native?.supportsTextRange === true && typeof native.rangeAtPoints === 'function';
}

export async function selectPdfRange(uri: string, page: number, start: { x: number; y: number }, end: { x: number; y: number }) {
  return native?.rangeAtPoints?.(uri, page - 1, start.x, start.y, end.x, end.y) ?? null;
}

/** Optional, local-only geometry; older builds and scans return no marks. */
export function canMarkPdfWords(): boolean {
  return native?.supportsWordMarks !== false && typeof native?.markablePageText === 'function'
    && typeof native.textSpanBounds === 'function';
}

export async function getMarkablePdfPageText(uri: string, page: number) {
  return native?.markablePageText?.(uri, page - 1) ?? null;
}

export async function getPdfPageTextSpanBounds(uri: string, page: number, spans: PdfPageTextSpan[]) {
  return native?.textSpanBounds?.(uri, page - 1, spans) ?? [];
}
