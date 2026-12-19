// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  stage: vi.fn(),
  push: vi.fn(),
  entries: [] as Array<Record<string, unknown>>,
  failLoad: false,
  owner: 'user-a',
  list: vi.fn(),
  fileUrl: vi.fn(),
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
vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { id: state.owner } } }),
}));
vi.mock('@/lib/logger', () => ({ log: vi.fn(), logwarn: vi.fn() }));
vi.mock('@/lib/shelf-sync', () => ({
  listShelf: (...args: unknown[]) => state.list(...args),
  shelfFileUrl: (...args: unknown[]) => state.fileUrl(...args),
}));
vi.mock('@/lib/image-reader-store', () => ({
  loadImageGallery: (...args: unknown[]) => state.load(...args),
  saveImageGallery: (...args: unknown[]) => state.save(...args),
  stageImageFiles: (...args: unknown[]) => state.stage(...args),
}));

import { ImageReaderWidget } from './image-reader-widget';
import { DashboardPreviewProvider } from './offline-preview';
import { bindDashboardPreviewOwner, clearDashboardPreviews } from '@/lib/dashboard-preview-cache';
import * as dashboardCache from '@/lib/dashboard-preview-cache';
import { resetDashboardCarouselMemory } from './widget-carousel';

function gallery(entries: Array<Record<string, unknown>>) {
  return Promise.resolve({ entries, currentId: entries[0]?.id ?? null });
}

beforeEach(() => {
  vi.clearAllMocks();
  clearDashboardPreviews();
  localStorage.clear();
  resetDashboardCarouselMemory();
  state.failLoad = false;
  state.owner = 'user-a';
  state.list.mockReset().mockResolvedValue({ items: [] });
  state.fileUrl.mockReset().mockResolvedValue('https://example.com/signed.jpg');
  state.load.mockImplementation(() => (state.failLoad ? Promise.reject(new Error('corrupt')) : gallery(state.entries)));
  state.save.mockResolvedValue(undefined);
  state.stage.mockResolvedValue(undefined);
  state.entries = [];
});

