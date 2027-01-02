// Local only. The web app still signs in through NextAuth and Flask.
// Guarded owner operations are separately gated. No general write proxy.
import { ownerPolicy, ownerPath } from './owner-policy.mjs';
import { createOwnerBrowserSession } from './owner-browser-session.mjs';
const policy = ownerPolicy(process.env);

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
const email = process.argv[2]?.trim().toLowerCase();
if (!email?.includes('@')) throw Error('Supply designated login email');
const ownerSession = policy.active ? createOwnerBrowserSession({ email, id: policy.id }) : null;
const web = 'http://127.0.0.1:3000',
  api = '127.0.0.1:8796';
const reads = new Set([
  '/saved-words',
  ...(policy.active ? [] : ['/srs']),
  '/user-settings',
  '/user-subscription',
  '/progress',
  '/dictionary/entry',
  '/subs-search',
  '/videos/subtitles',
  '/inflect-japanese',
  '/inflect-korean',
  '/inflect-pattern',
  '/inflect-pymorphy',
  '/sketch-engine/examples',
  '/sketch-engine/thesaurus',
  '/sketch-engine/mistakes',
  '/sketch-engine/collocations',
  '/sketch-engine/corpora',
]);
const analysis = new Set([
  '/lemmatize-normalized',
  '/lemmatize-normalized/batch',
  '/dictionary/lookup-batch',
  '/dictionary/lookup',
  '/dictionary/autocomplete',
]);
const relay = createServer(async (req, res) => {
  function deny(code = 403) {
    res.writeHead(code);
    res.end();
  }
  if (req.headers.host !== api || (req.headers.origin && req.headers.origin !== web)) return deny();
  res.setHeader('Access-Control-Allow-Origin', web);
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, X-LP-Surface, X-LP-Review-Consent',
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return deny(204);
  try {
    const url = new URL(req.url, 'http://' + api);
    const path = url.pathname;
    const guarded = ownerPath(policy, req.method, path, req.headers['x-lp-review-consent']);
    const login = path === '/auth/login' && req.method === 'POST' && !req.headers.origin;
    if (
      !login &&
      !guarded &&
      !(req.method === 'GET' && reads.has(path)) &&
      !(req.method === 'POST' && analysis.has(path))
    )
      return deny();
    if (guarded && (req.headers.origin !== web || !req.headers.authorization)) return deny();
    const headers = { 'User-Agent': 'LanguagePlayer-MCP/0.1.0', Accept: 'application/json' };
    if (req.headers.authorization && !login) {
      const auth = req.headers.authorization;
      const payload = JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString());
      if (payload.email?.toLowerCase() !== email) return deny();
      if (
        ownerSession && !ownerSession.matches(auth, payload)
      )
        return deny();
      headers.Authorization = auth;
    }
    let body;
    if (req.method === 'POST') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 262144) return deny(413);
        chunks.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString());
      if (login && data.email?.trim().toLowerCase() !== email) return deny();
      if (guarded === '/study-time/intervals' && data.owner !== policy.id) return deny();
      if (guarded === '/chatgpt' || guarded === '/translate') headers['X-LP-Surface'] = 'review';
      body = JSON.stringify(login ? { email, password: data.password } : data);
      headers['Content-Type'] = 'application/json';
    }
    const upstream = await fetch(
      'https://languageplayer.io/api/python' + (guarded || path) + (login ? '' : url.search),
      { method: req.method, headers, body, redirect: 'error', signal: AbortSignal.timeout(30000) },
    );
    const result = await upstream.json();
    if (login && upstream.ok) {
      if (result.user?.email?.toLowerCase() !== email) return deny();
      if (policy.active) {
        if (result.user.id !== policy.id || typeof result.token !== 'string') return deny();
        const auth = 'Bearer ' + result.token;
        const gate = await fetch('https://languageplayer.io/api/python/srs/review-deck', {
          headers: { ...headers, Authorization: auth },
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
        if (!gate.ok || !(await gate.json()).cards) return deny();
        ownerSession.bindVerified(auth, JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString()));
      }
      delete result.refreshToken;
    }
    res.writeHead(upstream.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
  } catch {
    deny(502);
  }
});
relay.listen(8796, '127.0.0.1', () => {
  const child = spawn(
    process.execPath,
    [
      resolve('node_modules/next/dist/bin/next'),
      'dev',
      '--webpack',
      '--hostname',
      '127.0.0.1',
      '--port',
      '3000',
    ],
    {
      cwd: 'apps/web',
      stdio: 'inherit',
      env: {
        ...process.env,
        AUTH_URL: web,
        AUTH_SECRET: ownerSession?.secret ?? randomBytes(32).toString('base64url'),
        NEXT_PUBLIC_API_URL: 'http://' + api,
        NEXT_PUBLIC_LOG_LEVEL: '0',
        NEXT_PUBLIC_MCP_REVIEW: '1',
        NEXT_PUBLIC_MCP_OWNER_HISTORY: policy.active ? '1' : '0',
        NEXT_PUBLIC_MCP_OWNER_WRITES: policy.write ? '1' : '0',
        NEXT_PUBLIC_MCP_OWNER_AI: policy.ai ? '1' : '0',
        NEXT_PUBLIC_MCP_OWNER_STUDY: policy.study ? '1' : '0',
        NEXT_TELEMETRY_DISABLED: '1',
      },
    },
  );
  child.on('exit', () => relay.close());
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
});
