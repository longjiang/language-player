// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FirstEnablePrompt, formatSize } from './shelf-first-enable-prompt';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@langplayer/shared', () => ({ PRODUCT_VERSION: '9.9.9' }));

const base = {
  isPro: false,
  limit: 3,
  proLimit: 50,
  maxMb: 32,
  uploading: [],
  removing: [],
  onUploadAll: async () => {},
  onRemoveAll: async () => {},
};

describe('FirstEnablePrompt', () => {
  /**
   * Reported bug: an empty dialog appeared with "no results" and a disabled
   * "Upload all" when nothing qualified. There is no question to ask then.
   */
  it('renders nothing when there is nothing to upload or remove', () => {
    const answered = vi.fn();
    render(<FirstEnablePrompt {...base} subject="images" ready onAnswered={answered} />);
    // Radix renders the dialog into a portal on body, so the assertion has to
    // go through `screen`, not the render container.
    expect(screen.queryByText('title.sync_your_images')).toBeNull();
    expect(screen.queryByText('msg.sync_images_intro')).toBeNull();
    expect(screen.queryByText('msg.no_results')).toBeNull();
    // The answer is recorded so the caller stops recomputing (and, for images,
    // stops re-downscaling the gallery on every launch).
    expect(answered).toHaveBeenCalled();
  });

  it('shows the dialog once there is something to decide', () => {
    render(
      <FirstEnablePrompt
        {...base}
        subject="images"
        ready
        uploading={[{ id: '1', name: 'a.png', byteSize: 2048, l2: 'zh' }]}
      />,
    );
    expect(screen.getByText('title.sync_your_images')).toBeTruthy();
    expect(screen.getByText('a.png')).toBeTruthy();
  });

  it('shows a waiting state while the lists are still being computed', () => {
    render(<FirstEnablePrompt {...base} subject="images" ready={false} />);
    // Ready=false with empty lists must not be mistaken for "nothing to do",
    // or the measuring pass would be skipped before it produced anything.
    expect(screen.getByText('title.sync_your_images')).toBeTruthy();
    expect(screen.getByText('msg.loading')).toBeTruthy();
  });

  it('uses image nouns for the images dialog and book nouns for books', () => {
    const image = render(
      <FirstEnablePrompt
        {...base}
        subject="images"
        ready
        uploading={[{ id: '1', name: 'a.png', byteSize: 2048, l2: 'zh' }]}
      />,
    );
    expect(screen.getAllByText('msg.sync_images_plan_free').length).toBeGreaterThan(0);
    image.unmount();

    render(
      <FirstEnablePrompt
        {...base}
        subject="books"
        ready
        uploading={[{ id: '2', name: 'b.epub', byteSize: 4096, l2: 'zh' }]}
      />,
    );
    expect(screen.getAllByText('msg.sync_shelf_plan_free').length).toBeGreaterThan(0);
  });

  it('formats row sizes in the unit the copy uses', () => {
    expect(formatSize(205 * 1024)).toBe('205 KB');
    expect(formatSize(2.6 * 1024 * 1024)).toBe('2.6 MB');
    expect(formatSize(32 * 1024 * 1024)).toBe('32 MB');
  });
});
