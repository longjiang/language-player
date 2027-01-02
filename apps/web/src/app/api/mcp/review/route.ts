import { PYTHON_API_URL } from '@/lib/api-url';
import { handlePublicReviewMcp } from '../../../../../../mcp/src/public-review-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  if (process.env.LP_MCP_REVIEW_PUBLIC === '0' || (process.env.LP_MCP_REVIEW_PUBLIC !== '1' && process.env.NEXT_PUBLIC_MCP_REVIEW_PUBLIC !== '1')) return new Response('Not available', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return handlePublicReviewMcp(request, PYTHON_API_URL);
}
