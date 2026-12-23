import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

/** A real SHA-256 on both HTTPS and local HTTP (where subtle is unavailable). */
export async function bookContentHash(data: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
  }
  return bytesToHex(sha256(new Uint8Array(data)));
}
