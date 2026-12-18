// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  stage: vi.fn(),
  push: vi.fn(),
  entries: [] as Array<Record<string, unknown>>,
  failLoad: false,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/es/dashboard',
  useRouter: () => ({ push: state.push }),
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
    l2: { code: 'es', name: 'Spanish' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/lib/logger', () => ({ logwarn: vi.fn() }));
vi.mock('@/lib/image-reader-store', () => ({
  loadImageGallery: (...args: unknown[]) => state.load(...args),
  saveImageGallery: (...args: unknown[]) => state.save(...args),
  stageImageFiles: (...args: unknown[]) => state.stage(...args),
}));

import { ImageReaderWidget } from './image-reader-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

function gallery(entries: Array<Record<string, unknown>>) {
  return Promise.resolve({ entries, currentId: entries[0]?.id ?? null });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
  state.failLoad = false;
  state.load.mockImplementation(() => (state.failLoad ? Promise.reject(new Error('corrupt')) : gallery(state.entries)));
  state.save.mockResolvedValue(undefined);
  state.stage.mockResolvedValue(undefined);
  state.entries = [];
});

afterEach(cleanup);

describe('ImageReaderWidget (SPEC-146)', () => {
  it('shows a real drop/picker placeholder and stages a selected image for the full reader flow', async () => {
    const { container } = render(<ImageReaderWidget />);
    const dropzone = await screen.findByRole('button', { name: 'msg.drop_images_here' });
    expect(dropzone).toBeTruthy();

    const file = new File(['image-bytes'], 'photo.png', { type: 'image/png' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toContain('image/png');
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(state.stage).toHaveBeenCalledTimes(1));
    const [l2, staged] = state.stage.mock.calls[0]!;
    expect(l2).toBe('es');
    expect(staged).toHaveLength(1);
    expect((staged as Array<Record<string, unknown>>)[0]).toMatchObject({
      name: 'photo.png',
      type: 'image/png',
    });
    expect(String((staged as Array<Record<string, unknown>>)[0]!.dataUrl)).toMatch(/^data:image\/png/);
    expect(state.push).toHaveBeenCalledWith('/en/es/image-reader');
  });

  it('refuses a non-image file in the widget instead of silently staging it', async () => {
    const { container } = render(<ImageReaderWidget />);
    await screen.findByRole('button', { name: 'msg.drop_images_here' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['text'], 'notes.txt', { type: 'text/plain' })] },
    });
    expect(await screen.findByText('msg.no_image_in_clipboard')).toBeTruthy();
    expect(state.stage).not.toHaveBeenCalled();
    expect(state.push).not.toHaveBeenCalled();
  });

  it('fills the tile with the most recent image and pages through older ones', async () => {
    state.entries = [
      { id: 'new', name: 'new.png', dataUrl: 'data:image/png;base64,AAA', md: '', addedAt: 300 },
      { id: 'old', name: 'old.png', dataUrl: 'data:image/png;base64,BBB', md: '', addedAt: 100 },
    ];
    render(<ImageReaderWidget />);
    const first = await screen.findByRole('link', { name: 'new.png' });
    expect(first.getAttribute('href')).toBe('/en/es/image-reader?image=new');
    expect(screen.getByAltText('new.png')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    expect(await screen.findByRole('link', { name: 'old.png' })).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'old.png' }));
    await waitFor(() =>
      expect(state.push).toHaveBeenCalledWith('/en/es/image-reader?image=old'),
    );
    await waitFor(() => expect(state.save).toHaveBeenCalledWith('es', expect.objectContaining({ currentId: 'old' })));
  });

  it('shows a retryable error state instead of a false empty state', async () => {
    state.failLoad = true;
    render(<ImageReaderWidget />);
    expect(await screen.findByText('dashboard.load_failed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'msg.drop_images_here' })).toBeNull();

    state.failLoad = false;
    state.entries = [
      { id: 'new', name: 'new.png', dataUrl: 'data:image/png;base64,AAA', md: '', addedAt: 300 },
    ];
    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(await screen.findByRole('link', { name: 'new.png' })).toBeTruthy();
  });
});
