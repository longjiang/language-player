import { describe, expect, it } from 'vitest';
import { isDesignWorkbenchEnabled } from './design-workbench-gate';

describe('Design Workbench gate (SPEC-142)', () => {
  it('is enabled in development builds', () => {
    expect(isDesignWorkbenchEnabled(true)).toBe(true);
  });

  it('is disabled in non-development builds', () => {
    expect(isDesignWorkbenchEnabled(false)).toBe(false);
  });
});
