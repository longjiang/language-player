/**
 * Explicit operator-run refresh; never invoked by build, Next, or crawlers.
 * Only reviewed public catalogue manifests are accepted. Reuses a durable
 * local source cache with validators; the resulting self-contained SVG is
 * checked in, so deployments need neither the cache nor network access.
 * Usage: node scripts/share-preview/refresh-galleries.mjs es reviewed.json [--refresh] [--cache-only] [--seed-dir=local-directory]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const design=path.join(root,'docs/specs/assets/spec-164');
const cache=path.join(root,'tmp/share-preview-source-cache');
const [l2,manifestFile,...args]=process.argv.slice(2);
const refresh=args.includes('--refresh');
const cacheOnly=args.includes('--cache-only');
const seedArg=args.find(v=>v.startsWith('--seed-dir='));
const seedDir=seedArg?path.resolve(seedArg.slice(11)):null;
const constants=await fs.readFile(path.join(root,'packages/shared/src/constants.ts'),'utf8');
const codes=[...constants.match(/export const SUPPORTED_L2S = \[([\s\S]*?)\] as const;/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
if(!codes.includes(l2)||!manifestFile)throw Error('Provide a supported learning language and reviewed public manifest');
const source=JSON.parse(await fs.readFile(manifestFile,'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const byteLimit=2*1024*1024, cacheLimit=128*1024*1024, ttl=7*86400*1000;
const allowed=new Set(['i.ytimg.com','img.youtube.com','yt3.ggpht.com','yt3.googleusercontent.com','i.imgur.com']);
await fs.mkdir(cache,{recursive:true});
let fetched=0,hits=0,notModified=0,failed=0;
const manifestDir=path.join(design,'catalogues');
const publishedPath=path.join(manifestDir,l2+'.json');
const published=await readJson(publishedPath)??{};
async function readJson(p){try{return JSON.parse(await fs.readFile(p,'utf8'));}catch{return null;}}
async function getSource(row){
 const u=new URL(row.url);
 if(u.protocol!=='https:'||!allowed.has(u.hostname)||u.username||u.password||u.port||u.search||u.hash)throw Error('Unapproved public image URL');
 const key=hash(u.href), metaFile=path.join(cache,key+'.json');
 let meta=await readJson(metaFile),bytes=null;
 if(meta?.digest&&/^[0-9a-f]{64}$/.test(meta.digest)){
  try{const b=await fs.readFile(path.join(cache,meta.digest+'.bin'));if(hash(b)===meta.digest&&b.length<=byteLimit)bytes=b;}catch{/* missing cache */}
 }
 if(!bytes&&seedDir&&typeof row.file==='string'&&path.basename(row.file)===row.file){
  const seeded=await fs.readFile(path.join(seedDir,row.file));
  if(seeded.length>byteLimit)throw Error('Seed exceeds image limit');
  const info=await sharp(seeded,{limitInputPixels:16_000_000}).metadata();
  if(!['jpeg','png','webp','gif'].includes(info.format))throw Error('Invalid local seed');
  const digest=hash(seeded);meta={url:u.href,digest,checked:Date.now()};
  await fs.writeFile(path.join(cache,digest+'.bin'),seeded);
  await fs.writeFile(metaFile,JSON.stringify(meta));bytes=seeded;
 }
 if(bytes&&Date.now()-meta.checked<ttl){hits++;return bytes;}
 if(!refresh){if(bytes){hits++;return bytes;}throw Error('Source not cached; run deliberate --refresh to retrieve approved artwork');}
 const headers={};
 if(bytes&&meta.etag)headers['If-None-Match']=meta.etag;
 if(bytes&&meta.lastModified)headers['If-Modified-Since']=meta.lastModified;
 const res=await fetch(u,{headers,redirect:'error',signal:AbortSignal.timeout(8000)});
 if(res.status===304&&bytes){notModified++;await fs.writeFile(metaFile,JSON.stringify({...meta,checked:Date.now()}));return bytes;}
 if(!res.ok||!res.headers.get('content-type')?.startsWith('image/')||Number(res.headers.get('content-length'))>byteLimit)throw Error('Invalid or unavailable image');
 if(!res.body)throw Error('Empty image response');
 const chunks=[];let total=0;
 for await(const chunk of res.body){total+=chunk.length;if(total>byteLimit)throw Error('Image exceeds cache budget');chunks.push(chunk);}
 bytes=Buffer.concat(chunks);
 const info=await sharp(bytes,{limitInputPixels:16_000_000}).metadata();
 if(!['jpeg','png','webp','gif'].includes(info.format))throw Error('Unexpected source image format');
 const digest=hash(bytes);
 await fs.writeFile(path.join(cache,digest+'.bin'),bytes);
 await fs.writeFile(metaFile,JSON.stringify({url:u.href,digest,checked:Date.now(),etag:res.headers.get('etag'),lastModified:res.headers.get('last-modified')}));
 fetched++;return bytes;
}
const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
for(const [kind,name,n] of [['explore','explore',12],['shows','tv-shows',12],['channels','channels',8],['live-tv','live-tv',8]]){
 const rows=source[kind];if(!rows)continue;
 // Incomplete or duplicate curation must not replace a complete prior gallery.
 if(!Array.isArray(rows)||rows.length!==n||new Set(rows.map(i=>i.id)).size!==n){failed++;continue;}
 try{
  if(cacheOnly){for(const row of rows)await getSource(row);continue;}
  const template=await fs.readFile(path.join(design,name+'-es-example.svg'),'utf8');
  const header=template.split('<g inkscape:groupmode="layer" inkscape:label="Public catalogue gallery">')[0];
  const parts=[header,'<g inkscape:groupmode="layer" inkscape:label="Public catalogue gallery">'];
  for(let i=0;i<n;i++){
   const row=rows[i];const bytes=await getSource(row);
   const isGrid=n===12, isLogo=kind==='live-tv';
   const x=isGrid?80+(i%4)*270:105+(i%4)*260, y=isGrid?132+Math.floor(i/4)*157:132+Math.floor(i/4)*207;
   const w=isGrid?230:212,h=isGrid?129:166;
   const pic=await sharp(bytes,{limitInputPixels:16_000_000}).resize(isGrid?460:260,isGrid?258:260,{fit:isGrid?'cover':'contain',background:isLogo?'#f1f3f8':'#fff'}).jpeg({quality:85}).toBuffer();
   const uri='data:image/jpeg;base64,'+pic.toString('base64');
   const shape=kind==='channels'?'<circle cx="'+(x+106)+'" cy="'+(y+83)+'" r="76"/>':'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+(isGrid?9:22)+'"/>';
   const bitmap=kind==='channels'?'<image x="'+(x+30)+'" y="'+(y+7)+'" width="152" height="152" href="'+uri+'"/>':'<image x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" preserveAspectRatio="xMidYMid '+(isGrid?'slice':'meet')+'" href="'+uri+'"/>';
   parts.push('<g><title>'+xml(row.title)+'</title><clipPath id="c'+i+'">'+shape+'</clipPath><g clip-path="url(#c'+i+')">'+(isLogo?'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="#f1f3f8"/>':'')+bitmap+'</g></g>');
  }
  parts.push('</g></svg>');
  const svg=parts.join('\n').replace(/<title>[^<]*<\/title>/,'<title>'+xml(name+' · '+l2)+'</title>');
  const output=path.join(design,name+'-'+l2+'-example.svg');
  let previous;try{previous=await fs.readFile(output,'utf8');}catch{/* first gallery */}
  if(svg!==previous){await fs.writeFile(output+'.tmp',svg);await fs.rename(output+'.tmp',output);}
  published[kind]=rows.map(({id,title,url})=>({id,title,url}));
 }catch(error){failed++;process.stderr.write('Retained last good '+name+' / '+l2+': '+error.message+'\n');}
}
if(!cacheOnly&&Object.keys(published).length){
 await fs.mkdir(manifestDir,{recursive:true});
 await fs.writeFile(publishedPath+'.tmp',JSON.stringify(published,null,2)+'\n');
 await fs.rename(publishedPath+'.tmp',publishedPath);
}
// Bound cache by oldest blobs first; metadata references to evicted blobs
// naturally miss on a future explicitly authorized refresh.
const entries=await Promise.all((await fs.readdir(cache)).map(async name=>({name,...await fs.stat(path.join(cache,name))})));
let size=entries.reduce((n,e)=>n+e.size,0);
for(const e of entries.sort((a,b)=>a.mtimeMs-b.mtimeMs))if(size>cacheLimit){await fs.unlink(path.join(cache,e.name));size-=e.size;}
process.stdout.write(JSON.stringify({fetched,hits,notModified,failed,cacheBytes:size})+'\n');
if(failed)process.exitCode=1;
