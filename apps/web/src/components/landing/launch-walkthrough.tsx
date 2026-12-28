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


const readingSamples = [
  {
    lang: 'es', title: 'Un paseo por Kioto',
    blocks: [
      ['Al amanecer, las calles de Kioto se llenan de luz. Desde los pequeños callejones se ven las pagodas y los tejados tradicionales.', 'At dawn, Kyoto’s streets fill with light. From the narrow lanes you can see pagodas and traditional rooftops.'],
      ['Un camino con historia', 'A path steeped in history'],
      ['Recorre el barrio de Higashiyama a pie. Las tiendas, los templos y los jardines cuentan historias de la antigua capital.', 'Explore the Higashiyama district on foot. Shops, temples and gardens tell stories of the former capital.'],
      ['Tres paradas para explorar: Higashiyama · Pagoda · Jardín', 'Three stops to explore: Higashiyama · Pagoda · Garden'],
      ['La mejor manera de descubrir la ciudad es caminar sin prisa y observar los detalles.', 'The best way to discover the city is to walk unhurriedly and notice the details.'],
    ],
  },
  {
    lang: 'ja', title: '京都を歩く',
    blocks: [
      ['朝になると、京都の街はやわらかな光に包まれます。細い路地から、五重塔や伝統的な屋根が見えます。', '清晨，京都的街道沐浴在柔和的光线中。从狭窄的小巷里可以看到五重塔和传统屋顶。', '清晨，京都的街道沐浴在柔和的光線中。從狹窄的小巷裡可以看到五重塔和傳統屋頂。'],
      ['歴史を感じる道', '感受历史的道路', '感受歷史的道路'],
      ['東山の町を歩いてみましょう。店やお寺、庭園には、かつての都の歴史が残っています。', '不妨在东山街区走一走。店铺、寺庙和庭园中保留着昔日都城的历史。', '不妨在東山街區走一走。店鋪、寺廟和庭園中保留著昔日都城的歷史。'],
      ['散策の三つの見どころ：東山・五重塔・庭園', '散步的三个看点：东山、五重塔、庭园', '散步的三個看點：東山、五重塔、庭園'],
      ['ゆっくり歩いて、小さな発見を楽しむのが、京都の魅力を知る一番の方法です。', '慢慢走，享受小小的发现，是了解京都魅力的最好方式。', '慢慢走，享受小小的發現，是了解京都魅力的最好方式。'],
    ],
  },
] as const;

function ReadingExample({ captures, traditional }: { captures: number; traditional: boolean }) {
  const t = useT();
  const sample = readingSamples[captures]!;
  return (
    <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
      <Capture src={`/img/landing/reading-illustrated-${captures}.webp`} label={t('landing.original_layout')} wide />
      <div className="min-w-0">
        <div className="max-h-[30rem] overflow-y-auto rounded-lg border-4 border-muted-foreground/40 bg-background px-3 py-4 shadow-xl sm:px-4">
          <h3 lang={sample.lang} dir="ltr" className="mb-3 text-lg font-semibold">{sample.title}</h3>
          {sample.blocks.map(([source, translation, traditionalTranslation]) => (
            <div key={source} className="mb-3 border-b border-border pb-3 last:mb-0 last:border-0 last:pb-0">
              <p lang={sample.lang} dir="ltr" className="text-sm leading-relaxed text-foreground">{source}</p>
              <p dir="ltr" className="mt-1 text-xs leading-relaxed text-muted-foreground">{traditional && traditionalTranslation ? traditionalTranslation : translation}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-xs font-medium text-muted-foreground">{t('landing.clean_text')}</p>
      </div>
    </div>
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
              <ReadingExample captures={captures} traditional={locale === 'zh-Hant'} />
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
