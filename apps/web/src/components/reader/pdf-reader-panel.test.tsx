// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PdfReaderPanel } from './pdf-reader-panel';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  recognize: vi.fn<(_image: string, options: { identity: { pdf_page: number } }) => Promise<string>>(),
  draw: vi.fn(async () => 'data:image/png;base64,QQ=='),
  info: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-text-scale', () => ({ useTextScale: () => 1 }));
vi.mock('@/providers/settings-provider', () => {
  const settings = {
    display: { translationSplit: 0.5 }, tokenizedText: { zoom: 1, translationSize: 1 },
    updateDisplay: vi.fn(), getL2: () => ({ display: {}, tokenSpan: { phonetics: {} } }),
  };
  return { useSettingsContext: () => settings };
});
vi.mock('@/components/reader/paginated-reader', () => ({
  PaginatedReader: ({ text, onReRecognize }: { text: string; onReRecognize: () => void }) => (
    <><p>{text}</p><button onClick={onReRecognize}>Re-recognize</button></>
  ),
}));
vi.mock('@/components/reader/reader-block', () => ({ ReaderTextBlock: () => null, ReaderMarkdownBlock: () => null }));
vi.mock('@/components/reader/original-view', async (importOriginal) => ({
  ...await importOriginal<typeof import('./original-view')>(),
  OriginalView: ({ showText, page }: { showText: () => void; page: number }) => (
    <button onClick={showText}>Show text for page {page}</button>
  ),
}));
vi.mock('@/lib/pdf-book', () => ({
  lookupPage: mocks.lookup, renderPdfPage: mocks.draw, pdfPageToMarkdown: mocks.recognize,
}));
vi.mock('@/lib/logger', () => ({ log: mocks.info, logerr: mocks.error }));
vi.mock('@/lib/auth-tokens', () => ({ getAuthTokens: () => ({}) }));

function setup(digest: string, chromeVisible = true) {
  render(<PdfReaderPanel data={new ArrayBuffer(0)} pageCount={3} outline={[]}
    fileName="Test book" sourceId={digest} initialPage={2} l1={{ code: 'en', name: 'English' }}
    l2={{ code: 'es', name: 'Spanish' }} ctx={{}} onLemmatize={async () => []}
    onPageTranslate={async () => ({})} chromeVisible={chromeVisible} chromeInset={96} immersiveReserve={{ top: 0, bottom: 0 }} />);
  if (chromeVisible) fireEvent.click(screen.getByRole('button', { name: 'Show text for page 2' }));
}
function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
  act(() => window.dispatchEvent(new Event(online ? 'online' : 'offline')));
}
const match = vi.fn();
const put = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  setOnline(true);
  match.mockResolvedValue(null);
  mocks.lookup.mockResolvedValue(null);
  vi.stubGlobal('caches', { open: async () => ({ match, put }) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'onLine');
});

it('passes the shared immersive chrome inset to the PDF view switch', async () => {
  await act(async () => { setup('e'.repeat(64), false); });
  const viewSwitch = screen.getByRole('button', { name: 'action.show_text' });
  expect(viewSwitch.style.left).toBe('96px');
  expect(viewSwitch.textContent).toBe('action.show_text');
});

describe('web PDF Show Text failure states', () => {
  it('reads cached text offline without remote lookup or OCR', async () => {
    setOnline(false);
    match.mockResolvedValue({ text: async () => JSON.stringify({ md: 'Previously recognized text', expires: Date.now() + 6000 }) });
    setup('a'.repeat(64));
    await screen.findByText('Previously recognized text');
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.recognize).not.toHaveBeenCalled();
  });

  it('gives offline guidance on a miss, keeps Page View, and retries the same page on reconnect', async () => {
    setOnline(false);
    setup('b'.repeat(64));
    await screen.findByText('error.text_recognition_offline');
    expect(match).toHaveBeenCalledWith('/pdf-ocr-v1-' + 'b'.repeat(64) + '-2');
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.recognize).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'action.show_page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show text for page 2' }));
    setOnline(true);
    mocks.recognize.mockResolvedValueOnce('Correct page');
    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    await screen.findByText('Correct page');
    expect(mocks.recognize.mock.calls[0]?.[1].identity.pdf_page).toBe(2);
  });

  it('keeps readable text while a forced refresh fails and offers a retry', async () => {
    mocks.recognize.mockResolvedValueOnce('Readable before failure')
      .mockRejectedValueOnce(new Error('Private refresh details'))
      .mockResolvedValueOnce('Updated text');
    setup('d'.repeat(64));
    await screen.findByText('Readable before failure');
    fireEvent.click(screen.getByRole('button', { name: 'Re-recognize' }));
    await screen.findByText('error.pdf_text_recognition_failed');
    expect(screen.getByText('Readable before failure')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'action.retry' }));
    await screen.findByText('Updated text');
  });

  it.each([
    [new Error('HTTP 502 with private details'), 'error.pdf_text_recognition_failed'],
    [new DOMException('Private timeout detail', 'TimeoutError'), 'error.text_recognition_timeout'],
    [null, 'error.pdf_text_recognition_failed'],
  ])('shows categorized guidance rather than raw details or a blank pane', async (failure, message) => {
    if (failure) mocks.recognize.mockRejectedValueOnce(failure);
    else mocks.recognize.mockResolvedValueOnce('   ');
    setup('c'.repeat(64));
    await screen.findByText(message);
    expect(screen.queryByText(/private/i)).toBeNull();
    expect(mocks.error).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'action.retry' })).toBeTruthy();
  });
});
