'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { IMAGE_READER_OCR_PROMPT, type SavedWordContext } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useShelf } from '@/hooks/use-shelf';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { translateTextsKeyed } from '@/lib/translate';
import { ReaderPanel } from '@/components/reader/reader-panel';
import { parseMarkdown, type ReaderBlock } from '@/lib/parse-markdown';
import { Sidebar } from '@/components/ui/sidebar';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ZoomableImage } from '@/components/reader/zoomable-image';
import { epubLog } from '@/lib/epub-log';
import { loadImageGallery, saveImageGallery } from '@/lib/image-reader-store';
import { isUnreadableRecordError } from '@/lib/epub-store';
import { epubStorageErr } from '@/lib/epub-log';
import { downscaleImage } from '@/lib/downscale-image';
import {
  FirstEnablePrompt,
  useFirstEnable,
  type ShelfCandidate,
  type ShelfRemoval,
} from '@/components/reader/shelf-first-enable-prompt';
import { IMAGE_SYNC_MAX_BYTES, FREE_SHELF_PER_LANGUAGE, PRO_SHELF_PER_LANGUAGE } from '@langplayer/shared';
import { logerr, logwarn } from '@/lib/logger';
import {
  ImageIcon, Loader2, Clipboard, Upload, X, Plus, PanelRight, PanelRightClose, TriangleAlert, RefreshCw,
} from 'lucide-react';

/** Accepted image MIME types (mirrors msg.image_reader_supported). */
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';

/** One OCR request must not spin forever. The vision model can take ~30s for a
 *  dense page; a request that never settles would leave the spinner up with no
 *  way to retry. Mirrors the mobile image reader (SPEC-090 § Vision pipeline). */
const OCR_TIMEOUT_MS = 90_000;

/** One loaded image and its vision-OCR result (lazy, per selection). */
interface ImageEntry {
  id: string;
  name: string;
  dataUrl: string;
  /** Human-readable title returned by the vision model (first `# ` heading). */
  title?: string;
  md: string;
  blocks: ReaderBlock[] | null;
  converting: boolean;
  error?: boolean;
  /** Why the OCR failed — the HTTP status + server message, the caught error,
   *  or a timeout. Rendered under the error text (diagnostic text, not prose:
   *  deliberately untranslated). Kept in memory only — the persisted record
   *  stores just the `error` flag, and a retry regenerates the detail. */
  detail?: string;
}

function isSupportedImage(file: File): boolean {
  return /^image\/(png|jpeg|gif|webp)$/.test(file.type);
}

/** `Name: message` for a caught error, for the storage error log. */
function errMsg(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err);
  const e = err as { name?: unknown; message?: unknown };
  return `${String(e.name ?? 'Error')}: ${String(e.message ?? '')}`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

/** Best-effort human-readable reason from a failed `/vision` response body
 *  (Flask answers `{ status, message }`). Empty string when there is none. */
function serverMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { message?: unknown } | null;
    if (parsed && typeof parsed.message === 'string') return parsed.message.slice(0, 160);
  } catch {
    // Not JSON (or truncated JSON) — fall through to the raw-body case.
  }
  return '';
}

/** Pull the leading `# <title>` heading out of the OCR markdown as the image's
 *  human-readable title; the rest is the body. Falls back to no title. */
function extractTitle(md: string): { title: string | null; body: string } {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length && lines[i]!.trim() === '') i++;
  const first = lines[i];
  const m = first?.match(/^#\s+(.+)$/);
  if (m) {
    const title = m[1]!.trim();
    const body = lines.slice(i + 1).join('\n').replace(/^\n+/, '');
    return { title, body };
  }
  return { title: null, body: md };
}

let counter = 0;
function nextId(): string {
  counter += 1;
  return `img-${Date.now()}-${counter}`;
}

/** Extract image files from a paste DataTransfer (ClipboardEvent/ClipboardItem). */
function imageFilesFromItems(items: DataTransferItemList | DataTransferItem[]): File[] {
  const list = Array.from(items);
  const files: File[] = [];
  for (const item of list) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
}

