import { afterEach, describe, expect, it, vi } from 'vitest';
import { downscaleImage } from './downscale-image';

const png = 'data:image/png;base64,fixture';
function canvasFixture(encode: (type: string, q: number, w: number, h: number) => string, transparent = false) {
  const canvas = {
    width: 0, height: 0,
    toDataURL: vi.fn((type: string, q: number) => encode(type, q, canvas.width, canvas.height)),
    getContext: () => ({
      drawImage: vi.fn(), fillRect: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray([255, 255, 255, transparent ? 0 : 255]) }),
    }),
  };
  class TestImage {
    naturalWidth = 1600;
    naturalHeight = 1200;
    onload?: () => void;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  }
  vi.stubGlobal('document', { createElement: () => canvas });
  vi.stubGlobal('Image', TestImage);
  return canvas;
}
afterEach(() => vi.unstubAllGlobals());

describe('browser image compression budget', () => {
  it('retains the preferred lossless PNG unchanged whenever it fits', async () => {
    const canvas = canvasFixture(() => png);
    expect(await downscaleImage(png)).toBe(png);
    expect(canvas.toDataURL).toHaveBeenCalledTimes(1);
    expect(canvas.toDataURL).toHaveBeenCalledWith('image/png', .9);
  });
  it('tries a same-size high-quality JPEG only when PNG exceeds the budget', async () => {
    const large = 'data:image/png;base64,' + 'a'.repeat(2_000_000);
    const jpeg = 'data:image/jpeg;base64,small';
    const canvas = canvasFixture(type => type === 'image/png' ? large : jpeg);
    expect(await downscaleImage(png)).toBe(jpeg);
    expect(canvas.toDataURL).toHaveBeenCalledTimes(2);
    expect(canvas.width).toBe(1600);
  });
  it('reduces quality and dimensions if same-size compression is not enough', async () => {
    const canvas = canvasFixture((_type, _q, w) => w > 1200 ? 'a'.repeat(200) : 'ok');
    expect(await downscaleImage(png, 1600, .9, 100)).toBe('ok');
    expect(canvas.width).toBe(1200);
  });
  it('allows the uncapped legacy encode when matching an existing shelf hash', async () => {
    const large = 'a'.repeat(2_000_001);
    const canvas = canvasFixture(() => large);
    expect(await downscaleImage(png, undefined, undefined, Infinity)).toBe(large);
    expect(canvas.toDataURL).toHaveBeenCalledTimes(1);
  });
});
