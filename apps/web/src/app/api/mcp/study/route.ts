import { after } from 'next/server';
import { PYTHON_API_URL } from '@/lib/api-url';
import { handleStudy } from '../../../../../../mcp/src/study-server';
import { studyResource } from '@/lib/study-resource';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const resource = studyResource(request);
  return resource
    ? handleStudy(request, PYTHON_API_URL, resource, task => after(task))
    : new Response(null, { status: 404 });
}
