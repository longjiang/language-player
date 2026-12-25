import { expect, it } from 'vitest';
import { resolvePythonApiUrl } from './api-url';

it('routes development browser loopback API calls through the current admin origin', () => {
  for (const url of [undefined, 'http://127.0.0.1:5001', 'http://localhost:5001/', 'http://[::1]:5001']) {
    expect(resolvePythonApiUrl(url, true, true)).toBe('/api/python');
  }
});
it('keeps server-side authentication direct and production URLs unchanged', () => {
  expect(resolvePythonApiUrl(undefined, true, false)).toBe('http://127.0.0.1:5001');
  expect(resolvePythonApiUrl('https://pythonvps.zerotohero.ca',true,true)).toBe('https://pythonvps.zerotohero.ca');
  expect(resolvePythonApiUrl('https://pythonvps.zerotohero.ca',false,true)).toBe('https://pythonvps.zerotohero.ca');
  expect(resolvePythonApiUrl(undefined,false,true)).toBe('http://127.0.0.1:5001');
});
