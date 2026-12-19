// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TextRecognitionFailure } from './text-recognition-failure';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
afterEach(cleanup);

it.each([
  ['offline', 'error.text_recognition_offline'],
  ['timeout', 'error.text_recognition_timeout'],
  ['failed', 'msg.image_reader_ocr_error'],
] as const)('localizes Image Reader %s and offers both actions', (reason, copy) => {
  const retry = vi.fn();
  const viewImage = vi.fn();
  render(<TextRecognitionFailure reader="image" reason={reason} onRetry={retry} onShowOriginal={viewImage} />);
  const status = screen.getByRole('status');
  expect(status.textContent).toBe(copy);
  expect(Boolean(status.querySelector('svg'))).toBe(reason === 'offline');
  fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
  fireEvent.click(screen.getByRole('button', { name: 'action.show_image' }));
  expect(retry).toHaveBeenCalledOnce();
  expect(viewImage).toHaveBeenCalledOnce();
});
