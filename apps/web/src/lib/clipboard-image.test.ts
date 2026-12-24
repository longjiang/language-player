import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileFromDataUrl, imageFileFromSrc, imageFromHtmlItems, readClipboardImages, imagePasteShortcut, imageFilesFromClipboard } from './clipboard-image';

/** 1x1 transparent PNG. */
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fileFromDataUrl', () => {
  it('decodes a base64 image data URL into a File', async () => {
    const file = fileFromDataUrl(PNG_DATA_URL);
    expect(file).not.toBeNull();
    expect(file!.type).toBe('image/png');
    expect(file!.name).toMatch(/^clipboard-\d+\.png$/);
    expect(file!.size).toBeGreaterThan(0);
  });

  it('rejects anything that is not an image data URL', () => {
    expect(fileFromDataUrl('data:text/plain;base64,aGk=')).toBeNull();
    expect(fileFromDataUrl('https://example.com/a.png')).toBeNull();
    expect(fileFromDataUrl('blob:https://example.com/x')).toBeNull();
  });
});

describe('imageFileFromSrc', () => {
  it('decodes a data: URL without touching the network', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const file = await imageFileFromSrc(PNG_DATA_URL);
    expect(file?.type).toBe('image/png');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fetches a blob: URL — how iOS delivers a pasted photo', async () => {
    // The inserted <img src="blob:…"> is fetched back; its type is the image's.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['x'], { type: 'image/heic' }))));
    const file = await imageFileFromSrc('blob:https://example.com/1234');
    expect(file?.type).toBe('image/heic');
    expect(file?.name).toMatch(/^clipboard-\d+\.heic$/);
  });

  it('returns null for a payload that is not an image or cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['x'], { type: 'text/plain' }))));
    expect(await imageFileFromSrc('blob:https://example.com/text')).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    expect(await imageFileFromSrc('blob:https://example.com/gone')).toBeNull();

    // An unreadable insert (older WebKit's webkit-fake-url) is refused outright.
    expect(await imageFileFromSrc('webkit-fake-url://abc/image.png')).toBeNull();
  });
});

describe('imageFromHtmlItems', () => {
  /** Minimal stand-in for a ClipboardItem carrying an HTML payload. */
  const itemWithHtml = (html: string) =>
    ({ types: ['text/html'], getType: async () => new Blob([html]) }) as unknown as ClipboardItem;

  it('pulls the image out of an HTML payload when that is all the browser exposes', async () => {
    const item = itemWithHtml(`<meta charset="utf-8"><img src="${PNG_DATA_URL}">`);
    const file = await imageFromHtmlItems([item]);
    expect(file?.type).toBe('image/png');
  });

  it('ignores items without HTML and HTML without an image', async () => {
    const textOnly = { types: ['text/plain'], getType: async () => new Blob(['hi']) } as unknown as ClipboardItem;
    expect(await imageFromHtmlItems([textOnly])).toBeNull();
    expect(await imageFromHtmlItems([itemWithHtml('<p>no picture here</p>')])).toBeNull();
    expect(await imageFromHtmlItems([])).toBeNull();
  });
});

describe('Paste button direct read before editable fallback', () => {
  const readItem = (types: string[], getType: (type: string) => Promise<Blob>) =>
    ({ types, getType }) as unknown as ClipboardItem;
  it('uses directly exposed images, including multiple items, without fallback', async () => {
    const item = readItem(['image/png'], async () => new Blob(['image'], { type: 'image/png' }));
    expect(await readClipboardImages({ read: async () => [item, item] })).toHaveLength(2);
  });
  it('tries a second representation and HTML after an unreadable image type', async () => {
    const item = readItem(['image/heic', 'image/png'], async type => {
      if (type === 'image/heic') throw new Error('unreadable');
      return new Blob(['png'], { type });
    });
    expect((await readClipboardImages({ read: async () => [item] }))[0]?.type).toBe('image/png');
    const html = readItem(['image/png', 'text/html'], async type => {
      if (type === 'image/png') throw new Error('unreadable');
      return new Blob([`<img src="${PNG_DATA_URL}">`]);
    });
    expect((await readClipboardImages({ read: async () => [html] }))[0]?.type).toBe('image/png');
  });
  it('returns no files only when direct access is unavailable, denied or contains no image', async () => {
    expect(await readClipboardImages(undefined)).toEqual([]);
    expect(await readClipboardImages({ read: async () => { throw new Error('NotAllowedError'); } })).toEqual([]);
    expect(await readClipboardImages({ read: async () => [readItem(['text/plain'], async () => new Blob(['text']))] })).toEqual([]);
  });
});


it('uses the native paste shortcut for Apple and other keyboards', () => {
  expect(imagePasteShortcut('MacIntel', 'Mozilla Macintosh')).toBe('⌘V');
  expect(imagePasteShortcut('iPad', 'Mozilla iPad')).toBe('⌘V');
  expect(imagePasteShortcut('Win32', 'Mozilla Windows')).toBe('Ctrl+V');
  expect(imagePasteShortcut('Linux x86_64', 'Mozilla Linux')).toBe('Ctrl+V');
});

describe('imageFilesFromClipboard', () => {
  const image = (name: string, data = 'image') => new File([data], name, { type: 'image/jpeg' });
  const item = (file: File) => ({ kind: 'file', type: file.type, getAsFile: () => file });
  const payload = (files: File[], items: ReturnType<typeof item>[]) =>
    ({ files, items }) as unknown as DataTransfer;

  it('imports one image when both views expose distinct wrappers of the same file', () => {
    const file = image('copied.jpg');
    const wrapper = image('copied.jpg');
    expect(wrapper).not.toBe(file);
    expect(imageFilesFromClipboard(payload([file], [item(wrapper)]))).toEqual([file]);
  });

  it('preserves all genuine images in file-list order, even if names and sizes match', () => {
    const first = image('copied.jpg', 'aaa');
    const second = image('copied.jpg', 'bbb');
    expect(imageFilesFromClipboard(payload([first, second], [item(image('copied.jpg', 'aaa')), item(image('copied.jpg', 'bbb'))]))).toEqual([first, second]);
  });

  it('falls back to items when the file list contains no image', () => {
    const file = image('copied.jpg');
    const text = new File(['text'], 'text.txt', { type: 'text/plain' });
    expect(imageFilesFromClipboard(payload([text], [item(file)]))).toEqual([file]);
    expect(imageFilesFromClipboard(payload([], [item(text)]))).toEqual([]);
    expect(imageFilesFromClipboard(null)).toEqual([]);
  });
});
