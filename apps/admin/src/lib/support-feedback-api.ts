import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';
import type { SupportFeedbackContext, SupportFeedbackKind } from '@langplayer/shared';

export const REPORT_SOURCES = ['app', 'email', 'discord', 'social', 'manual'] as const;
export const REPORT_STATES = ['pending', 'needs_clarification', 'linked', 'not_engineering', 'resolved'] as const;
export const FOLLOW_UP_STATES = ['pending', 'not_needed', 'sent'] as const;
export const ISSUE_STATES = ['triage', 'planned', 'in_progress', 'fixed_locally', 'released', 'not_planned'] as const;
export const ISSUE_PRIORITIES = ['critical', 'high', 'normal', 'low'] as const;
export type ReportSource = typeof REPORT_SOURCES[number];
export type ReportStatus = typeof REPORT_STATES[number];
export type FollowUp = typeof FOLLOW_UP_STATES[number];
export type IssueStatus = typeof ISSUE_STATES[number];
export type IssuePriority = typeof ISSUE_PRIORITIES[number];
export interface SupportReport {
  id: string; auth_user_id: string | null; source: ReportSource; kind: SupportFeedbackKind;
  summary: string; description: string; context: Partial<SupportFeedbackContext>;
  source_reference: string | null; status: ReportStatus; follow_up: FollowUp; issue_id: string | null;
  created_at: string; updated_at: string;
}
export interface SupportIssue {
  id: string; kind: SupportFeedbackKind; title: string; description: string; priority: IssuePriority;
  status: IssueStatus; commit_sha: string | null; release_version: string | null;
  created_at: string; updated_at: string; report_count?: number;
}
export interface IssueDraft {
  kind: SupportFeedbackKind; title: string; description: string; priority: IssuePriority;
  status: IssueStatus; commitSha: string; releaseVersion: string;
}
export interface ReportDraft {
  requestId: string; source: Exclude<ReportSource, 'app'>; kind: SupportFeedbackKind;
  summary: string; description: string; sourceReference: string;
}
export interface ReportUpdate {
  status: ReportStatus; followUp: FollowUp; issueId: string | null;
}
interface Page<T> { items: T[]; hasMore: boolean; }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authenticatedFetch(`${PYTHON_API_URL}/admin/${path}`, { ...init, cache: 'no-store' });
  if (!res.ok) throw new Error('support_feedback_request_failed');
  return res.json();
}
const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
// Private search text belongs in a JSON body, not an access-log URL.
export function listSupportReports(params: Record<string,string | number | undefined>, signal?: AbortSignal) {
  return request<Page<SupportReport>>('support-feedback/search', { ...json('POST', params), signal });
}
export function listSupportIssues(params: Record<string,string | number | undefined>, signal?: AbortSignal) {
  return request<Page<SupportIssue>>('support-issues/search', { ...json('POST', params), signal });
}
export function createSupportReport(draft: ReportDraft) {
  return request<{ receiptId: string }>('support-feedback', json('POST', draft));
}
export function updateSupportReport(id: string, draft: ReportUpdate) {
  return request<SupportReport>(`support-feedback/${encodeURIComponent(id)}`, json('PATCH', draft));
}
export function deleteSupportReport(id: string) {
  return request<{ ok: true }>(`support-feedback/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
export function saveSupportIssue(draft: IssueDraft, id?: string, requestId?: string) {
  return request<SupportIssue>(id ? `support-issues/${encodeURIComponent(id)}` : 'support-issues',
    json(id ? 'PATCH' : 'POST', id ? draft : { ...draft, requestId }));
}

export function listSupportAttachments(id: string, signal?: AbortSignal) {
  return request<{ items: { position: number; byte_size: number }[] }>(
    `support-feedback/${encodeURIComponent(id)}/attachments`, { signal },
  );
}
export async function getSupportAttachment(id: string, position: number, signal?: AbortSignal) {
  const res = await authenticatedFetch(
    `${PYTHON_API_URL}/admin/support-feedback/${encodeURIComponent(id)}/attachments/${position}`,
    { cache: 'no-store', signal },
  );
  if (!res.ok || res.headers.get('Content-Type') !== 'image/jpeg') throw new Error('support_attachment_failed');
  const blob = await res.blob();
  if (!blob.size || blob.size > 512 * 1024) throw new Error('support_attachment_failed');
  return blob;
}
