'use client';

import { useState } from 'react';
import { useLocale } from 'next-intl';
import { AudioLines, Bookmark, BookmarkCheck, BookOpenText, CirclePlay, Languages, Maximize2, RotateCcw, Search, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import type { LaunchChapter } from '@/lib/launch-video';

const modes = [
  { chapter: 'difficulty', title: 'feature.smart_difficulty', desc: 'feature.smart_difficulty_desc', icon: Sparkles },
  { chapter: 'subtitles', title: 'feature.dual_subtitles', desc: 'feature.dual_subtitles_desc', icon: Languages },
  { chapter: 'word', title: 'feature.tap_to_dictionary', desc: 'feature.tap_to_dictionary_desc', icon: Search },
  { chapter: 'ai', title: 'pro.feature_ai', desc: 'feature.ai_explain_desc', icon: AudioLines },
  { chapter: 'reading', title: 'title.reading', desc: 'landing.reading_desc', icon: BookOpenText },
  { chapter: 'review', title: 'title.review', desc: 'feature.review_desc', icon: RotateCcw },
] as const;

function Capture({ src, label, wide = false }: { src: string; label: string; wide?: boolean }) {
  const t = useT();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="group relative flex min-w-0 flex-col items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('action.open') + ': ' + label}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img loading="lazy" decoding="async" src={src} alt={label} className={'w-auto rounded-lg border-4 border-muted-foreground/40 bg-muted shadow-xl object-contain ' + (wide ? 'max-h-[30rem] max-w-full' : 'max-h-[26rem] max-w-full')} />
          <span className="absolute end-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-black/70 text-white"><Maximize2 className="h-4 w-4" aria-hidden="true" /></span>
          {wide && <span className="mt-2 text-center text-xs font-medium text-muted-foreground">{label}</span>}
        </button>
      </DialogTrigger>
      <DialogContent className="w-auto max-w-[94vw] bg-background sm:max-w-[90vw]">
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={label} className="mx-auto max-h-[82vh] max-w-full rounded-lg object-contain" />
      </DialogContent>
    </Dialog>
  );
}

