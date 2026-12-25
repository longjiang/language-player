/** SPEC-153: extension capture, safe browser destinations and cue hints. */
import type { SavedSourceV1, SavedWordContext, SavedSourceProvider } from '@langplayer/shared';
import {
  canonicalSavedSourceUrl, createSavedWordSource, describeSavedWordSource, detectSavedSourceProvider,
} from '@langplayer/shared';
import { languagePlayerPath } from './web-links';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
function youtubeId(raw: string | undefined): string | undefined {
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return;
    const host = url.hostname.toLowerCase();
    let id: string | null = null;
    if (host === 'youtu.be') {
      id = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] ?? null;
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else id = /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] ?? null;
    }
    return id && VIDEO_ID.test(id) ? id : undefined;
  } catch { return; }
}

export function extensionMediaId(raw: string, provider: SavedSourceProvider): string | undefined {
  const canonical = canonicalSavedSourceUrl(raw, provider);
  if (!canonical || detectSavedSourceProvider(canonical) !== provider) return;
  const parsed = new URL(canonical);
  const mediaPath = provider === 'netflix' ? /^\/(?:watch|title)\/(\d+)\/?$/
    : provider === 'prime-video' ? /\/(?:detail|gp\/video(?:\/(?:detail|watch))?|video\/(?:detail|watch)|dp)\/([A-Za-z0-9_-]+)(?:\/|$)/i
    : /\/(?:video(?:\/watch)?|play|watch)\/([A-Za-z0-9_-]+)(?:\/|$)/i;
  return mediaPath.exec(parsed.pathname)?.[1];
}

interface CaptureInput {
  form: string; text?: string; pageUrl?: string; pageTitle?: string;
  videoTitle?: string; cueStartTime?: number; cueEndTime?: number;
  videoContext?: boolean; generatedContext?: boolean;
}
const validTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 86400 * 7;
function finiteCue(start?: number, end?: number): SavedSourceV1['location'] {
  if (!validTime(start)) return;
  const startMs = Math.round(start * 1000);
  return { kind: 'cue', startMs, ...(validTime(end) && end >= start ? { endMs: Math.round(end * 1000) } : {}) };
}
export function captureExtensionContext(input: CaptureInput): SavedWordContext {
  const { form, text, pageUrl, pageTitle, videoTitle, videoContext, generatedContext } = input;
  const base: SavedWordContext = { form, text: text?.trim() || form };
  // A browser title can be a URL; do not persist its private path or query.
  const title = (videoTitle || pageTitle || '').trim().replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/https?:\/\/[^\s<>]+/gi,raw=>{try{return new URL(raw).hostname;}catch{return '';}}).slice(0,300);
  const make = (resource: SavedSourceV1['resource'], location?: SavedSourceV1['location']): SavedSourceV1 | undefined =>
    createSavedWordSource({ version: 1, title: title || (resource.kind === 'other' ? 'Text' : resource.kind === 'youtube' || resource.kind === 'external-video' ? 'Video' : 'Web page'), capturedVia: 'extension', resource, ...(location ? { location } : {}) });
  if (generatedContext) {
    const source = createSavedWordSource({ version: 1, title: 'Text', capturedVia: 'extension', resource: { kind: 'other', category: 'generated' } });
    return { ...base, text:base.text.length<=1000?base.text:form, ...(source ? { source } : {}) };
  }
  // Only the actual transcript request establishes video provenance. A word
  // tapped on a page that happens to host a movie is still page text.
  const isVideo = videoContext === true || (videoContext === undefined && (!!videoTitle || validTime(input.cueStartTime)));
  if (isVideo) {
    const location = finiteCue(input.cueStartTime, input.cueEndTime);
    const id = youtubeId(pageUrl);
    const provider = pageUrl ? detectSavedSourceProvider(pageUrl) : undefined;
    const canonical = provider && pageUrl ? canonicalSavedSourceUrl(pageUrl, provider) : null;
    let source: SavedSourceV1 | undefined;
    if (id) {
      source = make({ kind: 'youtube', videoId: id }, location);
    } else if (provider && canonical) {
      const mediaId = extensionMediaId(canonical, provider);
      source = make({ kind: 'external-video', provider, url: canonical, ...(mediaId ? { mediaId } : {}) }, location);
    }
    // Existing clients retain video playback/title; non-canonical provider
    // pages stay display-only rather than storing an unsafe or guessed URL.
    return { ...base, videoTitle: title || 'Video', ...(id ? { youtube_id: id } : {}), ...(location?.kind === 'cue' ? { starttime: location.startMs / 1000 } : {}), ...(source ? { source } : {}) };
  }
  const canonical = pageUrl ? canonicalSavedSourceUrl(pageUrl) : null;
  if (canonical) {
    let fragment: string | undefined;
    try {
      const rawHash = pageUrl ? new URL(pageUrl).hash.slice(1) : '';
      if (rawHash && /^[\-\p{L}\p{N}_.:]+$/u.test(rawHash) && !/token|session|password|secret|auth/i.test(rawHash)) fragment = rawHash;
    } catch { /* no locator */ }
    const source = make({ kind: 'web', url: canonical }, fragment ? { kind: 'web', fragment } : undefined);
    if (source) return { ...base, readerKind: 'web', textTitle: title || source.title, source };
  }
  const source = make({ kind: 'other', category: 'unknown' });
  return { ...base, ...(source ? { source } : {}) };
}

