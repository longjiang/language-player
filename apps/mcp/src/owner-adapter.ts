/** SPEC-165: local owner-only READ pilot. Never deploy this with a shared owner token. */
import type {
  DictionaryEntry,
  SavedLexicalItemRecord,
  SrsFields,
} from '../../../packages/shared/src/types';
import {
  decomposeWordId,
  isSameEntryId,
  resolveSavedEntrySnapshot,
} from '../../../packages/shared/src/word-id-resolver';
import {
  normalizeFsrsCard,
  isNewCard,
  isDue,
  compareReviewQueueEntries,
} from '../../../packages/utils/src/fsrs-scheduler';
const API = 'https://languageplayer.io/api/python';
export type Identity = { token: string; userId: string; email: string };
export type ReviewItem = { word: SavedLexicalItemRecord; srs: SrsFields };
export class OwnerAdapter {
  constructor(
    private session: Identity,
    private expectedEmail: string,
    private request: typeof fetch = fetch,
  ) {
    if (
      !session.token ||
      !session.userId ||
      session.email.toLowerCase() !== expectedEmail.toLowerCase()
    )
      throw new Error('Only designated local owner account is allowed.');
  }
  private async get<T>(path: string): Promise<T> {
    if (
      !['/saved-words?', '/srs', '/user-settings', '/dictionary/entry?'].some(
        (p) => path === p || (p.endsWith('?') && path.startsWith(p)),
      )
    )
      throw new Error('Endpoint not allowed');
    const response = await this.request(API + path, {
      headers: {
        'User-Agent': 'LanguagePlayer-MCP/0.1.0',
        Authorization: 'Bearer ' + this.session.token,
        Accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error(
        'Language Player read failed (HTTP ' + response.status + '). Reauthenticate if expired.',
      );
    return response.json() as Promise<T>;
  }
  async deck(l2: string) {
    if (!/^[a-z]{2,3}$/.test(l2)) throw new Error('Invalid language');
    const [saved, srs] = await Promise.all([
      this.get<{ words: Record<string, SavedLexicalItemRecord[]> }>(
        '/saved-words?l2=' + encodeURIComponent(l2),
      ),
      this.get<{ cards: Record<string, Record<string, SrsFields>> }>('/srs'),
    ]);
    const all = saved.words[l2] ?? [],
      states = srs.cards[l2] ?? {};
    // Read-only reviewed-card subset. Deliberately does not introduce new cards,
    // mutate saved words, reset limits, reconcile or delete any orphan cards.
    const existing = all
      .filter((w) => states[w.id])
      .map((word) => ({ word, srs: normalizeFsrsCard(states[word.id]) }))
      .filter((x) => !isNewCard(x.srs));
    return {
      saved: all.length,
      existing: existing.length,
      due: existing.filter((x) => isDue(x.srs)).sort(compareReviewQueueEntries),
      nextDueAt: existing.length
        ? new Date(Math.min(...existing.map((x) => x.srs.due))).toISOString()
        : null,
    };
  }
  async resolve(l2: string, l1: string, item: ReviewItem) {
    const word = item.word,
      valid = resolveSavedEntrySnapshot(word.id, l2, word.entrySnapshot);
    const ref = decomposeWordId(word.id, l2);
    let entry: DictionaryEntry | undefined;
    if (valid?.l1 === l1) entry = valid.entry;
    else if (ref) {
      const query = new URLSearchParams({ l2, l1, dict: ref.dict, id: ref.id });
      try {
        const found = (await this.get<{ entry: DictionaryEntry }>('/dictionary/entry?' + query))
          .entry;
        if (found?.head && isSameEntryId(word.id, found.id, l2)) entry = found;
      } catch (error) {
        if (!(error instanceof Error && error.message.includes('HTTP 404'))) throw error;
      }
    }
    entry ??= valid?.entry;
    const context = word.instances?.[0]?.context ?? word.context;
    return {
      entry,
      cardId: word.id,
      target: context?.form ?? word.forms?.[0] ?? entry?.head ?? '',
      context: context?.text ?? '',
      source: context?.textTitle ?? context?.videoTitle ?? null,
      levels: entry?.levels ?? null,
      definitionLanguage: entry === valid?.entry ? (valid?.l1 ?? l1) : l1,
      definitions: entry?.definitions ?? null,
    };
  }
}
