import { expect, it, vi } from 'vitest';
import axios from 'axios';
import { reportVideo, suggestVideo, videoReportReasons } from './video-report';

vi.mock('axios', () => ({ default: { post: vi.fn() } }));

it('requires a description for Other before attempting delivery', async () => {
  await expect(reportVideo('/api', 'video', 'es', 'option.other', '  ')).rejects.toThrow();
  expect(axios.post).not.toHaveBeenCalled();
});

it('sends the video and language without stale details from Other', async () => {
  vi.mocked(axios.post).mockResolvedValueOnce({ data: { ok: true } });
  await reportVideo('/api', 'video', 'es', 'video.report_audio', 'discard');
  expect(axios.post).toHaveBeenCalledWith('/api/classic/feedback', {
    subject: 'Video report: video',
    body: 'Video: video\nLearning language: es\nReason: video.report_audio',
  }, { timeout: 15000 });
});

it('requires an acknowledgement and includes trimmed details', async () => {
  vi.mocked(axios.post).mockResolvedValueOnce({ data: {} });
  await expect(reportVideo('/api', 'video', 'es', 'option.other', ' detail ')).rejects.toThrow();
  expect(vi.mocked(axios.post).mock.lastCall?.[1]).toMatchObject({ body: expect.stringMatching(/\ndetail$/) });
});

it('uses the same ordered reasons on both platforms', () => {
  expect(videoReportReasons).toEqual(['video.report_audio', 'video.report_subs', 'video.report_sync', 'option.other']);
});

it('suggests without importing or sending subtitles and requires acknowledgement', async () => {
  vi.mocked(axios.post).mockResolvedValueOnce({ data: {} }).mockResolvedValueOnce({ data: { ok: true } });
  const send = () => suggestVideo('/api', 'abcdefghijk', 'es', 'Song\nTitle', 'UC123');
  await expect(send()).rejects.toThrow();
  await send();
  expect(axios.post).toHaveBeenLastCalledWith('/api/classic/feedback', {
    subject: 'Video suggestion: abcdefghijk',
    body: 'Video: abcdefghijk\nLearning language: es\n' + JSON.stringify({ title: 'Song\nTitle', channel_id: 'UC123' }),
  }, { timeout: 15000 });
});
