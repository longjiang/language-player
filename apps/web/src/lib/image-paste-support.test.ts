import { describe, expect, it } from 'vitest';
import { isImagePasteUnavailable } from './image-paste-support';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const IPAD_LEGACY =
  'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1';
/** iPadOS 13+ asks for the desktop site: a Macintosh UA, but touch-capable. */
const IPAD_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const MAC_SAFARI = IPAD_DESKTOP_UA;
const CHROME_DESKTOP =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

describe('isImagePasteUnavailable', () => {
  it('reports the iOS family, where the pasteboard cannot deliver an image', () => {
    expect(isImagePasteUnavailable(IPHONE_SAFARI, 5)).toBe(true);
    expect(isImagePasteUnavailable(IPAD_LEGACY, 5)).toBe(true);
    // iPadOS 13+ desktop UA — separated from a Mac by touch points alone.
    expect(isImagePasteUnavailable(IPAD_DESKTOP_UA, 5)).toBe(true);
  });

  it('keeps Paste available where the Clipboard API can read an image', () => {
    expect(isImagePasteUnavailable(MAC_SAFARI, 0)).toBe(false);
    expect(isImagePasteUnavailable(CHROME_DESKTOP, 0)).toBe(false);
    expect(isImagePasteUnavailable(ANDROID_CHROME, 5)).toBe(false);
  });
});
