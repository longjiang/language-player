import { PYTHON_API_URL } from '@/lib/api-url';
import { md5, type CanonicalParagraphGroup } from '@langplayer/utils';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { getTranslationOwner } from '@/lib/auth-tokens';
import { log, logwarn } from '@/lib/logger';

/**
 * Batch LLM calls can take a while — give them a generous timeout.
 */
const TRANSLATE_ARRAY_TIMEOUT_MS = 60_000;
function translationSignal(signal?:AbortSignal):AbortSignal{
  const timeout=AbortSignal.timeout(TRANSLATE_ARRAY_TIMEOUT_MS);
  if(!signal)return timeout;
  if(typeof AbortSignal.any==='function')return AbortSignal.any([signal,timeout]);
  if(signal.aborted)return signal;
  const combined=new AbortController();
  const abort=()=>{combined.abort();signal.removeEventListener('abort',abort);timeout.removeEventListener('abort',abort);};
  signal.addEventListener('abort',abort,{once:true});timeout.addEventListener('abort',abort,{once:true});
  return combined.signal;
}

/** Translations keyed by the md5 hash of the source text. */
export type KeyedTranslations = Record<string, string>;

export interface KeyedTranslateResult {
  /** md5 keys for each requested text, in request order. */
  keys: string[];
  /** Verified translations keyed by md5 — never includes unverifiable entries. */
  byKey: KeyedTranslations;
}

/**
 * Translate a single text string via the Python backend LLM.
 * Empty output means unavailable (never the original as fake translation).
 */
