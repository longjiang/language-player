/** Raster fixed-layout EPUBs, including legacy Kindle picture-book spreads. Never mount publication HTML or load remote
 * resources: only archive-local raster images are drawn to a canvas. */
import JSZip from 'jszip';
import { resolvePath } from './epub-book';

type Layer = { path: string; x: number; y: number; width?: number; height?: number };
type TextStyle = { family: string; size: number; color: string; weight: string; italic: boolean; lineHeight: number; align: 'left' | 'center' | 'right' };
type TextRun = { text: string; style: TextStyle };
type TextLayer = { x: number; y: number; width: number; align: TextStyle['align']; runs: TextRun[] };
type LocalFont = { family: string; path: string };
export type FixedLayoutPage = { href: string; width?: number; height?: number; layers: Layer[]; embeddedText?: string; textLayers?: TextLayer[]; fonts?: LocalFont[] };
export interface FixedLayoutEpub {
  pages: FixedLayoutPage[];
  renderPage: (page: number, scale: number) => Promise<string>;
}

const nodes = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagName('*')).filter(el => el.localName === name);
const parse = (xml: string) => new DOMParser().parseFromString(xml.replace(/&nbsp;/g, '&#160;'), 'application/xml');
const dir = (p: string) => p.substring(0, Math.max(0, p.lastIndexOf('/')));
const pixel = (value: string | undefined) => {
  if (!value) return undefined;
  if (!/^\s*-?(?:\d+(?:\.\d+)?|\.\d+)(?:px)?\s*$/.test(value)) return undefined;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && Math.abs(n) <= 8192 ? n : undefined;
};
const declarations = (value: string): Record<string, string> => Object.fromEntries(value.split(';').flatMap(s => {
  const colon = s.indexOf(':');
  return colon < 0 ? [] : [[s.slice(0, colon).trim().toLowerCase(), s.slice(colon + 1).trim()]];
}));
const styles = (el: Element) => declarations(el.getAttribute('style') ?? '');
const localPath = (base: string, value: string) => {
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return null;
  return resolvePath(value.startsWith('/') ? '' : dir(base), value);
};
const raster = /\.(?:jpe?g|png|webp|gif|avif)$/i;

