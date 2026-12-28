// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SupportFeedbackForm } from './support-feedback-form';
const mocks = vi.hoisted(() => ({ session: { status: 'authenticated', data: { user: { id: 'fixture-owner' } } } as { status: string; data: { user: { id: string } } | null }, fetch: vi.fn(), prepare: vi.fn(), release: vi.fn() }));
vi.mock('next-auth/react', () => ({ useSession: () => mocks.session }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: mocks.fetch }));
vi.mock('@/lib/support-screenshot', () => ({prepareSupportScreenshot:mocks.prepare, releaseSupportScreenshot:mocks.release}));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'https://api.example.invalid' }));
const receiptId = 'c65bbb17-0000-4000-8000-c8e90a5b3327';
const fill = () => {
  fireEvent.change(screen.getByLabelText('label.summary'), { target: { value: 'Fixture summary' } });
  fireEvent.change(screen.getByLabelText('label.description'), { target: { value: 'Fixture description' } });
};
describe('Support feedback web form', () => {
  beforeEach(() => {
    mocks.session = { status: 'authenticated', data: { user: { id: 'fixture-owner' } } };
    mocks.fetch.mockReset();
  });
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); });
  it('keeps anonymous support available and preserves extension parameters after sign-in', () => {
    mocks.session = { status: 'unauthenticated', data: null };
    render(<SupportFeedbackForm l1="en" extension extensionVersion="1.0.110.278" />);
    const href = screen.getByText('action.sign_in').getAttribute('href')!;
    expect(decodeURIComponent(href)).toContain('/support?l1=en&source=extension&extensionVersion=1.0.110.278');
    expect(screen.queryByRole('button', { name: 'action.send' })).toBeNull();
  });
  it('submits a private authenticated report, shows receipt only after acknowledgement', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ receiptId }), { status: 201 }));
    render(<SupportFeedbackForm l1="en" extension extensionVersion="1.0.110.278" />);
    expect((screen.getByRole('button', { name: 'action.send' }) as HTMLButtonElement).disabled).toBe(true);
    fill(); fireEvent.click(screen.getByRole('button', { name: 'action.send' }));
    await waitFor(() => expect(screen.getByText('msg.support_feedback_received')).toBeTruthy());
    expect(screen.getByText(receiptId)).toBeTruthy();
    const [url, init, owner] = mocks.fetch.mock.calls[0]!;
    expect(url).toBe('https://api.example.invalid/support-feedback');
    expect(owner).toBe('fixture-owner');
    expect(JSON.parse(init.body).context).toMatchObject({ platform: 'extension', version: '1.0.110.278' });
    expect(init.body).not.toContain('fixture-owner');
  });
  it('keeps screenshot selection hidden until the independently approved backend release', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_SCREENSHOTS_ENABLED','0');
    render(<SupportFeedbackForm l1="en" extension={false} />);
    expect(screen.queryByLabelText('action.add_support_screenshots')).toBeNull();
    expect(screen.getByRole('button',{name:'action.send'})).toBeTruthy();
  });
  it('keeps draft on failed send and reuses its ID when retried', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(null,{status:500}))
      .mockResolvedValueOnce(new Response(JSON.stringify({ receiptId }),{status:200}));
    render(<SupportFeedbackForm l1="en" extension={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'action.request_feature' }));
    fill(); fireEvent.click(screen.getByRole('button', { name: 'action.send' }));
    await waitFor(() => expect(screen.getByText('msg.support_feedback_retry')).toBeTruthy());
    expect((screen.getByLabelText('label.summary') as HTMLInputElement).value).toBe('Fixture summary');
    fireEvent.click(screen.getByRole('button', { name: 'action.send' }));
    await waitFor(() => expect(screen.getByText(receiptId)).toBeTruthy());
    expect(mocks.fetch.mock.calls[0]![1].body).toBe(mocks.fetch.mock.calls[1]![1].body);
  });
  it('previews, removes and uploads only selected screenshots, retaining them on failure', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_SCREENSHOTS_ENABLED','1');
    const part = new Blob(['test image'], { type:'image/jpeg' });
    const shot = { part, byteSize:part.size, preview:'blob:private-one' };
    const removed = {...shot,preview:'blob:private-two'};
    mocks.prepare.mockResolvedValueOnce(shot).mockResolvedValueOnce(removed);
    mocks.fetch.mockResolvedValueOnce(new Response(null,{status:500}))
      .mockResolvedValueOnce(new Response(JSON.stringify({receiptId}),{status:201}));
    render(<SupportFeedbackForm l1="en" extension={false} />);
    fill();
    fireEvent.change(screen.getByLabelText('action.add_support_screenshots'), {target:{files:[
      new File(['a'],'one.png',{type:'image/png'}), new File(['b'],'two.png',{type:'image/png'}),
    ]}});
    await screen.findByAltText('label.support_screenshots 2');
    expect(mocks.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button',{name:'action.remove'})[1]!);
    expect(mocks.release).toHaveBeenCalledWith(removed);
    fireEvent.click(screen.getByRole('button',{name:'action.send'}));
    await screen.findByText('msg.support_feedback_retry');
    expect(screen.getByAltText('label.support_screenshots 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'action.send'}));
    await screen.findByText(receiptId);
    const [first, second] = mocks.fetch.mock.calls.map(call => call[1].body as FormData);
    expect(first!.getAll('file')).toHaveLength(1);
    expect(first!.get('report')).toBe(second!.get('report'));
    expect(mocks.release).toHaveBeenCalledWith(shot);
  });
  it('never carries a draft across accounts', () => {
    const { rerender } = render(<SupportFeedbackForm l1="en" extension={false} />);
    fill();
    mocks.session = { status: 'authenticated', data: { user: { id: 'other-owner' } } };
    rerender(<SupportFeedbackForm l1="en" extension={false} />);
    expect((screen.getByLabelText('label.summary') as HTMLInputElement).value).toBe('');
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
