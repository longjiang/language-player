// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { fsrs, rate } from '@langplayer/utils';
import { SrsProvider, useSrs } from './srs-provider';

const mocks = vi.hoisted(() => ({
  getSrs: vi.fn(async () => ({ cards: {} as Record<string, Record<string, never>> })),
  useSession: vi.fn(() => ({ data: null, status: 'unauthenticated' })),
}));

vi.mock('next-auth/react', () => ({ useSession: mocks.useSession }));
vi.mock('@langplayer/api-client', () => ({
  deleteSrsCard: vi.fn(async () => ({ success: true })),
  deleteSrsCardsBatch: vi.fn(async () => ({ success: true, deleted: 0, dropped: 0, skipped: 0 })),
  putSrsCard: vi.fn(async () => ({ success: true })),
  reconcileSrsCards: vi.fn(async () => ({ success: true, deleted: 0, dropped: 0, skipped: 0, deletedWordIds: [] })),
  useUserDataColumns: () => ({ getSrs: mocks.getSrs, putSrsCard: vi.fn(async () => ({ success: true })) }),
}));
vi.mock('@/lib/logger', () => ({ log: vi.fn(), logwarn: vi.fn() }));

const NOW = Date.parse('2026-12-16T12:00:00Z');

describe('SrsProvider (ADR-0064)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('shares one store across every consumer in the shell', async () => {
    let first: ReturnType<typeof useSrs> | null = null;
    let secondCardCount = 0;

    function First() {
      first = useSrs();
      return null;
    }
    function Second() {
      const { store } = useSrs();
      secondCardCount = Object.keys(store.cards.ja ?? {}).length;
      return null;
    }

    render(
      <SrsProvider>
        <First />
        <Second />
      </SrsProvider>,
    );

    await waitFor(() => expect(first?.loaded).toBe(true));
    await act(async () => {
      first!.updateCard('ja', 'w1', rate(fsrs.newCard(NOW), 'good', NOW));
    });

    await waitFor(() => expect(secondCardCount).toBe(1));
    expect(mocks.getSrs).not.toHaveBeenCalled(); // anonymous, local-only store
  });
});
