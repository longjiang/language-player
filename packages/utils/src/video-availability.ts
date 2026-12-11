/**
 * Cover-image availability — hide video cards whose YouTube thumbnail no
 * longer exists (SPEC-138).
 *
 * A video that was deleted, made private or blocked keeps its metadata in our
 * catalogue, but YouTube stops serving its covers: every `img.youtube.com` /
 * `i.ytimg.com` size for the id answers **HTTP 404** with the same 120×90 grey
 * "…" placeholder. Measured 2026-12-11 for `FP5lo-on62g` — all five sizes
 * (`default`, `mqdefault`, `hqdefault`, `sddefault`, `maxresdefault`) returned
 * the same 1,097-byte body, one sha256.
 *
 * Asking for the cover image's status is therefore a free availability probe:
 * it costs no YouTube Data API quota, unlike the backend's batched
 * `videos.list` vetting (SPEC-098), and it works from the same URL the card
 * already renders.
 *
 * **Fail-open is deliberate.** Only an explicit 404/410 hides a card. A
 * timeout, an offline device, a blocked host (mainland China, ADR-0046), a 403
 * or a 5xx is `unknown` and the card stays — a feed must never empty itself
 * because the network is bad or the probe was rate-limited.
 */

/** What a cover-image probe established. */
export type CoverAvailability = 'available' | 'unavailable' | 'unknown';

/** Per-probe ceiling. A slower probe is `unknown` (kept). */
export const COVER_PROBE_TIMEOUT_MS = 2500;

/**
 * Ceiling for one `filterVideosWithAvailableCovers` call. Whatever is still
 * unresolved when it elapses is kept, so a page never waits on a dead network.
 */
export const COVER_PROBE_BUDGET_MS = 3000;

/** How many probes may be in flight for one page. */
export const COVER_PROBE_CONCURRENCY = 6;

export interface CoverProbeOptions {
  /** Injectable for tests; defaults to the platform `fetch`. */
  fetchImpl?: typeof fetch;
  /**
   * `HEAD` (default) keeps the probe to headers. `GET` is for hosts that
   * refuse HEAD; the body is cancelled as soon as the status is read.
   */
  method?: 'HEAD' | 'GET';
  /** Per-probe ceiling; defaults to `COVER_PROBE_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Caller cancellation (e.g. a screen unmounting). Never fails closed. */
  signal?: AbortSignal;
}

/**
 * Ask one cover-image URL whether YouTube still serves it.
 *
 * `2xx` is available, `404`/`410` is unavailable (the video is gone), and
 * everything else — including a thrown request or a timeout — is unknown.
 */
export async function probeCoverAvailability(
  url: string,
  options: CoverProbeOptions = {},
): Promise<CoverAvailability> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const method = options.method ?? 'HEAD';
  const timeoutMs = options.timeoutMs ?? COVER_PROBE_TIMEOUT_MS;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  options.signal?.addEventListener('abort', forwardAbort);
  // An already-aborted caller never fires `addEventListener`.
  if (options.signal?.aborted) controller.abort();

  try {
    const res = await fetchImpl(url, { method, signal: controller.signal });

    // A GET probe must not leave the image body streaming.
    if (method !== 'HEAD' && res.body) {
      try {
        await res.body.cancel();
      } catch {
        // Cancellation is best-effort; the status is already in hand.
      }
    }

    if (res.status >= 200 && res.status < 300) return 'available';
    // 410 Gone is the semantically-correct sibling YouTube occasionally uses.
    if (res.status === 404 || res.status === 410) return 'unavailable';
    return 'unknown';
  } catch {
    // Timeout, abort, DNS failure, blocked host, refused connection.
    return 'unknown';
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}

// ── Session cache ───────────────────────────────────────────────────────────

/**
 * Verdicts for this session, keyed by YouTube id. Only settled answers are
 * cached: `unknown` is never remembered, so the next page load retries it
 * rather than honouring a transient failure forever.
 */
const coverVerdicts = new Map<string, Exclude<CoverAvailability, 'unknown'>>();

/** The cached verdict for a video id (`unknown` when it has not been probed). */
export function getCachedCoverAvailability(youtubeId: string): CoverAvailability {
  return coverVerdicts.get(youtubeId) ?? 'unknown';
}

/** Record a settled verdict. `unknown` is ignored — see `coverVerdicts`. */
export function rememberCoverAvailability(
  youtubeId: string,
  availability: CoverAvailability,
): void {
  if (availability === 'unknown' || !youtubeId) return;
  coverVerdicts.set(youtubeId, availability);
}

/** Drop every cached verdict. Used by tests; harmless in production. */
export function clearCoverAvailabilityCache(): void {
  coverVerdicts.clear();
}

// ── Page filter ─────────────────────────────────────────────────────────────

export interface CoverFilterOptions extends CoverProbeOptions {
  /** Builds the cover-image URL for a YouTube id (platform-specific host). */
  coverUrl: (youtubeId: string) => string;
  /** Probes in flight; defaults to `COVER_PROBE_CONCURRENCY`. */
  concurrency?: number;
  /** Whole-call ceiling; defaults to `COVER_PROBE_BUDGET_MS`. */
  budgetMs?: number;
  /** Called once per video confirmed unavailable, so the app can log it. */
  onUnavailable?: (youtubeId: string, coverUrl: string) => void;
}

/**
 * Return the videos whose cover images YouTube still serves, preserving order.
 *
 * Call this once per fetched page, before the page reaches the grid (SPEC-138
 * § Hide timing): the caller's own loading state covers the probes, so no card
 * is ever painted and then removed. Anything unresolved when the budget runs
 * out is kept — see the fail-open note at the top of this file.
 */
export async function filterVideosWithAvailableCovers<T extends { youtube_id: string }>(
  videos: T[],
  options: CoverFilterOptions,
): Promise<T[]> {
  if (videos.length === 0) return videos;

  const {
    coverUrl,
    concurrency = COVER_PROBE_CONCURRENCY,
    budgetMs = COVER_PROBE_BUDGET_MS,
    onUnavailable,
  } = options;

  // Only ids without a settled verdict need a request, and only once per page.
  const pendingIds: string[] = [];
  const queued = new Set<string>();
  for (const video of videos) {
    const id = video.youtube_id;
    if (!id || queued.has(id)) continue;
    queued.add(id);
    if (getCachedCoverAvailability(id) === 'unknown') pendingIds.push(id);
  }

  if (pendingIds.length > 0) {
    const controller = new AbortController();
    const budgetTimer = setTimeout(() => controller.abort(), budgetMs);
    const forwardAbort = () => controller.abort();
    options.signal?.addEventListener('abort', forwardAbort);
    if (options.signal?.aborted) controller.abort();

    let nextIndex = 0;
    const worker = async (): Promise<void> => {
      while (nextIndex < pendingIds.length && !controller.signal.aborted) {
        const youtubeId = pendingIds[nextIndex++]!;
        const url = coverUrl(youtubeId);
        const availability = await probeCoverAvailability(url, {
          ...options,
          signal: controller.signal,
        });
        rememberCoverAvailability(youtubeId, availability);
        if (availability === 'unavailable') onUnavailable?.(youtubeId, url);
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(concurrency, pendingIds.length) }, () => worker()),
      );
    } finally {
      clearTimeout(budgetTimer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }

  return videos.filter(
    (video) => getCachedCoverAvailability(video.youtube_id) !== 'unavailable',
  );
}
