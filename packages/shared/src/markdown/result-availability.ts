import { fetchReaderPage, readerPageMarkdown, ReaderFetchError, type ReaderPage } from './fetch-page';

export type ReaderAvailability = 'checking' | 'readable' | 'unavailable' | 'unknown';
type CompletedCheck = Exclude<ReaderAvailability, 'checking'>;
export const READER_PREFLIGHT_COUNT = 3;
const LIST_DEADLINE_MS = 1200;
const VISIBLE_DELAY_MS = 250;
const REQUEST_LIMIT_MS = 18_000;
const MAX_ACTIVE = 3;
const MAX_SAVED_PAGES = 4;
const MAX_RECENT_CHECKS = 100;
const CONFIRMED_TTL_MS = 15 * 60_000;
const INCONCLUSIVE_TTL_MS = 30_000;
const MAX_SAVED_CHARS = 400_000;

/** One short-lived checker per search screen. A probe never records a visit. */
export class ReaderResultChecks {
  private status = new Map<string, ReaderAvailability>();
  private articles = new Map<string, ReaderPage>();
  private recent = new Map<string, { state: CompletedCheck; expires: number }>();
  private active = new Map<string, AbortController>();
  private visibleSince = new Map<string, number>();
  private scheduled?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly apiBase: string,
    private readonly publish: (snapshot: ReadonlyMap<string, ReaderAvailability>) => void,
  ) {}

  private update(url: string, state: ReaderAvailability) {
    this.status.set(url, state);
    this.publish(new Map(this.status));
  }

  reset(notify = true) {
    for (const controller of this.active.values()) controller.abort();
    this.active.clear();
    this.status.clear();
    this.visibleSince.clear();
    clearTimeout(this.scheduled);
    if (notify) this.publish(new Map());
  }

  private cached(url: string): CompletedCheck | undefined {
    const entry = this.recent.get(url);
    if (entry && entry.expires > Date.now()) return entry.state;
    this.recent.delete(url);
    this.articles.delete(url);
    return undefined;
  }

  private complete(url: string, state: CompletedCheck) {
    this.recent.delete(url);
    this.recent.set(url, {
      state,
      expires: Date.now() + (state === 'unknown' ? INCONCLUSIVE_TTL_MS : CONFIRMED_TTL_MS),
    });
    if (this.recent.size > MAX_RECENT_CHECKS) {
      const oldest = this.recent.keys().next().value;
      if (oldest !== undefined) {
        this.recent.delete(oldest);
        this.articles.delete(oldest);
      }
    }
    this.update(url, state);
  }

  page(url: string): ReaderPage | undefined {
    return this.cached(url) === 'readable' ? this.articles.get(url) : undefined;
  }

  async preflight(urls: readonly string[]): Promise<void> {
    for (const url of urls) {
      const state = this.cached(url);
      if (state) this.status.set(url, state);
    }
    if (this.status.size) this.publish(new Map(this.status));
    const checks = [...new Set(urls.slice(0, READER_PREFLIGHT_COUNT))].map(url => this.check(url));
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all(checks),
        new Promise<void>(resolve => { deadline = setTimeout(resolve, LIST_DEADLINE_MS); }),
      ]);
    } finally {
      clearTimeout(deadline);
    }
  }

  viewport(urls: readonly string[]) {
    const now = Date.now();
    const next = new Map(urls.map(url => [url, this.visibleSince.get(url) ?? now]));
    this.visibleSince = next;
    this.drain();
  }

  private drain() {
    clearTimeout(this.scheduled);
    if (this.active.size >= MAX_ACTIVE) return;
    const now = Date.now();
    let wait = Infinity;
    for (const [url, since] of this.visibleSince) {
      if (this.status.has(url)) continue;
      if (this.active.size >= MAX_ACTIVE) break;
      const remaining = VISIBLE_DELAY_MS - (now - since);
      if (remaining <= 0) void this.check(url);
      else wait = Math.min(wait, remaining);
    }
    if (Number.isFinite(wait) && this.active.size < MAX_ACTIVE) {
      this.scheduled = setTimeout(() => this.drain(), wait);
    }
  }

  private async check(url: string) {
    if (this.status.has(url) || this.active.size >= MAX_ACTIVE) return;
    const controller = new AbortController();
    this.active.set(url, controller);
    this.update(url, 'checking');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const page = await Promise.race([
        fetchReaderPage(url, this.apiBase, controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('Reader result check timed out'));
          }, REQUEST_LIMIT_MS);
        }),
      ]);
      readerPageMarkdown(page, url);
      if (this.active.get(url) !== controller) return;
      if (page.text.length + (page.navigation ?? []).reduce(
        (total, item) => total + item.text.length + (item.href?.length ?? 0) + (item.anchorText?.length ?? 0), 0,
      ) <= MAX_SAVED_CHARS) {
        this.articles.set(url, page);
        if (this.articles.size > MAX_SAVED_PAGES) {
          const oldest = this.articles.keys().next().value;
          if (oldest !== undefined) this.articles.delete(oldest);
        }
      }
      this.complete(url, 'readable');
    } catch (error) {
      if (this.active.get(url) !== controller) return;
      const unavailable = error instanceof ReaderFetchError &&
        (error.reason === 'blocked' || error.reason === 'empty' || error.reason === 'not_found');
      this.complete(url, unavailable ? 'unavailable' : 'unknown');
    } finally {
      clearTimeout(timer);
      if (this.active.get(url) === controller) {
        this.active.delete(url);
        this.drain();
      }
    }
  }
}
