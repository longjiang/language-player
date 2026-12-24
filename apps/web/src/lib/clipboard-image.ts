/**
 * Turning clipboard payloads into `File`s for the image reader.
 *
 * Most of this exists for iOS Safari, which does not expose an image through
 * `navigator.clipboard.read()` and delivers a pasted photo as an `<img>`
 * element inserted into a editable box instead (see SPEC-090 § Revision,
 * 2026-12-07). Kept out of the page so the conversions can be tested in
 * isolation — the browser paths they serve cannot be exercised from a test.
 */

/** `Name: message` for a caught error, for the log line. */
function errMsg(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err);
  const e = err as { name?: unknown; message?: unknown };
  return `${String(e.name ?? 'Error')}: ${String(e.message ?? '')}`;
}

/** Decode a `data:image/…;base64,…` URL into a File (null when it is not one
 *  or the base64 payload is unusable). */
export function fileFromDataUrl(dataUrl: string): File | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  try {
    const binary = atob(match[2]!);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const type = match[1]!;
    return new File([bytes], `clipboard-${Date.now()}.${type.split('/')[1] || 'png'}`, { type });
  } catch {
    return null;
  }
}

/**
 * Read the image an editable box received from a paste back into a `File`.
 *
 * iOS Safari delivers a pasted photo by inserting an `<img>` element whose
 * `src` is a `blob:` URL (WebKit bug 176986 replaced the old unreadable
 * `webkit-fake-url` with a Blob URL), so the payload has to be fetched back out
 * of the DOM rather than taken from the paste event. A `data:` URL is decoded
 * directly; `blob:` and same-origin `http(s)` URLs are fetched.
 */
export async function imageFileFromSrc(
  src: string,
  log: (message: string) => void = () => {},
): Promise<File | null> {
  const direct = src.startsWith('data:') ? fileFromDataUrl(src) : null;
  if (direct) return direct;
  if (!/^(blob:|https?:)/i.test(src)) return null;
  try {
    const blob = await (await fetch(src)).blob();
    const type = blob.type || 'image/png';
    if (!type.startsWith('image/')) return null;
    return new File([blob], `clipboard-${Date.now()}.${type.split('/')[1] || 'png'}`, { type });
  } catch (err) {
    log(`image reader paste: inserted image could not be fetched — ${errMsg(err)}`);
    return null;
  }
}

/** First image embedded as a `data:` URL in an HTML clipboard payload. Safari
 *  sometimes exposes a copied image only through `text/html`. */
export async function imageFromHtmlItems(
  items: ClipboardItem[],
  log: (message: string) => void = () => {},
): Promise<File | null> {
  for (const item of items) {
    if (!item.types.includes('text/html')) continue;
    try {
      const html = await (await item.getType('text/html')).text();
      const dataUrl = /src\s*=\s*["'](data:image\/[^"']+)["']/i.exec(html)?.[1];
      const file = dataUrl ? fileFromDataUrl(dataUrl) : null;
      if (file) return file;
    } catch (err) {
      log(`image reader paste: text/html payload unreadable — ${errMsg(err)}`);
    }
  }
  return null;
}

/**
 * The files and items lists are two views of the same DataTransfer, not
 * independent image sources. getAsFile() can return a different File object
 * from the corresponding FileList entry, so object-identity deduplication
 * does not prevent duplicate imports. Prefer the complete FileList, and
 * fall back to items when a browser exposes images only through that view.
 */
export function imageFilesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []).filter(file => file.type.startsWith('image/'));
  if (files.length > 0) return files;

  return Array.from(data.items ?? []).flatMap(item => {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) return [];
    const file = item.getAsFile();
    return file ? [file] : [];
  });
}

/** A button gesture should attempt the actual Clipboard API, regardless of
 * browser name. An unavailable/denied/empty read is the editable-box fallback.
 * One unreadable representation must not hide another readable image. */
export async function readClipboardImages(
  clipboard: Pick<Clipboard, 'read'> | undefined,
  log: (message: string) => void = () => {},
  logError: (message: string) => void = log,
): Promise<File[]> {
  if (typeof clipboard?.read !== 'function') {
    log('image reader paste: clipboard read unavailable');
    return [];
  }
  try {
    const items = await clipboard.read();
    log(`image reader paste: direct clipboard item types [${items.map(item => item.types.join(",")).join("; ")}]`);
    const files: File[] = [];
    for (const item of items) {
      for (const type of item.types.filter(type => type.startsWith('image/'))) {
        try {
          const blob = await item.getType(type);
          if (!blob.size) continue;
          files.push(new File([blob], `clipboard-${Date.now()}-${files.length}.${type.split('/')[1] || 'png'}`, { type }));
          break;
        } catch (err) {
          log(`image reader paste: image representation unreadable — ${errMsg(err)}`);
        }
      }
    }
    if (files.length) {
      log(`image reader paste: read ${files.length} image(s) directly`);
      return files;
    }
    const embedded = await imageFromHtmlItems(items, log);
    if (!embedded) log('image reader paste: no directly readable image representation; using paste-event fallback');
    return embedded ? [embedded] : [];
  } catch (err) {
    logError(`image reader paste: direct clipboard read failed — ${errMsg(err)}`);
    return [];
  }
}


/** Apple keyboards use Command for the standard browser paste gesture. */
export function imagePasteShortcut(platform: string, userAgent: string): string {
  return /Mac|iPhone|iPad|iPod/i.test(platform) || /Macintosh|iPhone|iPad|iPod/i.test(userAgent)
    ? '⌘V' : 'Ctrl+V';
}
