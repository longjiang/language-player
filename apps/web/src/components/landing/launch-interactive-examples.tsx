'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale } from 'next-intl';
import Link from 'next/link';
import { AlignLeft, BookOpen, Bookmark, BookmarkCheck, Check, File, Film, Pause, Play, Sparkles, X } from 'lucide-react';
import { type ExplorePillSelection, type LemmatizedToken } from '@langplayer/shared';
import { LevelFilter } from '@/components/video/level-filter';
import { VideoCardTile, formatDuration } from '@/components/video/video-card';
import { youtubeThumbnail } from '@/lib/video-service';
import { TokenSpan } from '@/components/token-span';
import { DictionaryInlineDefinitions } from '@/components/dictionary-inline-definitions';
import { MarkdownExplanation } from '@/components/markdown-explanation';
import { TabbedPanel } from '@/components/tabbed-panel';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ScrabbleCharInput } from '@/components/review/scrabble-char-input';
import { SpellCharInput } from '@/components/review/spell-char-input';
import { useRatingLabels } from '@/components/review/rating-labels';
import { useT } from '@/hooks/use-t';
import catalog from '@/data/landing-demo-videos.json';

type DemoWord = { text: string; pronunciation?: string; definition: string; pos?: string; explanation?: string };
const smallPill = 'min-h-9 rounded-full px-3 py-1 text-xs font-semibold transition-colors';
function Pills<T extends string>({ choices, value, onChange }: { choices: { key: T; label: string; icon?: ReactNode }[]; value: T; onChange: (key: T) => void }) {
  return <div className="flex flex-wrap items-center gap-1.5">{choices.map(({key,label,icon}) =>
    <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}
      className={smallPill + ' inline-flex items-center gap-1 ' + (key === value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}>{icon}{label}</button>
  )}</div>;
}

function DemoSwitch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs font-medium text-foreground"><Switch size="sm" checked={checked} onCheckedChange={onChange} aria-label={label} />{label}</label>;
}

export function DifficultyDemo() {
  const locale = useLocale();
  const l2 = locale.startsWith('zh') ? 'en' : 'zh';
  const [level, setLevel] = useState<ExplorePillSelection>(2);
  const [failed, setFailed] = useState<string[]>([]);
  const videos = catalog[l2];
  const visible = (level === 0 ? [videos[0]!, videos[4]!, videos[8]!, videos[12]!] : videos.filter(v => v.level === level)).slice(0,4);
  return <div className="space-y-3">
    <LevelFilter selection={level} onChange={setLevel} l2Code={l2} compact showKids={false} />
    <div className="grid grid-cols-2 gap-2">
      {visible.map(v => <Link key={v.youtube_id} href={`/${locale}/${l2}/watch/${v.youtube_id}`} prefetch={false} className="min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring">
        <VideoCardTile title={v.title} thumbnailAlt={v.title} thumbnail={youtubeThumbnail(v.youtube_id)} duration={formatDuration(v.duration)} level={v.level} l2Code={l2} compact
          coverFailed={failed.includes(v.youtube_id)} onCoverError={() => setFailed(old => [...old,v.youtube_id])} />
      </Link>)}
    </div>
  </div>;
}

function useConversation() {
  const t = useT();
  const locale = useLocale();
  const chinese = locale.startsWith('zh');
  const trad = locale === 'zh-Hant';
  const zh = (simplified: string, traditional: string) => trad ? traditional : simplified;
  const word: DemoWord = chinese ? { text:'finally', pronunciation:'ˈfaɪnəli', definition:zh('终于；最终','終於；最終'), pos:t('pos.adverb'), explanation:t('landing.example_ai_explanation') } :
    { text:'终于', pronunciation:'zhōngyú', definition:t('landing.example_meaning'), pos:t('pos.adverb'), explanation:t('landing.example_ai_explanation') };
  const words: (string | DemoWord)[][] = chinese ? [
    [{text:'Hello',definition:zh('你好','你好')},'!'],
    [{text:'You',definition:'你'},'’re ',word,' ',{text:'here',definition:zh('这里','這裡')},'!'],
    [{text:'Let’s',definition:zh('让我们','讓我們')},' ',{text:'go',definition:'走'},'.'],
  ] : [
    [{text:'你好',pronunciation:'nǐ hǎo',definition:'hello'},'！'],
    [{text:'你',pronunciation:'nǐ',definition:'you'},word,{text:'来',pronunciation:'lái',definition:'come'},{text:'了',pronunciation:'le',definition:'completed/change of state'},'！'],
    [{text:'我们',pronunciation:'wǒmen',definition:'we'},{text:'走',pronunciation:'zǒu',definition:'go'},{text:'吧',pronunciation:'ba',definition:'suggestion particle'},'。'],
  ];
  return { word, words, translations:[t('landing.demo_hello'),t('landing.example_arrival'),t('landing.demo_lets_go')], l2: chinese ? 'en':'zh', locale };
}

