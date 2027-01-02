'use client';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { reviewAttention } from '../../../../packages/shared/src/review-attention';
import { validIntent } from '../../../../packages/shared/src/review-bridge';
import type {
  ReviewIntent,
  ReviewResponse,
  ReviewCommand,
} from '../../../../packages/shared/src/review-bridge';
import { reviewPilot, reviewWritableFixture, publicReviewMcp } from './review-pilot';
import { apiClient } from '@langplayer/api-client';
import { publishHostedReviewSession, clearHostedReviewSession } from './hosted-review-session';
import { useT } from '@/hooks/use-t';
import { Switch } from '@/components/ui/switch';

type Panel = {
  state: () => Record<string, unknown>;
  act: (action: ReviewIntent) => boolean;
  stop?: () => void;
};
export type Panels = Partial<
  Record<
    | 'scrabble'
    | 'external'
    | 'inflections'
    | 'examples'
    | 'collocations'
    | 'related'
    | 'mistakes'
    | 'sentence'
    | 'popup'
    | 'videos'
    | 'player'
    | 'corpus',
    Panel
  >
>;
export const ReviewPanels = createContext<Panels | null>(null);
export function useReviewPanel(key: keyof Panels, panel: Panel | null) {
  const panels = useContext(ReviewPanels);
  useEffect(() => {
    if (!panels || !panel) return;
    panels[key] = panel;
    return () => {
      if (panels[key] === panel) delete panels[key];
    };
  }, [panels, key, panel]);
  return panels;
}
async function proof(role: string, nonce: string, email: string, code: string) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    bytes.encode(code),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const value = await crypto.subtle.sign(
    'HMAC',
    key,
    bytes.encode([role, nonce, email.trim().toLowerCase()].join('|')),
  );
  return Array.from(new Uint8Array(value), (v) => v.toString(16).padStart(2, '0')).join('');
}
// In-memory control surface, scoped to the mounted review receiver. The code
// never enters persisted settings, logs, or agent snapshots.
type PairingControls = { failure: string; status: string; toggle: () => void; setup?: { url: string; capability: string } };
let controls: PairingControls | null = null;
const subscribers = new Set<() => void>();
const subscribe = (listener: () => void) => {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
};
const publish = (next: PairingControls | null) => {
  controls = next;
  subscribers.forEach((listener) => listener());
};
const getControls = () => controls;
const noControls = () => null;

