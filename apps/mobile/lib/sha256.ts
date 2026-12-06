/**
 * Pure-JS SHA-256 (SPEC-065 "bookId", SPEC-130 § Dedupe).
 *
 * The cross-device book key is the SHA-256 hex digest of the EPUB bytes. Web
 * derives it with `crypto.subtle.digest`; React Native has no WebCrypto, and the
 * spec's suggested `js-sha256` dependency is not installed here (and adding a
 * dependency means touching the root lockfile, which is outside this app's
 * scope). This is the same algorithm implemented in ~80 lines: identical output
 * for identical bytes, so a book hashed on mobile matches the same file hashed
 * on web.
 *
 * Not constant-time and not meant for security use — it is a content id.
 */

/** SHA-256 round constants: first 32 bits of the fractional parts of the cube
 *  roots of the first 64 primes. */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Initial hash state: first 32 bits of the fractional parts of the square
 *  roots of the first 8 primes. */
const H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

/** 32-bit rotate right. */
function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** Convert a UTF-8 string to bytes (no TextEncoder in every RN runtime). */
export function utf8Bytes(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);
    // Combine a surrogate pair into one code point.
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
        i++;
      }
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return Uint8Array.from(out);
}

/** Let the JS thread breathe between blocks on a large file: hashing 10 MB is
 *  one long synchronous run (~100–300 ms), which would drop frames if it
 *  happened during an import's progress animation. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof setTimeout === 'function') setTimeout(resolve, 0);
    else resolve();
  });
}

/** Process one 64-byte block in place. */
function compress(state: Uint32Array, W: Uint32Array, block: Uint8Array, offset: number): void {
  for (let t = 0; t < 16; t++) {
    const i = offset + t * 4;
    W[t] = ((block[i]! << 24) | (block[i + 1]! << 16) | (block[i + 2]! << 8) | block[i + 3]!) >>> 0;
  }
  for (let t = 16; t < 64; t++) {
    const w15 = W[t - 15]!;
    const w2 = W[t - 2]!;
    const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
    const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
    W[t] = (W[t - 16]! + s0 + W[t - 7]! + s1) >>> 0;
  }

  let a = state[0]!;
  let b = state[1]!;
  let c = state[2]!;
  let d = state[3]!;
  let e = state[4]!;
  let f = state[5]!;
  let g = state[6]!;
  let h = state[7]!;

  for (let t = 0; t < 64; t++) {
    const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const temp1 = (h + S1 + ch + K[t]! + W[t]!) >>> 0;
    const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (S0 + maj) >>> 0;

    h = g;
    g = f;
    f = e;
    e = (d + temp1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) >>> 0;
  }

  state[0] = (state[0]! + a) >>> 0;
  state[1] = (state[1]! + b) >>> 0;
  state[2] = (state[2]! + c) >>> 0;
  state[3] = (state[3]! + d) >>> 0;
  state[4] = (state[4]! + e) >>> 0;
  state[5] = (state[5]! + f) >>> 0;
  state[6] = (state[6]! + g) >>> 0;
  state[7] = (state[7]! + h) >>> 0;
}

/**
 * SHA-256 of a byte array, as a lowercase hex digest.
 *
 * Async only so a large input can yield between blocks; the digest itself is
 * identical to `crypto.subtle.digest('SHA-256', bytes)`.
 */
export async function sha256Hex(input: Uint8Array): Promise<string> {
  const state = new Uint32Array(H0);
  const W = new Uint32Array(64);
  const len = input.length;
  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len % 0x20000000) * 8;

  // Full blocks straight from the input.
  const fullBlocks = Math.floor(len / 64);
  for (let i = 0; i < fullBlocks; i++) {
    compress(state, W, input, i * 64);
    if ((i & 0x7fff) === 0x7fff) await yieldToEventLoop();
  }

  // Final block(s): the remaining tail, 0x80, zero padding, 64-bit length.
  const tailLen = len - fullBlocks * 64;
  const padded = new Uint8Array(tailLen + 9 <= 64 ? 64 : 128);
  padded.set(input.subarray(fullBlocks * 64), 0);
  padded[tailLen] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, bitLenHi);
  dv.setUint32(padded.length - 4, bitLenLo);
  for (let off = 0; off < padded.length; off += 64) compress(state, W, padded, off);

  let hex = '';
  for (let i = 0; i < 8; i++) hex += (state[i]! >>> 0).toString(16).padStart(8, '0');
  return hex;
}

/** SHA-256 hex of a UTF-8 string (convenience for tests/digests). */
export async function sha256TextHex(text: string): Promise<string> {
  return sha256Hex(utf8Bytes(text));
}
