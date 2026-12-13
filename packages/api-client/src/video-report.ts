import axios from 'axios';

export const videoReportReasons = ['video.report_audio', 'video.report_subs', 'video.report_content', 'option.other'] as const;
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
