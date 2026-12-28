'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { CirclePlay, FileText, Headphones, Pause, Play } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import {
  initialLaunchQuality, launchClock, launchManifest, launchVideoURL, launchVtt,
  resolveLaunchVideo, type LaunchChapter, type LaunchQuality, type LaunchVideoEntry,
} from '@/lib/launch-video';

export interface LaunchFilmHandle {
  jump(chapter: LaunchChapter): void;
}

const control = 'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const LaunchFilm = forwardRef<LaunchFilmHandle>(function LaunchFilm(_, ref) {
  const locale = useLocale();
  const [manual, setManual] = useState<string | null>(null);
  const entry = resolveLaunchVideo(locale, manual);
  const session = useRef<LaunchFilmHandle>(null);
  useImperativeHandle(ref, () => ({ jump: (chapter) => session.current?.jump(chapter) }), []);
  if (!entry) return null;
  return <FilmSession key={entry.locale} ref={session} entry={entry} onSelect={setManual} />;
});

const FilmSession = forwardRef<LaunchFilmHandle, { entry: LaunchVideoEntry; onSelect: (locale: string) => void }>(
  function FilmSession({ entry, onSelect }, ref) {
    const t = useT();
    const locale = useLocale();
    const video = useRef<HTMLVideoElement>(null);
    const wrapper = useRef<HTMLDivElement>(null);
    const failureButton = useRef<HTMLButtonElement>(null);
    const transcriptButton = useRef<HTMLButtonElement>(null);
    const generation = useRef(0);
    const captionBlob = useRef<string | null>(null);
    const timeouts = useRef<[ReturnType<typeof setTimeout>?, ReturnType<typeof setTimeout>?]>([]);
    const seekAt = useRef(0);
    const resumeAt = useRef(0);
    const qualityRef = useRef<LaunchQuality>('normal');
    const [started, setStarted] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [ended, setEnded] = useState(false);
    const [waiting, setWaiting] = useState(false);
    const [failed, setFailed] = useState(false);
    const [ccError, setCcError] = useState(false);
    const [transcriptOpen, setTranscriptOpen] = useState(false);
    const [active, setActive] = useState(-1);

    const clearWait = useCallback(() => {
      for (const timer of timeouts.current) if (timer !== undefined) clearTimeout(timer);
      timeouts.current = [];
      setWaiting(false);
    }, []);

    const fail = useCallback(() => {
      const el = video.current;
      if (!el?.hasAttribute('src')) return;
      generation.current++;
      resumeAt.current = el.currentTime || seekAt.current || 0;
      el.pause();
      clearWait();
      setPlaying(false);
      setFailed(true);
    }, [clearWait]);

    const watchProgress = useCallback(() => {
      if (timeouts.current.length) return;
      timeouts.current = [setTimeout(() => setWaiting(true), 1000), setTimeout(fail, 8000)];
    }, [fail]);

    const removeTrack = useCallback((el: HTMLVideoElement) => {
      el.querySelectorAll('track').forEach((track) => track.remove());
      if (captionBlob.current) URL.revokeObjectURL(captionBlob.current);
      captionBlob.current = null;
    }, []);

    function start(at: number | undefined = undefined, quality = initialLaunchQuality(), fallback = false) {
      const el = video.current;
      if (!el) return;
      const url = launchVideoURL(entry, quality, fallback);
      if (el.getAttribute('src') !== url || el.error || failed) {
        generation.current++;
        clearWait();
        el.pause();
        removeTrack(el);
        el.removeAttribute('src');
        el.load();
        const track = document.createElement('track');
        track.kind = 'captions';
        track.label = entry.label;
        track.srclang = entry.locale;
        // Keep typed captions available from the same document's blob URL.
        captionBlob.current = URL.createObjectURL(new Blob([launchVtt(entry)], { type: 'text/vtt' }));
        track.src = captionBlob.current;
        const id = generation.current;
        track.onerror = () => { if (id === generation.current && track.isConnected) setCcError(true); };
        el.appendChild(track);
        seekAt.current = at ?? 0;
        el.src = url;
        qualityRef.current = quality;
        setCcError(false);
      } else if (at !== undefined) {
        seekAt.current = at;
        if (el.readyState >= 1) {
          el.currentTime = at;
          seekAt.current = 0;
        }
      }
      setStarted(true);
      setFailed(false);
      setEnded(false);
      el.hidden = false;
      el.focus({ preventScroll: true });
      watchProgress();
      const id = generation.current;
      void el.play().catch((err: unknown) => {
        if (id === generation.current && !(err instanceof DOMException && err.name === 'AbortError')) fail();
      });
    }

    useImperativeHandle(ref, () => ({
      jump(chapter) {
        wrapper.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
        start(entry.chapters[chapter] / 1000, started ? qualityRef.current : initialLaunchQuality());
      },
    }));

    useEffect(() => {
      const el = video.current;
      return () => {
        // Deliberately invalidate the latest outstanding play generation, not its mount-time value.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        generation.current++;
        for (const timer of timeouts.current) if (timer !== undefined) clearTimeout(timer);
        timeouts.current = [];
        if (el?.hasAttribute('src')) {
          el.pause();
          removeTrack(el);
          el.removeAttribute('src');
          el.load();
        }
      };
    }, [removeTrack]);

    useEffect(() => { if (failed) failureButton.current?.focus({ preventScroll: true }); }, [failed]);

    const zh = entry.locale.startsWith('zh-');
    const example = zh ? 'You’re finally here!' : '你终于来了！';
    const exampleLang = zh ? 'en' : 'zh-Hans';

    function toggleTranscript() {
      setTranscriptOpen((open) => !open);
    }
    function showTranscript() {
      setTranscriptOpen(true);
      transcriptButton.current?.focus();
    }
    return (
      <div ref={wrapper} id="tour" className="min-w-0 scroll-mt-24">
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-border">
          <video
            ref={video}
            hidden={!started || failed}
            className="absolute inset-0 h-full w-full"
            controls
            playsInline
            preload="none"
            crossOrigin="anonymous"
            aria-label={t('landing.watch_intro') + ' · ' + entry.label}
            onError={fail}
            onPlay={() => { setPlaying(true); setEnded(false); }}
            onPlaying={clearWait}
            onWaiting={() => { if (!video.current?.paused) watchProgress(); }}
            onPause={() => { clearWait(); setPlaying(false); }}
            onEnded={() => { clearWait(); setEnded(true); setPlaying(false); }}
            onLoadedMetadata={() => {
              if (video.current && seekAt.current) {
                video.current.currentTime = Math.min(seekAt.current, video.current.duration || seekAt.current);
                seekAt.current = 0;
              }
            }}
            onTimeUpdate={() => {
              const ms = (video.current?.currentTime || 0) * 1000;
              if (video.current && !video.current.paused && video.current.readyState >= 3) clearWait();
              const index = entry.transcript.findIndex((cue) => ms >= cue.startMs && ms < cue.endMs);
              setActive(index);
            }}
          />
          {!started && (
            <button type="button" onClick={() => start(0)} className="absolute inset-0 block h-full w-full text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ring"
              aria-label={t('landing.watch_intro') + ' · ' + entry.label + ' · ' + launchClock(Math.round(entry.durationMs / 1000) * 1000)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/img/landing/poster.webp" fetchPriority="high" className="h-full w-full object-cover" alt="" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/5" />
              <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-primary text-primary-foreground shadow-xl sm:h-20 sm:w-20">
                <Play className="h-8 w-8 fill-current" aria-hidden="true" />
              </span>
              <span className="absolute inset-x-4 bottom-4 flex flex-col text-center leading-relaxed sm:bottom-6">
                <span lang={exampleLang} dir="ltr" className="text-xl font-bold sm:text-3xl">{example}</span>
                <span className="text-xs sm:text-base">{zh && locale === 'en' ? '你终于到了！' : t('landing.example_arrival')}</span>
              </span>
              <span className="absolute end-2 top-2 rounded bg-black/70 px-2 py-1 text-xs tabular-nums">{launchClock(Math.round(entry.durationMs / 1000) * 1000)}</span>
            </button>
          )}
          {waiting && !failed && <span role="status" className="pointer-events-none absolute inset-x-0 top-4 mx-auto w-fit rounded bg-black/75 px-3 py-2 text-white">{t('msg.loading')}</span>}
          {failed && (
            <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background p-3 text-center sm:gap-4">
              <p className="font-medium">{t('landing.video_failure')}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button ref={failureButton} type="button" className="min-h-11 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground" onClick={() => start(resumeAt.current, 'low', true)}>{t('landing.smaller_video')}</button>
                <button type="button" className="min-h-11 rounded-md border px-3 text-sm" onClick={() => start(resumeAt.current, 'normal')}>{t('action.retry')}</button>
              </div>
              <button type="button" className={control} onClick={showTranscript}>{t('title.transcript')}</button>
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-1">
          <button type="button" className={control} onClick={() => playing ? video.current?.pause() : start(ended ? 0 : failed ? resumeAt.current : undefined, failed ? 'normal' : started ? qualityRef.current : initialLaunchQuality())}>
            {playing ? <Pause className="h-4 w-4 shrink-0" aria-hidden="true" /> : <CirclePlay className="h-4 w-4 shrink-0" aria-hidden="true" />}
            {t(playing ? 'action.pause' : ended ? 'action.replay' : started ? 'action.play' : 'landing.watch_intro')}
          </button>
          <label className={control + ' min-w-0'}>
            <Headphones aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="sr-only">{t('landing.narration')}</span>
            <select aria-label={t('landing.narration')} className="max-w-36 rounded bg-background py-2 pe-1 text-foreground focus-visible:ring-ring" value={entry.locale} onChange={(event) => onSelect(event.target.value)}>
              {launchManifest.entries.map((item) => <option key={item.locale} lang={item.locale} value={item.locale}>{item.label}</option>)}
            </select>
          </label>
          <button type="button" ref={transcriptButton} className={control} aria-controls="launch-film-transcript" aria-expanded={transcriptOpen} onClick={toggleTranscript}><FileText className="h-4 w-4 shrink-0" aria-hidden="true" />{t('title.transcript')}</button>
        </div>
        {ccError && <p role="status" className="text-sm text-muted-foreground">{t('landing.captions_unavailable')}</p>}
        <div id="launch-film-transcript" hidden={!transcriptOpen} lang={entry.locale} dir={entry.locale === 'ar' ? 'rtl' : 'ltr'} className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-border bg-card p-2">
          {entry.transcript.map((cue, index) => (
            <button key={cue.startMs + ':' + index} type="button" aria-current={active === index ? 'true' : undefined} onClick={() => start(cue.startMs / 1000, started ? qualityRef.current : initialLaunchQuality())}
              className={'flex min-h-11 w-full gap-3 rounded px-2 py-2 text-start text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring ' + (active === index ? 'bg-primary/15 text-brand-700 dark:text-brand-300' : '')}>
              <span className="shrink-0 tabular-nums text-muted-foreground">{launchClock(cue.startMs)}</span><span>{cue.text}</span>
            </button>
          ))}
        </div>
      </div>
    );
  },
);
