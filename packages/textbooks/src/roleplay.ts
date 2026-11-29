/**
 * Role-play scene assembly (SPEC-095 lesson C ➐, ADR-0056).
 *
 * A role-play task does not ask the student to describe a scene — it asks three concrete
 * questions (where they are, where they are going, which seat they want) and hands the
 * answers to AI Chat as the conversation's `situation`. The scene is **assembled here**
 * rather than authored as a template in the content, for two reasons:
 *
 *  - an authored sentence would have to interpolate the student's answers anyway, which is
 *    this function done badly and in one place per chat; and
 *  - the printed prompts are the questions the student actually answered, so a scene built
 *    from them cannot drift from what is on the page.
 *
 * The result must satisfy SPEC-115's create contract: a trimmed 10–1 200 character string.
 * The prompts alone clear the minimum once anything is written, so the only guard needed is
 * the maximum.
 */
import { stripEmphasis } from './emphasis';
import type { RoleplayStimulus } from './types';

/** AI Chat's own cap on a situation (`POST /ai-chat/conversations`), in characters. */
export const ROLEPLAY_SITUATION_MAX = 1200;

/**
 * The scene handed to the model: one `prompt：answer` clause per requirement.
 *
 * Unanswered requirements are left out rather than sent blank — the client disables Start
 * until every one is answered, so this only matters for a caller that skips that rule, and
 * omitting an empty clause says less than sending `你想去哪里：`.
 */
export function roleplaySituation(
  stimulus: RoleplayStimulus,
  responses: Record<string, string>,
): string {
  const clauses: string[] = [];
  for (const requirement of stimulus.requirements) {
    const answer = (responses[requirement.blankId] ?? '').trim();
    if (!answer) continue;
    clauses.push(`${stripEmphasis(requirement.prompt).replace(/[：:]\s*$/, '')}：${answer}`);
  }
  if (clauses.length === 0) return '';
  // One sentence per clause, in the order the workbook asks them.
  const sentence = `${clauses.join('。')}。`;
  return sentence.length > ROLEPLAY_SITUATION_MAX
    ? sentence.slice(0, ROLEPLAY_SITUATION_MAX)
    : sentence;
}

/**
 * Whether every requirement has an answer.
 *
 * Start Chat is disabled until this is true, the same rule AI Chat's own new-chat form
 * applies (SPEC-115 G2): a scene with no place and no destination gives the narration
 * nothing to build on, and the server rejects a situation shorter than 10 characters.
 */
export function roleplayRequirementsReady(
  stimulus: RoleplayStimulus,
  responses: Record<string, string>,
): boolean {
  return stimulus.requirements.every(
    (requirement) => (responses[requirement.blankId] ?? '').trim().length > 0,
  );
}

/**
 * The chat a stored conversation id belongs to, or null when the id is not one of this
 * task's chat blanks.
 *
 * Writing a conversation id into a blank is the one write a `chat` blank can receive, so
 * the writer goes through here: an id written under some other blank id would be a blank
 * the validator does not know about and nothing would ever resume.
 */
export function roleplayChatForBlank(
  stimulus: RoleplayStimulus,
  blankId: string,
): RoleplayStimulus['chats'][number] | null {
  return stimulus.chats.find((chat) => chat.blankId === blankId) ?? null;
}
