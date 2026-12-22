import { decomposeWordId } from '@langplayer/shared';
import { md5 } from './md5';

/** Python's json.dumps defaults to ASCII encoding and comma-space separators.
 * Hashing JSON.stringify directly would miss both Latin and non-ASCII IDs. */
function pythonJsonString(value: string): string {
  return JSON.stringify(value).replace(/[^\x00-\x7f]/g, ch =>
    `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function savedLlmPopupId(l2: string, text: string, surface: string): string {
  const json = `["popup-v2", ${pythonJsonString(text)}, ${pythonJsonString(surface)}]`;
  return `${l2.split('-')[0]}-${md5(json).slice(0, 12)}`;
}

interface SavedQueryForms {
  forms?: string[];
  head?: string;
  context?: { form?: unknown };
  instances?: Array<{ form?: unknown }>;
}

function strings(values: unknown[]): string[] {
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && !!value.trim() && value !== '?').map(value => value.trim()))];
}

/** Reconstruct the original API query only when the saved hash proves the
 * proposal/surface pair. No text or dictionary sense guessing. */
export function findSavedLlmPopupQuery(
  savedId: string, l2: string, word: SavedQueryForms,
): { text: string; surface: string } | undefined {
  const id = decomposeWordId(savedId, l2);
  if (id?.dict !== 'llm') return undefined;
  const surfaces = strings([word.context?.form, ...(word.instances ?? []).map(i => i.form),
    word.head, ...(word.forms ?? [])]).slice(0, 64);
  const proposals = strings([word.head, word.context?.form, ...(word.forms ?? []), ...surfaces]).slice(0, 256);
  for (const surface of surfaces) {
    for (const text of proposals) {
      if (savedLlmPopupId(l2, text, surface) === id.id) return { text, surface };
    }
  }
  return undefined;
}
