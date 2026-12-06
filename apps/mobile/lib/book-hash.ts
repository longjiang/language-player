/**
 * SHA-256 of a stored book/image file (SPEC-065 "bookId", SPEC-130 § Dedupe).
 *
 * The digest is over the exact bytes, so the same file imported on web (which
 * hashes with `crypto.subtle`) and on mobile produces the same key — that is
 * what makes cross-device progress rows line up.
 */

import { File } from 'expo-file-system';
import { sha256Hex } from '@/lib/sha256';
import { log } from '@/lib/logger';

/** SHA-256 hex of a `file://` URI's bytes, or null when the file cannot be
 *  read (a missing/purged file has no content id — the caller then skips
 *  syncing that book rather than inventing a key). */
export async function sha256FileHex(uri: string): Promise<string | null> {
  const started = Date.now();
  try {
    const buffer = await new File(uri).arrayBuffer();
    const digest = await sha256Hex(new Uint8Array(buffer));
    log(`[LP Mobile] 🔑 sha256 ${uri.split('/').pop() ?? uri} = ${digest} (${buffer.byteLength}B, ${Date.now() - started}ms)`);
    return digest;
  } catch (err) {
    // Not fatal: an unhashable book stays local-only (it just is not synced).
    log(`[LP Mobile] 🔑 sha256 failed for ${uri}: ${(err as Error)?.message ?? err}`);
    return null;
  }
}
