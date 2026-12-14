import { describe, expect, it } from 'vitest';
import { withTimeout } from './async-utils';

describe('withTimeout', () => {
  it('rejects a step that never settles, so the caller can move on', async () => {
    await expect(withTimeout(new Promise<never>(() => {}), 20, 'parse')).rejects.toThrow(
      /timed out after 20ms/,
    );
  });

  it('passes the value through, and the failure unchanged', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 1000, 'parse')).resolves.toBe('ok');
    await expect(withTimeout(Promise.reject(new Error('boom')), 1000, 'parse')).rejects.toThrow('boom');
  });
});
