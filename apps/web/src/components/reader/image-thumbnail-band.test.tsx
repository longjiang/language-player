// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ImageThumbnailBand, IMAGE_THUMBNAIL_BAND_HEIGHT } from './image-thumbnail-band';

vi.mock('./shelf-image-thumb', () => ({
  ShelfImageThumb: ({ sha256 }: { sha256: string }) => <span data-testid="remote-thumbnail">{sha256}</span>,
}));
afterEach(cleanup);

it('renders chronological local and online-only thumbnails, with one active image', () => {
  const onSelect = vi.fn();
  const images = [
    { key: 'local:a', title: 'First page', src: 'data:image/jpeg;base64,QQ==' },
    { key: 'remote:b', title: 'Second page', sha256: 'b' },
    { key: 'local:c', title: 'Third page', src: 'data:image/jpeg;base64,Qg==' },
  ];
  const view = render(<ImageThumbnailBand images={images} selectedIndex={1} onSelect={onSelect} label="Images" />);
  const band = screen.getByRole('group', { name: 'Images' });
  expect(band.style.height).toBe(`${IMAGE_THUMBNAIL_BAND_HEIGHT}px`);
  expect(screen.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
    '1. First page', '2. Second page', '3. Third page',
  ]);
  expect(band.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(screen.getByRole('button', { name: '2. Second page' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByTestId('remote-thumbnail').textContent).toBe('b');
  fireEvent.click(screen.getByRole('button', { name: '3. Third page' }));
  expect(onSelect).toHaveBeenCalledWith(2);
  view.rerender(<ImageThumbnailBand images={images} selectedIndex={2} onSelect={onSelect} label="Images" />);
  expect(band.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(screen.getByRole('button', { name: '3. Third page' }).getAttribute('aria-current')).toBe('page');
});
