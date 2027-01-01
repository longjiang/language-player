import type { Metadata } from 'next';
import { SUPPORTED_L1S, SUPPORTED_L2S, supportsWordList, supportsLevelTest } from '@langplayer/shared';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { supportsGrammar } from '@/lib/grammar-scale';
import { languageName } from '@/lib/language-data';
import assetData from '@/data/share-assets.json';
import localeData from '@/data/share-locales.json';
import docData from '@/data/share-docs.json';
import catalogueData from '@/data/share-catalogue.json';

export type PreviewMode = 'illustrated' | 'compact' | 'plain';
type Cover = { url: string; width: number; height: number };
export type ShareDescriptor = {
  mode: PreviewMode; title: string; description: string;
  canonical: string; l1?: string; cover?: Cover;
};
type Route = { label: string; fallback: string; mode: PreviewMode; cover?: string; guide?: string; desc?: string };
const brand = 'Language Player';
const assets = assetData as Record<string, string>;
const labels = localeData as Record<string, Record<string, string>>;
const docs = docData as Record<string, Record<string, {title:string;description:string}>>;
const catalogue = catalogueData as Record<'videos'|'shows'|'channels',Record<string,{title:string}>>;
const l1s = new Set<string>(SUPPORTED_L1S);
const ogLocales:Record<string,string>={en:'en_US','zh-Hans':'zh_CN','zh-Hant':'zh_TW',ar:'ar_SA',de:'de_DE',es:'es_ES',fr:'fr_FR',id:'id_ID',it:'it_IT',ja:'ja_JP',ko:'ko_KR',nl:'nl_NL',pl:'pl_PL',pt:'pt_PT',ru:'ru_RU',th:'th_TH',tr:'tr_TR',vi:'vi_VN'};
const l2s = new Set<string>(SUPPORTED_L2S);
export const validLocale = (l1?: string) => l1 && l1s.has(l1) ? l1 : 'en';
const message = (l1:string,key:string,fallback:string) => labels[l1]?.[key] || labels.en?.[key] || fallback;
export function cleanPreviewText(value:string, max:number):string {
  const text=value.slice(0,4096).replace(/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, ' ').replace(/\s+/g,' ').trim();
  const parts=Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),v=>v.segment);
  return parts.length>max ? parts.slice(0,max-1).join('')+'…' : text;
}
export function metadataOrigin():URL {
  try {
    const origin=new URL(process.env.AUTH_URL || 'https://languageplayer.io');
    if(['https:','http:'].includes(origin.protocol)&&!origin.username&&!origin.password) return new URL(origin.origin);
  } catch { /* invalid deployment configuration: canonical production origin */ }
  return new URL('https://languageplayer.io');
}
export const coverFor = (key:string,l2?:string):Cover|undefined => {
  const path=(l2 && (assets[key+'-'+l2+'-gallery'] || assets[key+'-'+l2])) || assets[key];
  return path ? {url:path,width:1200,height:630} : undefined;
};