type CssRule = { selector: string; specificity: number; values: Record<string, string>; href: string };
const backgroundUrl = (value: string | undefined) => {
  const m = value?.match(/^url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"]+))\s*\)$/i);
  return m?.[1] ?? m?.[2] ?? m?.[3]?.trim();
};

/** Parse only simple detached CSS rules. No styles are injected into the app
 * and no publication resource is loaded except from the ZIP itself. */
async function linkedRules(zip: JSZip, html: Document, path: string): Promise<{rules: CssRule[]; fonts: LocalFont[]}> {
  const rules: CssRule[] = [];
  const fonts: LocalFont[] = [];
  for (const link of nodes(html, 'link')) {
    const href = localPath(path, link.getAttribute('href') ?? '');
    if (link.getAttribute('rel') !== 'stylesheet' || !href?.endsWith('.css')) continue;
    const text = await zip.file(href)?.async('string');
    if (!text) continue;
    const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const values = declarations(match[2]!);
      if (match[1]!.trim().endsWith('@font-face')) {
        const family = values['font-family']?.replace(/["']/g, '').trim().toLowerCase();
        const asset = localPath(href, backgroundUrl(values.src) ?? '');
        if (family && asset && /\.(?:otf|ttf|woff2?)$/i.test(asset) && zip.file(asset)) fonts.push({family, path:asset});
        continue;
      }
      for (const selector of match[1]!.split(',').map(s => s.trim())) {
        if (!selector || !selector.split(/\s+/).every(part => /^(?:[a-z][\w-]*)?(?:[.#][\w-]+)*$/i.test(part) && !!part)) continue;
        const specificity = (selector.match(/#/g)?.length ?? 0) * 10000 + (selector.match(/\./g)?.length ?? 0) * 100 + selector.split(/\s+/).filter(part => /^[a-z]/i.test(part)).length;
        rules.push({ selector, specificity, values, href });
      }
    }
  }
  return {rules, fonts};
}

function resolvedStyles(el: Element, rules: CssRule[], path: string) {
  const css: Record<string, string> = {};
  let backgroundBase = path;
  for (const rule of rules.filter(r => el.matches(r.selector)).sort((a,b) => a.specificity-b.specificity)) {
    Object.assign(css, rule.values);
    if (rule.values['background-image']) backgroundBase = rule.href;
  }
  const inline = styles(el);
  if (inline['background-image']) backgroundBase = path;
  return { css: {...css, ...inline}, backgroundBase };
}

function textOf(el: Element): string {
  const walk = (node: Node): string => node.nodeType === 3 ? (node.textContent ?? '')
    : (node.nodeType === 1 && (node as Element).localName === 'br') ? ' '
    : Array.from(node.childNodes).map(walk).join('');
  return walk(el).replace(/\s+/g, ' ').trim();
}

const baseTextStyle: TextStyle = {family:'Georgia',size:28,color:'#000',weight:'normal',italic:false,lineHeight:42,align:'left'};
function length(value: string | undefined, base: number): number | undefined {
  if (value?.endsWith('%') && /^-?\d+(?:\.\d+)?%$/.test(value)) return Number.parseFloat(value) * base / 100;
  if (value?.endsWith('em') && /^-?\d+(?:\.\d+)?em$/.test(value)) return Number.parseFloat(value) * base;
  return pixel(value);
}
function readTextStyle(css: Record<string,string>, inherited: TextStyle): TextStyle {
  const size = Math.max(1, Math.min(200, length(css['font-size'], inherited.size) ?? inherited.size));
  const h = css['line-height'];
  const lineHeight = h && /^\d+(?:\.\d+)?$/.test(h) ? Number(h)*size : length(h,size) ?? (inherited.lineHeight/inherited.size)*size;
  const family = css['font-family'] && css['font-family'] !== 'inherit'
    ? css['font-family'].split(',')[0]!.replace(/["']/g,'').trim() : inherited.family;
  const weight = css['font-weight'] && /^(?:bold|normal|[1-9]00)$/.test(css['font-weight']) ? css['font-weight'] : inherited.weight;
  const alignment = css['text-align'];
  return {family,size,lineHeight:Math.max(1,Math.min(400,lineHeight)),color:css.color ?? inherited.color,weight,
    italic:css['font-style'] === 'normal' ? false : css['font-style'] === 'italic' || inherited.italic,
    align:alignment === 'center' || alignment === 'right' || alignment === 'left' ? alignment : inherited.align};
}
function makeTextLayer(el: Element, frame: Element, width: number, height: number, getStyle: (el:Element)=>Record<string,string>): TextLayer | null {
  const container = el.closest('[data-app-amzn-ke-text-idx]');
  if (!container || container.parentElement !== frame) return null;
  const box = getStyle(container);
  const x = length(box.left,width), y = length(box.top,height), w = length(box.width,width);
  if (box.position !== 'absolute' || x === undefined || y === undefined || !w || w < 0) return null;
  const runs: TextRun[] = [];
  const walk = (node: Node, inherited: TextStyle) => {
    if (node.nodeType === 3) { const text=node.textContent ?? ''; if(text) runs.push({text:text.replace(/\s+/g,' '),style:inherited}); return; }
    if (node.nodeType !== 1) return;
    const child = node as Element;
    if (child.localName === 'br') {runs.push({text:'\n',style:inherited});return;}
    const style=readTextStyle(getStyle(child),inherited);
    for(const n of Array.from(child.childNodes)) walk(n,style);
  };
  const containerStyle=readTextStyle(box,baseTextStyle);
  walk(el,containerStyle);
  return {x,y,width:w,align:readTextStyle(getStyle(el),containerStyle).align,runs};
}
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
  for(const run of layer.runs){
    ctx.font=font(run.style);
    for(const part of run.text.split(/(\n| +)/).filter(Boolean)){
      if(part==='\n'){flush();continue;}
      if(!part.trim()&&!chunks.length)continue;
      if(!part.trim() && chunks.length && !chunks[chunks.length-1]!.text.trim())continue;
      ctx.font=font(run.style);
      const w=ctx.measureText(part).width;
      if(part.trim()&&chunks.length&&lineWidth+w>layer.width+1)flush();
      chunks.push({text:part,style:run.style,width:w});lineWidth+=w;
    }
  }
  flush();
}

/** Narrow first-pass detection: unsupported or mixed layout returns null, so
 * ordinary EPUBs continue through the existing text model. */
export async function openFixedLayoutEpub(data: ArrayBuffer): Promise<FixedLayoutEpub | null> {
  try {
    const zip = await JSZip.loadAsync(data);
    const container = await zip.file('META-INF/container.xml')?.async('string');
    if (!container) return null;
    const opfPath = nodes(parse(container), 'rootfile')[0]?.getAttribute('full-path');
    if (!opfPath) return null;
    const opfText = await zip.file(opfPath)?.async('string');
    if (!opfText) return null;
    const opf = parse(opfText);
    const fixed = nodes(opf, 'meta').some(el =>
      (el.getAttribute('property') === 'rendition:layout' && el.textContent?.trim() === 'pre-paginated') ||
      (el.getAttribute('name') === 'fixed-layout' && el.getAttribute('content') === 'true'));
    const manifest = new Map(nodes(opf, 'item').map(el => [el.getAttribute('id'), el.getAttribute('href')]));
    const pages: FixedLayoutPage[] = [];
    let legacySpreads = 0;
    for (const item of nodes(opf, 'itemref')) {
      if (item.getAttribute('linear') === 'no') continue;
      const href = manifest.get(item.getAttribute('idref'));
      const path = href && localPath(opfPath, href);
      if (!path || !zip.file(path)) return null;
      if (raster.test(path)) {
        if (!fixed) return null;
        pages.push({ href: path, layers: [{ path, x: 0, y: 0 }] });
        continue;
      }
      const html = parse(await zip.file(path)!.async('string'));
      const body = nodes(html, 'body')[0];
      if (!body || nodes(html, 'parsererror').length) return null;
      const legacyFrame = Array.from(body.children).find(el => el.classList.contains('fs')
        && el.querySelector('#page-img-left, #page-img-right, .singlePage'));
      // For unmarked EPUB2 only a standalone first cover and explicit legacy
      // spread-frame structure qualify; every other spine item must match.
      if (!fixed && !legacyFrame && !(pages.length === 0 && !body.textContent?.trim() && nodes(body, 'img').length === 1)) return null;
      let embeddedText: string | undefined;
      const {rules,fonts} = legacyFrame ? await linkedRules(zip, html, path) : {rules:[],fonts:[]};
      const styleFor = (el: Element) => resolvedStyles(el, rules, path);
      const textLayers: TextLayer[] = [];
      if (legacyFrame) {
        const frameCss = styleFor(legacyFrame).css;
        const fw = pixel(frameCss.width), fh = pixel(frameCss.height);
        if (!fw || !fh) return null;
        const sources = Array.from(legacyFrame.querySelectorAll('.txt'));
        const targets = Array.from(legacyFrame.querySelectorAll('.target-mag'));
        const visibleIndices = new Set<string>();
        const text: string[] = [];
        for (const source of sources) {
          const value = textOf(source);
          if (!value) continue;
          const layer = makeTextLayer(source,legacyFrame,fw,fh,el=>styleFor(el).css);
          if (!layer) return null;
          textLayers.push(layer);
          text.push(value);
          const idx = source.closest('[data-app-amzn-ke-text-idx]')?.getAttribute('data-app-amzn-ke-text-idx');
          if(idx) visibleIndices.add(idx);
        }
        // Hidden magnification text is the fallback only when its real
        // source is empty (e.g. the words are already printed in the raster).
        for(const target of targets) {
          const idx=target.getAttribute('data-app-amzn-ke-text-idx');
          const value=textOf(target);
          if(value && (!idx || !visibleIndices.has(idx))) text.push(value);
        }
        const visibleText = body.cloneNode(true) as Element;
        for (const el of Array.from(visibleText.querySelectorAll('.target-mag, .txt'))) el.remove();
        if (textOf(visibleText)) return null;
        embeddedText = text.filter(Boolean).join('\n\n') || undefined;
        legacySpreads++;
      } else if (body.textContent?.trim()) return null;
      const els = [body, ...Array.from(body.getElementsByTagName('*'))];
      const frame = legacyFrame ?? Array.from(body.children).find(el => {
        const {css} = styleFor(el);
        return !!pixel(css.width) && !!pixel(css.height) && css.position === 'relative';
      });
      const frameStyle = frame ? styleFor(frame).css : {};
      const width = pixel(frameStyle.width);
      const height = pixel(frameStyle.height);
      const layers: Layer[] = [];
      if (legacyFrame && (!width || !height || frameStyle.position !== 'relative')) return null;
      for (const el of els) {
        const {css, backgroundBase} = styleFor(el);
        const background = css['background-image'];
        const src = el.localName === 'img' ? el.getAttribute('src') : backgroundUrl(background);
        if (background && !src) return null;
        if (!src) continue;
        const asset = localPath(background ? backgroundBase : path, src);
        if (!asset || !raster.test(asset) || !zip.file(asset)) return null;
        if (css.transform || css['background-position'] || css['background-repeat'] && css['background-repeat'] !== 'no-repeat') return null;
        // Inline absolute left/top plus margins is the common two-page spread
        // representation. This intentionally does not approximate arbitrary CSS.
        const size = css['background-size']?.split(/\s+/);
        const w = pixel(size?.[0]) ?? pixel(css.width) ?? pixel(el.getAttribute('width') ?? undefined);
        const h = pixel(size?.[1]) ?? pixel(css.height) ?? pixel(el.getAttribute('height') ?? undefined);
        if (background && (!w || !h)) return null;
        if (frame && background && el.parentElement !== frame) return null;
        layers.push({ path: asset, x: (pixel(css.left) ?? 0) + (pixel(css['margin-left']) ?? 0),
          y: (pixel(css.top) ?? 0) + (pixel(css['margin-top']) ?? 0), width: w, height: h });
      }
      if (!layers.length || (layers.length > 1 && (!width || !height))) return null;
      pages.push({ href: path, width, height, layers, ...(embeddedText ? {embeddedText} : {}), ...(textLayers.length ? {textLayers,fonts} : {}) });
    }
    if (!pages.length || (!fixed && !legacySpreads)) return null;
    return {
      pages,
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
