// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LaunchFilm } from './launch-film';
import { launchManifest } from '@/lib/launch-video';

const mocks = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('next-intl', () => ({ useLocale: () => mocks.locale }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));

const en = launchManifest.entries.find((item) => item.locale === 'en')!;
const zh = launchManifest.entries.find((item) => item.locale === 'zh-Hans')!;
function video(container: HTMLElement) {
  return container.querySelector('video')!;
}

beforeEach(() => {
  mocks.locale = 'en';
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:mock-vtt'), revokeObjectURL: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SPEC-159 launch movie controls', () => {
  it('renders no media src or track before activation, and opens page-local transcript without loading video', () => {
    const { container } = render(<LaunchFilm />);
    const el = video(container);
    expect(el.getAttribute('src')).toBeNull();
    expect(el.querySelector('track')).toBeNull();
    expect(el.preload).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'title.transcript' }));
    expect(screen.getByRole('button', { name: new RegExp(en.transcript[0]!.text.split('\n')[0]!) })).toBeTruthy();
    expect(el.getAttribute('src')).toBeNull();
  });
  it('loads one correct source and local caption track on play', () => {
    const { container } = render(<LaunchFilm />);
    const el = video(container);
    fireEvent.click(screen.getByRole('button', { name: /landing.watch_intro · English ·/ }));
    expect(el.getAttribute('src')).toMatch(/\/en-720\.mp4$/);
    expect(el.querySelector('track')?.srclang).toBe('en');
    expect(el.querySelectorAll('track')).toHaveLength(1);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });
  it('switches automatically to UI locale, clearing previous playback; manual narration survives UI changes', () => {
    const { container, rerender } = render(<LaunchFilm />);
    fireEvent.click(screen.getByRole('button', { name: /landing.watch_intro · English ·/ }));
    mocks.locale = 'zh-Hans';
    rerender(<LaunchFilm />);
    expect((screen.getByLabelText('landing.narration') as HTMLSelectElement).value).toBe(zh.locale);
    expect(video(container).getAttribute('src')).toBeNull();
    fireEvent.change(screen.getByLabelText('landing.narration'), { target: { value: en.locale } });
    mocks.locale = 'zh-Hant';
    rerender(<LaunchFilm />);
    expect((screen.getByLabelText('landing.narration') as HTMLSelectElement).value).toBe(en.locale);
    expect(video(container).getAttribute('src')).toBeNull();
  });
  it('manual low-bandwidth retry follows a media error and leaves transcript available', () => {
    const { container } = render(<LaunchFilm />);
    const el = video(container);
    fireEvent.click(screen.getByRole('button', { name: /landing.watch_intro · English ·/ }));
    fireEvent.error(el);
    expect(screen.getByRole('alert').textContent).toContain('landing.video_failure');
    fireEvent.click(screen.getByRole('button', { name: 'landing.smaller_video' }));
    expect(el.getAttribute('src')).toMatch(/\/en-540\.mp4$/);
    expect(el.querySelectorAll('track')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
