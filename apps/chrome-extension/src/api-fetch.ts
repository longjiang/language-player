/**
 * apiFetch — extension-safe fetch wrapper.
 *
 * Routes API calls through the background service worker so page-mode
 * content scripts are not blocked by CORS on arbitrary websites.
 */

function normalizeHeaders(headers?: HeadersInit): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers) return result;
  if (typeof (headers as Headers).forEach === 'function') {
    (headers as Headers).forEach((value, key) => {
      result[key] = value;
    });
  } else {
    Object.assign(result, headers as Record<string, string>);
  }
  return result;
}

export function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const body = typeof options.body === 'string'
    ? options.body
    : options.body
      ? JSON.stringify(options.body)
      : undefined;

  return chrome.runtime.sendMessage({
    action: 'bgFetch',
    url,
    method: options.method || 'GET',
    headers: normalizeHeaders(options.headers),
    body,
  }).then((res: any) => {
    const ok = !!res?.ok;
    const status = res?.status ?? (ok ? 200 : 0);
    const text = res?.text ?? '';
    return {
      ok,
      status,
      headers: new Headers(res?.metadataOnly === true ? {'X-LP-Metadata-Only':'1'} : {}),
      json: async () => {
        try {
          return JSON.parse(text);
        } catch {
          return {};
        }
      },
      text: async () => text,
    } as unknown as Response;
  });
}

/**
 * Binary variant of apiFetch (SPEC-135 EXT-35). Routes through the background
 * relay with `responseType: 'base64'` and decodes to bytes, because the
 * extension's content scripts cannot fetch cross-origin and the relay's normal
 * path is text-only.
 */
export async function apiFetchBinary(
  url: string,
  options: RequestInit = {},
): Promise<{ ok: boolean; status: number; bytes: Uint8Array | null }> {
  const response = await chrome.runtime.sendMessage({
    action: 'bgFetch',
    url,
    method: options.method || 'GET',
    headers: normalizeHeaders(options.headers),
    body: undefined,
    responseType: 'base64',
  });
  const ok = !!response?.ok;
  const status = response?.status ?? (ok ? 200 : 0);
  if (!ok || typeof response?.base64 !== 'string') return { ok, status, bytes: null };
  try {
    const binary = atob(response.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { ok, status, bytes };
  } catch {
    return { ok: false, status, bytes: null };
  }
}
