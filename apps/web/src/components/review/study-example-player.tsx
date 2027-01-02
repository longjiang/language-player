'use client';

import { useEffect, useRef, useState } from 'react';
import type { SubsSearchVideo } from '@langplayer/shared';
import {
  reviewExampleQuery,
  reviewExampleMatches,
  type ExampleFilters,
} from '../../../../../packages/utils/src/review-examples';
import { type Panels, ReviewPanels } from '@/lib/review-bridge';
import { PYTHON_API_URL } from '@/lib/api-url';
import { SubsSearchPlaybackModal } from '@/components/video/subs-search-playback-modal';

export type ExampleEvent = { eventId: string } & (
  | { action: 'select'; target: string; forms: string[]; filters: ExampleFilters; match: string }
  | { selection: string; action: 'play' | 'pause' | 'replay' | 'close' | 'seek'; offset?: number }
);

export async function verifiedExample(
  l2: string,
  item: Extract<ExampleEvent, { action: 'select' }>,
) {
  const { terms, path } = reviewExampleQuery(l2, item.target, item.forms, item.filters);
  const r = await fetch(PYTHON_API_URL.replace(/\/$/, '') + path, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(4500),
  });
  if (!r.ok) throw Error('unavailable');
  for (const candidate of reviewExampleMatches(await r.json(), terms, item.filters)) {
    if (candidate.clip.timing === 'estimated') continue;
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(candidate.identity),
    );
    const hex = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
    if (hex === item.match) return { videos: [candidate.video], highlightTerms: terms.split(',') };
  }
  throw Error('changed');
}

type Selection = { videos: SubsSearchVideo[]; highlightTerms: string[] };
type Report = { eventId: string; status: string; position: number | null };

// Only the current real modal gets these commands. No URL, DOM or general tab actions.
export function useStudyExamplePlayer(l2: string) {
  const [panels] = useState<Panels>({});
  const [video, setVideo] = useState<Selection | null>(null);
  const revision = useRef<string | undefined>(undefined);
  const selection = useRef<string | undefined>(undefined);
  const report = useRef<Report | undefined>(undefined);
  function close() {
    selection.current = undefined;
    setVideo(null);
    if (report.current) report.current = { ...report.current, status: 'closed', position: null };
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) close();
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      selection.current = undefined;
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  function receive(next?: string, event?: ExampleEvent) {
    if (next !== revision.current) {
      close();
      revision.current = next;
      report.current = undefined;
    }
    if (!event || !next || document.hidden || report.current?.eventId === event.eventId) return;
    if (event.action === 'select') {
      close();
      selection.current = event.eventId;
      report.current = undefined;
      void verifiedExample(l2, event)
        .then((result) => {
          if (selection.current !== event.eventId || document.hidden) return;
          report.current = {
            eventId: event.eventId,
            status: 'activation_required',
            position: null,
          };
          setVideo(result);
        })
        .catch(() => {
          if (selection.current === event.eventId)
            report.current = { eventId: event.eventId, status: 'unavailable', position: null };
        });
      return;
    }
    const panel = panels.player;
    if (!panel || selection.current !== event.selection) {
      report.current = { eventId: event.eventId, status: 'unavailable', position: null };
      return;
    }
    const accepted = panel.act(
      event.action === 'seek'
        ? { kind: 'seek', offset: event.offset ?? -1 }
        : { kind: 'media', action: event.action },
    );
    report.current = {
      eventId: event.eventId,
      status:
        event.action === 'close'
          ? 'closed'
          : accepted
            ? 'paused'
            : panel.state().activated
              ? 'blocked'
              : 'activation_required',
      position: null,
    };
  }
  function status() {
    const previous = report.current;
    if (
      !previous ||
      !panels.player ||
      !selection.current ||
      ['closed', 'unavailable', 'blocked'].includes(previous.status)
    )
      return previous;
    const observed = panels.player.state();
    return {
      eventId: previous.eventId,
      status: observed.playing ? 'playing' : observed.activated ? 'paused' : 'activation_required',
      position:
        typeof observed.time === 'number' && Number.isFinite(observed.time) && observed.time >= 0
          ? observed.time
          : null,
    };
  }
  const modal = video && (
    <ReviewPanels.Provider value={panels}>
      <SubsSearchPlaybackModal
        {...video}
        index={0}
        autoplay={false}
        onIndexChange={(i) => {
          if (i === null) close();
        }}
        onVideoError={() => {
          if (report.current) report.current.status = 'unavailable';
        }}
      />
    </ReviewPanels.Provider>
  );
  return { receive, status, modal };
}
