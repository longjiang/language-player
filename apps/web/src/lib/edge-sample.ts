import type { NextRequest, NextResponse } from 'next/server';
import { createLogger } from '@langplayer/utils';
import { getLogLevel, setLogLevel } from './logger';
import { isStaticFileRequest } from './static-file-path';

const category = 'edge-sample';
const logger = createLogger('[LP Web]', category);
const start = Date.parse(process.env.NEXT_PUBLIC_EDGE_SAMPLE_START ?? '');
const end = start + 7 * 86_400_000;
// Enable only this server-side category. Respect the global off switch below.
if (Number.isFinite(start)) setLogLevel(3, category);

// Return only constants. Never emit input strings, including arbitrary path segments.
function classify(path: string) {
  if (isStaticFileRequest(path)) {
    const asset = ['img', 'fonts', 'avatars', 'mock-apps', '.well-known']
      .find(dir => path.startsWith('/' + dir + '/')) ?? 'other';
    return { route: 'static', asset };
  }
  const [, root, , page] = path.split('/', 4);
  const route = path === '/' ? 'home' :
    ['auth', 'login', 'register', 'language-select', 'docs', 'robots.txt', 'sitemap.xml']
      .find(name => name === root) ??
    ['watch', 'explore', 'search', 'dictionary', 'review', 'saved-words', 'reader',
      'live-tv', 'watch-history', 'channel', 'channels', 'settings']
      .find(name => name === page) ?? 'other';
  return { route, asset: 'none' };
}

function agentClass(ua: string) {
  if (!ua) return 'unknown';
  if (/googlebot|bingbot/i.test(ua)) return 'search-bot';
  if (/bot|crawler|spider|slurp|headless/i.test(ua)) return 'automation';
  if (/curl|wget|python-requests|httpclient/i.test(ua)) return 'tool';
  return /Mozilla\//i.test(ua) ? 'browser-like' : 'unknown';
}

export function sampleEdgeRequest(req: NextRequest, response: NextResponse) {
  const now = Date.now();
  if (!(now >= start && now < end) || !getLogLevel() ||
      req.nextUrl.hostname !== 'languageplayer.io' || Math.random() >= 0.01) return;
  try {
    const h = req.headers;
    const kind = h.get('rsc') === '1' || req.nextUrl.searchParams.has('_rsc') ? 'rsc' :
      h.get('sec-fetch-dest') === 'document' || h.get('accept')?.includes('text/html') ? 'document' : 'other';
    const prefetch = h.has('next-router-prefetch') || h.has('next-router-segment-prefetch') ||
      [h.get('purpose'), h.get('sec-purpose')].some(value => value?.includes('prefetch'));
    const decision = response.headers.has('x-middleware-rewrite') ? 'rewrite' :
      response.headers.has('location') ? 'redirect' : 'pass';
    logger.log(JSON.stringify({
      ...classify(req.nextUrl.pathname), kind, prefetch, agent: agentClass(h.get('user-agent') ?? ''), decision,
    }));
  } catch {
    // Diagnostics must never disrupt routing. Do not log errors containing request data.
  }
}
