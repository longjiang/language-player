// The JWT is verified by Flask. This check only narrows an already authenticated
// login to the configured local account and the exact bearer returned at login.
export function ownerPolicy(env) {
  const id = env.LP_MCP_OWNER_ID;
  const active = env.LP_MCP_OWNER_HISTORY === '1';
  if (active && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id || ''))
    throw Error('Owner UUID required');
  const write = active && env.LP_MCP_OWNER_WRITES === '1';
  const study = write && env.LP_MCP_OWNER_STUDY === '1';
  const ai = active && env.LP_MCP_OWNER_AI === '1';
  return { id: active ? id : null, active, write, study, ai };
}
export function ownerPath(policy, method, path, confirmed) {
  if (!policy.active) return null;
  if (method === 'GET') {
    if (path === '/srs') return '/srs/review-deck';
    if (/^\/srs\/review-detail\/[\w-]+\/[^/]+$/.test(path)) return path;
    if (
      policy.write &&
      /^\/srs\/(review-card\/[\w-]+\/[^/]+|review-operations\/[a-f0-9-]{36})$/.test(path)
    )
      return path;
    if (policy.study && path === '/study-time/status') return path;
  }
  if (method === 'POST') {
    if (policy.write && path === '/srs/review-operations') return path;
    if (policy.study && path === '/study-time/intervals') return path;
    if (policy.ai && confirmed === 'explicit' && ['/translate', '/chatgpt'].includes(path))
      return path;
  }
  return null;
}
