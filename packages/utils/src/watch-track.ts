import { PRODUCT_VERSION, type SubtitleSyncedLine } from '@langplayer/shared';

type WatchRequest = (url: string, init: RequestInit) => Promise<Response>;

export interface WatchTrack {
  lines: SubtitleSyncedLine[];
  full: boolean;
  limited: boolean;
  generated: boolean;
  batch: (action: 'translate' | 'clean', offset: number, count: number,
    signal: AbortSignal, l1?: string) => Promise<Response>;
}

/** Bind subsequent batches to this revision. Never send caller-supplied caption text. */
export async function loadWatchTrack(
  request: WatchRequest, base: string, video: string, l2: string,
  viewer: string | undefined, platform: 'web' | 'ios' | 'android' | 'mobile', signal: AbortSignal,
): Promise<WatchTrack> {
  const full = !!viewer;
  const scope = full ? 'full' : 'preview';
  const post = (action: string, fields: object, cancel: AbortSignal) =>
    request(base + '/watch/' + action, {
      method: 'POST', headers: {
        'Content-Type': 'application/json',
        'X-LP-Client': platform,
        'X-LP-Version': PRODUCT_VERSION,
      },
      cache: 'no-store', signal: cancel,
      body: JSON.stringify({ video, l2, scope, viewer, ...fields }),
    });
  const res = await post('transcript', { normalize: platform !== 'web' }, signal);
  if (!res.ok) throw new Error('Watch transcript unavailable');
  const data = await res.json();
  if (data.scope !== scope || !Array.isArray(data.lines) || !data.revision ||
      (!full && data.lines.length > 10)) throw new Error('Invalid watch track');
  const lines: SubtitleSyncedLine[] = data.lines;
  return {
    lines, full, limited: !full && data.limited === true, generated: data.isGenerated === true,
    batch(action, offset, count, cancel, l1) {
      if (signal.aborted || cancel.aborted || offset < 0 || count < 1 || offset + count > lines.length) {
        throw new Error('Inactive watch range');
      }
      return post(action, { revision: data.revision, offset, count, l1 }, cancel);
    },
  };
}