export function ReviewAgentSettings() {
  const t = useT();
  const [copy, setCopy] = useState<'ok' | 'failed' | null>(null);
  const [promptCopy, setPromptCopy] = useState<'ok' | 'failed' | null>(null);
  const current = useSyncExternalStore(subscribe, getControls, noControls);
  useEffect(() => {
    setCopy(null);
    setPromptCopy(null);
  }, [current?.status]);
  if (!reviewPilot && !publicReviewMcp) return null;
  const enabled = !!current?.status;
  const code = current?.status && /^\d{8}$/.test(current.status) ? current.status : null;
  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <label htmlFor="enable-mcp" className="text-sm font-semibold">
            {t('setting.mcp_enable')}
          </label>
          <p className="text-sm text-muted-foreground">
            {t(publicReviewMcp ? 'setting.mcp_hosted_description' : 'setting.mcp_description')}
          </p>
        </div>
        <Switch
          id="enable-mcp"
          checked={enabled}
          disabled={!current}
          onCheckedChange={() => current?.toggle()}
        />
      </div>
      {publicReviewMcp && !current && <p className="text-sm text-muted-foreground">{t('setting.mcp_open_review')}</p>}
      {publicReviewMcp && current && (
        <ol className="list-decimal space-y-2 ps-5 text-sm text-muted-foreground">
          <li>{t('setting.mcp_client')}</li>
          <li>{t('setting.mcp_private')}</li>
          <li>{t('setting.mcp_setup_description')}</li>
        </ol>
      )}
      {current?.failure && (
        <div role="alert" className="space-y-2">
          <p>
            {current.failure === 'expired'
              ? 'MCP · ' + t('msg.expired')
              : current.failure === 'login'
                ? t('title.account') + ' · ' + t('action.sign_in')
                : current.failure === 'rejected'
                  ? t('error.invalid_verification_code')
                  : 'MCP · ' + t('label.unavailable') + ' (' + current.failure + ')'}
          </p>
          <button type="button" className="underline" onClick={current.toggle}>
            {t('action.retry')}
          </button>
        </div>
      )}
      {enabled && (
        <div
          className="rounded-xl border border-border bg-muted/30 p-5 text-center"
          aria-live="polite"
        >
          {current?.setup ? (
            <>
              <p className="mb-2 text-sm font-medium">{t('setting.mcp_setup')}</p>
              <p className="text-xs text-muted-foreground break-all">{current.setup.url}</p>
              <button type="button" className="mt-3 rounded border px-3 py-2" onClick={async () => {
                setPromptCopy(null);
                const setup = getControls()?.setup;
                if (!setup) return;
                try {
                  await navigator.clipboard.writeText(JSON.stringify({ url: setup.url, headers: { Authorization: `Bearer ${setup.capability}` } }, null, 2));
                  if (getControls()?.setup === setup) setCopy('ok');
                } catch { if (getControls()?.setup === setup) setCopy('failed'); }
              }}>{t('setting.mcp_copy_setup')}</button>
              <span role="status" className="block text-sm">{copy === 'ok' ? t('label.copied') : copy === 'failed' ? t('error.something_went_wrong') : null}</span>

            </>
          ) : code ? (
            <>
              <p className="mb-2 text-sm font-medium">{t('setting.mcp_connection_code')}</p>
              <div className="flex items-center justify-center gap-3">
                <output className="block font-mono text-3xl font-semibold tracking-widest tabular-nums">
                  {code}
                </output>
                <button
                  type="button"
                  className="rounded border px-3 py-2"
                  onClick={async () => {
                    if (getControls()?.status !== code) return;
                    try {
                      await navigator.clipboard.writeText(code);
                      if (getControls()?.status === code) setCopy('ok');
                    } catch {
                      if (getControls()?.status === code) setCopy('failed');
                    }
                  }}
                >
                  {t('action.copy')}
                </button>
              </div>
              <span role="status">
                {copy === 'ok'
                  ? t('label.copied')
                  : copy === 'failed'
                    ? t('error.something_went_wrong')
                    : null}
              </span>
              <p className="mt-2 text-xs text-muted-foreground">
                {t('setting.mcp_code_description')}
              </p>
            </>
          ) : (
            <p className="text-sm font-medium">
              {current?.status === '✓' ? t('setting.mcp_connected') : t('setting.mcp_connecting')}
            </p>
          )}
        </div>
      )}
      {publicReviewMcp && current && (
        <div className="space-y-2 border-t pt-3 text-sm">
          <p className="font-medium">{t('label.example')}</p>
          <blockquote className="border-s-2 ps-3">{t('setting.mcp_prompt')}</blockquote>
          <button type="button" className="rounded border px-3 py-2" onClick={async () => {
            try {
              await navigator.clipboard.writeText(t('setting.mcp_prompt'));
              setPromptCopy('ok');
              setCopy(null);
            } catch { setPromptCopy('failed'); }
          }}>{t('action.copy')}</button>
          <span role="status" className="ms-2">
            {promptCopy === 'ok' ? t('label.copied') : promptCopy === 'failed' ? t('error.something_went_wrong') : null}
          </span>
        </div>
      )}
    </section>
  );
}

