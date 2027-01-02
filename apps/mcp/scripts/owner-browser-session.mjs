// Private local owner pilot only. No access token or password is stored here.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const validDigest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uid = () => process.getuid?.();

export function createOwnerBrowserSession({ email, id, directory = join(homedir(), '.config/language-player-mcp-pilot'), now = Date.now }) {
  if (!email?.includes('@') || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id || '')) throw Error('Invalid owner scope');
  const scope = sha256(`loopback-owner-v1|${email}|${id}|127.0.0.1:3000`);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const parent = lstatSync(directory);
  if (!parent.isDirectory() || parent.uid !== uid() || parent.mode & 0o077) throw Error('Unsafe local owner session directory');
  const file = join(directory, `browser-${scope.slice(0, 24)}.json`);
  function read() {
    let fd;
    try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    try {
      const st = fstatSync(fd);
      if (!st.isFile() || st.uid !== uid() || st.mode & 0o077 || st.size > 1024) throw Error('Unsafe local owner session file');
      const data = JSON.parse(readFileSync(fd, 'utf8'));
      if (data.scope !== scope || typeof data.secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.secret) ||
          !(data.digest === null && data.expiresAt === 0 || validDigest(data.digest) && Number.isSafeInteger(data.expiresAt) && data.expiresAt > 0)) throw Error('Invalid local owner session file');
      return data;
    } finally { closeSync(fd); }
  }
  function write(data) {
    const temp = `${file}.${randomBytes(8).toString('hex')}.tmp`;
    writeFileSync(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    try { renameSync(temp, file); }
    catch (error) { unlinkSync(temp); throw error; }
  }
  let state = read();
  if (!state) {
    state = { scope, secret: randomBytes(32).toString('base64url'), digest: null, expiresAt: 0 };
    try { writeFileSync(file, JSON.stringify(state), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; state = read(); if (!state) throw Error('Local owner session initialization failed'); }
  }
  function expiry(payload) {
    const end = Number.isSafeInteger(payload?.exp) ? payload.exp * 1000 : 0;
    return payload?.email?.toLowerCase() === email && payload?.sub === id && Number.isSafeInteger(end) && end > now() ? end : 0;
  }
  return {
    secret: state.secret,
    matches(auth, payload) {
      const end = expiry(payload);
      return !!end && end === state.expiresAt && validDigest(state.digest) && typeof auth === 'string' &&
        timingSafeEqual(Buffer.from(sha256(auth), 'hex'), Buffer.from(state.digest, 'hex'));
    },
    // Caller must already have verified this exact bearer through Flask's owner gate.
    bindVerified(auth, payload) {
      const end = expiry(payload);
      if (!end || typeof auth !== 'string' || !auth.startsWith('Bearer ')) throw Error('Invalid verified owner session');
      const next = { ...state, digest: sha256(auth), expiresAt: end };
      write(next);
      state = next;
    },
  };
}
