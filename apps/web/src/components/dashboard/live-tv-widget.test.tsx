// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  channels: [
    { id: 1, name: 'Channel One', logo: 'https://img.test/one.png', url: 'https://stream.test/one.m3u8' },
    { id: 2, name: 'Channel Two', logo: 'https://img.test/two.png', url: 'https://stream.test/two.m3u8' },
    { id: 3, name: 'Channel Three', logo: null, url: 'https://stream.test/three.m3u8' },
  ],
  fetch: vi.fn(),
}));

vi.mock('hls.js', () => ({
  default: class {
    static isSupported = () => false;
  },
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: 'ja', name: 'Japanese' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://api.test' }));

import { LiveTvWidget } from './live-tv-widget';
import styles from './live-tv-widget.module.css';
import { resetDashboardCarouselMemory } from './widget-carousel';

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  localStorage.clear();
  resetDashboardCarouselMemory();
  state.fetch.mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ channels: state.channels }),
  }));
  vi.stubGlobal('fetch', state.fetch);
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'load', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'canPlayType', {
    configurable: true,
    value: vi.fn(() => 'maybe'),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function headerLinks(): string[] {
  return [...document.querySelectorAll('[data-dashboard-widget="live-tv"] a[href*="live-tv"]')]
    .map((link) => link.getAttribute('href') ?? '');
}

describe('LiveTvWidget (SPEC-146 follow-up)', () => {
  it('starts muted, links the header to the currently playing channel, and switches via a logo', async () => {
    const { container } = render(<LiveTvWidget />);
    await screen.findByRole('button', { name: 'Channel Two' });

    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video.defaultMuted).toBe(true);
    expect(headerLinks().every((href) => href.endsWith('?tvgID=1'))).toBe(true);
    const logoButton = screen.getByRole('button', { name: 'Channel Two' });
    expect(logoButton.className).toContain('p-1.5');
    expect(logoButton.className).not.toContain('bg-primary-foreground');
    // The soft shadow lives in the CSS-module `.logo` rule (DevTools-friendly),
    // not in an inline style or an SVG filter.
    expect(logoButton.querySelector('img')?.className).toBe(styles.logo);
    expect(logoButton.querySelector('img')?.getAttribute('style')).toBeNull();
    expect(document.querySelector('[data-dashboard-widget="live-tv"] svg filter')).toBeNull();
    const fullScreen = screen.getByRole('link', { name: 'action.full_screen' });
    expect(fullScreen.getAttribute('href')).toContain('/live-tv?tvgID=1');

    const mute = screen.getByRole('button', { name: 'action.unmute' });
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(mute);
    expect(screen.getByRole('button', { name: 'action.mute' }).getAttribute('aria-pressed')).toBe('false');
    expect(video.muted).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Channel Two' }));
    expect(headerLinks().every((href) => href.endsWith('?tvgID=2'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Channel Two' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() =>
      expect(localStorage.getItem('lp:live-tv:last-channel:v1:ja')).toBe('2'),
    );
    // The explicitly chosen channel keeps the unmuted state.
    expect(video.muted).toBe(false);
  });

  it('detaches the video on a network drop and leaves only remembered channel information', async () => {
    const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    try {
      const { container } = render(<LiveTvWidget />);
      await screen.findByRole('button', { name: 'action.pause' });
      const video = container.querySelector('video')!;
      expect(video.hasAttribute('src')).toBe(true);
      connection.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event('offline')));
      expect(container.querySelector('video')).toBeNull();
      expect(video.hasAttribute('src')).toBe(false);
      expect(screen.getByText('Channel One — dashboard.online_preview_requires_connection')).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'action.full_screen' })).toBeNull();
    } finally { connection.mockRestore(); }
  });

  it('resets mute to on when the widget is mounted again', async () => {
    const { container, unmount } = render(<LiveTvWidget />);
    await screen.findByRole('button', { name: 'Channel Two' });
    fireEvent.click(screen.getByRole('button', { name: 'action.unmute' }));
    expect((container.querySelector('video') as HTMLVideoElement).muted).toBe(false);

    unmount();
    resetDashboardCarouselMemory();
    const second = render(<LiveTvWidget />);
    await screen.findByRole('button', { name: 'Channel Two' });
    expect((second.container.querySelector('video') as HTMLVideoElement).muted).toBe(true);
    expect(screen.getByRole('button', { name: 'action.unmute' })).toBeTruthy();
  });

  it('restores the last locally watched channel on mount', async () => {
    localStorage.setItem('lp:live-tv:last-channel:v1:ja', '2');
    render(<LiveTvWidget />);
    await screen.findByRole('button', { name: 'Channel Two' });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=2'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Channel Two' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('auto-switches to the next channel after five seconds without a playable event', async () => {
    vi.useFakeTimers();
    render(<LiveTvWidget />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=1'))).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999);
    });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=1'))).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=2'))).toBe(true);
  });

  it('does not switch after five seconds once canplay has fired', async () => {
    vi.useFakeTimers();
    const { container } = render(<LiveTvWidget />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const video = container.querySelector('video') as HTMLVideoElement;
    await act(async () => {
      video.dispatchEvent(new Event('canplay'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=1'))).toBe(true);
  });

  it('waits for an explicit play on cellular, then detaches the stream on pause', async () => {
    vi.stubGlobal('navigator', { connection: Object.assign(new EventTarget(), { type: 'cellular' }) });
    vi.useFakeTimers();
    const { container } = render(<LiveTvWidget />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    const video = container.querySelector('video')!;
    expect(video.hasAttribute('src')).toBe(false);
    expect(video.play).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Channel Two' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=2'))).toBe(true);
    expect(video.hasAttribute('src')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'action.play' }));
    expect(video.src).toBe(state.channels[1]?.url);
    expect(video.play).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'action.pause' }));
    expect(video.hasAttribute('src')).toBe(false);
    expect(video.pause).toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(headerLinks().every((href) => href.endsWith('?tvgID=2'))).toBe(true);
  });

  it('stops Wi-Fi autoplay when the browser starts reporting data saving', async () => {
    const connection = Object.assign(new EventTarget(), { type: 'wifi', saveData: false });
    vi.stubGlobal('navigator', { connection });
    const { container } = render(<LiveTvWidget />);
    await screen.findByRole('button', { name: 'action.pause' });
    const video = container.querySelector('video')!;
    expect(video.src).toBe(state.channels[0]?.url);
    act(() => {
      connection.saveData = true;
      connection.dispatchEvent(new Event('change'));
    });
    expect(screen.getByRole('button', { name: 'action.play' })).toBeTruthy();
    expect(video.hasAttribute('src')).toBe(false);
  });

  it('does not mistake an estimated 4g speed for a cellular transport', async () => {
    vi.stubGlobal('navigator', {
      connection: Object.assign(new EventTarget(), { effectiveType: '4g', type: 'unknown' }),
    });
    const { container } = render(<LiveTvWidget />);
    await screen.findByRole('button', { name: 'action.pause' });
    expect(container.querySelector('video')?.src).toBe(state.channels[0]?.url);
  });

  it('leaves a Play button available if the browser rejects autoplay', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'));
    const { container } = render(<LiveTvWidget />);
    expect(await screen.findByRole('button', { name: 'action.play' })).toBeTruthy();
    await waitFor(() => expect(container.querySelector('video')?.hasAttribute('src')).toBe(false));
  });

  it('shows an error with retry rather than an empty widget when the channel list fails', async () => {
    state.fetch.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    render(<LiveTvWidget />);
    expect(await screen.findByText('dashboard.load_failed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Channel Two' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(await screen.findByRole('button', { name: 'Channel Two' })).toBeTruthy();
  });
});
