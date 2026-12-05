import {
  learningPathExamsQuery,
  parseLearningPathExams,
  type LearningPathExam,
  type LearningPathScale,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';

/** Study → Learning Path (SPEC-129), mobile data half. */
export async function fetchLearningPathExams(
  l2: string,
  scale: LearningPathScale,
  signal?: AbortSignal,
): Promise<LearningPathExam[]> {
  const response = await fetch(
    `${PYTHON_API_URL}/content/exams${learningPathExamsQuery(l2, scale)}`,
    { signal },
  );
  if (!response.ok) throw new Error(`exams request failed: ${response.status}`);
  return parseLearningPathExams(await response.json());
}