export async function translateText(
  text: string,
  l1: string,
  l2: string,
  ownerId:string|null=getTranslationOwner(),
  surface:'dictionary-context'|'ui-label'|'unknown'='unknown',
): Promise<string> {
  if (!ownerId || !text || l1 === l2) return '';

  try {
    const params = new URLSearchParams({ text, l1, l2 });
    const res = await authenticatedTranslationFetch(ownerId,`${PYTHON_API_URL}/translate?${params}`, {
      headers:{'X-LP-Surface':surface},
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return '';
    const data = await res.json();
    if(getTranslationOwner()!==ownerId)return '';
    const translated=data?.translated_text?.trim();
    return translated&&translated!==text?translated:'';
  } catch {
    return '';
  }
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every(x => typeof x === 'string');
}

/**
 * Reconcile raw (key, translation) pairs into a keyed map, refusing to keep
 * any key whose duplicates came back with conflicting translations.
 */
function reconcilePairs(pairs: Array<[string, string]>): KeyedTranslations {
  const seen = new Map<string, string>();
  const conflicted = new Set<string>();
  for (const [key, out] of pairs) {
    const prev = seen.get(key);
    if (prev === undefined) {
      seen.set(key, out);
    } else if (prev !== out) {
      conflicted.add(key);
    }
  }
  const byKey: KeyedTranslations = {};
  for (const [key, out] of seen) {
    if (!conflicted.has(key)) byKey[key] = out;
  }
  return byKey;
}

/**
 * Batch-translate reader blocks with md5-keyed requests and processing.
 *
 * Each text is hashed to an md5 key. The keys are sent alongside the texts so
 * the backend can echo them; on the way back every translation is paired with
 * a key and validated against the request. If the response ever misaligns —
 * wrong count, unknown echoed key, or duplicate texts with conflicting
 * translations — the unverifiable entries are dropped (or the whole response
 * rejected) instead of silently showing the wrong translation for a block.
 *
 * The Flask `/translate_array` endpoint currently returns a positional array
 * without echoing keys; that path is still verified (exact count match +
 * duplicate-text consistency) and the keyed payload keeps us forward-compatible
 * with a backend that echoes keys.
 *
 * Throws on hard misalignment (HTTP error, missing/invalid response, count
 * mismatch, unknown echoed key); callers catch and fall back to showing no
 * translations.
 */
export async function translateTextsKeyed(
  texts: string[],
  l1: string,
  l2: string,
  ownerId:string|null=getTranslationOwner(),
  signal?:AbortSignal,
  surface:'reader'|'ui-label'='reader',
): Promise<KeyedTranslateResult> {
  const keys = texts.map(t => md5(t));
  const sourceTexts=new Map(keys.map((key,i)=>[key,texts[i]!.trim()]));
  const omitEchoes=(byKey:KeyedTranslations)=>Object.fromEntries(Object.entries(byKey).filter(([key,value])=>!!value&&value!==sourceTexts.get(key)));
  if (!ownerId || texts.length === 0 || l1 === l2) return { keys, byKey: {} };

  let data: { translated_texts?: unknown; keys?: unknown };
  try {
    const res = await authenticatedTranslationFetch(ownerId,`${PYTHON_API_URL}/translate_array`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LP-Surface':surface },
      body: JSON.stringify({ texts, keys, l1, l2 }),
      signal: translationSignal(signal),
    });
    if (!res.ok) throw new Error(`translate_array HTTP ${res.status}`);
    data = await res.json();
    if(getTranslationOwner()!==ownerId)return {keys,byKey:{}};
  } catch (err) {
    logwarn(
      '[LP Web] translateTextsKeyed request failed for %d text(s): %s',
      texts.length,
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }

  const translated = data?.translated_texts;
  if (!isStringArray(translated)) {
    logwarn('[LP Web] translate_array returned no translated_texts array');
    throw new Error('translate_array response missing translated_texts');
  }

  const echoedKeys = data?.keys;
  if (isStringArray(echoedKeys)) {
    // Backend echoed keys — pair by echoed key and verify every key matches
    // the request, so ordering can never cause a mismatch.
    if (echoedKeys.length !== translated.length || echoedKeys.length !== texts.length) {
      logwarn(
        '[LP Web] translate_array echoed %d key(s) for %d text(s) / %d translation(s) — rejecting response',
        echoedKeys.length,
        texts.length,
        translated.length,
      );
      throw new Error('translate_array echoed key count mismatch');
    }
    const requested = new Set(keys);
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < echoedKeys.length; i++) {
      const key = echoedKeys[i]!;
      if (!requested.has(key)) {
        logwarn('[LP Web] translate_array echoed unknown key "%s" — rejecting response', key);
        throw new Error('translate_array echoed unknown key');
      }
      pairs.push([key, translated[i]!.trim()]);
    }
    const byKey = omitEchoes(reconcilePairs(pairs));
    log('[LP Web] translateTextsKeyed: %d/%d verified translation(s) via echoed keys', Object.keys(byKey).length, texts.length);
    return { keys, byKey };
  }

  // Current backend contract: positional array, no keys echoed. Only accept
  // an exact-count response; anything shorter/longer is misalignment.
  if (translated.length !== texts.length) {
    logwarn(
      '[LP Web] translate_array returned %d translation(s) for %d text(s) — rejecting response to avoid misalignment',
      translated.length,
      texts.length,
    );
    throw new Error('translate_array response length mismatch');
  }
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < texts.length; i++) {
    pairs.push([keys[i]!, translated[i]!.trim()]);
  }
  const byKey = omitEchoes(reconcilePairs(pairs));
  log('[LP Web] translateTextsKeyed: %d/%d verified translation(s) via positional pairing', Object.keys(byKey).length, texts.length);
  return { keys, byKey };
}

/** Stable semantic context window, target-only output. Each result remains keyed
 * to its explicit target ID even where identical source sentences recur. */
export async function translateCanonicalReaderGroup(
  group:CanonicalParagraphGroup,l1:string,l2:string,ownerId:string|null,signal:AbortSignal,
):Promise<Record<string,string>>{
  if(!ownerId||signal.aborted||l1===l2)return {};
  const {texts,paragraph_context}=group;
  const response=await authenticatedTranslationFetch(ownerId,`${PYTHON_API_URL}/translate_array`,{
    method:'POST',headers:{'Content-Type':'application/json','X-LP-Surface':'reader'},
    body:JSON.stringify({texts,l1,l2,paragraph_context}),
    signal:translationSignal(signal),
  });
  if(!response.ok)throw new Error(`translate_array HTTP ${response.status}`);
  const result=await response.json();
  if(signal.aborted||getTranslationOwner()!==ownerId)return {};
  if(!isStringArray(result?.translated_texts)||result.translated_texts.length!==texts.length)throw new Error('Canonical translation alignment mismatch');
  const out:Record<string,string>={};
  paragraph_context.target_ids.forEach((id,index)=>{
    const value=result.translated_texts[index].trim();
    if(value&&value!==texts[index]?.trim())out[id]=value;
  });
  return out;
}
