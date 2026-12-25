import type { FixedLayoutArchive, FixedLayoutPage } from '@langplayer/utils';
import type { PdfRenderOptions } from '../modules/pdf-render/src';

/** Only the validated shared plan and local archive assets reach the renderer. */
export async function fixedPagePayload(archive: FixedLayoutArchive, page: number, options: PdfRenderOptions) {
  const spec = archive.pages[page - 1];
  if (!spec || spec.layers.length > 32) throw new Error('Invalid illustrated EPUB page');
  let bytes = 0;
  const read = async (path: string) => {
    const value = await archive.zip.file(path)?.async('base64');
    if (!value || (bytes += value.length) > 48 * 1024 * 1024) throw new Error('Illustrated page assets exceed budget');
    return value;
  };
  const images = await Promise.all(spec.layers.map(async layer => ({ ...layer,
    data: `data:image/${/\.jpe?g$/i.test(layer.path) ? 'jpeg' : layer.path.split('.').pop()!.toLowerCase()};base64,${await read(layer.path)}`,
  })));
  const fonts = [];
  for (const font of spec.fonts ?? []) {
    const raw = await read(font.path);
    if (raw.length <= 11 * 1024 * 1024) fonts.push({ family: font.family, data: raw });
  }
  return { spec: { width: spec.width, height: spec.height, textLayers: spec.textLayers }, images, fonts,
    maxDimension: Math.max(1, Math.min(4096, options.maxDimension || 4096)),
    format: options.format === 'png' ? 'png' : 'jpeg', quality: Math.max(1, Math.min(100, options.quality ?? 85)) / 100 };
}

/** EPUB spine fallback is the same 1-based source-page protocol as web. */
export function fixedLayoutResume(pages: FixedLayoutPage[], pdfPage?: number | null, spineIndex?: number | null) {
  return Math.max(1, Math.min(pages.length, (Number.isInteger(pdfPage) && pdfPage! > 0) ? pdfPage! : (Number.isInteger(spineIndex) ? spineIndex! + 1 : 1)));
}

// The document contains ONLY app-authored code. No EPUB HTML or CSS is mounted.
// JSON escaping prevents publication text from closing the script tag.
export function fixedPageHtml(payload: Awaited<ReturnType<typeof fixedPagePayload>>) {
  const json = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; script-src 'unsafe-inline'; connect-src 'none'; style-src 'none'; base-uri 'none'; form-action 'none'"></head><body><script>
const input=${json};
const post = result => window.ReactNativeWebView.postMessage(JSON.stringify(result));
function drawTextLayer(ctx, layer, fontNames) {
  const chunks=[]; let lineWidth=0, y=layer.y;
  const font=s=>{ const name=fontNames.get(s.family.toLowerCase()) || (/^[\\w -]+$/.test(s.family)?s.family:'Georgia'); return (s.italic?'italic ':'')+s.weight+' '+s.size+'px "'+name+'", Georgia, serif'; };
  const flush=()=>{
    while(chunks.length&&!chunks[chunks.length-1].text.trim())lineWidth-=chunks.pop().width;
    if(!chunks.length)return;
    const size=Math.max(...chunks.map(c=>c.style.size)); const h=Math.max(...chunks.map(c=>c.style.lineHeight));
    let x=layer.x+(layer.align==='center'?(layer.width-lineWidth)/2:layer.align==='right'?layer.width-lineWidth:0);
    ctx.textAlign='left';ctx.textBaseline='alphabetic';
    for(const c of chunks){ctx.font=font(c.style);ctx.fillStyle='#000';ctx.fillStyle=c.style.color;ctx.fillText(c.text,x,y+(h-size)/2+size*.8);x+=c.width;}
    y+=h;chunks.length=0;lineWidth=0;
  };
  let runs=layer.runs;
  if(layer.fitSingleLine){
    const measured=runs.reduce((sum,run)=>{ctx.font=font(run.style);return sum+ctx.measureText(run.text).width;},0);
    const factor=Math.min(1,(layer.width-2)/Math.max(1,measured));
    runs=runs.map(run=>({...run,style:{...run.style,size:run.style.size*factor,lineHeight:run.style.lineHeight*factor}}));
  }
  for(const run of runs){for(const part of run.text.split(/(\\n| +)/).filter(Boolean)){
    if(part==='\\n'){flush();continue;}
    if(!part.trim()&&(!chunks.length||!chunks[chunks.length-1].text.trim()))continue;
    ctx.font=font(run.style);const w=ctx.measureText(part).width;
    if(!layer.fitSingleLine&&part.trim()&&chunks.length&&lineWidth+w>layer.width+1)flush();
    chunks.push({text:part,style:run.style,width:w});lineWidth+=w;
  }}flush();
}
(async()=>{
 const loaded=await Promise.all(input.images.map(async layer=>{const img=new Image();img.src=layer.data;await img.decode();return {img,layer};}));
 const width=input.spec.width ?? Math.max(...loaded.map(({img,layer})=>layer.x+(layer.width??img.naturalWidth)));
 const height=input.spec.height ?? Math.max(...loaded.map(({img,layer})=>layer.y+(layer.height??img.naturalHeight)));
 if(!(width>0&&height>0))throw new Error('Invalid page dimensions');
 const ratio=Math.min(1,input.maxDimension/Math.max(width,height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.scale(canvas.width/width,canvas.height/height);
 for(const {img,layer} of loaded)ctx.drawImage(img,layer.x,layer.y,layer.width??img.naturalWidth,layer.height??img.naturalHeight);
 const names=new Map();let index=0;
 for(const f of input.fonts){try{const name='lp-epub-'+(++index);const bytes=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0));const face=await new FontFace(name,bytes.buffer).load();document.fonts.add(face);names.set(f.family,name);}catch{}}
 for(const layer of input.spec.textLayers??[])drawTextLayer(ctx,layer,names);
 post({image:canvas.toDataURL('image/'+input.format,input.quality),width:canvas.width,height:canvas.height});canvas.width=canvas.height=0;
})().catch(()=>post({error:true}));</script></body></html>`;
}
