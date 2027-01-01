/**
 * Deliberate offline maintenance command (macOS for mapped color flags).
 * Normal builds consume checked-in immutable assets; zero network I/O.
 * The reviewed SVGs embed authorized catalogue source images. They are a
 * persistent, version-controlled source cache, not remote URLs.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const design = path.join(root,'docs/specs/assets/spec-164');
const out = path.join(root,'apps/web/public/img/share/v1');
const manifestPath = path.join(root,'apps/web/src/data/share-assets.json');
const stage = path.join(root,'tmp/share-preview-assets');
await fs.mkdir(out,{recursive:true});
await fs.mkdir(stage,{recursive:true});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const families=['explore','live-tv','tv-shows','channels','notes-reader','web-reader','ebook-reader','image-reader','dictionary','grammar','word-list','level-test','learning-path','tasks','review-guide','ai-chat-guide'];
const shared = await fs.readFile(path.join(root,'packages/shared/src/language-data.ts'),'utf8');
const flagsBlock = shared.match(/const LANGUAGE_FLAGS:[^=]+=(\s*\{[\s\S]*?\n\});/)?.[1];
if(!flagsBlock) throw Error('Cannot find shared flag mapping');
const flags=Object.fromEntries([...flagsBlock.matchAll(/(?:'([^']+)'|([a-z]+)):\s*'([^']+)'/g)].map(m=>[m[1]||m[2],m[3]]).filter(([,flag])=>flag!=='🌐'&&flag!=='👋'));
const constants=await fs.readFile(path.join(root,'packages/shared/src/constants.ts'),'utf8');
const codes=[...constants.match(/export const SUPPORTED_L2S = \[([\s\S]*?)\] as const;/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
const mapped=Object.fromEntries(codes.filter(c=>flags[c]).map(c=>[c,flags[c]]));
const byFlag={};
for(const [code,flag] of Object.entries(mapped)) byFlag[flag]??=code;
const unique=Object.fromEntries(Object.entries(byFlag).map(([flag,code])=>[code,flag]));
const flagManifest=path.join(stage,'flags.json');
await fs.writeFile(flagManifest,JSON.stringify(unique));
const inputFiles=(await fs.readdir(design)).filter(f=>f.endsWith('.svg')&&!f.startsWith('full-cards-')).sort();
const inputHash=hash(Buffer.concat([Buffer.from(shared),Buffer.from(constants),await fs.readFile(fileURLToPath(import.meta.url)),await fs.readFile(path.join(root,'scripts/share-preview/render-flags.swift')),await fs.readFile(path.join(design,'../spec-164-default-cover.png')),...await Promise.all(inputFiles.map(f=>fs.readFile(path.join(design,f))))]));
const fingerprintPath=path.join(root,'apps/web/src/data/share-asset-input-hash.json');
try{
 const previous=JSON.parse(await fs.readFile(fingerprintPath,'utf8'));
 const existing=JSON.parse(await fs.readFile(manifestPath,'utf8'));
 if(previous.hash===inputHash){
  await Promise.all([...new Set(Object.values(existing))].map(url=>fs.access(path.join(root,'apps/web/public',url.slice(1)))));
  process.stdout.write('Warm export: unchanged source assets, no image generation or requests\n');
  process.exit(0);
 }
}catch{/* missing or changed inputs: regenerate offline */}
execFileSync('swift',[path.join(root,'scripts/share-preview/render-flags.swift'),flagManifest,stage],{stdio:'inherit'});
const manifest={};
async function publish(key,pipeline) {
 const bytes=await pipeline.flatten({background:'#10111c'}).jpeg({quality:84,mozjpeg:true}).toBuffer();
 if(bytes.length>250*1024) throw Error('Asset over budget: '+key);
 const name=key+'.'+hash(bytes).slice(0,16)+'.jpg';
 try{await fs.access(path.join(out,name))}catch{await fs.writeFile(path.join(out,name),bytes)}
 manifest[key]='/img/share/v1/'+name;
}
await publish('brand',sharp(await fs.readFile(path.join(design,'../spec-164-default-cover.png'))));
for(const family of families) {
 const svg=await fs.readFile(path.join(design,family+'.svg'));
 // Rasterize the self-contained editable SVG just once.
 const base=await sharp(svg).resize(1200,630).png().toBuffer();
 await publish(family,sharp(base));
 if(['review-guide','ai-chat-guide'].includes(family)) continue;
 for (const [flag,representative] of Object.entries(byFlag)) {
  const flagImage=await sharp(path.join(stage,representative+'.png')).trim().resize(95,67,{fit:'inside'}).png().toBuffer();
  const flagMeta=await sharp(flagImage).metadata();
  await publish(family+'-'+representative,sharp(base).composite([{input:flagImage,left:1035+Math.floor((95-flagMeta.width)/2),top:46+Math.floor((67-flagMeta.height)/2)}]));
  for(const [code,value] of Object.entries(mapped))if(value===flag)manifest[family+'-'+code]=manifest[family+'-'+representative];
 }
}
for(const file of await fs.readdir(design)) {
 const match=file.match(/^(explore|live-tv|tv-shows|channels)-([a-z]+)-example\.svg$/);
 if(match&&codes.includes(match[2])) await publish(match[1]+'-'+match[2]+'-gallery',sharp(await fs.readFile(path.join(design,file))).resize(1200,630));
}
const tmp=manifestPath+'.tmp';
await fs.writeFile(tmp,JSON.stringify(manifest,null,2)+'\n');
await fs.rename(tmp,manifestPath);
await fs.writeFile(fingerprintPath,JSON.stringify({hash:inputHash})+'\n');
process.stdout.write('Static mappings: '+Object.keys(manifest).length+'; no source requests\n');
