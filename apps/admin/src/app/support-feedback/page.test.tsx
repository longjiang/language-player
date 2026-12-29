import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SupportFeedbackPage from './page';
import type { SupportIssue, SupportReport } from '@/lib/support-feedback-api';

const mocks = vi.hoisted(() => ({
  reports: vi.fn(), issues: vi.fn(), createReport: vi.fn(), updateReport: vi.fn(),
  removeReport: vi.fn(), saveIssue: vi.fn(), attachments:vi.fn(), attachment:vi.fn(), ready: true,
}));
vi.mock('@/lib/support-feedback-api', async importOriginal => ({
  ...await importOriginal<object>(),
  listSupportReports: mocks.reports, listSupportIssues: mocks.issues, createSupportReport: mocks.createReport,
  updateSupportReport: mocks.updateReport, deleteSupportReport: mocks.removeReport, saveSupportIssue: mocks.saveIssue, listSupportAttachments:mocks.attachments, getSupportAttachment:mocks.attachment,
}));
vi.mock('@/hooks/use-auth-ready', () => ({ useAuthReady: () => mocks.ready }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/layout/admin-shell', () => ({ AdminShell: ({ children }: React.PropsWithChildren) => children }));
const report: SupportReport = {
  id: 'fixture-report', auth_user_id:null, source:'email', kind:'bug',
  summary:'Fixture incoming report', description:'Private source fixture text',
  context:{}, source_reference:'private-fixture-thread', status:'pending', follow_up:'pending',
  issue_id:null, created_at:'2026-12-27T00:00:00Z', updated_at:'2026-12-27T00:00:00Z',
};
const issue: SupportIssue = {
  id:'fixture-issue', kind:'bug', title:'Fixture canonical issue', description:'General symptom', priority:'normal',
  status:'triage', commit_sha:null, release_version:null, created_at:report.created_at, updated_at:report.updated_at, report_count:2,
};

describe('private admin support dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.ready = true;
    mocks.reports.mockResolvedValue({ items:[report], hasMore:false });
    mocks.issues.mockResolvedValue({ items:[issue], hasMore:false });
    mocks.updateReport.mockResolvedValue({ ...report, status:'linked', issue_id:issue.id });
  });
  afterEach(cleanup);
  it('shows the Classic maintenance-only policy in both private tracker views', async () => {
    render(<SupportFeedbackPage />);
    await screen.findByText(report.summary);
    expect(screen.getByText('support.classic_maintenance_policy')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name:'title.support_issues' }));
    await screen.findByText(issue.title);
    expect(screen.getByText('support.classic_maintenance_policy')).toBeTruthy();
  });
  it('shows incoming report, privately links it to an existing issue, and tracks followup', async () => {
    render(<SupportFeedbackPage />);
    expect(await screen.findByText(report.summary)).toBeTruthy();
    expect(screen.queryByText(report.description)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name:'action.edit' }));
    expect(await screen.findByText(report.description)).toBeTruthy();
    expect(await screen.findByRole('option', { name:`${issue.title} · support.triage` })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('title.support_issues'), { target:{value:issue.id} });
    const review = screen.getByText(report.description).closest('article')!;
    fireEvent.change(within(review).getByLabelText('support.follow_up'), { target:{value:'sent'} });
    fireEvent.click(screen.getByRole('button', {name:'action.save'}));
    await waitFor(() => expect(mocks.updateReport).toHaveBeenCalledWith(report.id,{status:'linked',followUp:'sent',issueId:issue.id}));
  });
  it('does not copy private customer text automatically when creating a canonical issue', async () => {
    render(<SupportFeedbackPage />);
    await screen.findByText(report.summary);
    fireEvent.click(screen.getByRole('button',{name:'action.edit'}));
    fireEvent.click(screen.getByRole('button',{name:'support.new_issue'}));
    expect((screen.getByLabelText('label.summary') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('label.description') as HTMLTextAreaElement).value).toBe('');
    expect(mocks.saveIssue).not.toHaveBeenCalled();
  });
  it('validates manual external intake and switches to canonical issue list with report count', async () => {
    mocks.createReport.mockResolvedValue({receiptId:'fixture-receipt'});
    render(<SupportFeedbackPage />);
    await screen.findByText(report.summary);
    fireEvent.click(screen.getByRole('button',{name:'support.capture_report'}));
    fireEvent.change(screen.getAllByLabelText('support.source')[0]!,{target:{value:'discord'}});
    fireEvent.change(screen.getByLabelText('label.summary'),{target:{value:'Discord fixture'}});
    fireEvent.change(screen.getByLabelText('label.description'),{target:{value:'Repro fixture'}});
    fireEvent.click(screen.getByRole('button',{name:'action.save'}));
    await waitFor(() => expect(mocks.createReport).toHaveBeenCalledWith(expect.objectContaining({source:'discord',summary:'Discord fixture'})));
    fireEvent.click(screen.getByRole('button',{name:'title.support_issues'}));
    expect(await screen.findByText(issue.title)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'support.reports (2)'}));
    await waitFor(() => expect(mocks.reports).toHaveBeenCalledWith(expect.objectContaining({issueId:issue.id}),expect.anything()));
  });
  it('loads private screenshot bytes on demand and revokes previews when closed', async () => {
    const create = vi.fn().mockReturnValue('blob:fixture');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, {createObjectURL:create,revokeObjectURL:revoke}));
    try {
      mocks.attachments.mockResolvedValue({items:[{position:1,byte_size:7}]});
      mocks.attachment.mockResolvedValue(new Blob(['fixture'],{type:'image/jpeg'}));
      render(<SupportFeedbackPage />);
      await screen.findByText(report.summary);
      fireEvent.click(screen.getByRole('button',{name:'action.edit'}));
      expect(mocks.attachments).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button',{name:'label.support_screenshots'}));
      expect(await screen.findByAltText('label.support_screenshots 1')).toBeTruthy();
      expect(mocks.attachment).toHaveBeenCalledWith(report.id,1,expect.anything());
      fireEvent.click(screen.getByRole('button',{name:'label.support_screenshots'}));
      expect(revoke).toHaveBeenCalledWith('blob:fixture');
    } finally { cleanup(); vi.unstubAllGlobals(); }
  });
  it('does not load or expose private reports before auth is ready', () => {
    mocks.ready = false;
    render(<SupportFeedbackPage />);
    expect(screen.queryByText(report.summary)).toBeNull();
    expect(screen.queryByText('support.classic_maintenance_policy')).toBeNull();
    expect(mocks.reports).not.toHaveBeenCalled();
  });
});
