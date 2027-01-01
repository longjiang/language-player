/** Build bounded public-only metadata from committed source catalogs, offline. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=(p)=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const write=(name,data)=>{ const file=path.join(root,'apps/web/src/data',name); fs.writeFileSync(file+'.tmp',JSON.stringify(data)+'\n');fs.renameSync(file+'.tmp',file); };
const locales=fs.readdirSync(path.join(root,'packages/shared/locales')).filter(f=>f.endsWith('.json'));
const en=read('packages/shared/locales/en.json');
const get=(o,k)=>k.split('.').reduce((v,key)=>v?.[key],o);
const keys=['title','docs','feature','landing'];
const messages={};const docs={};
const norm=s=>s.replace(/\{\{[^}]+\}\}|\{(?:icon:|@)[^}]+\}|<[^>]+>/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_`#]/g,'').replace(/\s+/g,' ').trim();
for(const file of locales){
 const l1=file.slice(0,-5);const source=read('packages/shared/locales/'+file);
 const resolve=s=>s.replace(/\{\$([\w.]+)\}/g,(_,k)=>get(source,k)??get(en,k)??'');
 messages[l1]={};
 for(const group of keys)for(const [key,value] of Object.entries(en[group]??{})){
  if(typeof value==='string'&&!/\{/.test(value))messages[l1][group+'.'+key]=source[group]?.[key]??value;
 }
 for(const k of ['msg.contact_support','msg.lookup_words_desc','msg.landing_hero_desc','msg.liked_videos_description','msg.playlists_description','msg.image_reader_empty'])messages[l1][k]=get(source,k)??get(en,k);
 const entries=read('packages/docs/i18n/'+file);
 docs[l1]={};
 for(const e of entries){
  const title=norm(resolve(e.title));
  const body=e.content.split(/\r?\n/).map(s=>s.trim()).find(s=>s&&!s.startsWith('#')&&!s.startsWith('!')&&!s.startsWith('<!--')&&!s.startsWith('|')&&!s.startsWith('-'));
  docs[l1][e.slug]={title,description:norm(resolve(body??title)).slice(0,260)};
 }
}
write('share-locales.json',messages);write('share-docs.json',docs);
const data=read('apps/web/src/data/landing-demo-videos.json');
const sample=read('docs/specs/assets/spec-164/media-gallery-samples.json');
const curateDir=path.join(root,'docs/specs/assets/spec-164/catalogues');
const catalog={videos:{},shows:{},channels:{}};
const video=(l2,v)=>{if(/^[\w-]{11}$/.test(v.youtube_id??v.id)&&typeof v.title==='string'&&Object.keys(catalog.videos).length<5000)catalog.videos[l2+':'+(v.youtube_id??v.id)]={title:v.title.slice(0,240)};};
for(const [l2,entries] of Object.entries(data))if(Array.isArray(entries))for(const v of entries)video(l2,v);
function addCurated(l2,entry){
 for(const v of entry.explore??[])video(l2,v);
 for(const s of entry.shows??[])if(/^\d+$/.test(String(s.id))&&typeof s.title==='string'&&Object.keys(catalog.shows).length<1000)catalog.shows[l2+':'+s.id]={title:s.title.slice(0,240)};
 for(const c of entry.channels??[])if(/^UC[\w-]{22}$/.test(c.id)&&typeof c.title==='string'&&Object.keys(catalog.channels).length<1000)catalog.channels[l2+':'+c.id]={title:c.title.slice(0,240)};
}
addCurated('es',sample);
if(fs.existsSync(curateDir))for(const filename of fs.readdirSync(curateDir).sort()){
 if(!/^[a-z]{2,3}\.json$/.test(filename))continue;
 addCurated(filename.slice(0,-5),JSON.parse(fs.readFileSync(path.join(curateDir,filename),'utf8')));
}
if(gzipSync(JSON.stringify(catalog)).length>2*1024*1024)throw Error('Public catalogue exceeds compressed size budget');
write('share-catalogue.json',catalog);
process.stdout.write('Public catalogue and localized metadata written\n');