/** Capture the actual route at subtitle acquisition, before asynchronous
 * fetches can finish against a different SPA video. Never persist subtitle
 * manifest URLs or their tokens. */
export interface VideoCaptureSnapshot {pageUrl?:string;videoTitle?:string;key?:string}
export function videoCaptureSnapshot(raw:string,title:string):VideoCaptureSnapshot {
  const ctx=captureExtensionContext({form:'',videoContext:true,pageUrl:raw,videoTitle:title});
  const resource=ctx.source?.resource;
  if(resource?.kind==='youtube')return {pageUrl:'https://www.youtube.com/watch?v='+resource.videoId,videoTitle:ctx.videoTitle,key:'youtube:'+resource.videoId};
  if(resource?.kind==='external-video')return {pageUrl:resource.url,videoTitle:ctx.videoTitle,key:resource.provider+':'+(resource.mediaId||resource.url)};
  return {videoTitle:ctx.videoTitle};
}
export function verifiedVideoCaptureSnapshot(snapshot:VideoCaptureSnapshot,currentUrl:string):VideoCaptureSnapshot {
  const current=videoCaptureSnapshot(currentUrl,'');
  return snapshot.key&&current.key===snapshot.key?snapshot:{videoTitle:snapshot.videoTitle};
}

export interface ExtensionSourceDestination {
  url: string;
  cueMs?: number;
  externalVideo?: boolean;
  provider?: SavedSourceProvider;
  mediaId?: string;
}
export function extensionSourceDestination(
  context: SavedWordContext | undefined, l1: string, l2: string,
  wordId: string, timestamp: number | undefined, legacyMatch?: boolean,
): ExtensionSourceDestination | null {
  const info = describeSavedWordSource(context);
  if (!info.showAttribution && !legacyMatch) return null;
  const source = info.source;
  const location = source?.location;
  const cueMs = location?.kind === 'cue' && validTime(location.startMs / 1000)
    ? location.startMs : validTime(context?.starttime) ? Math.round(context.starttime * 1000) : undefined;
  if (info.kind === 'youtube') {
    const id = source?.resource.kind === 'youtube' ? source.resource.videoId : context?.youtube_id;
    if (!id || !VIDEO_ID.test(id)) return null;
    return { url: languagePlayerPath(l1,l2, 'watch/' + encodeURIComponent(id) + (cueMs !== undefined ? '?t=' + (cueMs / 1000) : '')) };
  }
  if (info.kind === 'web' || info.kind === 'external-video') {
    // The shared resolver only exposes canonical URLs from validated v1
    // sources; legacy display-only sources have no URL.
    if (!info.url) return null;
    const url = canonicalSavedSourceUrl(info.url, info.kind === 'external-video' ? info.provider : undefined);
    return url ? { url: info.kind === 'web' && location?.kind === 'web' && location.fragment ? url + '#' + encodeURIComponent(location.fragment.replace(/^#/, '')) : url, ...(info.kind === 'external-video' ? { externalVideo: true, cueMs, provider: info.provider, mediaId: source?.resource.kind === 'external-video' ? source.resource.mediaId : undefined } : {}) } : null;
  }
  if ((['note','epub','pdf','image'].includes(info.kind) && source || legacyMatch && context?.source === undefined)
      && typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0 && wordId) {
    // Authenticated web resolver reads the source/quote from the owner's
    // saved occurrence. No document names, private text, IDs or tokens go
    // to third party URLs; no local-only path is invented.
    const params = new URLSearchParams({ wordId, timestamp: String(timestamp) });
    return { url: languagePlayerPath(l1, l2, 'saved-source?' + params) };
  }
  return null;
}

export function sourceTimeLabel(context?: SavedWordContext): string | undefined {
  const source = describeSavedWordSource(context).source;
  const loc = source?.location;
  const ms = loc?.kind === 'cue' ? loc.startMs : validTime(context?.starttime) ? context.starttime * 1000 : undefined;
  if (typeof ms !== 'number' || !validTime(ms / 1000)) return;
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return (h ? String(h) + ':' : '') + (h ? String(m).padStart(2,'0') : String(m)) + ':' + String(s).padStart(2,'0');
}
