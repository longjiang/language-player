// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DASHBOARD_PREVIEW_CACHE_MAX_SCOPES, dashboardPreviewScope } from '@langplayer/shared';
import {
  bindDashboardPreviewOwner, clearDashboardPreviews, getDashboardPreviewLease,
  readDashboardCards, writeDashboardCards,
} from '@/lib/dashboard-preview-cache';
import { ChannelsWidget } from './channels-widget';
import { DashboardPreviewProvider } from './offline-preview';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: React.ComponentProps<'a'>) => <a href={href} {...props}>{children}</a>,
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', direction: 'ltr' }, l2: { code: 'es' } }),
}));
const subscriptions = { subscribed: [], refresh: async () => {} };
vi.mock('@/hooks/use-channel-preferences', () => ({ useChannelPreferences: () => subscriptions }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://api.test' }));

const fetchMock = vi.fn();
const scope = dashboardPreviewScope('test-owner', 'en', 'es');

function reply(titles: string[]) {
  return new Response(JSON.stringify({
    channels: titles.map((title, index) => ({ channel_id: `id-${index}`, title })),
  }));
}

function ui({ owner = 'test-owner', token = 0, shown = true } = {}) {
  return (
    <DashboardPreviewProvider owner={owner} l1="en" l2="es">
      {shown ? <ChannelsWidget refreshToken={token} /> : null}
    </DashboardPreviewProvider>
  );
}

let online = true;
function setOnline(value: boolean) {
  online = value;
  window.dispatchEvent(new Event(value ? 'online' : 'offline'));
}

beforeEach(() => {
  clearDashboardPreviews();
  localStorage.clear();
  bindDashboardPreviewOwner('test-owner');
  online = true;
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  clearDashboardPreviews();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('web dashboard preview lifecycle', () => {
  it('retains a visited first page offline across a widget remount and refreshes on return', async () => {
    fetchMock.mockResolvedValueOnce(reply(['Saved channel']));
    const { rerender } = render(ui());
    expect((await screen.findByRole('link', { name: 'Saved channel' })).getAttribute('href')).toBeTruthy();
    rerender(ui({ shown: false }));
    act(() => setOnline(false));
    rerender(ui());
    const saved = await screen.findByRole('link', { name: /Saved channel.*requires_connection/ });
    expect(saved.getAttribute('aria-disabled')).toBe('true');
    expect(saved.getAttribute('href')).toBeNull();
    expect(screen.getByText('dashboard.saved_preview')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(reply(['Fresh channel']));
    act(() => setOnline(true));
    expect((await screen.findByRole('link', { name: 'Fresh channel' })).getAttribute('href')).toBe('/en/es/channel/id-0');
    expect(screen.queryByText('dashboard.saved_preview')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows a first-visit offline message without trying network or an empty upload state', () => {
    setOnline(false);
    render(ui());
    expect(screen.getByText('dashboard.offline_preview_unavailable')).toBeTruthy();
    expect(screen.queryByText('msg.no_channels_found')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retains on refresh failure and replaces with a real empty response', async () => {
    fetchMock.mockResolvedValueOnce(reply(['Current channel']));
    const { rerender } = render(ui());
    await screen.findByRole('link', { name: 'Current channel' });

    fetchMock.mockRejectedValueOnce(new Error('temporarily unavailable'));
    rerender(ui({ token: 1 }));
    expect(await screen.findByText('dashboard.saved_preview')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Current channel' })).toBeTruthy();

    fetchMock.mockResolvedValueOnce(reply([]));
    rerender(ui({ token: 2 }));
    expect(await screen.findByText('msg.no_channels_found')).toBeTruthy();
    act(() => setOnline(false));
    expect(screen.getByText('msg.no_channels_found')).toBeTruthy();
    expect(screen.queryByText('dashboard.offline_preview_unavailable')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Current channel' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'action.find_channels' })).toBeNull();
  });

  it('evicts least recently used language pairs and never restores another filter', () => {
    const lease = getDashboardPreviewLease()!;
    const pair = (index: number) => dashboardPreviewScope('test-owner', 'en', `l2-${index}`);
    for (let n = 0; n < DASHBOARD_PREVIEW_CACHE_MAX_SCOPES; n++) {
      writeDashboardCards(lease, pair(n), 'explore-media', 'music-excluded', [n]);
    }
    expect(readDashboardCards(lease, pair(0), 'explore-media', 'music-excluded')).toEqual([0]);
    expect(readDashboardCards(lease, pair(0), 'explore-media', 'kids')).toBeNull();
    writeDashboardCards(lease, pair(DASHBOARD_PREVIEW_CACHE_MAX_SCOPES), 'explore-media', 'kids', []);
    expect(readDashboardCards(lease, pair(1), 'explore-media', 'music-excluded')).toBeNull();
    expect(readDashboardCards(lease, pair(0), 'explore-media', 'music-excluded')).toEqual([0]);
    expect(readDashboardCards(lease, pair(DASHBOARD_PREVIEW_CACHE_MAX_SCOPES), 'explore-media', 'kids')).toEqual([]);
  });

  it('cannot show or restore private results from an old request after an account switch', async () => {
    const staleLease = getDashboardPreviewLease()!;
    let finishOldRequest: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finishOldRequest = resolve; }));
    const { rerender } = render(ui());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    act(() => {
      clearDashboardPreviews();
      bindDashboardPreviewOwner('new-owner');
      setOnline(false);
    });
    rerender(ui({ owner: 'new-owner' }));
    await act(async () => finishOldRequest(reply(['Old private channel'])));
    writeDashboardCards(staleLease, scope, 'channels', 'feed', ['Forbidden stale write']);
    expect(readDashboardCards(staleLease, scope, 'channels', 'feed')).toBeNull();
    expect(screen.queryByText('Old private channel')).toBeNull();
    expect(screen.getByText('dashboard.offline_preview_unavailable')).toBeTruthy();
  });
});
