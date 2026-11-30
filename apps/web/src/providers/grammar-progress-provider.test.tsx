// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

/**
 * Grammar study progress (SPEC-120).
 *
 * Signed in the server is authoritative and the device copy is the instant
 * paint; signed out the device copy is all there is. A failed write must put the
 * tick back where it was — a mark that never saved must not look saved.
 */

const state = vi.hoisted(() => ({ status: 'unauthenticated' as string }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: state.status }) }));

const api = vi.hoisted(() => ({
  getGrammarProgress: vi.fn(),
  setGrammarCompletion: vi.fn(),
}));
vi.mock('@langplayer/api-client', () => api);
vi.mock('@/lib/logger', () => ({ log: () => {}, logwarn: () => {}, logerr: () => {} }));

import { GrammarProgressProvider, useGrammarProgress } from './grammar-progress-provider';

function Harness() {
  const { isComplete, setComplete } = useGrammarProgress();
  const complete = isComplete('2025', '152.03');
  return (
    <button
      type="button"
      onClick={() => { void setComplete('2025', '152.03', !complete); }}
    >
      {complete ? 'done' : 'todo'}
    </button>
  );
}

const renderHarness = () =>
  render(
    <GrammarProgressProvider l2="zh">
      <Harness />
    </GrammarProgressProvider>,
  );

const label = () => screen.getByRole('button').textContent;

beforeEach(() => {
  window.localStorage.clear();
  state.status = 'unauthenticated';
  api.getGrammarProgress.mockReset();
  api.setGrammarCompletion.mockReset();
  api.getGrammarProgress.mockResolvedValue({ completed: [] });
  api.setGrammarCompletion.mockResolvedValue({ completed: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('grammar study progress', () => {
  it('marks a point on the device for a signed-out learner', async () => {
    renderHarness();
    expect(label()).toBe('todo');

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(label()).toBe('done'));
    // Nothing is sent: a guest's marks never reach the server.
    expect(api.setGrammarCompletion).not.toHaveBeenCalled();
    expect(api.getGrammarProgress).not.toHaveBeenCalled();
    // ...but it survives a reload, which is what the device copy is for.
    expect(window.localStorage.getItem('zthGrammarComplete')).toContain('2025:152.03');
  });

  it('hydrates from the server and writes a toggle back', async () => {
    state.status = 'authenticated';
    api.getGrammarProgress.mockResolvedValue({
      completed: [{ scale: '2025', point_id: '152.03' }],
    });

    renderHarness();
    await waitFor(() => expect(label()).toBe('done'));

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(label()).toBe('todo'));
    expect(api.setGrammarCompletion).toHaveBeenCalledWith({
      l2: 'zh',
      scale: '2025',
      point_id: '152.03',
      completed: false,
    });
  });

  it('puts the tick back when the save fails', async () => {
    state.status = 'authenticated';
    api.setGrammarCompletion.mockRejectedValue(new Error('offline'));

    renderHarness();
    await waitFor(() => expect(label()).toBe('todo'));

    fireEvent.click(screen.getByRole('button'));

    // Optimistically done, then reverted when the request rejects.
    await waitFor(() => expect(label()).toBe('todo'));
    expect(window.localStorage.getItem('zthGrammarComplete')).not.toContain('2025:152.03');
  });
});
