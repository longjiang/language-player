/** Render the shared EPUB layout plan on a browser canvas. */
import { parseFixedLayoutArchive, type FixedLayoutPage, type TextLayer, type TextStyle } from '@langplayer/utils';
export type { FixedLayoutPage } from '@langplayer/utils';
export interface FixedLayoutEpub { pages: FixedLayoutPage[]; renderPage: (page: number, scale: number) => Promise<string>; }
function drawTextLayer(ctx: CanvasRenderingContext2D, layer: TextLayer, fontNames: Map<string,string>) {
  const chunks: {text:string;style:TextStyle;width:number}[] = [];
  let lineWidth=0, y=layer.y;
  const font = (s: TextStyle) => {
    const name=fontNames.get(s.family.toLowerCase()) ?? (/^[\w -]+$/.test(s.family) ? s.family : 'Georgia');
    return `${s.italic?'italic ':''}${s.weight} ${s.size}px "${name}", Georgia, serif`;
  };
  const flush=()=>{
    while(chunks.length && !chunks[chunks.length-1]!.text.trim()) lineWidth-=chunks.pop()!.width;
    if(!chunks.length)return;
    const size=Math.max(...chunks.map(c=>c.style.size));
    const h=Math.max(...chunks.map(c=>c.style.lineHeight));
    let x=layer.x+(layer.align==='center'?(layer.width-lineWidth)/2:layer.align==='right'?layer.width-lineWidth:0);
    ctx.textAlign='left';ctx.textBaseline='alphabetic';
    for(const chunk of chunks){ctx.font=font(chunk.style);ctx.fillStyle='#000';ctx.fillStyle=chunk.style.color;ctx.fillText(chunk.text,x,y+(h-size)/2+size*.8);x+=chunk.width;}
    y+=h;chunks.length=0;lineWidth=0;
  };
  let runs = layer.runs;
  if (layer.fitSingleLine) {
    const measured = runs.reduce((sum, run) => {ctx.font=font(run.style); return sum + ctx.measureText(run.text).width;},0);
    const factor = Math.min(1, (layer.width - 2) / Math.max(1, measured));
    runs = runs.map(run => ({ ...run, style: { ...run.style, size:run.style.size*factor, lineHeight:run.style.lineHeight*factor } }));
  }
  for(const run of runs){
    ctx.font=font(run.style);
    for(const part of run.text.split(/(\n| +)/).filter(Boolean)){
      if(part==='\n'){flush();continue;}
      if(!part.trim()&&!chunks.length)continue;
      if(!part.trim() && chunks.length && !chunks[chunks.length-1]!.text.trim())continue;
      ctx.font=font(run.style);
      const w=ctx.measureText(part).width;
      if(!layer.fitSingleLine&&part.trim()&&chunks.length&&lineWidth+w>layer.width+1)flush();
      chunks.push({text:part,style:run.style,width:w});lineWidth+=w;
    }
  }
  flush();
}

export async function openFixedLayoutEpub(data: ArrayBuffer): Promise<FixedLayoutEpub | null> {
  const archive = await parseFixedLayoutArchive(data);
  if (!archive) return null;
  const { pages, zip } = archive;
  try {
    return { pages,
      async renderPage(page, scale) {
        const spec = pages[page - 1];
        if (!spec) throw new Error('Invalid illustrated EPUB page');
        const images = await Promise.all(spec.layers.map(async layer => {
          const blob = new Blob([await zip.file(layer.path)!.async('arraybuffer')], {
            type: /\.jpe?g$/i.test(layer.path) ? 'image/jpeg' : 'image/' + layer.path.split('.').pop()!.toLowerCase(),
          });
          const url = URL.createObjectURL(blob);
          try {
            const img = new Image();
            img.src = url;
            await img.decode();
            return { img, layer };
          } finally { URL.revokeObjectURL(url); }
        }));
        const width = spec.width ?? Math.max(...images.map(({ img, layer }) => layer.x + (layer.width ?? img.naturalWidth)));
        const height = spec.height ?? Math.max(...images.map(({ img, layer }) => layer.y + (layer.height ?? img.naturalHeight)));
        const ratio = Math.min(scale, 1, 4096 / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        // White paper is part of the publication, independent of UI theme.
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(canvas.width / width, canvas.height / height);
        for (const { img, layer } of images) ctx.drawImage(img, layer.x, layer.y, layer.width ?? img.naturalWidth, layer.height ?? img.naturalHeight);
        const fontNames=new Map<string,string>();
        const loadedFonts: FontFace[]=[];
        try {
          for (const font of spec.fonts ?? []) {
            try {
              const bytes=await zip.file(font.path)!.async('arraybuffer');
              if (bytes.byteLength>8*1024*1024) continue;
              const name='lp-epub-'+Math.random().toString(36).slice(2);
              const face=await new FontFace(name,bytes).load();
              document.fonts.add(face);loadedFonts.push(face);fontNames.set(font.family,name);
            } catch {/* Native fallback if the archive font cannot be decoded. */}
          }
          for (const layer of spec.textLayers ?? []) drawTextLayer(ctx,layer,fontNames);
          return canvas.toDataURL('image/png');
        } finally {
          for(const face of loadedFonts)document.fonts.delete(face);
          canvas.width=canvas.height=0;
        }
      },
    };
  } catch {
    return null;
  }
}
