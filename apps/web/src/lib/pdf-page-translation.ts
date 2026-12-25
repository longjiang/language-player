import { buildSentenceMap, md5, sentenceIndexAt } from '@langplayer/utils';

type TranslatePage = (texts: string[]) => Promise<Record<string, string>>;

/** Successful results only. The backend separately caches identical requests. */
export function createPdfPageTranslationCache(limit = 40) {
  const ready = new Map<string, string>();
  const pending = new Map<string, Promise<string | undefined>>();
  const key = (text: string, l1: string, l2: string,ownerId?:string|null) => JSON.stringify([ownerId,l1, l2, text]);
  const get = (text: string, l1: string, l2: string,ownerId?:string|null) => ownerId===null?undefined:ready.get(key(text, l1, l2,ownerId));
  function load(text: string, l1: string, l2: string, translate: TranslatePage,ownerId?:string|null) {
    if (ownerId===null||!text.trim() || l1 === l2) return Promise.resolve(undefined);
    const cacheKey = key(text, l1, l2,ownerId);
    const hit = ready.get(cacheKey);
    if (hit !== undefined) return Promise.resolve(hit);
    const inFlight = pending.get(cacheKey);
    if (inFlight) return inFlight;
    const result = Promise.resolve().then(() => translate([text])).then(byKey => {
      const translated = byKey[md5(text)]?.trim();
      if (!translated || translated === text.trim()) return undefined;
      ready.set(cacheKey, translated);
      if (ready.size > limit) ready.delete(ready.keys().next().value!);
      return translated;
    }).catch(() => undefined).finally(() => { pending.delete(cacheKey); });
    pending.set(cacheKey, result);
    return result;
  }
  return { get, load };
}

export const pdfPageTranslations = createPdfPageTranslationCache();

export function pdfTranslatedSentence(source: string, translated: string, offset: number, context?: string): string {
  const map = buildSentenceMap(source, translated);
  // Page translation can merge or split sentences. With no trustworthy pairing,
  // show the whole translation rather than attributing the wrong line to a word.
  if (!map || map.pairs.length !== map.tr.length) return translated;
  const index = sentenceIndexAt(map, offset);
  // The reader highlights clauses at semicolons, but Page View displays the
  // whole sentence. Join all contiguous pairs in that displayed source span.
  if (context) {
    const start = source.lastIndexOf(context, offset);
    const end = start + context.length;
    if (start >= 0 && offset < end) {
      const matches = map.pairs.filter(({ l2 }) => l2.end > start && l2.start < end)
        .map(({ tr }) => tr);
      if (matches.length && matches.every((range, i) => i === 0 || range.start >= matches[i - 1]!.end)) {
        return translated.slice(matches[0]!.start, matches.at(-1)!.end).trim() || translated;
      }
      return translated;
    }
  }
  const range = index === null ? undefined : map.pairs[index]?.tr;
  return (range && translated.slice(range.start, range.end).trim()) || translated;
}

const normalized = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();

/** Prefer a Text View match only when there is one occurrence on this page. */
export function pdfTextViewSentence(
  sentence: string,
  blocks: readonly string[],
  lookup: (block: string) => string | undefined,
): string | undefined {
  const target = normalized(sentence);
  if (!target) return;
  let matched = false;
  let result: string | undefined;
  for (const block of blocks) {
    for (const { l2 } of buildSentenceMap(block, block)?.pairs ?? []) {
      if (normalized(block.slice(l2.start, l2.end)) !== target) continue;
      if (matched) return undefined;
      matched = true;
      const translation = lookup(block);
      if (!translation) continue;
      const paired = pdfTranslatedSentence(block, translation, l2.start);
      // If the match yielded only an unaligned full multi-sentence block,
      // let Page View translate its embedded text instead.
      if (paired !== translation || normalized(block) === target) result = paired;
    }
  }
  return result;
}
