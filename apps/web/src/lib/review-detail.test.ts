// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useReviewDetail } from './review-detail';
import { validIntent } from '../../../../packages/shared/src/review-bridge';
const api = vi.hoisted(() => ({ get: vi.fn(), paid: vi.fn() }));
vi.mock('@langplayer/api-client', () => ({ apiClient: api }));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedTranslationFetch: api.paid }));
it('uses the server cursor, clears on scope change and never generates automatically', async () => {
  api.get
    .mockResolvedValueOnce({ history: [{ at: 2 }], next: { before: 2, ratingId: 'id' } })
    .mockResolvedValueOnce({ history: [{ at: 1, voidedAt: 3 }], next: null });
  const { result, rerender } = renderHook(
    ({ path }: { path: string | null }) => useReviewDetail(path, 'session'),
    { initialProps: { path: '/srs/review-detail/es/item' as string | null } },
  );
  await waitFor(() => expect(result.current.data?.history).toHaveLength(1));
  act(() => {
    expect(result.current.more()).toBe(true);
  });
  await waitFor(() => expect(result.current.data?.history).toEqual([{ at: 1, voidedAt: 3 }]));
  expect(api.get.mock.calls[1]?.[1].params).toEqual({ before: 2, ratingId: 'id' });
  expect(result.current.more()).toBe(false);
  rerender({ path: null });
  expect(result.current.data).toBeUndefined();
  expect(api.paid).not.toHaveBeenCalled();
  expect(validIntent({ kind: 'sentence', feature: 'translate', confirmedCost: true })).toBe(true);
  expect(
    validIntent({
      kind: 'sentence',
      feature: 'translate',
      confirmedCost: false,
    } as unknown as Parameters<typeof validIntent>[0]),
  ).toBe(false);
});
