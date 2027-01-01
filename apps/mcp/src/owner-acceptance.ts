/** One explicitly approved owner-only round trip. No identity or study text in output. */
import { readFileSync, lstatSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { rate, isDue } from '../../../packages/utils/src/fsrs-scheduler';
import type { SrsFields } from '../../../packages/shared/src/types';
import {
  createGuardedReviewTransport,
  submitGuardedReview,
} from '../../../packages/api-client/src/guarded-review';

const directory = homedir() + '/.config/language-player-mcp-pilot';
const file = directory + '/owner-session.json';
const marker = directory + '/owner-acceptance-v1.json';
let phase = 'session';
let http = 0;
async function acceptance() {
  const info = lstatSync(file);
  if (!info.isFile() || info.uid !== process.getuid?.() || info.mode & 0o077) throw Error();
  const session = JSON.parse(readFileSync(file, 'utf8'));
  const claims = JSON.parse(Buffer.from(session.token.split('.')[1], 'base64url').toString());
  if (
    !process.argv[2] ||
    claims.email !== session.email ||
    claims.email !== process.argv[2] ||
    claims.sub !== session.userId ||
    !(claims.exp * 1000 > Date.now() + 180000)
  )
    throw Error();
  async function request<T>(path: string, body?: unknown): Promise<T> {
    http = 0;
    const r = await fetch('https://languageplayer.io/api/python' + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        Authorization: 'Bearer ' + session.token,
        'User-Agent': 'LanguagePlayer-MCP/0.1.0',
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
      cache: 'no-store',
    });
    http = r.status;
    if (!r.ok) throw Object.assign(Error(), { code: String(http) });
    return r.json() as Promise<T>;
  }
  const transport = createGuardedReviewTransport({
    get: (path) => request(path),
    post: (path, body) => request(path, body),
  });
  phase = 'deck';
  const deck = await request<{ cards: { es: Record<string, SrsFields> } }>('/srs/review-deck');
  const entry = Object.entries(deck.cards.es).find(
    ([key, s]) => s.v === 2 && s.reps > 0 && s.state !== 0 && isDue(s) && !key.includes('/'),
  );
  if (!entry) throw Error();
  const [wordId, shown] = entry,
    l2 = 'es';
  phase = 'history';
  const history = () =>
    request<{ history: { at: number; voidedAt: number | null; rating: string }[] }>(
      '/srs/review-detail/es/' + encodeURIComponent(wordId),
    );
  const previous = await history();
  phase = 'card';
  const row = await transport.card(l2, wordId);
  if (!isDeepStrictEqual(row.state, shown) || !Array.isArray(previous.history)) throw Error();
  process.stdout.write('Authenticated owner deck, exact card and history verified.\n');
  if (process.argv[3] !== '--approved-one-round-trip') return;
  const operationId = randomUUID(),
    undoId = randomUUID();
  const state = rate(row.state, 'good');
  phase = 'exclusive marker';
  writeFileSync(marker, JSON.stringify({ operationId, undoId }), { mode: 0o600, flag: 'wx' });
  phase = 'rating or receipt';
  const applied = await submitGuardedReview(transport, {
    operationId,
    l2,
    wordId,
    expectedRevision: row.revision,
    kind: 'rate',
    rating: 'good',
    state,
  });
  phase = 'undo or receipt';
  const undone = await submitGuardedReview(transport, {
    operationId: undoId,
    l2,
    wordId,
    expectedRevision: applied.revision,
    kind: 'undo',
    ratingOperationId: operationId,
  });
  phase = 'restoration';
  const restored = await transport.card(l2, wordId);
  const after = await history();
  if (
    !isDeepStrictEqual(restored.state, row.state) ||
    !isDeepStrictEqual(undone.state, row.state) ||
    restored.revision !== undone.revision ||
    !after.history.some(
      (h) => h.at === state.lastReview && h.rating === 'good' && h.voidedAt != null,
    )
  )
    throw Error();
  process.stdout.write(
    'One Good rating undone. Exact restored state and voided history verified.\n',
  );
}
await acceptance().catch(() => {
  process.stderr.write('Owner check stopped at ' + phase + ' HTTP ' + http + '\n');
  process.exitCode = 1;
});