afterEach(() => {
  cleanup();
  clearDashboardPreviews();
  vi.restoreAllMocks();
});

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
    expect(state.list).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    expect(await screen.findByRole('link', { name: 'old.png' })).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'old.png' }));
    await waitFor(() =>
      expect(state.push).toHaveBeenCalledWith('/en/es/image-reader?image=old'),
    );
    await waitFor(() => expect(state.save).toHaveBeenCalledWith('es', expect.objectContaining({ currentId: 'old' })));
  });

  it('shows the first current-language cloud preview without importing it or offering the empty upload tile', async () => {
    const sha = 'a'.repeat(64);
    state.list.mockResolvedValue({
      items: [
        { sha256: 'b'.repeat(64), kind: 'image', l2: 'zh', title: 'Other language' },
        { sha256: sha, kind: 'image', l2: 'es', title: 'Online photo' },
        { sha256: 'c'.repeat(64), kind: 'image', l2: 'es', title: 'Second photo' },
      ],
    });
    render(<ImageReaderWidget />);
    const first = await screen.findByRole('link', { name: 'Online photo, msg.online_only' });
    expect(first.getAttribute('href')).toBe(`/en/es/image-reader?image=cloud%3A${sha}`);
    expect((await screen.findByAltText('Online photo')).getAttribute('src')).toBe('https://example.com/signed.jpg');
    expect(state.list).toHaveBeenCalledWith('image');
    expect(state.fileUrl).toHaveBeenCalledTimes(1);
    expect(state.fileUrl).toHaveBeenCalledWith(sha, 'image');
    expect(screen.queryByRole('button', { name: 'msg.drop_images_here' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Second photo/ })).toBeNull();
    expect(state.save).not.toHaveBeenCalled();
  });

  it('restores a cloud preview after an offline remount without requesting signed bytes', async () => {
    const sha = 'a'.repeat(64);
    bindDashboardPreviewOwner(state.owner);
    let online = true;
    vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
    state.list.mockResolvedValue({ items: [{ sha256: sha, kind: 'image', l2: 'es', title: 'Saved photo' }] });
    const ui = () => (
      <DashboardPreviewProvider owner={state.owner} l1="en" l2="es"><ImageReaderWidget /></DashboardPreviewProvider>
    );
    const original = render(ui());
    await screen.findByAltText('Saved photo');
    original.unmount();

    const read = vi.spyOn(dashboardCache, 'readDashboardImage').mockResolvedValue(new Blob(['thumb'], { type: 'image/jpeg' }));
    const objectUrl = 'blob:stored-image-preview';
    vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => objectUrl),
      revokeObjectURL: vi.fn(),
    }));
    online = false;
    try {
      render(ui());
      const link = await screen.findByRole('link', { name: /Saved photo.*requires_connection/ });
      expect(link.getAttribute('href')).toBeNull();
      expect(link.getAttribute('aria-disabled')).toBe('true');
      expect((await screen.findByAltText('Saved photo')).getAttribute('src')).toBe(objectUrl);
      expect(screen.getByText('dashboard.saved_preview')).toBeTruthy();
      expect(read).toHaveBeenCalledWith(expect.anything(), expect.any(String), `image-reader:${sha}`);
      expect(state.list).toHaveBeenCalledTimes(1);
      expect(state.fileUrl).toHaveBeenCalledTimes(1);
      expect(state.save).not.toHaveBeenCalled();
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('keeps local images usable offline without checking the remote shelf', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    state.entries = [{ id: 'local', name: 'local.png', dataUrl: 'data:image/png;base64,AAA', md: '', addedAt: 100 }];
    render(<ImageReaderWidget />);
    const link = await screen.findByRole('link', { name: 'local.png' });
    expect(link.getAttribute('href')).toBe('/en/es/image-reader?image=local');
    expect(state.list).not.toHaveBeenCalled();
    expect(state.fileUrl).not.toHaveBeenCalled();
  });

  it('does not mistake a never-visited offline shelf for the upload-only empty state', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    render(<ImageReaderWidget />);
    expect(await screen.findByText('dashboard.offline_preview_unavailable')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'msg.drop_images_here' })).toBeNull();
    expect(state.list).not.toHaveBeenCalled();
  });

  it('shows a cloud card even if the preview URL cannot load', async () => {
    state.list.mockResolvedValue({
      items: [{ sha256: 'a'.repeat(64), kind: 'image', l2: 'es', title: 'Still on your shelf' }],
    });
    state.fileUrl.mockRejectedValue(new Error('offline'));
    render(<ImageReaderWidget />);
    expect(await screen.findByText('Still on your shelf · msg.online_only')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'msg.drop_images_here' })).toBeNull();
  });

  it('does not show upload-only before the shelf resolves, and discards a prior account response', async () => {
    let finishFirst: (value: { items: Array<Record<string, unknown>> }) => void = () => {};
    state.list.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }));
    const { rerender } = render(<ImageReaderWidget />);
    await waitFor(() => expect(state.list).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'msg.drop_images_here' })).toBeNull();
    state.owner = 'user-b';
    rerender(<ImageReaderWidget />);
    expect(await screen.findByRole('button', { name: 'msg.drop_images_here' })).toBeTruthy();
    await act(() => finishFirst({
      items: [{ sha256: 'a'.repeat(64), kind: 'image', l2: 'es', title: 'First account only' }],
    }));
    expect(screen.queryByRole('link', { name: /First account only/ })).toBeNull();
    expect(state.fileUrl).not.toHaveBeenCalled();
  });

  it('shows a retryable error instead of upload-only when the cloud shelf request fails', async () => {
    state.list.mockRejectedValueOnce(new Error('offline'));
    render(<ImageReaderWidget />);
    expect(await screen.findByText('dashboard.load_failed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'msg.drop_images_here' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    expect(await screen.findByRole('button', { name: 'msg.drop_images_here' })).toBeTruthy();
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
