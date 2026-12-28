import { describe, expect, it } from 'vitest';
import { supportFeedbackUrl } from '../src/web-links';
describe('extension feedback handoff', () => {
  it('opens the canonical support form with only the fixed marker, locale, and manifest version', () => {
    const url = new URL(supportFeedbackUrl('zh-Hant','1.0.110.278'));
    expect(url.origin + url.pathname).toBe('https://languageplayer.io/support');
    expect(Object.fromEntries(url.searchParams)).toEqual({ source:'extension', l1:'zh-Hant', extensionVersion:'1.0.110.278' });
  });
  it('drops malformed locale/version and never forwards page information', () => {
    const url = new URL(supportFeedbackUrl('https://example.invalid/private#secret','1.2.3.4?token=secret'));
    expect(Object.fromEntries(url.searchParams)).toEqual({ source:'extension' });
  });
});