export default function ImageReaderPage() {
  const { l1, l2 } = useLanguage();
  const shelf = useShelf();
  const imagesFirstEnable = useFirstEnable('images');
  const t = useT();

  const [images, setImages] = useState<ImageEntry[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Id of the image whose full-size preview dialog is open (current image). */
  const [previewId, setPreviewId] = useState<string | null>(null);
  // Standard right-side sidebar: persistent collapsible panel on desktop, sheet on mobile.
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** True once the persisted gallery has been loaded. Persisting is a no-op until then. */
  const [initialized, setInitialized] = useState(false);

  /**
   * The image dialog's lists (SPEC-130 § First enable).
   *
   * An image's stored copy is the downscaled OCR payload, so its size is only
   * known after downscaling. The dialog measures each pending image once, then
   * applies the same rules as the upload: per language, the newest images that
   * fit the byte cap and the plan limit upload; the rest are removed with the
   * reason that disqualified them.
   */
  const [imagePlan, setImagePlan] = useState<{
    upload: ShelfCandidate[];
    remove: ShelfRemoval[];
  } | null>(null);
  const measuring = useRef(false);

  // Only the boolean gates this effect: `imagesFirstEnable` is a fresh tuple
  // each render, so depending on it would cancel the measuring pass on every
  // render and it would never finish.
  const imagesFirstEnableNeeded = imagesFirstEnable[0];
  useEffect(() => {
    if (!imagesFirstEnableNeeded || measuring.current) return;
    const pending = images.filter((im) => im.dataUrl);
    if (pending.length === 0) {
      setImagePlan({ upload: [], remove: [] });
      return;
    }
    measuring.current = true;
    let cancelled = false;
    (async () => {
      const limit = shelf.limit || FREE_SHELF_PER_LANGUAGE;
      // Newest first, matching the book rule's "most recently added kept".
      const ordered = [...pending].reverse();
      const accepted: Record<string, number> = {};
      const upload: ShelfCandidate[] = [];
      const remove: ShelfRemoval[] = [];
      for (const entry of ordered) {
        let byteSize: number;
        try {
          // The exact copy that would be uploaded, so the size verdict is real.
          const payload = await downscaleImage(entry.dataUrl);
          byteSize = Math.ceil((payload.length * 3) / 4);
        } catch (err) {
          epubLog(`image sync: could not measure "${entry.name}": ${errMsg(err)}`);
          byteSize = entry.dataUrl.length;
        }
        if (cancelled) return;
        const candidate: ShelfCandidate = {
          id: entry.id,
          name: entry.title || entry.name,
          byteSize,
          l2: l2.code,
        };
        const already = accepted[l2.code] ?? 0;
        if (byteSize > IMAGE_SYNC_MAX_BYTES) {
          remove.push({ ...candidate, reason: 'size' });
        } else if (already >= limit) {
          remove.push({ ...candidate, reason: 'limit' });
        } else {
          accepted[l2.code] = already + 1;
          upload.push(candidate);
        }
      }
      if (!cancelled) setImagePlan({ upload, remove });
    })();
    return () => {
      cancelled = true;
      measuring.current = false;
    };
    // Deliberately not re-run when the gallery changes: the lists are measured
    // once when the dialog opens, and re-measuring on every OCR update would
    // make the dialog flicker its verdicts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imagesFirstEnableNeeded, l2.code, shelf.limit]);

  /** Upload the listed images, then remove the listed ones. */
  const handleImagesUploadAll = useCallback(async () => {
    if (!imagePlan) return;
    for (const candidate of imagePlan.upload) {
      const entry = images.find((im) => im.id === candidate.id);
      if (!entry) continue;
      try {
        const payload = await downscaleImage(entry.dataUrl);
        const result = await shelf.syncImage({
          payloadDataUrl: payload,
          l2: candidate.l2,
          title: candidate.name,
          ocrMarkdown: entry.md ?? '',
        });
        if (!result.ok) {
          epubLog(`image sync: "${candidate.name}" stayed local (${result.error ?? 'upload failed'})`);
        }
      } catch (err) {
        epubLog(`image sync of "${candidate.name}" failed: ${errMsg(err)}`);
      }
    }
    const removeIds = new Set(imagePlan.remove.map((item) => item.id));
    if (removeIds.size > 0) {
      setImages((prev) => prev.filter((im) => !removeIds.has(im.id)));
    }
    setImagePlan(null);
  }, [imagePlan, images, shelf]);

  /** Remove every pending image from this device; nothing is uploaded. */
  const handleImagesRemoveAll = useCallback(async () => {
    setImages([]);
    setCurrentId(null);
    setPreviewId(null);
    setImagePlan(null);
  }, []);

  const current = useMemo(
    () => images.find((im) => im.id === currentId) ?? null,
    [images, currentId],
  );

  const previewEntry = useMemo(
    () => images.find((im) => im.id === previewId) ?? null,
    [images, previewId],
  );

  /**
   * Which language's gallery is currently in memory. Switching L2 (the route
   * keeps this component mounted) must swap the gallery, not append to it: an
   * image read under Chinese belongs to Chinese (SPEC-090 § per language).
   */
  const loadedL2 = useRef<string | null>(null);

  // Drop the in-memory gallery when the language changes, so the load effect
  // below restores the new language's own images.
  useEffect(() => {
    if (loadedL2.current === null) {
      loadedL2.current = l2.code;
      return;
    }
    if (loadedL2.current === l2.code) return;
    epubLog(`image reader: switching gallery ${loadedL2.current} -> ${l2.code}`);
    loadedL2.current = l2.code;
    // `initialized` false stops the save effect from writing an empty gallery
    // over the language we are leaving before its own load completes.
    setInitialized(false);
    setImages([]);
    setCurrentId(null);
    setPreviewId(null);
  }, [l2.code]);

  // Restore the persisted gallery on mount (survives navigation/refresh).
  useEffect(() => {
    if (initialized) return;
    (async () => {
      try {
        const g = await loadImageGallery(l2.code);
        if (g && g.entries.length > 0) {
          const entries = g.entries.map((e) => ({
            id: e.id,
            name: e.name,
            dataUrl: e.dataUrl,
            title: e.title,
            md: e.md,
            blocks: e.md ? parseMarkdown(e.md) : null,
            converting: false,
            error: e.error,
          }));
          setImages(entries);
          const curId = g.currentId && entries.some((e) => e.id === g.currentId) ? g.currentId : entries[0]!.id;
          setCurrentId(curId);
        }
        setInitialized(true);
      } catch (err) {
        // The stored gallery could not be read — most often Chromium's
        // `NotReadableError` because the record's blob file was deleted from
        // disk ("Data lost due to missing file…irrecoverable"). The images are
        // gone, but the reader stays usable and the next save overwrites the
        // dead record, so say what happened instead of showing an empty reader.
        if (isUnreadableRecordError(err)) {
          epubStorageErr(`image reader gallery is no longer readable (record lost on disk): ${errMsg(err)}`);
          setNotice(t('msg.failed_to_load_images'));
        } else {
          epubStorageErr(`image reader gallery restore failed: ${errMsg(err)}`);
          setNotice(t('msg.failed_to_load_images'));
        }
        setInitialized(true);
      }
    })();
    // `t` only changes with the UI locale; the `initialized` guard makes a
    // re-run a no-op.
  }, [initialized, t, l2.code]);

  // Persist the gallery whenever it changes (after the initial restore).
  useEffect(() => {
    if (!initialized) return;
    void saveImageGallery(l2.code, {
      entries: images.map((e) => ({
        id: e.id,
        name: e.name,
        dataUrl: e.dataUrl,
        title: e.title,
        md: e.md,
        error: e.error,
      })),
      currentId,
    }).catch((err) => {
      // Quota, a blocked DB, or an irrecoverable record: the in-memory gallery
      // keeps working, but the user must know it will not survive a refresh.
      epubStorageErr(`image reader gallery could not be saved: ${errMsg(err)}`);
      setNotice(t('msg.failed_to_load_images'));
    });
  }, [images, currentId, initialized, t, l2.code]);

  /** Ids with an OCR request in flight. The `converting` flag lives in state
   *  (and only reaches `imagesRef` a render later), so a retry clicked twice —
   *  or a thumbnail tap racing a retry — could otherwise start two requests
   *  for the same image. Mirrors the mobile image reader. */
  const ocrInFlight = useRef<Set<string>>(new Set());

  /** Run the vision OCR for an image entry (idempotent; no-op if already
   *  OCR'd). Takes the entry directly so a fresh add/paste can OCR immediately
   *  without waiting for the images ref to catch up, and so the error state's
   *  Retry button can re-run the failed image without a re-selection. */
  const runOcr = useCallback(async (entry: ImageEntry) => {
    if (!entry || entry.md || entry.converting) return;
    const { id } = entry;
    if (ocrInFlight.current.has(id)) return;
    ocrInFlight.current.add(id);
    setImages((prev) => prev.map((im) => (
      im.id === id ? { ...im, converting: true, error: false, detail: undefined } : im
    )));
    epubLog(`image reader OCR start file=${entry.name}`);
    /** Put the image into the failed state, keeping the reason for the UI. */
    const fail = (detail: string) => {
      setImages((prev) => prev.map((im) => (
        im.id === id ? { ...im, converting: false, error: true, detail } : im
      )));
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
    try {
      // Downscale + re-encode before /vision to cap token usage.
      const payload = await downscaleImage(entry.dataUrl);
      epubLog(`image reader OCR payload b64=${entry.dataUrl.length}→${payload.length}`);
      const res = await fetch(`${PYTHON_API_URL}/vision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: payload, prompt: IMAGE_READER_OCR_PROMPT }),
        signal: controller.signal,
      });
      // Read the body once, as text. A failed request must be reported, never
      // swallowed into empty markdown: `res.ok ? await res.json() : null` used
      // to leave a blank reader with no explanation and nothing to retry
      // (SPEC-090 § A gallery or image that can no longer be read).
      const bodyText = await res.text();
      if (!res.ok) {
        const message = serverMessage(bodyText);
        const detail = `HTTP ${res.status}${message ? ` — ${message}` : ''}`;
        // non-info-level: the request failed and this status/body line is the
        // only record of why; it is what a failure report needs.
        logerr(`image reader OCR HTTP ${res.status} — ${message || '(no message)'} body=${bodyText.slice(0, 300)}`);
        fail(detail);
        return;
      }
      let data: unknown = null;
      try {
        data = JSON.parse(bodyText);
      } catch {
        data = null;
      }
      const md = typeof (data as { response?: unknown } | null)?.response === 'string'
        ? (data as { response: string }).response
        : '';
      if (!md) {
        // non-info-level: the server answered 200 with nothing usable — a real
        // failure whose body is needed to tell "cached empty" from "model gave up".
        logerr(`image reader OCR empty response body=${bodyText.slice(0, 300)}`);
        fail('Empty OCR response');
        return;
      }
      // Diagnostics: log the exact prompt sent and the full markdown returned.
      epubLog(`image reader OCR prompt: ${IMAGE_READER_OCR_PROMPT}`);
      epubLog(`image reader OCR response:\n${md}`);
      const { title, body } = extractTitle(md);
      // A title-only OCR (e.g. an image that is just a chapter heading) must
      // still render something: the extracted heading itself becomes the body,
      // otherwise the reader would show a blank page with no error.
      const content = body.trim() ? body : md;
      epubLog(`image reader OCR md length=${md.length} title=${title ?? '(none)'}`);
      epubLog(`image reader OCR sample: ${content.slice(0, 160).replace(/\n/g, ' ⏎ ')}`);
      setImages((prev) => prev.map((im) => (
        im.id === id
          ? { ...im, title: title ?? im.title, md: content, blocks: parseMarkdown(content), converting: false, detail: undefined }
          : im
      )));
      // Sync the image to the shelf (SPEC-130): the bytes are the downscaled
      // copy the reader displays, and the OCR text rides the row so another
      // device does not pay for /vision again. Failure is non-fatal — the
      // image stays in this device's gallery.
      void shelf.syncImage({
        payloadDataUrl: payload,
        l2: l2.code,
        title: title ?? entry.name,
        ocrMarkdown: content,
      }).then((synced) => {
        if (!synced.ok) epubLog(`image reader: not synced (${synced.error ?? 'unknown'})`);
      });
    } catch (err) {
      const detail = (err as Error)?.name === 'AbortError'
        ? `Timed out after ${Math.round(OCR_TIMEOUT_MS / 1000)}s`
        : String((err as Error)?.message ?? err).slice(0, 200);
      logwarn(`image reader OCR failed: ${detail}`);
      fail(detail);
    } finally {
      clearTimeout(timer);
      ocrInFlight.current.delete(id);
    }
  }, [l2.code, shelf]);

  /** Retry a failed OCR for the given image, without the user having to pick
   *  the file again (or reselect the thumbnail). The failed entry comes from the
   *  current render, so `runOcr` clears its error state and starts over. */
  const retryOcr = useCallback((entry: ImageEntry) => {
    epubLog(`image reader OCR retry file=${entry.name} detail=${entry.detail ?? '(none)'}`);
    void runOcr(entry);
  }, [runOcr]);

  // After restore, OCR the current image if it has no result yet.
  useEffect(() => {
    if (!initialized) return;
    const cur = images.find((im) => im.id === currentId);
    if (cur && !cur.md && !cur.converting && !cur.error) void runOcr(cur);
  }, [initialized, currentId, images, runOcr]);

  // Keep a ref to `images` so selectImage can read the latest entry without the
  // callback identity changing on every render.
  const imagesRef = useRef<ImageEntry[]>([]);
  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  /** Add image files (from a drop, picker, or paste). Selects the first newly
   *  added image and starts its OCR; others OCR lazily on selection. */
  const addFiles = useCallback((files: File[]) => {
    const supported = files.filter(isSupportedImage);
    if (supported.length === 0) {
      setNotice(t('msg.no_image_in_clipboard'));
      return;
    }
    const pending: Promise<void>[] = [];
    const newEntries: ImageEntry[] = [];
    for (const file of supported) {
      const id = nextId();
      const entry: ImageEntry = { id, name: file.name, dataUrl: '', md: '', blocks: null, converting: false };
      newEntries.push(entry);
      const p = readAsDataUrl(file).then((dataUrl) => {
        entry.dataUrl = dataUrl;
      });
      pending.push(p);
    }
    setNotice(null);
    // allSettled, not all: a file that can no longer be read (it was moved or
    // deleted between the drop and the read) must not discard the whole batch.
    void Promise.allSettled(pending).then((results) => {
      const usable = newEntries.filter((e) => e.dataUrl);
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0) {
        epubStorageErr(`image reader: ${failed} of ${supported.length} file(s) could not be read`);
        setNotice(t('msg.failed_to_load_images'));
      }
      if (usable.length === 0) return;
      setImages((prev) => [...prev, ...usable]);
      // Open the first newly added image by default and kick off its OCR.
      const first = usable[0];
      if (first) {
        setCurrentId(first.id);
        void runOcr(first);
      }
    });
  }, [runOcr, t]);

  /** Switch the current image; lazily OCR it if it hasn't been read yet. */
  const selectImage = useCallback((id: string) => {
    setCurrentId(id);
    const entry = imagesRef.current.find((im) => im.id === id);
    if (entry && !entry.md && !entry.converting) {
      void runOcr(entry);
    }
  }, [runOcr]);

  /** Triggered by window paste (Ctrl/Cmd+V) — read image from the clipboard. */
  const handlePaste = useCallback((e: ClipboardEvent) => {
    const files = imageFilesFromItems(e.clipboardData?.items ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    addFiles(files);
  }, [addFiles]);

  /** Paste button — read the clipboard asynchronously (Chromium). */
  const pasteFromButton = useCallback(async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], `clipboard-${Date.now()}.${imageType.split('/')[1] || 'png'}`, { type: imageType });
          addFiles([file]);
          return;
        }
      }
      setNotice(t('msg.no_image_in_clipboard'));
    } catch {
      setNotice(t('msg.no_image_in_clipboard'));
    }
  }, [addFiles, t]);

  // Global Ctrl/Cmd+V handler — intercept image pastes on all OSes.
  useEffect(() => {
    window.addEventListener('paste', handlePaste as EventListener);
    return () => window.removeEventListener('paste', handlePaste as EventListener);
  }, [handlePaste]);

  const handleDrop = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) addFiles(files);
  }, [addFiles]);

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => setDragOver(false), []);

  // ── Reader callbacks (lemmatize / translate), same as the epub reader. ──
  const handleLemmatize = useCallback(async (texts: string[]) => {
    const res = await fetch(`${PYTHON_API_URL}/lemmatize-normalized/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts, l2: l2.code }),
    });
    const data = res.ok ? await res.json() : null;
    return data?.results ?? [];
  }, [l2.code]);

  const handlePageTranslate = useCallback(async (texts: string[]) => {
    try {
      const { byKey } = await translateTextsKeyed(texts, l1.code, l2.code);
      return byKey;
    } catch {
      return {};
    }
  }, [l1.code, l2.code]);

  // Saved-word context title: prefer the LLM title, then the file name.
  const ctx: Partial<SavedWordContext> = {
    textTitle: current?.title || current?.name || t('title.image_reader'),
  };

  const removeImage = useCallback((id: string) => {
    setImages((prev) => {
      const next = prev.filter((im) => im.id !== id);
      if (currentId === id) setCurrentId(next[0]?.id ?? null);
      return next;
    });
  }, [currentId]);

  const clearAll = useCallback(() => {
    setImages([]);
    setCurrentId(null);
    setNotice(null);
  }, []);

  // Initial empty-state: the drop zone with file-select + paste buttons.
  const dropZone = (
    <div
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      className={`flex flex-1 flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
        dragOver ? 'border-primary bg-primary/5' : 'border-border'
      }`}
    >
      <ImageIcon className="h-10 w-10 text-muted-foreground" />
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-foreground">{t('msg.drop_images_here')}</p>
        <p className="text-xs text-muted-foreground">{t('msg.image_reader_supported')}</p>
        <p className="text-xs text-muted-foreground">{t('msg.image_reader_empty')}</p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Upload className="h-3.5 w-3.5" />
          {t('action.select_images')}
        </button>
        <button
          type="button"
          onClick={() => void pasteFromButton()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Clipboard className="h-3.5 w-3.5" />
          {t('action.paste')}
        </button>
      </div>
    </div>
  );

  /** Placeholder "next image" tile below the last thumbnail. */
  const addTile = (
    <div className="flex aspect-[3/2] w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border p-3 text-center">
      <Plus className="h-5 w-5 text-muted-foreground" />
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Upload className="h-3 w-3" />
          {t('action.select_images')}
        </button>
        <button
          type="button"
          onClick={() => void pasteFromButton()}
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Clipboard className="h-3 w-3" />
          {t('action.paste')}
        </button>
      </div>
    </div>
  );

  // Loaded state: OCR'd reader (main) + right collapsible thumbnail sidebar.
  const loaded = images.length > 0;

  return (
    <div className="flex h-[calc(100vh-57px)] flex-col">
      {imagesFirstEnable[0] && (
        <FirstEnablePrompt
          titleKey="title.sync_your_images"
          uploading={imagePlan?.upload ?? []}
          removing={imagePlan?.remove ?? []}
          ready={imagePlan !== null}
          isPro={shelf.isPro}
          limit={shelf.limit || FREE_SHELF_PER_LANGUAGE}
          proLimit={PRO_SHELF_PER_LANGUAGE}
          maxMb={Math.round(IMAGE_SYNC_MAX_BYTES / (1024 * 1024))}
          onUploadAll={handleImagesUploadAll}
          onRemoveAll={handleImagesRemoveAll}
          onAnswered={imagesFirstEnable[1]}
        />
      )}
      <div className="mx-auto mb-4 flex w-full max-w-7xl items-center gap-3 px-4 pt-6">
        {/* Title — human-readable LLM title, then file name. */}
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-foreground">
          {current?.title || current?.name || t('title.image_reader')}
        </h1>
        {loaded && (
          <div className="flex items-center gap-1">
            {/* Sidebar toggle — mobile: opens the slide-in sheet */}
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden flex-shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              aria-label={t('action.show_sidebar')}
            >
              <PanelRight className="h-5 w-5" />
            </button>
            {/* Sidebar toggle — desktop: collapses the persistent panel */}
            <button
              onClick={() => setSidebarOpen(o => !o)}
              className="hidden lg:flex flex-shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              title={sidebarOpen ? t('action.collapse_sidebar') : t('action.expand_sidebar')}
            >
              {sidebarOpen ? <PanelRightClose className="h-5 w-5" /> : <PanelRight className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={clearAll}
              aria-label={t('action.close')}
              title={t('action.close')}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="mx-auto mb-3 flex w-full max-w-7xl items-center gap-2 px-4">
          <TriangleAlert className="h-3.5 w-3.5 flex-shrink-0 text-destructive" />
          <p className="min-w-0 flex-1 text-xs text-destructive">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t('action.close')}
            title={t('action.close')}
            className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!loaded ? (
        /* Clamp the empty drop zone to the content container (logo → avatar)
           and leave a bottom margin so it doesn't hug the viewport edge. */
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pb-6">
          {dropZone}
        </div>
      ) : (
        <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 gap-4 px-4 pb-6">
          {/* OCR result (tokenized text) */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border">
            {current ? (
              current.converting ? (
                <div className="flex min-h-[40vh] flex-1 items-center justify-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">{t('msg.recognizing_text')}</span>
                </div>
              ) : current.error ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
                  <p className="text-sm text-destructive">{t('msg.image_reader_ocr_error')}</p>
                  {current.detail && (
                    <p className="max-w-full break-words text-xs text-muted-foreground">{current.detail}</p>
                  )}
                  {/* Retry re-runs the OCR for this same image — the file is
                      already loaded, so there is nothing to pick again. */}
                  <button
                    type="button"
                    onClick={() => retryOcr(current)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('action.retry')}
                  </button>
                </div>
              ) : (
                <ReaderPanel
                  l2={l2}
                  l1={l1}
                  text={current.md}
                  loading={false}
                  activeTab="read"
                  translating={false}
                  blocks={current.blocks}
                  ctx={ctx}
                  onTextChange={() => {}}
                  onTabChange={() => {}}
                  onTokenize={() => {}}
                  onFillSample={() => {}}
                  onPageTranslate={handlePageTranslate}
                  onLemmatize={handleLemmatize}
                  hideModeTabs
                  askAiStorageKey={currentId ? `lp-ask-ai:image:${currentId}` : undefined}
                />
              )
            ) : null}
          </div>

          {/* Thumbnail sidebar — right, collapsible (standard Sidebar). */}
          <Sidebar
            open={mobileSidebarOpen}
            onOpenChange={setMobileSidebarOpen}
            sidebarOpen={sidebarOpen}
            title={t('label.images')}
            desktopClassName="w-60 ml-3"
            bodyClassName="p-4"
          >
            <div className="flex flex-col items-center gap-3">
              {images.map((im) => (
                <div
                  key={im.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    // Clicking the current image opens its full-size preview;
                    // clicking another image selects it.
                    if (im.id === currentId) {
                      setPreviewId(im.id);
                    } else {
                      selectImage(im.id);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    if (im.id === currentId) setPreviewId(im.id);
                    else selectImage(im.id);
                  }}
                  className={`group relative w-full cursor-pointer overflow-hidden rounded-lg border-2 transition-colors ${
                    im.id === currentId ? 'border-primary' : 'border-border hover:border-muted-foreground/50'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {/* Retain the image's original aspect ratio (no forced 3:2 crop). */}
                  <img src={im.dataUrl} alt={im.title || im.name} className="block w-full h-auto" />
                  {im.id === currentId && (
                    <div className="absolute inset-0 ring-2 ring-inset ring-primary" />
                  )}
                  {im.converting && (
                    <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                      <Loader2 className="h-5 w-5 animate-spin text-primary" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); removeImage(im.id); }}
                    aria-label={t('action.remove')}
                    title={t('action.remove')}
                    className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              {addTile}
            </div>
          </Sidebar>
        </div>
      )}

      {/* Hidden multi-file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) addFiles(files);
          e.target.value = '';
        }}
      />

      {/* Full-size image preview — click to zoom in/out, Ctrl+wheel/pinch to zoom. */}
      <Dialog
        open={!!previewId}
        onOpenChange={(o) => { if (!o) setPreviewId(null); }}
      >
        <DialogContent className="p-0 sm:max-w-4xl" overlayClassName="z-[70]">
          <div className="h-[75vh] w-full">
            {previewEntry && (
              <ZoomableImage src={previewEntry.dataUrl} alt={previewEntry.title || previewEntry.name} />
            )}
          </div>
          <DialogTitle className="sr-only">
            {previewEntry?.title || previewEntry?.name || t('title.image_reader')}
          </DialogTitle>
        </DialogContent>
      </Dialog>
    </div>
  );
}