export function buildShareMetadata(d:ShareDescriptor):Metadata {
  const origin=metadataOrigin();
  const title=cleanPreviewText(d.title,140)||brand;
  const description=cleanPreviewText(d.description,155);
  // Canonicals are produced by the route-specific resolver, never from hosts/query text.
  const url=new URL(d.canonical,origin).href;
  const base:Metadata={metadataBase:origin,title,description,alternates:{canonical:url}};
  if(d.mode==='plain')return {...base,openGraph:null,twitter:null};
  const shareTitle=cleanPreviewText(title,78);
  const cover=d.mode==='illustrated'&&d.cover ? {...d.cover,url:new URL(d.cover.url,origin).href,alt:shareTitle} : undefined;
  return {...base,
    openGraph:{type:'website',siteName:brand,locale:ogLocales[validLocale(d.l1)]??'en_US',url,title:shareTitle,description,images:cover?[cover]:[]},
    twitter:{card:cover?'summary_large_image':'summary',site:'@langplayer',title:shareTitle,description,images:cover?[cover.url]:[]},
  };
}
const routes:Record<string,Route> = {
  '':{label:'dashboard',fallback:'Dashboard',mode:'plain'},
  about:{label:'about',fallback:'About',mode:'illustrated',cover:'brand',desc:'landing.hero_desc'},
  explore:{label:'explore',fallback:'Explore',mode:'illustrated',cover:'explore',guide:'media/explore',desc:'landing.hero_desc'},
  'live-tv':{label:'live_tv',fallback:'Live TV',mode:'illustrated',cover:'live-tv',guide:'media/live-tv',desc:'feature.live_tv_desc'},
  'tv-shows':{label:'tv_shows',fallback:'TV Shows',mode:'illustrated',cover:'tv-shows',guide:'media/tv-shows'},
  channels:{label:'channels',fallback:'Channels',mode:'illustrated',cover:'channels',guide:'media/channels'},
  dictionary:{label:'dictionary',fallback:'Dictionary',mode:'illustrated',cover:'dictionary',guide:'vocab/dictionary',desc:'feature.tap_to_dictionary_desc'},
  grammar:{label:'grammar',fallback:'Grammar',mode:'illustrated',cover:'grammar',guide:'vocab/grammar'},
  'word-list':{label:'word_list',fallback:'Word List',mode:'illustrated',cover:'word-list',guide:'vocab/word-list'},
  'level-test':{label:'level_test',fallback:'Level Test',mode:'illustrated',cover:'level-test',guide:'vocab/level-test'},
  'learning-path':{label:'learning_path',fallback:'Learning Path',mode:'illustrated',cover:'learning-path',guide:'vocab/learning-path'},
  tasks:{label:'tasks',fallback:'Tasks',mode:'illustrated',cover:'tasks',guide:'vocab/tasks'},
  // These mixed public/private routes accept private identifiers in query parameters.
  reader:{label:'notes_reader',fallback:'Notes Reader',mode:'plain',guide:'reading/reader'},
  'web-reader':{label:'web_reader',fallback:'Web Reader',mode:'plain',guide:'reading/web-reader'},
  epub:{label:'epub_reader',fallback:'Ebook Reader',mode:'plain',guide:'reading/epub'},
  'image-reader':{label:'image_reader',fallback:'Image Reader',mode:'plain',guide:'reading/image-reader'},
  search:{label:'search',fallback:'Search',mode:'compact',guide:'media/search'},
  dashboard:{label:'dashboard',fallback:'Dashboard',mode:'plain',guide:'general/dashboard'},
  'ai-chat':{label:'ai_chat',fallback:'AI Chat',mode:'plain',guide:'vocab/ai-chat'},
  review:{label:'review',fallback:'Review',mode:'plain',guide:'vocab/review'},
  'saved-words':{label:'saved_words',fallback:'Saved Words',mode:'plain',guide:'vocab/saved-words'},
  'saved-source':{label:'saved_words',fallback:'Saved Source',mode:'plain'},
  'watch-history':{label:'watch_history',fallback:'Watch History',mode:'plain',guide:'media/watch-history'},
  'liked-videos':{label:'liked_videos',fallback:'Liked Videos',mode:'plain'},
  'my-channels':{label:'my_channels',fallback:'My Channels',mode:'plain'},
  playlists:{label:'playlists',fallback:'Playlists',mode:'plain',guide:'media/playlists'},
  profile:{label:'profile',fallback:'Profile',mode:'plain',guide:'account/profile'},
  settings:{label:'settings',fallback:'Settings',mode:'plain',guide:'general/settings'},
  'settings/dashboard':{label:'dashboard',fallback:'Dashboard Settings',mode:'plain'},
  'settings/display':{label:'display',fallback:'Display Settings',mode:'plain'},
  'settings/playback':{label:'playback',fallback:'Playback Settings',mode:'plain'},
  'settings/review':{label:'review',fallback:'Review Settings',mode:'plain'},
  'settings/search':{label:'search',fallback:'Search Settings',mode:'plain'},
  'settings/speech':{label:'speech',fallback:'Speech Settings',mode:'plain'},
  'local-media':{label:'local_media',fallback:'Local Media',mode:'plain',guide:'media/local-media'},
  'study-time':{label:'study_time',fallback:'Study Time',mode:'plain',guide:'vocab/study-time'},
  'go-pro':{label:'go_pro',fallback:'Go Pro',mode:'plain',guide:'account/subscription'},
  'level-setup':{label:'current_level',fallback:'Set Your Level',mode:'plain'},
  design:{label:'design_workbench',fallback:'Design Workbench',mode:'plain'},
  tokenizer:{label:'tokenizer_test',fallback:'Tokenizer',mode:'plain'},
};
const guides:Record<string,string>={
 'media/explore':'explore','media/live-tv':'live-tv','media/tv-shows':'tv-shows','media/channels':'channels',
 'reading/reader':'notes-reader','reading/web-reader':'web-reader','reading/epub':'ebook-reader','reading/image-reader':'image-reader',
 'vocab/dictionary':'dictionary','vocab/grammar':'grammar','vocab/word-list':'word-list','vocab/level-test':'level-test',
 'vocab/learning-path':'learning-path','vocab/tasks':'tasks','vocab/review':'review-guide','vocab/ai-chat':'ai-chat-guide'
};
export type PairParams={l1:string;l2:string;[key:string]:string};
export function pairDescriptor(route:string,params:PairParams):ShareDescriptor {
  const l1=validLocale(params.l1),l2=l2s.has(params.l2)?params.l2:'';
  const pair='/'+l1+'/'+l2;
  const unknown:ShareDescriptor={mode:'plain',title:brand,description:'',canonical:'/',l1};
  if(!l2||!l1s.has(params.l1))return unknown;
  const lang=languageName(l2,l1);
  if (route==='watch/[videoId]' || route==='channel/[channelId]' || route==='tv-shows/[id]') {
    const [family,id,entry,valid,coverKey] = route.startsWith('watch') ? ['videos',params.videoId,'video',/^[\w-]{11}$/,'explore'] as const :
      route.startsWith('channel') ? ['channels',params.channelId,'channel',/^UC[\w-]{22}$/,'channels'] as const :
      ['shows',params.id,'tv_show',/^\d{1,12}$/,'tv-shows'] as const;
    const current=valid.test(id||'') ? catalogue[family][l2+':'+id] : undefined;
    const label=message(l1,'title.'+entry,entry==='tv_show'?'TV Show':entry==='channel'?'Channel':'Video');
    const path=pair+'/'+route.split('/')[0];
    if(!current)return {mode:'plain',title:label+' · '+lang,description:'',canonical:pair+'/'+(family==='videos'?'explore':family==='channels'?'channels':'tv-shows'),l1};
    const cover=family==='videos'?{url:'/api/asset-proxy/img.youtube.com/vi/'+id+'/hqdefault.jpg',width:480,height:360}:coverFor(coverKey,l2);
    return {mode:'illustrated',title:current.title+' · '+lang,description:message(l1,'feature.dual_subtitles_desc','Watch with interactive subtitles.'),canonical:path+'/'+encodeURIComponent(id!),cover,l1};
  }
  if(route==='dictionary/word/[word]' || route==='dictionary/entry/[dictionaryId]/[entryId]'){
    const label=message(l1,'title.dictionary','Dictionary');
    const word=route.includes('/word/')?cleanPreviewText(params.word||'',72):'';
    // Framework params are already decoded; never decode malformed input a second time.
    const safeWord=word&&!/[<>/\\]/.test(word)&&word===params.word;
    const base=pair+'/dictionary';
    return {mode:'illustrated',title:(safeWord?word+' · ':'')+label+' · '+lang,description:message(l1,'feature.tap_to_dictionary_desc','Look up words and examples.'),canonical:safeWord?base+'/word/'+encodeURIComponent(word):base,cover:coverFor('dictionary',l2),l1};
  }
  const family=route.replace(/\/\[.*$/,'');
  const config=routes[route]??routes[family];
  if(!config)return unknown;
  // Nested routes lack verified public resource metadata; default to plain.
  const eligible = !(route==='grammar'&&!supportsGrammar(l2)
    || route==='word-list'&&!supportsWordList(l2)
    || route==='level-test'&&!supportsLevelTest(l2)
    || route==='tasks'&&!hasTextbookForL2(l2));
  const mode=route.includes('[')||!eligible?'plain':config.mode;
  const label=message(l1,'title.'+config.label,config.fallback);
  const title=label+' · '+(route.startsWith('settings/')?message(l1,'title.settings','Settings'):mode==='plain'||route==='about'?brand:lang);
  const description=config.desc?message(l1,config.desc,config.fallback):config.guide?docs[l1]?.[config.guide]?.description||docs.en?.[config.guide]?.description||'': '';
  const cover=mode==='illustrated'&&config.cover?coverFor(config.cover,route==='about'?undefined:l2):undefined;
  return {mode:mode==='illustrated'&&!cover?'compact':mode,title,description,canonical:pair+(family?'/'+family:''),cover,l1};
}
export function pairMetadata(route:string,params:PairParams):Metadata {return buildShareMetadata(pairDescriptor(route,params));}
export function publicMetadata(route:string,l1Input?:string):Metadata {
  const l1=validLocale(l1Input),localeSuffix=l1Input&&l1s.has(l1Input)?'?l1='+encodeURIComponent(l1):'';
  if(route==='/')return buildShareMetadata({mode:'illustrated',title:brand+' · '+message(l1,'landing.hero_title_1','Learn languages')+' '+message(l1,'landing.hero_title_2','through video.'),description:message(l1,'landing.hero_desc','Learn through video and reading.'),canonical:'/'+localeSuffix,cover:coverFor('brand'),l1});
  if(route==='/get-apps')return buildShareMetadata({mode:'illustrated',title:message(l1,'landing.get_apps','Get the apps')+' · '+brand,description:message(l1,'landing.reading_desc','Read and learn on every device.'),canonical:route+localeSuffix,cover:coverFor('brand'),l1});
  if(route==='/support'||route==='/docs')return buildShareMetadata({mode:'compact',title:message(l1,route==='/support'?'title.support':'title.documentation',route==='/support'?'Support':'Documentation')+' · '+brand,description:message(l1,route==='/support'?'msg.contact_support':'docs.guides_reference','Guides and support.'),canonical:route+localeSuffix,l1});
  const controls:Record<string,[string,string]>={
    '/login':['login','Log In'],'/logout':['logout','Log Out'],'/register':['register','Create Account'],
    '/forgot-password':['reset_password','Reset Password'],'/password-reset':['reset_password','Reset Password'],
    '/auth/confirm':['verify_your_email','Verify Your Email'],'/auth/verified':['email_verified','Email Verified'],
    '/go-pro-error':['payment_issue','Subscription Issue'],'/go-pro-success':['subscribed','Subscribed'],
    '/language-select':['select_language','Select Language'],'/index':['app_name',brand],
  };
  const [key,fallback]=controls[route]??['app_name',brand];
  return buildShareMetadata({mode:'plain',title:key==='app_name'?brand:message(l1,'title.'+key,fallback)+' · '+brand,description:'',canonical:route,l1});
}
export function docsMetadata(slug:string,l1Input?:string):Metadata {
  const l1=validLocale(l1Input);
  const doc=docs[l1]?.[slug]||docs.en?.[slug];
  if(!doc)return buildShareMetadata({mode:'plain',title:message(l1,'title.page_not_found','Page Not Found'),description:'',canonical:'/docs',l1});
  const cover=guides[slug]?coverFor(guides[slug]):undefined;
  return buildShareMetadata({mode:slug==='privacy-policy'?'plain':cover?'illustrated':'compact',title:doc.title+' · '+brand,description:slug==='privacy-policy'?'':doc.description,canonical:'/docs/'+slug.split('/').map(encodeURIComponent).join('/')+'?l1='+encodeURIComponent(l1),cover,l1});
}
