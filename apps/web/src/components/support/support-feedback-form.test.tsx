// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SupportFeedbackForm } from './support-feedback-form';
const mocks = vi.hoisted(() => ({ session: { status: 'authenticated', data: { user: { id: 'fixture-owner' } } } as { status: string; data: { user: { id: string } } | null }, fetch: vi.fn() }));
vi.mock('next-auth/react', () => ({ useSession: () => mocks.session }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: mocks.fetch }));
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
  afterEach(cleanup);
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
  it('never carries a draft across accounts', () => {
    const { rerender } = render(<SupportFeedbackForm l1="en" extension={false} />);
    fill();
    mocks.session = { status: 'authenticated', data: { user: { id: 'other-owner' } } };
    rerender(<SupportFeedbackForm l1="en" extension={false} />);
    expect((screen.getByLabelText('label.summary') as HTMLInputElement).value).toBe('');
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
