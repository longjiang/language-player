import { describe, it, expect } from 'vitest';
import { sha256Hex, sha256TextHex, utf8Bytes } from './sha256';

/**
 * The mobile book key must equal web's `crypto.subtle` SHA-256 over the same
 * bytes (SPEC-065 § Book Identity), or the two platforms key the same book
 * differently and never converge. These are the NIST/RFC 6234 test vectors,
 * which is the strongest check available without hashing the same fixture on
 * both platforms.
 */
describe('sha256 (mobile bookId)', () => {
  it('hashes the empty input', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('hashes "abc"', async () => {
    expect(await sha256TextHex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('hashes the 56-byte two-block padding vector', async () => {
    expect(await sha256TextHex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('hashes a message spanning the 64-byte padding edge', async () => {
    expect(await sha256TextHex(
      'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
    )).toBe('cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1');
  });

  it('hashes one million "a" bytes', async () => {
    const million = new Uint8Array(1_000_000).fill(0x61);
    expect(await sha256Hex(million)).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });

  it('encodes non-ASCII text as UTF-8 before hashing', async () => {
    // "坊っちゃん" in UTF-8 is 15 bytes; the digest must match hashing those
    // exact bytes, not the UTF-16 code units.
    const bytes = utf8Bytes('坊っちゃん');
    expect(bytes).toHaveLength(15);
    expect(await sha256Hex(bytes)).toBe(await sha256Hex(Uint8Array.from([...bytes])));
    expect(await sha256TextHex('abc')).not.toBe(await sha256TextHex('abd'));
  });

  it('matches Node\u2019s own sha256 (independent implementation)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createHash } = await import('node:crypto');
    const bytes = utf8Bytes('Language Player EPUB \u2014 SHA-256 cross-check \ud83d\udcda');
    expect(await sha256Hex(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));
  });
});
