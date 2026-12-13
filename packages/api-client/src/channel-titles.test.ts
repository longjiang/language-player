import { expect, it, vi } from 'vitest';
import { createChannelTitleLookup } from './channel-titles';

it('shares in-flight directory requests and switches languages without stale titles', async () => {
  const load = vi.fn(async (language: string) => [{ channel_id: 'a', title: language }]);
  const title = createChannelTitleLookup(load);
  expect(await Promise.all([title('es', 'a'), title('es', 'b')])).toEqual(['es', undefined]);
  expect(load).toHaveBeenCalledTimes(1);
  expect(await title('en', 'a')).toBe('en');
});

it('allows retry after a directory failure', async () => {
  const title = createChannelTitleLookup(vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue([{ channel_id: 'a', title: 'A' }]));
  expect(await title('es', 'a')).toBeUndefined();
  expect(await title('es', 'a')).toBe('A');
});
