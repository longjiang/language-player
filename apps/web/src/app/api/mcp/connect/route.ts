import { NextRequest } from 'next/server';
import { SUPPORTED_L1S, SUPPORTED_L2S } from '@langplayer/shared';
import { studyResource } from '@/lib/study-resource';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  const resource = studyResource(request);
  if (!resource) return new Response(null, { status: 404 });
  const l1 = SUPPORTED_L1S.find((code) => code === request.cookies.get('l1')?.value) ?? 'en';
  const l2 = SUPPORTED_L2S.find((code) => code === request.cookies.get('l2')?.value) ?? 'es';
  // No fragment in Location: the user agent carries the authorization request
  // fragment forward. No code, verifier or token reaches this route.
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(`/${l1}/${l2}/settings/agents`, resource).href,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