function LocalReviewConnection({
  email,
  expires,
  identity,
  attention,
  panels,
  state,
  act,
}: {
  email: string;
  expires: number;
  identity: string;
  attention: (pause: boolean) => void;
  panels: Panels;
  state: () => Record<string, unknown>;
  act: (action: ReviewIntent) => boolean | Promise<boolean>;
}) {
  const notify = useRef(attention);
  useEffect(() => {
    notify.current = attention;
  }, [attention]);
  const [failure, setFailure] = useState('');
  const [status, setStatus] = useState('');
  const socket = useRef<WebSocket | null>(null);
  const latest = useRef({ state, act, identity, revision: '' });
  useEffect(() => {
    const old = latest.current;
    latest.current = {
      state,
      act,
      identity,
      revision: old.identity === identity && old.revision ? old.revision : crypto.randomUUID(),
    };
  });
  useEffect(() => {
    const stop = () => {
      if (socket.current) notify.current(true);
      socket.current?.close();
      socket.current = null;
      panels.player?.stop?.();
      setStatus('');
      setFailure('');
    };
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [email, expires, panels]);
  function connect() {
    if (
      !reviewPilot ||
      location.origin !==
        (reviewWritableFixture ? 'http://127.0.0.1:3002' : 'http://127.0.0.1:3000') ||
      !email ||
      !Number.isFinite(expires) ||
      Date.now() >= expires ||
      socket.current
    ) {
      if (!socket.current) setFailure('login');
      return;
    }
    setFailure('');
    const ws = new WebSocket(
      reviewWritableFixture ? 'ws://127.0.0.1:8799/review' : 'ws://127.0.0.1:8797/review',
    );
    socket.current = ws;
    const nonce = crypto.randomUUID(),
      code = String(10000000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 90000000));
    let timer = setTimeout(() => ws.close(4001), Math.min(60000, expires - Date.now())),
      approved = false,
      sequence = 1,
      busy = false;
    setStatus('…');
    const observe = reviewAttention((pause) => notify.current(pause));
    ws.onclose = (event) => {
      clearTimeout(timer);
      if (socket.current === ws) {
        notify.current(true);
        socket.current = null;
        panels.player?.stop?.();
        setFailure(
          Date.now() >= expires
            ? 'login'
            : event.code === 4001
              ? 'expired'
              : event.code === 4002
                ? 'rejected'
                : event.code === 4003
                  ? 'busy'
                  : event.code === 4004
                    ? 'protocol'
                    : approved
                      ? 'disconnected'
                      : 'controller',
        );
        setStatus('');
      }
    };
    ws.onopen = async () => {
      const signature = await proof('page', nonce, email, code);
      if (socket.current === ws) {
        ws.send(JSON.stringify({ nonce, proof: signature }));
        setStatus(code);
      }
    };
    let lastPlayer: unknown;
    function syncPlayer() {
      const player = panels.player?.state().video;
      if (player !== lastPlayer) latest.current.revision = crypto.randomUUID();
      lastPlayer = player;
    }
    let queue = Promise.resolve();
    ws.onmessage = (e) => {
      queue = queue.then(async () => {
        try {
          if (busy || socket.current !== ws || Date.now() >= expires) throw Error();
          busy = true;
          const msg = JSON.parse(e.data);
          if (!approved) {
            if (
              msg.type !== 'approved' ||
              msg.proof !== (await proof('controller', nonce, email, code))
            )
              throw Error();
            approved = true;
            clearTimeout(timer);
            timer = setTimeout(() => ws.close(4001), Math.min(expires - Date.now(), 1800000));
            setStatus('✓');
            return;
          }
          const cmd: ReviewCommand = msg;
          if (
            !validIntent(cmd.intent) ||
            cmd.type !== 'command' ||
            cmd.version !== 1 ||
            cmd.sequence !== ++sequence
          )
            throw Error();
          syncPlayer();
          const current = latest.current;
          let ok = cmd.intent.kind === 'state';
          if (!ok && cmd.revision === current.revision) {
            current.revision = crypto.randomUUID();
            ok = await current.act(cmd.intent);
            await new Promise((resolve) => setTimeout(resolve, 75));
          }
          if (socket.current !== ws || ws.readyState !== WebSocket.OPEN) return;
          syncPlayer();
          observe(cmd, ok);
          const reply: ReviewResponse = {
            type: 'ack',
            version: 1,
            request: cmd.request,
            sequence,
            ok,
            revision: latest.current.revision,
            state: ok ? latest.current.state() : {},
          };
          ws.send(JSON.stringify(reply));
        } catch {
          ws.close(4004);
        } finally {
          busy = false;
        }
      });
    };
  }
  const toggle = useRef<() => void>(() => {});
  toggle.current = () => {
    if (socket.current) {
      const pending = socket.current;
      socket.current = null;
      pending.close();
      panels.player?.stop?.();
      notify.current(true);
      setFailure('');
      setStatus('');
    } else connect();
  };
  useEffect(() => {
    if (!reviewPilot) return;
    const current = { status, failure, toggle: () => toggle.current() };
    publish(current);
    return () => {
      if (controls === current) publish(null);
    };
  }, [status, failure]);
  return null;
}


