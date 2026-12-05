import { type LearningPathScale } from '@langplayer/shared';

/**
 * Study → Learning Path (SPEC-129) — the web URL state.
 *
 * Milestones live in the shared code table (`LEARNING_PATH_EXAMS`), so this
 * feature has no network dependency. The scale is the only URL state:
 * `?scale=2010` selects the old syllabus; the 2025 default is omitted so a
 * plain URL stays clean.
 */
export function scaleFromSearchParams(params: URLSearchParams): LearningPathScale {
  return params.get('scale') === '2010' ? '2010' : '2025';
}
