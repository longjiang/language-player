// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PdfReaderPanel } from './pdf-reader-panel';
import type { FixedLayoutEpub } from '@/lib/fixed-layout-epub';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  embedded: vi.fn(),
  recognize: vi.fn<(_image: string, options: { identity: { pdf_page: number }; prompt?: string }) => Promise<string>>(),
  readWords: vi.fn(async () => ({ text: 'Está atenta a sus privilegios.', words: [{ text: 'atenta', offset: 5, bounds: { x: 0.1, y: 0.2, width: 0.08, height: 0.03 } }] })),
  draw: vi.fn(async () => 'data:image/png;base64,QQ=='),
  info: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=> 'fixture-owner'}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, vars?: { page?: string }) => vars?.page ? key + ' ' + vars.page : key }));
vi.mock('@/providers/saved-words-provider', () => ({ useSavedWordsContext: () => ({ savedWords: {} }) }));
vi.mock('@/hooks/use-speech', () => ({ useSpeech: () => ({ speak: vi.fn(), stop: vi.fn() }) }));
vi.mock('@/hooks/use-text-scale', () => ({ useTextScale: () => 1 }));
vi.mock('@/providers/settings-provider', () => {
  const settings = {
    display: { translationSplit: 0.5 }, tokenizedText: { zoom: 1, translationSize: 1 },
    updateDisplay: vi.fn(), getL2: () => ({ display: {}, tokenSpan: { phonetics: {} } }),
  };
  return { useSettingsContext: () => settings };
});
vi.mock('@/components/reader/paginated-reader', () => ({
  PaginatedReader: ({ text, onReRecognize, bottomPanel, immersiveReserve, pendingContent, source, sourceNextPageFirstSentences }: { sourceNextPageFirstSentences?: readonly string[]; text: string; onReRecognize: () => void; bottomPanel?: React.ReactNode; immersiveReserve?: { bottom: number }; pendingContent?: React.ReactNode; source?: { page: number; totalPages: number; select: (n: number) => void } }) => (
    <><div data-testid="pdf-clean-text" data-reserve-bottom={immersiveReserve?.bottom} data-speech-next={sourceNextPageFirstSentences?.join("|")}>{pendingContent ?? text}</div>{bottomPanel}<button onClick={onReRecognize}>Re-recognize</button>{source && <button onClick={() => source.select(source.page + 1)}>{source.page} / {source.totalPages}</button>}</>
  ),
}));
vi.mock('@/components/reader/reader-block', () => ({ ReaderTextBlock: () => null, ReaderMarkdownBlock: () => null }));
vi.mock('@/components/dictionary-popup', () => ({
  DictionaryPopup: ({ token, context }: { token: { text: string }; context: { text: string } }) => (
    <div role="dialog" aria-label="Dictionary">{token.text}: {context.text}</div>
  ),
}));
vi.mock('@/components/reader/original-view', async (importOriginal) => ({
  ...await importOriginal<typeof import('./original-view')>(),
  OriginalView: ({ resolveImageTap, carousel }: {
    carousel?: React.ReactNode;
    resolveImageTap?: import('./zoomable-image').ResolveImageTap;
  }) => (
    <>
      {carousel}
      <button onClick={() => resolveImageTap?.({ x: 14, y: 21 }, { x: 0, y: 0, width: 100, height: 100 })?.()}>Tap word</button>
      <button onClick={() => resolveImageTap?.({ x: 90, y: 80 }, { x: 0, y: 0, width: 100, height: 100 })?.()}>Tap margin</button>
    </>
  ),
}));
vi.mock('@/lib/pdf-book', () => ({
  createPdfZoomRenderer: () => ({ render: vi.fn(), dispose: vi.fn() }),
  lookupPage: mocks.lookup, renderPdfPage: mocks.draw, readPdfPageWords: mocks.readWords, readPdfEmbeddedText: mocks.embedded, pdfPageToMarkdown: mocks.recognize,
}));
vi.mock('@/lib/logger', () => ({ log: mocks.info, logerr: mocks.error }));
vi.mock('@/lib/auth-tokens', () => ({ getAuthTokens: () => ({}) }));

