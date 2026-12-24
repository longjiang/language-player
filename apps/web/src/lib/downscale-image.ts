/**
 * Downscale + re-encode an image before sending it to DeepSeek Vision.
 *
 * DeepSeek Vision resizes every image to a ~800x800 pixel budget and caps each
 * image at ~384 input tokens, so image token cost is flat regardless of the
 * resolution you send. We therefore prefer fidelity until the encoded
 * request would exceed the production body limit. We cap the longest side to
 * a sane working size, keep text/screenshot PNG sources lossless (PNG-for-text:
 * sharp text, preserved alpha), and re-encode photographic JPEG sources at a
 * higher quality. The source data URL is left untouched — thumbnails/preview
 * still use the full-resolution original.
 */

/** Longest-side cap (px) for images sent to DeepSeek Vision. */
export const IMAGE_OCR_MAX_DIM = 1600;
/** JPEG quality for photographic OCR payloads (PNG output is lossless). */
export const IMAGE_OCR_QUALITY = 0.9;
/** Same encoded-data budget as native: leaves headroom for the JSON prompt
 * and ensures the decoded cloud-shelf copy is below its own 2 MB limit. */
export const IMAGE_OCR_MAX_PAYLOAD_BYTES = 2_000_000;
export const IMAGE_OCR_MIN_DIM = 800;
export const IMAGE_OCR_FLOOR_QUALITY = 0.6;

/** True when >1% of the canvas pixels are not fully opaque (transparency). */
function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const data = ctx.getImageData(0, 0, width, height).data;
  let translucent = 0;
  const threshold = Math.max(1, Math.floor((width * height) * 0.01));
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! < 255) {
      translucent += 1;
      if (translucent > threshold) return true;
    }
  }
  return false;
}

/** Downscale an image data URL, re-encoding as lossless PNG for PNG sources and
 *  transparent images, and as higher-quality JPEG otherwise. Never upscales;
 *  returns a smaller data URL for /vision. */
export async function downscaleImage(
  dataUrl: string,
  maxDim: number = IMAGE_OCR_MAX_DIM,
  quality: number = IMAGE_OCR_QUALITY,
  maxBytes: number = IMAGE_OCR_MAX_PAYLOAD_BYTES,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w0 = img.naturalWidth || img.width;
        const h0 = img.naturalHeight || img.height;
        const longest = Math.max(w0, h0);
        const cap = Math.min(longest, maxDim);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        const draw = (dim: number, flatten = false) => {
          const scale = Math.min(1, dim / longest);
          canvas.width = Math.max(1, Math.round(w0 * scale));
          canvas.height = Math.max(1, Math.round(h0 * scale));
          if (flatten) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        };
        draw(cap);
        const isJpeg = /^data:image\/jpeg/i.test(dataUrl);
        const isPngSource = /^data:image\/png/i.test(dataUrl);
        const transparent = !isJpeg && hasTransparency(ctx, canvas.width, canvas.height);
        const preferPng = isPngSource || transparent;
        const preferred = canvas.toDataURL(preferPng ? 'image/png' : 'image/jpeg', quality);
        // Only compress further when required. ASCII data-URL length equals
        // encoded bytes, so this also bounds the JSON body before uploading.
        if (preferred.length <= maxBytes) { resolve(preferred); return; }

        let smallest = preferred;
        const accept = (candidate: string): boolean => {
          if (candidate.length < smallest.length) smallest = candidate;
          if (candidate.length <= maxBytes) { resolve(candidate); return true; }
          return false;
        };
        // Screenshots usually need only a high-quality JPEG at the same
        // resolution. For real alpha, first try smaller lossless PNGs.
        if (preferPng && !transparent && accept(canvas.toDataURL('image/jpeg', quality))) return;
        if (transparent) {
          for (let dim = cap; dim > IMAGE_OCR_MIN_DIM;) {
            dim = Math.max(IMAGE_OCR_MIN_DIM, Math.round(dim * .75));
            draw(dim);
            if (accept(canvas.toDataURL('image/png', quality))) return;
          }
        }
        // Reduce quality before reducing the resolution of text. If alpha
        // must be flattened for the budget, composite against white, not black.
        for (let dim = cap;; dim = Math.max(IMAGE_OCR_MIN_DIM, Math.round(dim * .75))) {
          draw(dim, transparent);
          for (const q of [...new Set([quality, Math.min(quality, .8), Math.min(quality, IMAGE_OCR_FLOOR_QUALITY)])]) {
            if (accept(canvas.toDataURL('image/jpeg', q))) return;
          }
          if (dim <= IMAGE_OCR_MIN_DIM) break;
        }
        // The admission guard still rejects any genuinely oversized result.
        resolve(smallest);

      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = dataUrl;
  });
}
