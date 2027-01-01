import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod/v4';
import { SUPPORTED_L1S } from '../../../packages/shared/src/constants';
type View = Record<string, unknown>;
const media = z
  .object({
    action: z.enum(['play', 'pause', 'replay', 'seek']),
    offset: z.number().finite().min(0).optional(),
  })
  .strict();
export function receiver(port: number, expires: number) {
  const host = '127.0.0.1:' + port,
    origin = 'http://' + host;
  const html = readFileSync('apps/mcp/display.html', 'utf8');
  const ws = new WebSocketServer({ noServer: true, maxPayload: 512 });
  let active: WebSocket | undefined,
    seq = 0,
    ack = -1,
    view: View = { phase: 'idle' };
  const pending = new Map<WebSocket, { code: string; token: string; until: number }>();
  function revoke() {
    for (const peer of ws.clients) peer.terminate();
    pending.clear();
    active?.terminate();
    active = undefined;
    ack = -1;
  }
  function send(command?: z.infer<typeof media>) {
    if (!active || active.readyState !== WebSocket.OPEN || Date.now() >= expires) return false;
    active.send(JSON.stringify({ type: 'snapshot', sequence: ++seq, review: view, command }));
    return true;
  }
  function status() {
    return { connected: !!active, acknowledged: !!active && ack === seq, sequence: seq };
  }
  function confirm(code: string) {
    if (active || !view.id || Date.now() >= expires) throw Error();
    const match = [...pending].filter(([, p]) => p.code === code && p.until > Date.now());
    if (match.length !== 1) {
      revoke();
      throw Error();
    }
    const [peer] = match[0];
    pending.delete(peer);
    for (const other of ws.clients) if (other !== peer) other.terminate();
    pending.clear();
    ack = -1;
    active = peer;
    if (!send()) {
      revoke();
      throw Error();
    }
    return status();
  }
  const http = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.host !== host || req.method !== 'GET' || req.url !== '/display') {
      res.writeHead(404);
      res.end();
      return;
    }
    const lang =
      SUPPORTED_L1S.find(
        (l) =>
          req.headers['accept-language']?.startsWith(l + ',') ||
          req.headers['accept-language']?.startsWith(l + '-'),
      ) ?? 'en';
    const locale = JSON.parse(readFileSync('packages/shared/locales/' + lang + '.json', 'utf8'));
    const t = (key: string) => key.split('.').reduce((a, k) => a[k], locale);
    res.writeHead(200, {
      'Content-Type': 'text/html;charset=utf-8',
      'Referrer-Policy': 'strict-origin',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src ws://" +
        host +
        "; frame-src https://www.youtube.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    });
    res.end(
      html.replace(/\{\{([a-z_.]+)\}\}/g, (_, key) =>
        String(t(key)).replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
      ),
    );
  });
  http.on('upgrade', (req, socket, head) => {
    if (
      req.headers.host !== host ||
      req.headers.origin !== origin ||
      req.url !== '/events' ||
      active ||
      ws.clients.size >= 4 ||
      Date.now() >= expires
    ) {
      socket.destroy();
      return;
    }
    ws.handleUpgrade(req, socket, head, (peer) => {
      peer.on('error', () => peer.terminate());
      const until = Math.min(expires, Date.now() + 60000);
      const proof = {
        code: String(randomInt(10000000, 100000000)),
        token: randomBytes(32).toString('base64url'),
        until,
      };
      const timer = setTimeout(() => {
        if (active !== peer) peer.terminate();
      }, until - Date.now());
      peer.send(JSON.stringify({ type: 'challenge', ...proof }));
      let offered = false;
      peer.on('message', (raw) => {
        try {
          const message = JSON.parse(raw.toString());
          if (Date.now() >= expires) throw Error();
          if (active === peer) {
            const receipt = z
              .object({
                type: z.literal('ack'),
                sequence: z
                  .number()
                  .int()
                  .min(ack + 1)
                  .max(seq),
              })
              .strict()
              .parse(message);
            ack = receipt.sequence;
            return;
          }
          if (
            offered ||
            message.type !== 'pair' ||
            message.token !== proof.token ||
            Date.now() >= until
          )
            throw Error();
          offered = true;
          pending.set(peer, proof);
        } catch {
          peer.terminate();
        }
      });
      peer.on('close', () => {
        clearTimeout(timer);
        pending.delete(peer);
        if (active === peer) {
          active = undefined;
          ack = -1;
        }
      });
    });
  });
  http.listen(port, '127.0.0.1');
  const expiry = setTimeout(() => close(), Math.max(0, expires - Date.now()));
  function close() {
    clearTimeout(expiry);
    revoke();
    for (const peer of ws.clients) peer.terminate();
    http.close();
  }
  return {
    http,
    close,
    revoke,
    status,
    confirm,
    push(next: View) {
      view = next;
      send();
    },
    control(command: z.infer<typeof media>) {
      const c = media.parse(command);
      const { start, end } = z
        .object({ start: z.number().finite().nonnegative(), end: z.number().finite() })
        .parse(view.clip);
      if (
        start + (c.offset ?? 0) >= end ||
        !active ||
        (ack !== seq && c.action !== 'pause') ||
        (c.action === 'seek') !== (c.offset !== undefined) ||
        !send(c)
      )
        throw Error();
      return { ...status(), sent: true, playbackVerified: false };
    },
  };
}
