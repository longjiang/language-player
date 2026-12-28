import {
  SUPPORT_SCREENSHOT_INPUT_MAX_BYTES, SUPPORT_SCREENSHOT_MAX_BYTES,
  supportScreenshotAttempts, type SupportScreenshotPart,
} from '@langplayer/shared';

export async function prepareSupportScreenshot(file: File): Promise<SupportScreenshotPart> {
  if (!file.size || file.size > SUPPORT_SCREENSHOT_INPUT_MAX_BYTES ||
    !/^image\/(jpeg|png|webp|heic|heif|gif)$/i.test(file.type)) throw new Error('invalid_screenshot');
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('screenshot_canvas_unavailable');
    for (const { width, height, quality } of supportScreenshotAttempts(image.naturalWidth, image.naturalHeight)) {
      canvas.width = width; canvas.height = height;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);
      const part = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (part?.type === 'image/jpeg' && part.size > 0 && part.size <= SUPPORT_SCREENSHOT_MAX_BYTES) {
        return { part, byteSize: part.size, preview: URL.createObjectURL(part) };
      }
    }
    throw new Error('screenshot_too_large');
  } finally { URL.revokeObjectURL(source); }
}

export function releaseSupportScreenshot(shot: SupportScreenshotPart) {
  URL.revokeObjectURL(shot.preview);
}
