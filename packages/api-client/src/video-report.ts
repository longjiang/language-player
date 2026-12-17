import axios from 'axios';

export const videoReportReasons = ['video.report_audio', 'video.report_subs', 'video.report_sync', 'option.other'] as const;
export type VideoReportReason = typeof videoReportReasons[number];

export async function reportVideo(apiUrl: string, id: string, language: string, reason: VideoReportReason, details: string) {
  const other = reason === 'option.other';
  if (!id || !language || (other && !details.trim())) throw new Error('Incomplete video report');
  const body = [
    `Video: ${id}`,
    `Learning language: ${language}`,
    `Reason: ${reason}`,
    ...(other ? [details.trim()] : []),
  ].join('\n');
  const response = await axios.post(`${apiUrl}/classic/feedback`, {
    subject: `Video report: ${id}`, body,
  }, { timeout: 15000 });
  if (response.data?.ok !== true) throw new Error('Video report not accepted');
}

/** A suggestion is feedback only. Only the admin importer writes catalog rows. */
export async function suggestVideo(apiUrl: string, id: string, language: string, title: string, channelId?: string) {
  if (!/^[\w-]{11}$/.test(id) || !/^[\w-]{1,32}$/.test(language)) throw new Error('Invalid video suggestion');
  const response = await axios.post(`${apiUrl}/classic/feedback`, {
    subject: `Video suggestion: ${id}`,
    body: `Video: ${id}\nLearning language: ${language}\n${JSON.stringify({ title: title.slice(0, 500), channel_id: channelId })}`,
  }, { timeout: 15000 });
  if (response.data?.ok !== true) throw new Error('Video suggestion not accepted');
}
