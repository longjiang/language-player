// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1:3000"}
import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewAgentSettings, ReviewConnection, retryReviewPoll } from './review-bridge';

vi.mock('./review-pilot', () => ({ reviewPilot: true, reviewWritableFixture: false, publicReviewMcp: false }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
const holder = {} as { socket: Peer };
class Peer {
  constructor() {
    Object.assign(holder, { socket: this });
  }
  onclose!: (event: { code: number }) => void;
  onopen!: () => Promise<void>;
  close(code = 1000) {
    this.onclose({ code });
  }
  send() {}
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('only retries transient read failures within the active lease', () => {
  expect(retryReviewPoll({ code: '503' }, 0, 8000)).toBe(500);
  expect(retryReviewPoll({ code: 'NETWORK_ERROR' }, 1, 8000)).toBe(1500);
  expect(retryReviewPoll({ code: '503' }, 2, 8000)).toBe(0);
  expect(retryReviewPoll({ code: '502' }, 0, 250)).toBe(0);
  for (const code of ['401','403','409','404']) expect(retryReviewPoll({code}, 0, 8000)).toBe(0);
});
function mount() {
  vi.stubGlobal('WebSocket', Peer);
  vi.stubGlobal('crypto', webcrypto);
  const writeText = vi.fn();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(
    <>
      <ReviewConnection
        attention={() => {}}
        email="user@example.com"
        expires={Date.now() + 60000}
        panels={{}}
        state={() => ({})}
        identity="a"
        act={() => false}
      />
      <ReviewAgentSettings />
    </>,
  );
  fireEvent.click(screen.getByRole('switch'));
  return writeText;
}
it('copies only on click, shows feedback, stays silent on intentional off', async () => {
  const copy = mount();
  await act(async () => {
    await holder.socket.onopen();
  });
  expect(copy).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('action.copy'));
  await screen.findByText('label.copied');
  expect(copy).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('switch'));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('action.copy')).toBeNull();
});
it.each([
  [4001, 'expired'],
  [4002, 'invalid_verification'],
  [4003, 'busy'],
  [1006, 'controller'],
])('persists failure %i until retry', (code, reason) => {
  mount();
  const old = holder.socket;
  act(() => holder.socket.close(Number(code)));
  expect(screen.getByRole('alert').textContent).toContain(reason);
  fireEvent.click(screen.getByText('action.retry'));
  expect(holder.socket).not.toBe(old);
  expect(screen.queryByRole('alert')).toBeNull();
});
