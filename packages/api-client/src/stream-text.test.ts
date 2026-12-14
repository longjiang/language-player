import { afterEach, expect, it, vi } from 'vitest';
import { streamText } from './stream-text';

afterEach(() => { vi.useRealTimers(); });

it('keeps the first token immediate and batches a burst without dropping the tail', () => {
  vi.useFakeTimers();
  const publish = vi.fn();
  const output = streamText(publish, 100);
  output.append('你');
  expect(publish).toHaveBeenCalledWith('你');
  for (let i = 0; i < 160; i++) output.append('好');
  expect(publish).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(100);
  expect(publish).toHaveBeenLastCalledWith('你' + '好'.repeat(160));
  output.append('！');
  output.flush();
  vi.runAllTimers();
  expect(publish).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenLastCalledWith('你' + '好'.repeat(160) + '！');
});

it('keeps unbatched consumers synchronous', () => {
  const publish = vi.fn();
  const output = streamText(publish, 0);
  output.append('a');
  output.append('b');
  output.flush();
  expect(publish.mock.calls).toEqual([['a'], ['ab']]);
});
