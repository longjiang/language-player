import { StudyTimeView } from '@/components/study-time/study-time-view';

/** SPEC-157. Measurements load privately in the account-scoped client view. */
export default async function StudyTimePage({ params }: { params: Promise<{ l1:string; l2:string }> }) {
  const { l1, l2 } = await params;
  return <StudyTimeView l1={l1} l2={l2} />;
}
