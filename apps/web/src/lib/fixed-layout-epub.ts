/** Image-only fixed-layout EPUBs. Never mount publication HTML or load remote
 * resources: only archive-local raster images are drawn to a canvas. */
import JSZip from 'jszip';
import { resolvePath } from './epub-book';

type Layer = { path: string; x: number; y: number; width?: number; height?: number };
export type FixedLayoutPage = { href: string; width?: number; height?: number; layers: Layer[] };
export interface FixedLayoutEpub {
  pages: FixedLayoutPage[];
  renderPage: (page: number, scale: number) => Promise<string>;
}

const nodes = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagName('*')).filter(el => el.localName === name);
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const dir = (p: string) => p.substring(0, Math.max(0, p.lastIndexOf('/')));
const pixel = (value: string | undefined) => {
  if (!value) return undefined;
  if (!/^\s*-?(?:\d+(?:\.\d+)?|\.\d+)(?:px)?\s*$/.test(value)) return undefined;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && Math.abs(n) <= 8192 ? n : undefined;
};
const styles = (el: Element) => Object.fromEntries((el.getAttribute('style') ?? '').split(';').flatMap(s => {
  const colon = s.indexOf(':');
  return colon < 0 ? [] : [[s.slice(0, colon).trim().toLowerCase(), s.slice(colon + 1).trim()]];
}));
const localPath = (base: string, value: string) => {
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return null;
  return resolvePath(value.startsWith('/') ? '' : dir(base), value);
};
const raster = /\.(?:jpe?g|png|webp|gif|avif)$/i;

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
    if (!fixed) return null;
    const manifest = new Map(nodes(opf, 'item').map(el => [el.getAttribute('id'), el.getAttribute('href')]));
    const pages: FixedLayoutPage[] = [];
    for (const item of nodes(opf, 'itemref')) {
      if (item.getAttribute('linear') === 'no') continue;
      const href = manifest.get(item.getAttribute('idref'));
      const path = href && localPath(opfPath, href);
      if (!path || !zip.file(path)) return null;
      if (raster.test(path)) {
        pages.push({ href: path, layers: [{ path, x: 0, y: 0 }] });
        continue;
      }
      const html = parse(await zip.file(path)!.async('string'));
      const body = nodes(html, 'body')[0];
      if (!body || body.textContent?.trim() || nodes(html, 'parsererror').length) return null;
      const els = [body, ...Array.from(body.getElementsByTagName('*'))];
      const frame = Array.from(body.children).find(el => {
        const css = styles(el);
        return !!pixel(css.width) && !!pixel(css.height) && css.position === 'relative';
      });
      const frameStyle = frame ? styles(frame) : {};
      const width = pixel(frameStyle.width);
      const height = pixel(frameStyle.height);
      const layers: Layer[] = [];
      for (const el of els) {
        const css = styles(el);
        const background = css['background-image'];
        const match = background?.match(/^url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"]+))\s*\)$/i);
        const src = el.localName === 'img' ? el.getAttribute('src') : match?.[1] ?? match?.[2] ?? match?.[3]?.trim();
        if (background && !match) return null;
        if (!src) continue;
        const asset = localPath(path, src);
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
      pages.push({ href: path, width, height, layers });
    }
    if (!pages.length) return null;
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
        const result = canvas.toDataURL('image/png');
        canvas.width = canvas.height = 0;
        return result;
      },
    };
  } catch {
    return null;
  }
}
