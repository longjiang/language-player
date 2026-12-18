import { describe, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
);

vi.mock('next/navigation', () => ({ redirect }));

import IndexPage, { dynamic } from './page';

describe('/index landing alias', () => {
  it('redirects to the public landing experience', () => {
    expect(() => IndexPage()).toThrow('NEXT_REDIRECT:/?landing=1');
    expect(redirect).toHaveBeenCalledWith('/?landing=1');
  });

  it('stays dynamic so Netlify does not need a static index.meta artifact', () => {
    expect(dynamic).toBe('force-dynamic');
  });
});
