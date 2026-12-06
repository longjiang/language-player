import { afterEach, describe, expect, it, vi } from 'vitest';

const LOCAL = 'http://127.0.0.1:5001';
const PROD = 'https://pythonvps.zerotohero.ca';

/**
 * Import a fresh copy of the module with the given configuration and page
 * hostname. `PYTHON_API_URL` is computed when the module is first evaluated,
 * so both inputs have to be in place before the import.
 */
async function resolveApiUrl(configured: string, pageHost?: string): Promise<string> {
  vi.resetModules();
  vi.unstubAllGlobals();
  process.env.NEXT_PUBLIC_API_URL = configured;
  if (pageHost !== undefined) {
    vi.stubGlobal('window', { location: { hostname: pageHost } });
  }
  const mod = await import('./api-url');
  return mod.PYTHON_API_URL;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_API_URL;
});

describe('PYTHON_API_URL', () => {
  it('keeps the configured URL on the server runtime', async () => {
    expect(await resolveApiUrl(LOCAL)).toBe(LOCAL);
    expect(await resolveApiUrl(PROD)).toBe(PROD);
  });

  it('keeps a loopback URL when the page is opened over loopback', async () => {
    expect(await resolveApiUrl(LOCAL, 'localhost')).toBe(LOCAL);
    expect(await resolveApiUrl(LOCAL, '127.0.0.1')).toBe(LOCAL);
  });

  it('follows the page host when the page is opened over the LAN', async () => {
    // The reported failure: an iPad (or a second laptop) opens
    // http://192.168.1.70:3000, so 127.0.0.1 in the bundle meant the device.
    expect(await resolveApiUrl(LOCAL, '192.168.1.70')).toBe('http://192.168.1.70:5001');
    expect(await resolveApiUrl(LOCAL, '10.0.0.5')).toBe('http://10.0.0.5:5001');
    expect(await resolveApiUrl(LOCAL, '172.20.1.1')).toBe('http://172.20.1.1:5001');
    expect(await resolveApiUrl(LOCAL, '169.254.10.20')).toBe('http://169.254.10.20:5001');
    expect(await resolveApiUrl(LOCAL, 'macbook.local')).toBe('http://macbook.local:5001');
  });

  it('never rewrites a non-loopback configuration', async () => {
    expect(await resolveApiUrl(PROD, '192.168.1.70')).toBe(PROD);
  });

  it('never rewrites on a public host, whatever the configuration', async () => {
    // The gate is the page host, so a production deployment cannot reach the
    // rewrite branch even if its API URL is misconfigured to loopback.
    expect(await resolveApiUrl(LOCAL, 'languageplayer.io')).toBe(LOCAL);
    expect(await resolveApiUrl(LOCAL, 'beta.languageplayer.io')).toBe(LOCAL);
    // 172.32.x is public, not RFC 1918.
    expect(await resolveApiUrl(LOCAL, '172.32.0.1')).toBe(LOCAL);
  });
});
