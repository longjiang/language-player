'use client';

import { PageLoading, PageError } from '@/components/ui/page-state';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { youtubeThumbnail } from '@/lib/video-service';
import { PageHeading } from '@/components/ui/page-heading';
import { coverImage, PlayCue } from '@/components/ui/media-preview';
import { feedback, focusRing, panel } from '@/components/ui/presentation';
import { Clock } from 'lucide-react';

interface WatchHistoryItem {
  id: number;
  channel_id?: string;
  l2?: number;
  title?: string;
  youtube_id: string;
  duration?: number;
  date?: string;
  last_position?: number;
}

function parseDurationIso(iso: string): number | undefined {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (!m) return undefined;
  return (parseInt(m[1] ?? '0') * 3600) + (parseInt(m[2] ?? '0') * 60) + parseFloat(m[3] ?? '0');
}

function formatDuration(dur: number | string | undefined): string {
  if (dur == null || dur === '') return '';
  let num: number;
  if (typeof dur === 'string') {
    num = parseDurationIso(dur) ?? parseFloat(dur);
    if (isNaN(num)) return '';
  } else {
    num = dur;
  }
  const m = Math.floor(num / 60);
  const s = Math.floor(num % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatProgress(lastPos: number | undefined, duration: number | string | undefined): string {
  if (lastPos == null || lastPos <= 0 || duration == null) return '';
  let durNum: number;
  if (typeof duration === 'string') {
    durNum = parseDurationIso(duration) ?? parseFloat(duration);
    if (isNaN(durNum) || durNum <= 0) return '';
  } else {
    durNum = duration;
    if (durNum <= 0) return '';
  }
  const pct = Math.round((lastPos / durNum) * 100);
  return `${pct}%`;
}

export default function WatchHistoryPage() {
  const { data: session, status: sessionStatus } = useSession();
  const { l1, l2 } = useLanguage();
  const router = useRouter();
  const t = useT();
  const userId = session?.user?.id;
  const token = (session?.user as any)?.accessToken as string | undefined;

  const [items, setItems] = useState<WatchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (sessionStatus === 'loading') return;
    if (!userId) {
      setLoading(false);
      setError(t('msg.not_authenticated'));
      return;
    }
    if (!l2.code) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    authenticatedFetch(`${PYTHON_API_URL}/watch-history?l2=${encodeURIComponent(baseCode(l2.code))}`)
      .then((res) => {
        // 404 = no history yet (not an error)
        if (res.status === 404) return [];
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { history?: WatchHistoryItem[] }) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const unique = (data?.history ?? []).filter((item) => {
          if (seen.has(item.youtube_id)) return false;
          seen.add(item.youtube_id);
          return true;
        });
        setItems(unique);
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message ?? t('msg.failed_to_load_watch_history'));
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [userId, token, l2.code, sessionStatus, t]);

  // Opening a video from watch history must NOT load the whole history into
  // the queue (that's the load-grid-into-queue rule, which doesn't apply here).
  // The watch page builds the queue from the video itself: the show's episodes
  // if it's a TV show, otherwise level-matched recommendations.
  const handlePlay = (item: WatchHistoryItem) => {
    router.push(`/${l1.code}/${l2.code}/watch/${item.youtube_id}`);
  };

  return (
    <div className="lp-workspace mx-auto max-w-4xl px-4 py-8">
      <PageHeading icon={Clock}>{t('title.watch_history')}</PageHeading>

      {/* Loading */}
      {loading && <PageLoading />}

      {/* Error */}
      {error && <PageError>{error}</PageError>}

      {/* Empty */}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <Clock className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.no_watch_history')}</p>
        </div>
      )}

      {/* List */}
      {!loading && !error && items.length > 0 && (
        <div className={`divide-y divide-border p-1.5 ${panel}`}>
          {items.map((item, idx) => {
            const progressPct = formatProgress(item.last_position, item.duration);

            return (
              <button
                key={`${item.id}-${idx}`}
                onClick={() => handlePlay(item)}
                className={`group/tile flex w-full items-center gap-3 rounded-xl p-2 text-start hover:bg-muted sm:gap-4 sm:p-3 ${feedback} ${focusRing}`}
              >
                {/* Thumbnail */}
                <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-muted sm:w-36">
                  <img
                    src={youtubeThumbnail(item.youtube_id)}
                    alt=""
                    className={coverImage}
                    loading="lazy"
                  />
                  <PlayCue small />
                  {/* Progress bar */}
                  {item.last_position != null && item.last_position > 0 && item.duration && (
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-primary-foreground/40">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${Math.min((item.last_position / item.duration) * 100, 100)}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="min-w-0 flex-1">
                  <h3 lang={l2.code} dir="auto" className="line-clamp-2 text-sm font-semibold group-hover/tile:text-highlight-foreground motion-safe:transition-colors sm:text-base">
                    {item.title ?? t('label.untitled_video')}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {item.duration && (
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDuration(item.duration)}
                      </span>
                    )}
                    {item.date && (
                      <span>{formatDate(item.date)}</span>
                    )}
                    {progressPct && (
                      <span className="text-highlight-foreground font-medium">{t('msg.watched_progress', { pct: progressPct })}</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
