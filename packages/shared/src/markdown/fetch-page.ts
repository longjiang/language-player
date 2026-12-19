/**
 * Shared web-reader fetch helper (SPEC-087 §2 "one shared pipeline").
 *
 * Both apps load a web article identically: fetch the page through the Flask
 * `/proxy` endpoint (which validates the URL, sends browser headers, detects
 * anti-bot challenge pages and falls back to a rendering reader service — see
 * ADR-0052) and return the text plus its format. This is the ONLY place the
 * reader fetch is defined so the two platforms can never diverge.
 *
 * `text/markdown` in the response means the server already converted the page
 * (reader-service fallback): clients must NOT run it through the HTML
 * converter. Empty content is an error, never a blank reader.
 *
 * Pure platform-agnostic: uses the standard `fetch`/`encodeURIComponent`
 * globals available in both the browser (web) and React Native (mobile).
 */

import { htmlToMarkdown } from './html-to-markdown';

export type ReaderPageFormat = 'html' | 'markdown';

/** One site-navigation heading extracted from the raw HTML before cleanup. */
export interface ReaderNavigationItem {
  /** Original heading level (1–6); used for nesting/indent. */
  level: number;
  text: string;
  /** Absolute external URL, or `#fragment` for an in-page anchor. */
  href?: string;
  /** Visible text of the raw-HTML anchor target; used to find its cleaned block. */
  anchorText?: string;
}

export interface ReaderPage {
  /** Raw response text — HTML, or markdown when `format === 'markdown'`. */
  text: string;
  format: ReaderPageFormat;
  /** Removed site-navigation headings, kept separately from article content. */
  navigation?: ReaderNavigationItem[];
}

/**
 * A page that could not be read. `reason` is the backend's machine-readable
 * cause (`blocked`, `empty`, `invalid_url`, `not_found`, `timeout`, …) so the
 * UI can show a specific, localized message instead of a raw `HTTP 403`.
 */
export class ReaderFetchError extends Error {
  /** HTTP status the backend (or the target site) answered with. */
  readonly status: number;
  readonly reason?: string;

  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.name = 'ReaderFetchError';
    this.status = status;
    this.reason = reason;
  }
}

/** Fetch a remote web page through the Flask `/proxy` endpoint.
 *  `apiBase` is the app's `PYTHON_API_URL`. */
export async function fetchReaderPage(url: string, apiBase: string, signal?: AbortSignal): Promise<ReaderPage> {
  const requestUrl = `${apiBase}/proxy?url=${encodeURIComponent(url)}&meta=1`;
  const res = signal ? await fetch(requestUrl, { signal }) : await fetch(requestUrl);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { reason?: unknown; status?: unknown }
      | null;
    const reason = typeof body?.reason === 'string' ? body.reason : undefined;
    const upstream = typeof body?.status === 'number' ? body.status : res.status;
    throw new ReaderFetchError(`HTTP ${res.status}`, upstream, reason);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const data = (await res.json()) as {
      content?: unknown;
      format?: unknown;
      navigation?: unknown;
    };
    if (
      typeof data?.content !== 'string'
      || (data.format !== 'html' && data.format !== 'markdown')
    ) {
      throw new ReaderFetchError('Invalid reader response', res.status, 'invalid_response');
    }
    const navigation = Array.isArray(data.navigation)
      ? data.navigation.filter((item): item is ReaderNavigationItem => (
          Boolean(item)
          && typeof item === 'object'
          && typeof (item as ReaderNavigationItem).level === 'number'
          && typeof (item as ReaderNavigationItem).text === 'string'
        )).map((item) => ({
          level: item.level,
          text: item.text,
          ...(typeof item.href === 'string' ? { href: item.href } : {}),
          ...(typeof item.anchorText === 'string' ? { anchorText: item.anchorText } : {}),
        }))
      : [];
    return { text: data.content, format: data.format, navigation };
  }
  return {
    text: await res.text(),
    format: contentType.includes('markdown') ? 'markdown' : 'html',
  };
}

/**
 * Turn a fetched page into the markdown the reader parses.
 *
 * HTML goes through the shared converter; a markdown response (server-side
 * Trafilatura cleaning or a hosted fallback) is passed through untouched
 * (converting it as HTML would destroy it). A page with no readable text
 * throws instead of rendering an empty reader (ADR-0052, ADR-0066).
 */
export function readerPageMarkdown(page: ReaderPage, url: string): string {
  const md = page.format === 'markdown' ? page.text : htmlToMarkdown(page.text, url);
  if (!md.trim()) {
    throw new ReaderFetchError('The page has no readable text', 200, 'empty');
  }
  return md;
}

/**
 * Translation key for a reader load failure. Kept in the shared package so
 * web and mobile map the backend's reasons the same way.
 */
export function readerErrorKey(e: unknown): string {
  if (e instanceof ReaderFetchError) {
    if (e.reason === 'empty') return 'msg.page_has_no_readable_text';
    if (e.reason === 'blocked') return 'msg.site_blocks_reading';
    if (e.status === 403 || e.status === 429) return 'msg.site_blocks_reading';
  }
  return 'msg.failed_to_load_url';
}
