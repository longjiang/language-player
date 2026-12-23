import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookContentHash } from './book-content-hash';

afterEach(() => vi.unstubAllGlobals());

describe('book content identity', () => {
  it('uses the real SHA-256 on insecure LAN HTTP without crypto.subtle', async () => {
    vi.stubGlobal('crypto', {});
    const data = new Uint8Array([1, 2, 3, 4]).buffer;
    expect(await bookContentHash(data)).toBe('9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');
    expect(await bookContentHash(new Uint8Array([4, 3, 2, 1]).buffer)).not.toBe(await bookContentHash(data));
  });
});
