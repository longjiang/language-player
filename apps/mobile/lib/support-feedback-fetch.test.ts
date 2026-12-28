import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supportFeedbackFetch } from './support-feedback-fetch';

const mocks = vi.hoisted(() => ({ read: vi.fn(), refresh: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ readTranslationSession: mocks.read, refreshAccessToken: mocks.refresh }));

describe('mobile support feedback owner binding', () => {
  const fetchMock = vi.fn();
  beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); mocks.read.mockReset(); mocks.refresh.mockReset(); });
  afterEach(() => vi.unstubAllGlobals());
  it('does not send unless the exact owner has a session', async () => {
    mocks.read.mockResolvedValue(null);
    expect((await supportFeedbackFetch('owner', 'https://api.example.invalid/support-feedback', { method:'POST' })).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('does not replay a draft with a different owner session', async () => {
    mocks.read.mockResolvedValueOnce({ token:'fixture-token', revision:1 }).mockResolvedValue(null);
    fetchMock.mockResolvedValue(new Response(null,{status:401}));
    await supportFeedbackFetch('owner', 'https://api.example.invalid/support-feedback', {method:'POST',body:'{}'});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1].headers.Authorization).toBe('Bearer fixture-token');
    expect(mocks.read).toHaveBeenCalledWith('owner',1);
  });
  it('allows one same-owner refreshed retry', async () => {
    mocks.read.mockResolvedValueOnce({ token:'old', revision:1 }).mockResolvedValue({ token:'new', revision:1 });
    fetchMock.mockResolvedValueOnce(new Response(null,{status:401})).mockResolvedValueOnce(new Response('{}',{status:200}));
    const res = await supportFeedbackFetch('owner','https://api.example.invalid/support-feedback',{method:'POST',body:'{}'});
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[1]![1].headers.Authorization).toBe('Bearer new');
  });
});