function WordToken({ item, l2, locale, phonetics, selected, onWord }: { item: string | DemoWord; l2: string; locale: string; phonetics: boolean; selected?: DemoWord; onWord:(word:DemoWord)=>void }) {
  if (typeof item === 'string') return <span>{item}</span>;
  const token: LemmatizedToken = { text:item.text, lemmas:[{lemma:item.text,pronunciation:item.pronunciation}], pronunciation:item.pronunciation };
  return <button type="button" onClick={() => onWord(item)} className="inline cursor-pointer rounded-sm align-baseline focus-visible:ring-2 focus-visible:ring-ring" aria-label={item.text}>
    <TokenSpan token={token} l2Code={l2} l1Code={locale} phoneticsMode={phonetics&&l2==='zh'?'ruby':false} phoneticsConditions="always" quickGloss={false} showDefinition={false}
      isSelected={selected?.text===item.text} isSaved={false} isHighlighted={false} mode="normal" byeonggi={false} cacheVersion={0}
      onClick={() => onWord(item)} skipScriptConversion localScriptPreference={false} />
  </button>;
}

function DemoSentence({ parts, l2, locale, phonetics, selected, onWord }: { parts:(string|DemoWord)[]; l2:string; locale:string; phonetics:boolean; selected?:DemoWord; onWord:(word:DemoWord)=>void }) {
  return <div lang={l2} dir="ltr" className="text-base leading-loose">{parts.map((item,index)=><WordToken key={index} item={item} l2={l2} locale={locale} phonetics={phonetics} selected={selected} onWord={onWord}/>)}</div>;
}

