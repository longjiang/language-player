import { useTextListTranslation } from './use-text-list-translation';

/**
 * Machine-translate a recording's transcript into L1, line by line (SPEC-095).
 *
 * A transcript is authored in L2 only — there is no `transcriptL1` in the content model —
 * so the translation under each line is generated when the student opens it, exactly as
 * the instructions' translation is. One request for the whole transcript; see
 * `useTextListTranslation`, which is the same mechanism every other multi-line L2 surface
 * (the ➎ usage notes, the ➏ analysis) now shares.
 *
 * Returns null while loading, on failure, and when translation is off, so the caller
 * renders the L2 transcript alone in those cases.
 */
export function useTranscriptTranslation(
  lines: string[],
  l1Code: string,
  l2Code: string,
  enabled: boolean,
): string[] | null {
  return useTextListTranslation(lines, l1Code, l2Code, enabled);
}
