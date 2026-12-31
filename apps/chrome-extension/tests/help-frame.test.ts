// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

vi.mock('../src/i18n', () => ({ log: vi.fn(), t: (key: string) => key }));
vi.mock('../src/injection-marker', () => ({ isLpvInjected: () => false, markLpvInjected: vi.fn() }));

it('exposes the active Docs frame to assistive technology only while open', async () => {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => 'https://extension.example/' + path, onMessage: { addListener: vi.fn() } },
  });
  try {
    await import('../src/page-dictionary');
    for (const topic of ['reading', 'watching']) {
      window.dispatchEvent(new CustomEvent('lpv-page-modal-open', { detail: { kind: 'help', topic } }));
      const frame = document.querySelector('iframe')!;
      expect(frame.title).toBe('appName');
      expect(frame.getAttribute('aria-hidden')).toBe('false');
      expect(frame.style.visibility).toBe('visible');
      window.dispatchEvent(new Event('lpv-page-dictionary-close'));
      expect(frame.getAttribute('aria-hidden')).toBe('true');
      expect(frame.style.visibility).toBe('hidden');
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
