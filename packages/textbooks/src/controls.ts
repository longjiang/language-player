/**
 * Which control group a task's foot carries (SPEC-095 § Task controls and moving on).
 *
 * Both shells had the same five booleans derived inline — `hasMockApp`,
 * `hasNothingToScore`, `hasAnswerable`, `isSelfCheckOnly`, `isReadOnly`, `saveOnly` — which
 * worked while the rules were "what can be graded" and "what can be typed". The lesson C
 * role-play (➐) broke that: it *can* be typed into, so it read as a written task and got a
 * **Save** button, but there is no submission — the practice is the chat, and the student
 * alone knows when they are done (ADR-0056).
 *
 * A **written** task keeps both halves of that: the student's notes are worth saving, and only
 * the student decides when they are done. It therefore carries **Mark as complete**, which
 * records the task's attempt (and with it the TOC tick and Next), and a secondary **Save**,
 * which persists and flushes what has been typed without resolving anything. Save used to be the
 * resolving control and left the task merely *attempted* — never ticked — which is not what a
 * note-taking exercise means (2026-11-29).
 *
 * Deriving one mode here keeps the rule out of two components, where the next task shape
 * would have to be fixed twice.
 */
import { isBlankScoreable } from './grading';
import type { Task } from './types';

/**
 * - `mockApp` — a mock app resolves the task from its own panel; the shell shows Next only.
 * - `graded` — at least one blank can be right or wrong: **Check answers**.
 * - `written` — written work with nothing to score: **Mark as complete** (resolves) and a
 *   secondary **Save** (persists and flushes; resolves nothing).
 * - `complete` — nothing to submit or check: **Mark as complete**.
 */
export type TaskControlMode = 'mockApp' | 'graded' | 'written' | 'complete';

/** How the task's control group resolves it. */
export function taskControlMode(task: Task): TaskControlMode {
  const blanks = Object.values(task.blanks ?? {});
  if ((task.body ?? []).some((stimulus) => stimulus.kind === 'mockApp')) return 'mockApp';
  if (blanks.some(isBlankScoreable)) return 'graded';

  // A role-play asks the student to write (three requirements) but has nothing to submit:
  // the answers are saved as they are typed, and completion is the student's call.
  const hasRoleplay = (task.body ?? []).some((stimulus) => stimulus.kind === 'roleplay');
  const hasAnswerable = blanks.some(
    (blank) => blank.kind === 'choose' || blank.kind === 'type' || blank.kind === 'free',
  );
  if (hasAnswerable && !hasRoleplay) return 'written';
  return 'complete';
}