function panel(digest: string, chromeVisible: boolean, options?: { fixedLayout?: FixedLayoutEpub; savedSourceQuote?: string }) {
  return <PdfReaderPanel key={digest} data={new ArrayBuffer(0)} pageCount={3} outline={[]}
    fixedLayout={options?.fixedLayout} savedSourceQuote={options?.savedSourceQuote}
    fileName="Test book" sourceId={digest} initialPage={2} l1={{ code: 'en', name: 'English' }}
    l2={{ code: 'es', name: 'Spanish' }} ctx={{}} onLemmatize={async () => []}
    onPageTranslate={async () => ({})} chromeVisible={chromeVisible} chromeInset={96} onOriginalChange={() => {}} overlayShown revealOverlay={() => {}} immersiveReserve={{ top: 0, bottom: 0 }} />;
}
function setup(digest: string, chromeVisible = true) {
  render(panel(digest, chromeVisible));
  if (chromeVisible) fireEvent.click(screen.getByRole('button', { name: 'action.show_text' }));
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
  mocks.embedded.mockReset().mockResolvedValue('');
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

it('opens the word in Page View without OCR and ignores a margin tap', async () => {
  await act(async () => { setup('f'.repeat(64), false); });
  fireEvent.click(screen.getByRole('button', { name: 'Tap margin' }));
  expect(screen.queryByRole('dialog', { name: 'Dictionary' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tap word' }));
  expect(screen.getByRole('dialog', { name: 'Dictionary' }).textContent).toBe('atenta: Está atenta a sus privilegios.');
  expect(screen.getByRole('button', { name: 'action.show_text' })).toBeTruthy();
  expect(mocks.recognize).not.toHaveBeenCalled();
});

it('ties the thumbnails to the toolbar in Page View and Text View', async () => {
  match.mockResolvedValue({ text: async () => JSON.stringify({ md: 'Recognized PDF text', expires: Date.now() + 6000 }) });
  const view = render(panel('9'.repeat(64), false));
  const current = () => screen.queryByRole('button', { name: 'msg.pdf_page 2' });
  expect(current()).toBeNull();
  view.rerender(panel('9'.repeat(64), true));
  expect(current()?.getAttribute('aria-current')).toBe('page');
  expect(screen.queryByRole('button', { name: 'action.show_pages' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'action.show_text' }));
  await screen.findByText('Recognized PDF text');
  expect(current()?.getAttribute('aria-current')).toBe('page');
  view.rerender(panel('9'.repeat(64), false));
  expect(current()).toBeNull();
  expect(screen.getByText('Recognized PDF text')).toBeTruthy();
  view.rerender(panel('9'.repeat(64), true));
  expect(current()?.getAttribute('aria-current')).toBe('page');
  expect(screen.queryByRole('button', { name: 'action.show_pages' })).toBeNull();
});

describe('illustrated EPUB ordinary opening and saved-source exception', () => {
  function illustratedBook(): FixedLayoutEpub {
    return {
      pages: Array.from({ length: 3 }, (_, i) => ({
        href: `page-${i + 1}.xhtml`,
        width: 1200, height: 800,
        layers: [{ path: `page-${i + 1}.jpg`, x: 0, y: 0 }],
        embeddedText: `Texto ilustrado ${i + 1}. La lectora está atenta.`,
      })),
      renderPage: vi.fn(async () => 'data:image/png;base64,QQ=='),
    };
  }

  it('opens the saved original spread even when embedded text is available and only toggles on request', async () => {
    const fixedLayout = illustratedBook();
    const view = render(panel('c'.repeat(64), true, { fixedLayout }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'action.show_text' })).toBeTruthy();
    expect(screen.queryByTestId('pdf-clean-text')).toBeNull();
    expect(fixedLayout.renderPage).toHaveBeenCalledWith(2, expect.any(Number));
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.recognize).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'action.show_text' }));
    await screen.findByText('Texto ilustrado 2. La lectora está atenta.');
    expect(screen.getByTestId('pdf-clean-text').getAttribute('data-speech-next')).toBe('Texto ilustrado 3.|La lectora está atenta.');
    fireEvent.click(screen.getByRole('button', { name: '2 / 3' }));
    await screen.findByText('Texto ilustrado 3. La lectora está atenta.');
    expect(screen.getByTestId('pdf-clean-text').getAttribute('data-speech-next')).toBeNull();
    expect(screen.getByRole('button', { name: 'action.show_page' })).toBeTruthy();
    expect(mocks.recognize).not.toHaveBeenCalled();

    // A new book's keyed reader session starts in original view, not the
    // previous book's explicitly selected Clean Text.
    view.rerender(panel('d'.repeat(64), true, { fixedLayout: illustratedBook() }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'action.show_text' })).toBeTruthy();
    expect(screen.queryByTestId('pdf-clean-text')).toBeNull();
  });

  it('does not prefetch an image-only next spread or initiate retrieval/OCR', async () => {
    const fixedLayout = illustratedBook();
    delete fixedLayout.pages[2]!.embeddedText;
    render(panel('a'.repeat(64), true, { fixedLayout }));
    fireEvent.click(screen.getByRole('button', { name: 'action.show_text' }));
    await screen.findByText('Texto ilustrado 2. La lectora está atenta.');
    expect(screen.getByTestId('pdf-clean-text').getAttribute('data-speech-next')).toBeNull();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.recognize).not.toHaveBeenCalled();
  });

  it('still uses embedded Clean Text for an explicit saved-word source quote', async () => {
    render(panel('e'.repeat(64), true, {
      fixedLayout: illustratedBook(),
      savedSourceQuote: 'Texto ilustrado 2. La lectora está atenta.',
    }));
    await screen.findByText('Texto ilustrado 2. La lectora está atenta.');
    expect(screen.getByRole('button', { name: 'action.show_page' })).toBeTruthy();
    expect(mocks.recognize).not.toHaveBeenCalled();
  });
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
    fireEvent.click(screen.getByRole('button', { name: 'action.show_text' }));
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

