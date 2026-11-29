/**
 * SPEC-115 — the avatar sheet is a shipped asset shared by web and mobile.
 * The renderer assumes 2000x1000 (20x10 cells of 100x100); a replacement sheet
 * at another size silently mis-crops every portrait, so guard the dimensions
 * and the byte-identical copy in both apps.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function jpegSize(buffer: Buffer): { width: number; height: number } {
  let offset = 2; // skip SOI (FF D8)
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === undefined) break;
    offset += 2;
    if (marker === 0xff) continue;
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    // SOF0/SOF1/SOF2/... carry the frame dimensions; skip DHT/JPG/DAC.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return {
        height: buffer.readUInt16BE(offset + 3),
        width: buffer.readUInt16BE(offset + 5),
      };
    }
    offset += length;
  }
  throw new Error('JPEG SOF marker not found');
}

const WEB = resolve('apps/web/public/avatars/ai-avatars.jpg');
const MOBILE = resolve('apps/mobile/assets/avatars/ai-avatars.jpg');

describe('AI Chat avatar sheet', () => {
  it('ships a 2000x1000 sheet to both apps', () => {
    const web = readFileSync(WEB);
    const mobile = readFileSync(MOBILE);

    expect(jpegSize(web)).toEqual({ width: 2000, height: 1000 });
    expect(jpegSize(mobile)).toEqual({ width: 2000, height: 1000 });
    expect(web.equals(mobile)).toBe(true);
  });

  it('stays within the expected weight budget', () => {
    const bytes = readFileSync(WEB).length;
    expect(bytes).toBeGreaterThan(200_000);
    expect(bytes).toBeLessThan(800_000);
  });
});
