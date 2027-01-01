// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { reviewLevel, useReviewLevel } from './review-level';

const getProgress = vi.hoisted(() => vi.fn());
vi.mock('@langplayer/api-client', () => ({ getProgress }));

it('returns only the requested language with no inferred assessment', () => {
  const progress = { es: { level: '3', time: 123 }, ja: { level: 7 } };
  expect(reviewLevel(progress, 'es')).toEqual({
    language: 'es',
    level: 3,
    label: expect.any(String),
    assessment: null,
    source: 'progress',
    status: 'recorded',
  });
  for (const level of [undefined, null, 0, 8, 1.5, true]) {
    expect(reviewLevel({ es: { level } }, 'es').status).toBe('unknown');
  }
});

it('does not fetch outside pilot or reuse another account after failure', async () => {
  getProgress
    .mockResolvedValueOnce({ progress: { es: { level: 4 } } })
    .mockRejectedValueOnce(new Error());
  const { result, rerender } = renderHook(
    ({ owner }: { owner: string | null }) => useReviewLevel(owner, 'es'),
    { initialProps: { owner: null as string | null } },
  );
  expect(getProgress).not.toHaveBeenCalled();
  rerender({ owner: 'a' });
  await waitFor(() => expect(result.current).toMatchObject({ level: 4 }));
  rerender({ owner: 'b' });
  expect(result.current).toMatchObject({ status: 'loading', level: null });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'unavailable', level: null }));
});
