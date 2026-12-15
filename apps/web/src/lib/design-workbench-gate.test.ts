import { describe, expect, it } from 'vitest';
import { isDesignWorkbenchEnabled } from './design-workbench-gate';

describe('Design Workbench gate (SPEC-142)', () => {
  it('is enabled outside production', () => {
    expect(isDesignWorkbenchEnabled('development')).toBe(true);
    expect(isDesignWorkbenchEnabled('test')).toBe(true);
  });

  it('is disabled in production', () => {
    expect(isDesignWorkbenchEnabled('production')).toBe(false);
  });
});
