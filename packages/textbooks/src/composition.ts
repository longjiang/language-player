import type { Task } from './types';

/**
 * The two stimuli that hold student prose (SPEC-122 § Tasks).
 *
 * `freeWrite` is an open writing surface; `noteCards` is the same surface in
 * several titled cards. Both are backed by `free` blanks, which are recorded and
 * never scored — which is exactly why corrective feedback belongs on them: the
 * task does not grade the writing, so nothing else would tell the student what
 * to improve.
 */
export function isCompositionTask(task: Task): boolean {
  return (task.body ?? []).some(
    (stimulus) => stimulus.kind === 'freeWrite' || stimulus.kind === 'noteCards',
  );
}

/**
 * The student's writing, in authored order, as one text for the report.
 *
 * Only what the student typed is included: a printed card title is the
 * workbook's text and must not be corrected, while a card heading the student
 * wrote (`headingBlankId`) is theirs and is kept above its card's body.
 * `roleplay` requirements are short scene answers, not composition, and are
 * deliberately skipped — the conversation report covers that task instead.
 */
export function compositionText(task: Task, responses: Record<string, string>): string {
  const blocks: string[] = [];

  for (const stimulus of task.body ?? []) {
    if (stimulus.kind === 'freeWrite') {
      const text = (responses[stimulus.blankId] ?? '').trim();
      if (text) blocks.push(text);
      continue;
    }

    if (stimulus.kind === 'noteCards') {
      for (const card of stimulus.cards) {
        const body = (responses[card.blankId] ?? '').trim();
        if (!body) continue;
        const heading = card.headingBlankId
          ? (responses[card.headingBlankId] ?? '').trim()
          : '';
        blocks.push(heading ? `${heading}\n${body}` : body);
      }
    }
  }

  return blocks.join('\n\n');
}