it('keeps the same clean-text viewport reserve when the thumbnail band hides', async () => {
  mocks.recognize.mockResolvedValueOnce('Stable clean text');
  const digest = '9'.repeat(64);
  const view = render(panel(digest, true));
  fireEvent.click(screen.getByRole('button', { name: 'action.show_text' }));
  await screen.findByText('Stable clean text');
  expect(screen.getByTestId('pdf-clean-text').dataset.reserveBottom).toBe('153');
  expect(screen.getByRole('button', { name: 'msg.pdf_page 2' })).toBeTruthy();
  view.rerender(panel(digest, false));
  expect(screen.getByTestId('pdf-clean-text').dataset.reserveBottom).toBe('153');
  expect(screen.queryByRole('button', { name: 'msg.pdf_page 2' })).toBeNull();
});

it('keeps PDF thumbnails and source-page controls mounted while OCR is pending', async () => {
  let finish!: (md: string) => void;
  mocks.recognize.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setup('8'.repeat(64));
  await screen.findByText('msg.recognizing_text');
  expect(screen.getByRole('button', { name: 'msg.pdf_page 2' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '2 / 3' })).toBeTruthy();
  expect(screen.getByTestId('pdf-clean-text').dataset.reserveBottom).toBe('153');
  await act(async () => { finish('Recognized now'); });
  await screen.findByText('Recognized now');
  expect(screen.getByRole('button', { name: '2 / 3' })).toBeTruthy();
  expect(screen.getByTestId('pdf-clean-text').dataset.reserveBottom).toBe('153');
});


it('sends embedded text as evidence alongside the raster and uses its own cache revision', async () => {
  const digest = '5'.repeat(64);
  mocks.embedded.mockResolvedValue('Synthetic PDF text');
  mocks.recognize.mockResolvedValueOnce('Recovered page');
  match.mockImplementation(async key => key === `/pdf-ocr-v1-${digest}-2` ? { text: async () => JSON.stringify({ md: 'Old OCR', expires: Date.now() + 60000 }) } : null);
  setup(digest);
  await screen.findByText('Recovered page');
  expect(mocks.embedded).toHaveBeenCalledWith(expect.any(ArrayBuffer), 2);
  const prompt = mocks.recognize.mock.calls[0]?.[1].prompt;
  expect(prompt).toContain('Synthetic PDF text');
  expect(mocks.lookup).toHaveBeenCalledWith({ pdf_sha256: digest, pdf_page: 2 }, prompt);
  expect(match).not.toHaveBeenCalledWith(`/pdf-ocr-v1-${digest}-2`);
  expect(put).toHaveBeenCalledWith(`/pdf-ocr-v2-embedded-${digest}-2`, expect.anything());
});


it('can resolve a saved quote from legacy cache when assisted OCR changes the wording', async () => {
  const digest = '6'.repeat(64);
  const sourceQuote = 'Synthetic earlier saved text.';
  match.mockImplementation(async key => ({ json: async () => ({ md: key === `/pdf-ocr-v1-${digest}-2` ? sourceQuote : 'Different transcription.', expires: Date.now() + 60000 }) }));
  render(panel(digest, true, { savedSourceQuote: sourceQuote }));
  await screen.findByText(sourceQuote);
  expect(mocks.recognize).not.toHaveBeenCalled();
  expect(mocks.lookup).not.toHaveBeenCalled();
});