/** All interactions are illustrative and page-local; never write library data. */
export function LaunchWalkthrough({ onJump }: { onJump: (chapter: LaunchChapter) => void }) {
  const t = useT();
  const locale = useLocale();
  const chinese = locale.startsWith('zh-');
  const captures = chinese ? 1 : 0;
  const [mode, setMode] = useState<LaunchChapter>('subtitles');
  const [revealed, setRevealed] = useState(false);
  const [saved, setSaved] = useState(false);
  const current = modes.find((item) => item.chapter === mode)!;
  const captureIndex = mode === 'subtitles' ? 0 : mode === 'word' ? 1 : 3;
  const expression = chinese ? 'finally' : '终于';
  const word = chinese ? (locale === 'zh-Hant' ? '終於' : '终于') : t('landing.example_meaning');

  function lookup() {
    setRevealed(true);
    setMode('word');
  }
  function changeMode(chapter: LaunchChapter) {
    setMode(chapter);
    setRevealed(chapter === 'word');
  }
  const sentence = (
    <p className="text-lg font-semibold leading-loose" lang={chinese ? 'en' : 'zh-Hans'} dir="ltr">
      {chinese ? 'You’re ' : '你'}
      <button type="button" className="rounded bg-primary/15 px-1 text-primary underline decoration-primary/40 underline-offset-4 focus-visible:ring-ring" onClick={lookup}>
        {chinese ? expression : <ruby>终于<rt className="text-xs font-normal">zhōngyú</rt></ruby>}
      </button>
      {chinese ? ' here!' : '来了！'}
    </p>
  );

  return (
    <>
      <h2 className="text-2xl font-bold sm:text-3xl">{t('landing.how')}</h2>
      <div className="mt-6 grid gap-5 lg:grid-cols-[35fr_65fr]">
        <div className="flex flex-col gap-3">
          {modes.map(({ chapter, title, desc, icon: Icon }) => (
            <button key={title} type="button" aria-pressed={mode === chapter} onClick={() => changeMode(chapter)}
              className={'flex w-full items-start gap-3 rounded-xl border p-4 text-start focus-visible:ring-2 focus-visible:ring-ring ' + (mode === chapter ? 'border-primary bg-card shadow-md' : 'border-border bg-background hover:bg-muted')}>
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-semibold">{t(title)}</span>
                {mode === chapter && <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{t(desc)}</span>}
              </span>
            </button>
          ))}
        </div>
        <div className="min-w-0">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-lg sm:p-6">
            {mode === 'difficulty' ? (
              <div className="flex min-h-64 flex-col items-center justify-center gap-4 sm:flex-row">
                <div className="min-w-0 space-y-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('label.difficulty')}</span>
                  <p className="text-lg font-semibold">{t('feature.smart_difficulty_desc')}</p>
                </div>
                <Capture src={`/img/landing/difficulty-${captures}.webp`} label={t(current.title)} />
              </div>
            ) : mode === 'ai' ? (
              <div className="mx-auto flex min-h-64 max-w-xl flex-col justify-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('landing.interactive_example')}</span>
                <div className="rounded-lg border border-border bg-background p-4">
                  {sentence}
                  <p className="mt-2 text-sm text-muted-foreground">{t('landing.example_arrival')}</p>
                  {!revealed && <button type="button" className="mt-3 min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={() => setRevealed(true)}>{t('action.let_ai_explain')}</button>}
                </div>
                {revealed && <div className="rounded-lg border border-primary/40 bg-primary/5 p-4">
                  <p className="font-semibold">{expression} · {word}</p>
                  <p className="mt-2 text-sm leading-relaxed">{t('landing.example_ai_explanation')}</p>
                </div>}
              </div>
            ) : mode === 'reading' ? (
              <div className="grid grid-cols-2 items-start gap-2 sm:gap-4">
                <Capture src={`/img/landing/reading-original-${captures}.webp`} label={t('landing.original_layout')} wide />
                <Capture src={`/img/landing/screen-${captures}-2.webp`} label={t('landing.clean_text')} wide />
              </div>
            ) : (
              <div className="grid min-h-64 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
                <div className="min-w-0 space-y-3">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('landing.interactive_example')}</span>
                  {mode === 'review' ? (
                    <div className="rounded-lg border border-border bg-background p-4">
                      {sentence}
                      <p className="mt-2 text-sm text-muted-foreground">{t('landing.example_question')}</p>
                      {!revealed && <button type="button" className="mt-3 min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={() => setRevealed(true)}>{t('action.open')}</button>}
                      {revealed && <p className="mt-3 font-semibold text-brand-700 dark:text-brand-300">{word}</p>}
                    </div>
                  ) : (
                    <>
                      <div className="rounded-lg border border-border bg-background p-4">
                        {sentence}
                        <p className="mt-1 text-sm text-muted-foreground">{t('landing.example_arrival')}</p>
                      </div>
                      {(revealed || mode === 'word') && <div className="rounded-lg border border-primary/40 bg-primary/5 p-4">
                        <p className="font-semibold" lang={chinese ? 'en' : 'zh-Hans'} dir="ltr">{expression}</p>
                        <p className="text-sm text-muted-foreground">{word}</p>
                        <button type="button" disabled={saved} className="mt-3 flex min-h-11 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-70"
                          onClick={() => { setSaved(true); setMode('review'); setRevealed(false); }}>
                          {saved ? <BookmarkCheck className="h-4 w-4" aria-hidden="true" /> : <Bookmark className="h-4 w-4" aria-hidden="true" />}
                          {t(saved ? 'label.saved' : 'action.save_word')}
                        </button>
                      </div>}
                    </>
                  )}
                </div>
                <Capture src={`/img/landing/screen-${captures}-${captureIndex}.webp`} label={t(current.title)} />
              </div>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-end gap-2 text-sm text-muted-foreground">
            <button type="button" className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-700 dark:text-brand-300" onClick={() => onJump(current.chapter)}><CirclePlay className="h-4 w-4" aria-hidden="true" />{t('landing.watch_intro')}</button>
          </div>
        </div>
      </div>
    </>
  );
}