/** Hosted MCP pairing reuses the exact same page callbacks and revision vocabulary.
 * Only the signed-in browser executes commands. Capability is kept in memory. */
type ReviewConnectionProps = {
  email: string; expires: number; identity: string; attention: (pause: boolean) => void; panels: Panels;
  state: () => Record<string, unknown>; act: (action: ReviewIntent) => boolean | Promise<boolean>;
  owner?: { id: string; l1: string; l2: string };
};
type HostedSetup = { sessionId: string; capability: string; expiresAt: number; allowWrites: boolean };
export function retryReviewPoll(error: unknown, attempt: number, remaining: number) {
  const code = (error as { code?: string } | null)?.code;
  const delay = attempt === 0 ? 500 : 1500;
  return attempt < 2 && remaining > delay && code &&
    ['NETWORK_ERROR', '502', '503', '504'].includes(code) ? delay : 0;
}
type Poll = { connected: boolean; command: ReviewCommand | null; allowWrites: boolean };
function HostedReviewConnection({ owner, expires, identity, attention, panels, state, act }: ReviewConnectionProps) {
  const latest = useRef({ state, act, identity, revision: '' });
  const notify = useRef(attention);
  const active = useRef<{ id: string; expires: number; controller: AbortController } | null>(null);
  const starting = useRef(false);
  const generation = useRef(0);
  const disposed = useRef(false);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const [setup, setSetup] = useState<PairingControls['setup']>();
  useEffect(() => {
    notify.current = attention;
    const old = latest.current;
    latest.current = { state, act, identity, revision: old.identity === identity && old.revision ? old.revision : crypto.randomUUID() };
  });
  const ownerScope = JSON.stringify(owner ?? null);
  function revoke(id: string) {
    void apiClient.delete(`/mcp/review/session/${encodeURIComponent(id)}`).catch(() => {});
  }
  function stop(reason = '') {
    generation.current += 1;
    const session = active.current;
    if (session) {
      active.current = null;
      session.controller.abort();
      clearHostedReviewSession(session.id);
      revoke(session.id);
      notify.current(true);
    }
    starting.current = false;
    panels.player?.stop?.();
    setStatus(''); setFailure(reason); setSetup(undefined);
  }
  useEffect(() => {
    disposed.current = false;
    const hide = () => stop();
    window.addEventListener('pagehide', hide);
    return () => { disposed.current = true; window.removeEventListener('pagehide', hide); stop(); };
  // Scope change must always revoke the old session, including account and L2.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerScope]);
  async function connect() {
    if (!owner || starting.current || active.current || Date.now() >= expires) { setFailure('login'); return; }
    const verifiedOwner = owner;
    const requestGeneration = ++generation.current;
    starting.current = true;
    setStatus('…'); setFailure('');
    try {
      const config = await apiClient.post<HostedSetup>('/mcp/review/session', { l1: owner.l1, l2: owner.l2, allowWrites: true });
      if (disposed.current || !starting.current || generation.current !== requestGeneration) { revoke(config.sessionId); return; }
      if (!/^[a-f0-9-]{36}$/.test(config.sessionId) || !/^[A-Za-z0-9_-]{43}$/.test(config.capability) || !Number.isFinite(config.expiresAt)) throw Error('Invalid session');
      const controller = new AbortController();
      const session = { id: config.sessionId, expires: Math.min(expires, config.expiresAt), controller };
      active.current = session;
      starting.current = false;
      setSetup({ url: `${location.origin}/api/mcp/review`, capability: config.capability });
      setStatus('ready');
      publishHostedReviewSession({ id: session.id, ownerId: verifiedOwner.id, l1: verifiedOwner.l1, l2: verifiedOwner.l2, connected: false, allowWrites: config.allowWrites });
      const observe = reviewAttention(pause => notify.current(pause));
      const replay = { lastAck: null as ReviewResponse | null };
      let sequence = 0, connected = false, lastPlayer: unknown;
      let failures = 0;
      function syncPlayer() {
        const player = panels.player?.state().video;
        if (player !== lastPlayer) latest.current.revision = crypto.randomUUID();
        lastPlayer = player;
      }
      const path = `/mcp/review/session/${encodeURIComponent(session.id)}`;
      while (active.current === session && Date.now() < session.expires) {
        let poll: Poll;
        try {
          poll = await apiClient.get<Poll>(path, { signal: controller.signal, timeout: 5000 });
          failures = 0;
        } catch (error) {
          if (active.current !== session || controller.signal.aborted) return;
          const delay = retryReviewPoll(error, failures++, session.expires - Date.now());
          if (!delay) throw error;
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
        if (active.current !== session || controller.signal.aborted) return;
        if (Date.now() >= session.expires) { stop('expired'); return; }
        if (poll.connected && !connected) {
          connected = true; setSetup(undefined); setStatus('✓');
          publishHostedReviewSession({ id: session.id, ownerId: verifiedOwner.id, l1: verifiedOwner.l1, l2: verifiedOwner.l2, connected: true, allowWrites: poll.allowWrites });
          await new Promise(resolve => setTimeout(resolve, 75));
          if (active.current !== session || controller.signal.aborted) return;
          if (Date.now() >= session.expires) { stop('expired'); return; }
        }
        const cmd = poll.command;
        if (cmd && connected) {
          if (cmd.type !== 'command' || cmd.version !== 1 || !validIntent(cmd.intent)) throw Error('Invalid command');
          if (replay.lastAck?.request === cmd.request && replay.lastAck.sequence === cmd.sequence) {
            try { await apiClient.post(path, replay.lastAck, { signal: controller.signal }); }
            catch { if (controller.signal.aborted) return; }
          } else {
            if (cmd.sequence !== sequence + 1) throw Error('Invalid command sequence');
            sequence = cmd.sequence; syncPlayer();
            const current = latest.current;
            let ok = cmd.intent.kind === 'state';
            const stale = !ok && cmd.revision !== current.revision;
            if (!ok && !stale) {
              current.revision = crypto.randomUUID();
              ok = await current.act(cmd.intent);
              await new Promise(resolve => setTimeout(resolve, 75));
            }
            if (active.current !== session || controller.signal.aborted) return;
            syncPlayer(); observe(cmd, ok);
            replay.lastAck = { type: 'ack', version: 1, request: cmd.request, sequence, ok, revision: latest.current.revision, state: { ...latest.current.state(), ...(!ok ? { actionFailure: stale ? 'stale_revision' : 'action_rejected' } : {}) } };
            // A lost reply can be sent again on the next poll, never re-execute an intent.
            try { await apiClient.post(path, replay.lastAck, { signal: controller.signal }); }
            catch { if (controller.signal.aborted) return; }
          }
        }
        await new Promise(resolve => setTimeout(resolve, connected ? 850 : 1500));
      }
      if (active.current === session) stop('expired');
    } catch { if (!disposed.current && generation.current === requestGeneration && (starting.current || active.current)) stop('disconnected'); }
  }
  const toggle = useRef<() => void>(() => {});
  toggle.current = () => { if (active.current || starting.current) stop(); else void connect(); };
  useEffect(() => {
    const current = { status, failure, setup, toggle: () => toggle.current() };
    publish(current);
    return () => { if (controls === current) publish(null); };
  }, [status, failure, setup]);
  return null;
}

export function ReviewConnection(props: ReviewConnectionProps) {
  return publicReviewMcp && !reviewPilot ? <HostedReviewConnection {...props} /> : <LocalReviewConnection {...props} />;
}
