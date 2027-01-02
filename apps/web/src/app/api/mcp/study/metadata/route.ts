import { PYTHON_API_URL } from '@/lib/api-url';
import { studyResource } from '@/lib/study-resource';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  const resource = studyResource(request);
  if (!resource) return new Response(null, { status: 404 });
  return Response.json(
    {
      resource,
      authorization_servers: [new URL(PYTHON_API_URL).origin],
      scopes_supported: ['review.read', 'review.write', 'shelf.read'],
      bearer_methods_supported: ['header'],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
