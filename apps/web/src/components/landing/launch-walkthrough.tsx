'use client';

import { Fragment, useState } from 'react';
import { AudioLines, BookOpenText, ChevronDown, CirclePlay, Languages, RotateCcw, Search, Sparkles } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import type { LaunchChapter } from '@/lib/launch-video';
import { DifficultyDemo, SubtitleDemo, ReadingDemo, ReviewDemo } from './launch-interactive-examples';

const modes = [
  { chapter: 'difficulty', title: 'feature.smart_difficulty', desc: 'feature.smart_difficulty_desc', icon: Sparkles },
  { chapter: 'subtitles', title: 'feature.dual_subtitles', desc: 'feature.dual_subtitles_desc', icon: Languages },
  { chapter: 'word', title: 'feature.tap_to_dictionary', desc: 'feature.tap_to_dictionary_desc', icon: Search },
  { chapter: 'ai', title: 'pro.feature_ai', desc: 'feature.ai_explain_desc', icon: AudioLines },
  { chapter: 'reading', title: 'title.reading', desc: 'landing.reading_desc', icon: BookOpenText },
  { chapter: 'review', title: 'title.review', desc: 'feature.review_desc', icon: RotateCcw },
] as const;
const rows=['lg:row-start-1','lg:row-start-2','lg:row-start-3','lg:row-start-4','lg:row-start-5','lg:row-start-6'];

/** Page-local, account-free demos. One panel instance appears immediately under
 * its selected accordion on phones, and in the adjacent column on desktop. */
export function LaunchWalkthrough({ onJump }: { onJump: (chapter: LaunchChapter) => void }) {
  const t=useT();
  const [mode,setMode]=useState<LaunchChapter|null>('subtitles');
  return <>
    <h2 className="text-2xl font-bold sm:text-3xl">{t('landing.how')}</h2>
    <div className="mt-6 grid items-start gap-3 lg:grid-cols-[35fr_65fr] lg:grid-rows-[repeat(6,min-content)_1fr] lg:gap-x-5">
      {modes.map(({chapter,title,desc,icon:Icon},index)=>{
        const open=mode===chapter;
        return <Fragment key={chapter}>
          <div className={`min-w-0 rounded-xl border ${open?'border-primary/45 bg-card':'border-border bg-background/40'} lg:col-start-1 ${rows[index]}`}>
            <button type="button" aria-expanded={open} aria-controls={`launch-demo-${chapter}`} onClick={()=>setMode(open?null:chapter)} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-4 py-3 text-start focus-visible:ring-2 focus-visible:ring-ring">
              <Icon className="h-5 w-5 shrink-0 text-highlight-foreground" aria-hidden="true"/>
              <span className="min-w-0 flex-1 font-semibold">{t(title)}</span>
              <ChevronDown className={'h-4 w-4 shrink-0 text-muted-foreground '+(open?'rotate-180':'')} aria-hidden="true"/>
            </button>
            {open&&<p className="px-4 pb-4 ps-12 text-sm leading-relaxed text-muted-foreground">{t(desc)}</p>}
          </div>
          {open&&<div id={`launch-demo-${chapter}`} role="region" aria-label={t(title)} className="min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-7">
            <div className="rounded-2xl border border-border bg-card p-3 sm:p-5">
              {chapter==='difficulty'?<DifficultyDemo/>:chapter==='reading'?<ReadingDemo/>:chapter==='review'?<ReviewDemo/>:<SubtitleDemo key={chapter} dictionary={chapter==='word'} ai={chapter==='ai'}/>}
            </div>
            <div className="mt-2 flex justify-end"><button type="button" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-highlight-foreground" onClick={()=>onJump(chapter)}><CirclePlay className="h-4 w-4" aria-hidden="true"/>{t('landing.watch_intro')}</button></div>
          </div>}
        </Fragment>;
      })}
    </div>
  </>;
}
