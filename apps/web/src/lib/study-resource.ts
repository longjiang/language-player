import 'server-only';

export function studyResource(request: Request) {
  const origin = process.env.LP_MCP_STUDY_WEB ?? process.env.NEXT_PUBLIC_MCP_STUDY_ORIGIN;
  if (process.env.LP_MCP_STUDY_ENABLED === '0' || process.env.NEXT_PUBLIC_MCP_STUDY !== '1' || !origin)
    return null;
  const url = new URL(request.url);
  // Next normalizes the loopback IP in NextURL to localhost during development.
  const loopback = process.env.NODE_ENV === 'development' && url.protocol === 'http:' &&
    ['localhost','127.0.0.1'].includes(url.hostname) && origin === 'http://127.0.0.1:' + url.port &&
    request.headers.get('host') === new URL(origin).host;
  if (!loopback && (url.protocol !== 'https:' || url.origin !== origin)) return null;
  return origin + '/api/mcp/study';
}
