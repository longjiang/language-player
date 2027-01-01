'use client';
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { validIntent } from '../../../../packages/shared/src/review-bridge';
import type {
  ReviewIntent,
  ReviewResponse,
  ReviewCommand,
} from '../../../../packages/shared/src/review-bridge';
import { reviewPilot } from './review-pilot';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';

type Panel = {
  state: () => Record<string, unknown>;
  act: (action: ReviewIntent) => boolean;
  stop?: () => void;
};
export type Panels = Partial<Record<'sentence' | 'popup' | 'videos' | 'player' | 'corpus', Panel>>;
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
type PairingControls = { status: string; toggle: () => void };
let controls: PairingControls | null = null;
const subscribers = new Set<() => void>();
const subscribe = (listener: () => void) => {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
};
const publish = (next: PairingControls | null) => {
  controls = next;
  subscribers.forEach(listener => listener());
};
const getControls = () => controls;
const noControls = () => null;

export function ReviewAgentSettings() {
  const t = useT();
  const current = useSyncExternalStore(subscribe, getControls, noControls);
  if (!reviewPilot) return null;
  return (
    <section className="mt-8 space-y-2">
      <h3 className="text-sm font-semibold">MCP</h3>
      <p className="text-sm text-muted-foreground">Pair an agent with the open review page.</p>
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Button variant="outline" size="sm" disabled={!current} onClick={() => current?.toggle()}>
          {t(current?.status ? 'action.stop' : 'action.continue')}
        </Button>
        <output className="font-mono tracking-widest" aria-live="polite">{current?.status}</output>
      </div>
    </section>
  );
}

export function ReviewConnection({
  email,
  expires,
  identity,
  panels,
  state,
  act,
}: {
  email: string;
  expires: number;
  identity: string;
  panels: Panels;
  state: () => Record<string, unknown>;
  act: (action: ReviewIntent) => boolean | Promise<boolean>;
}) {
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
      socket.current?.close();
      socket.current = null;
      panels.player?.stop?.();
      setStatus('');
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
      location.origin !== 'http://127.0.0.1:3000' ||
      !email ||
      !Number.isFinite(expires) ||
      Date.now() >= expires ||
      socket.current
    )
      return;
    const ws = new WebSocket('ws://127.0.0.1:8797/review');
    socket.current = ws;
    const nonce = crypto.randomUUID(),
      code = String(10000000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 90000000));
    let timer = setTimeout(() => ws.close(), 60000),
      approved = false,
      sequence = 1,
      busy = false;
    setStatus('…');
    ws.onclose = () => {
      clearTimeout(timer);
      if (socket.current === ws) {
        socket.current = null;
        panels.player?.stop?.();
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
            timer = setTimeout(() => ws.close(), Math.min(expires - Date.now(), 1800000));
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
          ws.close();
        } finally {
          busy = false;
        }
      });
    };
  }
  const toggle = useRef<() => void>(() => {});
  toggle.current = () => {
    if (socket.current) socket.current.close();
    else connect();
  };
  useEffect(() => {
    if (!reviewPilot) return;
    const current = { status, toggle: () => toggle.current() };
    publish(current);
    return () => { if (controls === current) publish(null); };
  }, [status]);
  return null;
}
