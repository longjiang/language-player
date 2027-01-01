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
import { reviewPilot, reviewWritableFixture } from './review-pilot';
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
type PairingControls = { failure: string; status: string; toggle: () => void };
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
  const current = useSyncExternalStore(subscribe, getControls, noControls);
  useEffect(() => {
    setCopy(null);
  }, [current?.status]);
  if (!reviewPilot) return null;
  const enabled = !!current?.status;
  const code = current?.status && /^\d{8}$/.test(current.status) ? current.status : null;
  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <label htmlFor="enable-mcp" className="text-sm font-semibold">
            Enable MCP
          </label>
          <p className="text-sm text-muted-foreground">
            MCP (Model Context Protocol) lets an authorized AI agent interact with your open
            Language Player review page. Turn this off at any time to disconnect.
          </p>
        </div>
        <Switch
          id="enable-mcp"
          checked={enabled}
          disabled={!current}
          onCheckedChange={() => current?.toggle()}
        />
      </div>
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
          {code ? (
            <>
              <p className="mb-2 text-sm font-medium">Connection code</p>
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
                Give this one-time code only to the AI agent you want to connect. It expires shortly
                and is hidden once connected.
              </p>
            </>
          ) : (
            <p className="text-sm font-medium">
              {current?.status === '✓' ? 'Agent connected' : 'Connecting…'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function ReviewConnection({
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
