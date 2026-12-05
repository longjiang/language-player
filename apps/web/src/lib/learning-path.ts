import {
  learningPathExamsQuery,
  learningPathExamForStop,
  parseLearningPathExams,
  type LearningPathExam,
  type LearningPathScale,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';

/**
 * Study → Learning Path (SPEC-129) — the web data half.
 *
 * The stops and hours are computed from the shared model; only the milestone
 * rows come from the network. The scale lives in the query string, exactly like
 * the grammar browser's (shareable, survives back/forward), and the exams fetch
 * is client-side so the `[l1]/[l2]` shell stays static (ADR-0051).
 */

export type { LearningPathExam };

/** `?scale=2010` selects the old syllabus; anything else is the 2025 default. */
export function scaleFromSearchParams(params: URLSearchParams): LearningPathScale {
  return params.get('scale') === '2010' ? '2010' : '2025';
}

/** One request for all exam rows of the L2 (and, for Chinese, of one syllabus). */
export function examsRequestUrl(l2: string, scale: LearningPathScale): string {
  return `${PYTHON_API_URL}/content/exams${learningPathExamsQuery(l2, scale)}`;
}

export const parseExams = parseLearningPathExams;

export const examForStop = learningPathExamForStop;

export async function fetchLearningPathExams(
  l2: string,
  scale: LearningPathScale,
  signal?: AbortSignal,
): Promise<LearningPathExam[]> {
  const response = await fetch(examsRequestUrl(l2, scale), { signal });
  if (!response.ok) throw new Error(`exams request failed: ${response.status}`);
  return parseExams(await response.json());
}
