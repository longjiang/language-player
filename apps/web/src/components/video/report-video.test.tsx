// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { suggestVideo } from '@langplayer/api-client';
import { toast } from 'sonner';
import { ReportVideo } from './report-video';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: '/api' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@langplayer/api-client', () => ({
  suggestVideo: vi.fn(), reportVideo: vi.fn(), videoReportReasons: ['video.report_audio'],
}));

afterEach(cleanup);

it('waits for confirmation and acknowledgement, keeping failed suggestions retryable', async () => {
  vi.mocked(suggestVideo).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  render(<ReportVideo id="abcdefghijk" language="es" suggestion={{ title: 'Song' }} />);
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'video.suggest' }));
  open();
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByText('action.cancel'));
  expect(suggestVideo).not.toHaveBeenCalled();
  open();
  fireEvent.click(screen.getByText('action.send'));
  await screen.findByRole('alert');
  expect(toast.success).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('action.send'));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('video.suggestion_received'));
  expect(suggestVideo).toHaveBeenCalledWith('/api', 'abcdefghijk', 'es', 'Song', undefined);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the flag and reason picker for catalog videos', () => {
  render(<ReportVideo id="abcdefghijk" language="es" />);
  fireEvent.click(screen.getByRole('button', { name: 'video.report' }));
  expect(screen.getByRole('combobox')).toBeTruthy();
  expect(screen.queryByText('video.suggest')).toBeNull();
});
