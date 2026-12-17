import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import VideoFeedbackPage from './page';
import { listVideoFeedback, reviewVideoFeedback, type VideoFeedback } from '@/lib/content-api';

vi.mock('@/hooks/use-auth-ready', () => ({ useAuthReady: () => true }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/layout/admin-shell', () => ({ AdminShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/content/video-dialog', () => ({ VideoDialog: () => null }));
vi.mock('@/lib/content-api', () => ({ listVideoFeedback: vi.fn(), reviewVideoFeedback: vi.fn() }));

const item: VideoFeedback = {
  kind: 'suggestion', l2: 'es', title: 'Song', channel_title: 'Artist',
  channel_id: 'UC9SUMV0oYm0XK9H-c3GmKaQ', youtube_id: 'abcdefghijk',
  count: 2, reports: [], video_id: null,
};
const report: VideoFeedback = {
  ...item, kind: 'report', video_id: 42, reports: [{ reason: 'option.other', details: 'Test report' }],
};

beforeEach(() => {
  vi.mocked(listVideoFeedback).mockResolvedValue([item, { ...item, video_id: 5, l2: 'fr' },
    report, { ...report, video_id: null, l2: 'fr' }]);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('links to the right language and sends overrides only on explicit Add', async () => {
  render(<VideoFeedbackPage />);
  const row = within((await screen.findAllByRole('article'))[0]!);
  expect(row.getByText('Song').closest('a')?.href).toBe('https://languageplayer.io/en/es/watch/abcdefghijk');
  expect(row.getByText('Artist').closest('a')?.getAttribute('href')).toBe(`/content/channels/${item.channel_id}?l2=es`);
  fireEvent.click(row.getByText('action.edit_and_add'));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('label.title'), { target: { value: 'Edited' } });
  expect(reviewVideoFeedback).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByText('action.add'));
  await waitFor(() => expect(reviewVideoFeedback).toHaveBeenCalledWith(item, 'add', {
    title: 'Edited', channel_id: item.channel_id,
  }));
});

it('adds only missing suggestions and leaves failed imports visible', async () => {
  vi.mocked(reviewVideoFeedback).mockRejectedValueOnce(new Error('no_transcript'));
  render(<VideoFeedbackPage />);
  fireEvent.click(await screen.findByText(/action.add_all.*1/));
  await screen.findByText('label.no_transcript');
  expect(reviewVideoFeedback).toHaveBeenCalledTimes(1);
  expect(reviewVideoFeedback).toHaveBeenCalledWith(item, 'add', undefined);
});

it('confirms deletion and only sends stored reports', async () => {
  render(<VideoFeedbackPage />);
  await screen.findAllByRole('article');
  fireEvent.click(screen.getByText('label.reported_videos'));
  fireEvent.click(screen.getByText(/action.delete_all.*1/));
  expect(reviewVideoFeedback).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole('dialog')).getByText('action.delete'));
  await waitFor(() => expect(reviewVideoFeedback).toHaveBeenCalledTimes(1));
  expect(reviewVideoFeedback).toHaveBeenCalledWith(report, 'delete', undefined);
});
