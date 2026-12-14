import type { DictionaryEntry } from '@langplayer/shared';

/** Rich lookups are independent. A failed one must not discard an exact
 * hit or stop the other lookup. Never cache a failed request as a miss. */
export async function fillPopupGroups(
  groups: DictionaryEntry[][],
  indices: number[],
  lookup: (index: number) => Promise<DictionaryEntry[]>,
  cancelled: () => boolean,
) {
  let failure: unknown;
  for (const index of indices) {
    if (cancelled()) return;
    if (groups[index]?.length) continue;
    try {
      groups[index] = await lookup(index);
    } catch (error) {
      failure = error;
    }
  }
  if (failure && !groups.some(group => group.length)) throw failure;
}
