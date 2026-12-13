/**
 * The Flask boundary returns errors as `{ "error": "<code>" }`, while Axios
 * only looks at `data.message`. Without the mapping below every AI Chat caller
 * receives "Request failed with status code 403" instead of `pro_required`, so
 * the Pro gate, `not_found` and `situation_full` branches are unreachable.
 *
 * `code` deliberately stays the HTTP status: mobile already compares it to
 * `'404'` and the refresh interceptor keys off 401.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { apiClient, createApiClient } from './client';

function throwAdapter(error: unknown) {
  return async () => {
    throw error;
  };
}

beforeEach(() => {
  createApiClient({ baseURL: 'http://api.test' });
});

describe('apiClient error normalization', () => {
  it('surfaces the Flask { error } code as the message', async () => {
    apiClient.instance.defaults.adapter = throwAdapter({
      message: 'Request failed with status code 403',
      response: { status: 403, data: { error: 'pro_required' } },
    });

    await expect(apiClient.post('/ai-chat/conversations')).rejects.toMatchObject({
      code: '403',
      message: 'pro_required',
      details: { error: 'pro_required' },
    });
  });

  it('keeps a human-readable data.message when no error code is present', async () => {
    apiClient.instance.defaults.adapter = throwAdapter({
      message: 'Request failed with status code 400',
      response: { status: 400, data: { message: 'Situation is too long' } },
    });

    await expect(apiClient.post('/ai-chat/conversations')).rejects.toMatchObject({
      code: '400',
      message: 'Situation is too long',
    });
  });

  it('falls back to the Axios message for a non-JSON error body', async () => {
    apiClient.instance.defaults.adapter = throwAdapter({
      message: 'Request failed with status code 500',
      response: { status: 500, data: '<html>Flask debug page</html>' },
    });

    await expect(apiClient.get('/ai-chat/conversations')).rejects.toMatchObject({
      code: '500',
      message: 'Request failed with status code 500',
    });
  });

  it('reports a transport failure as NETWORK_ERROR with its own message', async () => {
    apiClient.instance.defaults.adapter = throwAdapter({
      message: 'Network Error',
    });

    await expect(apiClient.get('/ai-chat/conversations')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'Network Error',
    });
  });

  it('reads the Supabase-style { errors: [{ message }] } shape', async () => {
    apiClient.instance.defaults.adapter = throwAdapter({
      message: 'Request failed with status code 429',
      response: {
        status: 429,
        data: { errors: [{ message: 'Too many requests. Please try again in a minute.' }] },
      },
    });

    await expect(apiClient.post('/ai-chat/conversations')).rejects.toMatchObject({
      code: '429',
      message: 'Too many requests. Please try again in a minute.',
    });
  });

  it('passes a 503 auth-host failure code through unchanged', async () => {
    apiClient.instance.defaults.adapter = throwAdapter({
      message: 'Request failed with status code 503',
      response: { status: 503, data: { error: 'Auth server unreachable' } },
    });

    await expect(apiClient.get('/ai-chat/conversations')).rejects.toMatchObject({
      code: '503',
      message: 'Auth server unreachable',
    });
  });
});

it('only passes a bearer token actually rejected by Flask to the renewal handler', async () => {
  const rejected: string[] = [];
  let token: string | null = null;
  const client = createApiClient({
    baseURL: 'http://api.test',
    getAccessToken: async () => token,
    refreshAccessToken: async failed => { rejected.push(failed); return null; },
  });
  client.defaults.adapter = async config => {
    throw { config, response: { status: 401 } };
  };
  await expect(client.get('/public')).rejects.toMatchObject({ code: '401' });
  token = 'expired';
  await expect(client.get('/account')).rejects.toMatchObject({ code: '401' });
  expect(rejected).toEqual(['expired']);
});