export function DemoDictionaryCard({ word, l2, context, translation, autoAi = false, onClose }: { word: DemoWord; l2:string; context:string; translation?:string; autoAi?:boolean; onClose?:()=>void }) {
  const t=useT();
  const [saved,setSaved]=useState(false);
  const [tab,setTab]=useState(autoAi?'deepseek':'context');
  const [reply,setReply]=useState(false);
  const [followUp,setFollowUp]=useState(false);
  const tabs = [
    {key:'context',label:t('review.context_label'),icon:<BookOpen className="h-4 w-4"/>},
    {key:'examples',label:t('title.examples_from_videos'),icon:<Film className="h-4 w-4"/>},
    {key:'deepseek',label:t('action.let_ai_explain'),icon:<Sparkles className="h-4 w-4"/>},
  ];
  return <div className="min-w-0 rounded-xl border border-border bg-card p-3 shadow-md" data-testid="demo-dictionary-card">
    <div className="mb-2 flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div lang={l2} dir="ltr" className="text-2xl font-semibold leading-tight">{word.text}</div>
        {word.pronunciation && <p className="mt-1 font-ipa text-xs text-muted-foreground">{word.pronunciation}</p>}
      </div>
      <div className="flex gap-1">
        <Button variant="ghost" size="icon" type="button" aria-label={t(saved?'label.saved':'action.save_word')} onClick={()=>setSaved(x=>!x)}>{saved?<BookmarkCheck/>:<Bookmark/>}</Button>
        {onClose&&<Button variant="ghost" size="icon" type="button" aria-label={t('action.close')} onClick={onClose}><X/></Button>}
      </div>
    </div>
    <div className="mb-3 text-sm"><DictionaryInlineDefinitions definitions={[word.definition]} partOfSpeech={word.pos} moreLabel={t('action.show_more')} lessLabel={t('action.show_less')}/></div>
    <TabbedPanel tabs={tabs} activeTab={tab} onTabChange={setTab} fitPopupTabs contentClassName="p-2" className="border-0 shadow-none">
      {tab==='context'&&<div className="space-y-1 rounded-lg bg-background p-2 text-sm"><p dir="ltr" lang={l2}>{context}</p>{translation&&<p className="text-xs text-muted-foreground">{translation}</p>}<Button size="sm" variant="outline" className="mt-2 w-full gap-1" onClick={()=>setTab('deepseek')}><Sparkles className="h-4 w-4"/>{t('action.let_ai_explain')}</Button></div>}
      {tab==='examples'&&<div className="flex items-start gap-2 rounded-lg border border-border bg-background p-2 text-sm"><Film className="mt-1 h-4 w-4 shrink-0 text-muted-foreground"/><div><p dir="ltr">{context}</p>{translation&&<p className="mt-1 text-xs text-muted-foreground">{translation}</p>}</div></div>}
      {tab==='deepseek'&&(!reply?<Button variant="outline" size="sm" className="w-full gap-2" onClick={()=>setReply(true)}><Sparkles className="h-4 w-4"/>{t('action.let_ai_explain')}</Button>:
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-xs text-muted-foreground"><Sparkles className="h-3 w-3"/>{t('label.ai_says')} <span>· {t('landing.interactive_example')}</span></div>
          <div className="rounded-2xl rounded-bl-sm border border-border bg-background px-3 py-2 text-sm leading-relaxed"><MarkdownExplanation text={word.explanation??word.definition} l2Code={l2}/></div>
          {followUp?<><div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-xs text-primary-foreground">{t('title.examples')}</div><div className="rounded-2xl rounded-bl-sm border border-border bg-background px-3 py-2 text-sm"><p lang={l2} dir="ltr">{context}</p>{translation&&<p className="text-xs text-muted-foreground">{translation}</p>}</div></>:<Button variant="outline" size="sm" onClick={()=>setFollowUp(true)}>{t('title.examples')}</Button>}
        </div>)}
    </TabbedPanel>
  </div>;
}

function sentenceText(parts:(string|DemoWord)[]) { return parts.map(p=>typeof p==='string'?p:p.text).join(''); }

export function SubtitleDemo({ dictionary = false, ai = false }: {dictionary?:boolean; ai?:boolean}) {
  const t=useT();
  const {word,words,translations,l2,locale}=useConversation();
  const [phonetics,setPhonetics]=useState(true);
  const [translation,setTranslation]=useState(true);
  const [selected,setSelected]=useState<DemoWord|undefined>(dictionary||ai?word:undefined);
  const [row,setRow]=useState(1);
  const [playing,setPlaying]=useState(false);
  useEffect(()=>{
    if (!playing) return;
    const timer=setTimeout(()=>{if(row===2){setPlaying(false);return;}setRow(x=>x+1);setSelected(undefined);},3000);
    return ()=>clearTimeout(timer);
  },[playing,row]);
  function pick(w:DemoWord,index:number){setPlaying(false);setSelected(w);setRow(index);}
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-x-4">
      <DemoSwitch checked={translation} onChange={setTranslation} label={t('label.show_translation')}/>
      {l2==='zh'&&<DemoSwitch checked={phonetics} onChange={setPhonetics} label={t('label.pinyin')}/>}
    </div>
    {!dictionary&&!ai&&<div className="relative mx-auto aspect-[16/7] max-w-sm overflow-hidden rounded-lg bg-muted">
      <img src="/img/landing/poster.webp" alt="" className="absolute inset-0 h-full w-full object-cover"/>
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 to-black/10"/>
      <div className="absolute inset-x-0 bottom-3 px-2 text-center text-white"><p lang={l2} dir="ltr" className="text-lg font-semibold">{sentenceText(words[row]!)}</p>{translation&&<p className="text-xs">{translations[row]}</p>}</div>
      <button type="button" aria-label={t(playing?'action.pause':'action.play')} onClick={()=>{if(row===2&&!playing)setRow(0);setPlaying(v=>!v);setSelected(undefined);}} className="absolute left-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white">{playing?<Pause className="h-4 w-4"/>:<Play className="h-4 w-4"/>}</button>
    </div>}
    <div className="max-h-44 overflow-y-auto rounded-lg border border-border bg-background">
      {words.map((parts,i)=><div key={i} className={'flex items-start gap-2 border-b border-border p-2 last:border-b-0 '+(row===i?'bg-primary/10':'')}>
        <button type="button" aria-label={`0:0${i*3}`} className="mt-2 shrink-0 text-xs tabular-nums text-muted-foreground hover:text-primary" onClick={()=>{setRow(i);setSelected(undefined);}}>{`0:0${i*3}`}</button>
        <div className="min-w-0 flex-1"><DemoSentence parts={parts} l2={l2} locale={locale} phonetics={phonetics} selected={selected} onWord={w=>pick(w,i)}/>{translation&&<p className="text-xs text-muted-foreground">{translations[i]}</p>}</div>
      </div>)}
    </div>
    {selected&&<DemoDictionaryCard key={selected.text} word={selected} l2={l2} context={sentenceText(words[row]!)} translation={translation?translations[row]:undefined} autoAi={ai} onClose={()=>setSelected(undefined)}/>}
  </div>;
}

export function ReviewDemo() {
  const t=useT();
  const {word, words, translations, l2}=useConversation();
  const choices = [{key:'recall',label:t('review.recall_mode')},{key:'spell',label:t('review.spell_mode')},{key:'scrabble',label:t('review.scrabble_mode')},{key:'choose',label:t('review.choose_mode')}] as const;
  type Mode=typeof choices[number]['key'];
  const [mode,setMode]=useState<Mode>('choose');
  const [answer,setAnswer]=useState<string|null>(null);
  const [typed,setTyped]=useState('');
  const [rated,setRated]=useState<string|null>(null);
  const ratings=useRatingLabels();
  const options=l2==='zh'?['已经','终于','马上','从来']:['always','finally','never','quickly'];
  const correct=answer===word.text;
  function reset(v:Mode){setMode(v);setAnswer(null);setTyped('');setRated(null);}
  const prompt=sentenceText(words[1]!).replace(word.text,'____');
  return <div className="space-y-3">
    <Pills choices={[...choices]} value={mode} onChange={reset}/>
    <div className="space-y-3 rounded-xl border border-border bg-background p-3 text-center">
      <p lang={l2} dir="ltr" className="text-xl font-semibold">{mode==='recall'?word.text:prompt}</p>
      <p className="text-sm text-muted-foreground">{translations[1]}</p>
      {answer===null&&mode==='choose'&&<div className="grid grid-cols-2 gap-2">{options.map(opt=><Button key={opt} variant="outline" className="min-h-11" onClick={()=>setAnswer(opt)}>{opt}</Button>)}</div>}
      {answer===null&&mode==='recall'&&<Button className="w-full" onClick={()=>setAnswer(word.text)}>{t('action.check_answer')}</Button>}
      {answer===null&&mode==='spell'&&<><p className="text-xs text-muted-foreground">{t('review.spell_prompt')}</p><SpellCharInput value={typed} onChange={setTyped} expectedLength={Array.from(word.text).length} onSubmit={()=>typed.trim()&&setAnswer(typed.trim())} label={t('review.spell_prompt')}/><Button disabled={!typed.trim()} onClick={()=>setAnswer(typed.trim())}>{t('action.check_answer')}</Button></>}
      {answer===null&&mode==='scrabble'&&<><p className="text-xs text-muted-foreground">{t('review.scrabble_prompt')}</p><ScrabbleCharInput answer={word.text} onSubmit={setAnswer} keyboardEnabled={l2==='en'} label={t('review.scrabble_prompt')}/></>}
      {answer!==null&&<div className="space-y-2">
        <p className="flex items-center justify-center gap-1 font-semibold text-foreground">{correct?<Check className="h-4 w-4 text-green-500"/>:<X className="h-4 w-4 text-destructive"/>}{word.text} · {word.definition}</p>
        {!correct&&<p className="text-xs text-muted-foreground">{t('review.spell_correct_answer',{answer:word.text})}</p>}
        {rated?<div className="flex items-center justify-between gap-2 text-sm"><span>{rated}</span><Button variant="outline" size="sm" onClick={()=>reset(mode)}>{t('action.next')}</Button></div>:
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">{ratings.map(r=><button key={r.key} type="button" onClick={()=>setRated(r.label)} className={`min-h-11 rounded-md px-1 py-2 text-xs font-semibold text-white focus-visible:ring-2 focus-visible:ring-ring ${r.color}`}>{r.label}</button>)}</div>}
      </div>}
    </div>
  </div>;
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

export function ReadingDemo() {
  const t=useT(),locale=useLocale();
  const chinese=locale.startsWith('zh'), traditional=locale==='zh-Hant';
  const index=chinese?1:0;
  const sample=readingSamples[index]!;
  const [layout,setLayout]=useState<'page'|'text'>('page');
  const [translation,setTranslation]=useState(true);
  const [selected,setSelected]=useState(false);
  const word:DemoWord=chinese?{text:'京都',pronunciation:'きょうと',definition:'京都'}:{text:'Kioto',definition:'Kyoto'};
  const pos=chinese?{left:'7.0%',top:'8.2%',width:'12.1%',height:'4.6%'}:{left:'47.4%',top:'8.2%',width:'15.5%',height:'5.2%'};
  function renderSource(text:string) {
    const parts=text.split(word.text);
    return parts.map((part,i)=><span key={i}>{i>0&&<button type="button" className="rounded-sm text-highlight-foreground underline underline-offset-4 focus-visible:ring-ring" onClick={()=>setSelected(true)}>{word.text}</button>}{part}</span>);
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Pills choices={[{key:'page',label:t('landing.layout_page'),icon:<File className="h-3 w-3"/>},{key:'text',label:t('landing.layout_clean_text'),icon:<AlignLeft className="h-3 w-3"/>}]} value={layout} onChange={v=>{setLayout(v);setSelected(false);}}/>
      <DemoSwitch checked={translation} onChange={setTranslation} label={t('label.show_translation')}/>
    </div>
    {layout==='page'?<div className="mx-auto max-w-[21rem]">
      <div className="relative overflow-hidden rounded-lg border border-border shadow-md">
        <img src={`/img/landing/reading-illustrated-${index}.webp`} alt={sample.title} className="block h-auto w-full"/>
        <button type="button" style={pos} aria-label={word.text} onClick={()=>setSelected(true)} className="absolute rounded-sm border-2 border-primary bg-primary/20 hover:bg-primary/30 focus-visible:ring-2 focus-visible:ring-ring"/>
      </div>
      {translation&&<p className="mt-2 text-center text-xs text-muted-foreground">{traditional?(sample.blocks[0][2]??sample.blocks[0][1]):sample.blocks[0][1]}</p>}
    </div>:<div className="max-h-[29rem] overflow-y-auto rounded-lg border border-border bg-background p-4">
      <h3 lang={sample.lang} dir="ltr" className="mb-3 text-lg font-semibold">{renderSource(sample.title)}</h3>
      {sample.blocks.map(([source,translated,traditionalTranslation])=><div key={source} className="mb-3 border-b border-border pb-3 last:border-0">
        <p lang={sample.lang} dir="ltr" className="text-sm leading-relaxed">{renderSource(source)}</p>
        {translation&&<p className="mt-1 text-xs leading-relaxed text-muted-foreground">{traditional&&traditionalTranslation?traditionalTranslation:translated}</p>}
      </div>)}
    </div>}
    {selected&&<DemoDictionaryCard word={word} l2={sample.lang} context={sample.blocks[0][0]} translation={translation?(traditional?(sample.blocks[0][2]??sample.blocks[0][1]):sample.blocks[0][1]):undefined} onClose={()=>setSelected(false)}/>}
  </div>;
}
