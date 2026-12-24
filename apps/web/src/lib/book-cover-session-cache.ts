'use client';

import { bookCoverUrl } from '@/lib/shelf-sync';

const MAX_COVERS = 120;
const FALLBACK_TTL_MS = 30_000;

type Entry = { src: string; expiresAt: number };
let owner: string | null = null;
let generation = 0;
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<string>>();
let activeReads = 0;
const waiters: Array<() => void> = [];
async function withReadSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeReads >= 4) await new Promise<void>(resolve => waiters.push(resolve));
  else activeReads++;
  try { return await task(); }
  finally {
    const next = waiters.shift();
    if (next) next(); // transfer the reserved slot, without briefly opening another
    else activeReads--;
  }
}

function remove(id: string) {
  entries.delete(id);
}

/** Keep only signed URL metadata, never image bytes, scoped to the signed-in
 * account. Browser HTTP caching handles the immutable JPEG within its expiry. */
export function bindBookCoverSessionOwner(next: string | null) {
  if (owner === next) return;
  owner = next;
  generation++;
  for (const id of entries.keys()) remove(id);
  pending.clear();
}

export function peekBookCover(scope: string, id: string): string | null {
  if (owner !== scope) return null;
  const entry = entries.get(id);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) { remove(id); return null; }
  entries.delete(id);
  entries.set(id, entry);
  return entry.src;
}

export function invalidateBookCover(scope: string, id: string, src: string) {
  if (owner === scope && entries.get(id)?.src === src) remove(id);
}

export function getBookCover(scope: string, id: string): Promise<string> {
  if (owner !== scope) return Promise.reject(new Error('Book cover account changed'));
  const cached = peekBookCover(scope, id);
  if (cached) return Promise.resolve(cached);
  const inFlight = pending.get(id);
  if (inFlight) return inFlight;
  const stamp = generation;
  const request = withReadSlot(async () => {
    if (generation !== stamp || owner !== scope) throw new Error('Book cover account changed');
    const signed = await bookCoverUrl(id);
    // Server tokens contain their actual expiry (Unix seconds). Old/mocked
    // URLs without an expiry get a conservative fallback rather than an
    // unbounded lease. Never hold a URL beyond its signed lifetime.
    const exp = Number(new URL(signed, 'https://languageplayer.io').searchParams.get('exp'));
    const expiresAt = exp > 0 ? Math.max(Date.now(), exp * 1000 - 2000) : Date.now() + FALLBACK_TTL_MS;
    const entry: Entry = { src: signed, expiresAt };
    if (generation !== stamp || owner !== scope) throw new Error('Book cover account changed');
    entries.set(id, entry);
    while (entries.size > MAX_COVERS) remove(entries.keys().next().value!);
    return entry.src;
  }).finally(() => {
    if (pending.get(id) === request) pending.delete(id);
  });
  pending.set(id, request);
  return request;
}
