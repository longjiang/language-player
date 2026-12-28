'use client';
import { useStudySurface } from '@/lib/study-time';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { useSession } from 'next-auth/react';
import { webFileContext,sourceOwner,consumeSourceIntent,type SavedSourceIntent,resolveWebInternal } from '@/lib/saved-source-navigation';

import { useReaderOverlay } from '@/hooks/use-reader-overlay';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type DragEvent, type ClipboardEvent as ReactClipboardEvent } from 'react';
import {
  classifyTextRecognitionError,
  imageReaderOcrPrompt,
  IMAGE_READER_OCR_PROMPT_REVISION,
  OCR_RERECOGNIZE_LIMIT,
  parseImageReaderOcr,
  stripReadabilityVerdict,
  type SavedWordContext,
} from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { baseCode, languageName } from '@/lib/language-data';
import { useShelf } from '@/hooks/use-shelf';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { TextRecognitionFailure, type RecognitionFailure } from '@/components/reader/text-recognition-failure';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { translateTextsKeyed } from '@/lib/translate';
import { ReaderPanel } from '@/components/reader/reader-panel';
import { useSpeech } from '@/hooks/use-speech';
import { useReaderPlayback } from '@langplayer/utils';
import { Header } from '@/components/layout/header';
import { ReaderChromeProvider, useReaderChrome } from '@/providers/reader-chrome-provider';
import { Button } from '@/components/ui/button';
import { parseMarkdown, type ReaderBlock } from '@/lib/parse-markdown';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { OriginalView, ViewSwitch } from '@/components/reader/original-view';
import { ZoomableImage } from '@/components/reader/zoomable-image';
import { ShelfImageThumb } from '@/components/reader/shelf-image-thumb';
import { ImageThumbnailBand, IMAGE_THUMBNAIL_BAND_HEIGHT } from '@/components/reader/image-thumbnail-band';
import { epubLog } from '@/lib/epub-log';
import { loadImageGallery, saveImageGallery, takeStagedImageFiles } from '@/lib/image-reader-store';
import { isUnreadableRecordError } from '@/lib/epub-store';
import { epubStorageErr } from '@/lib/epub-log';
import { downscaleImage } from '@/lib/downscale-image';
import { imageFileFromSrc, readClipboardImages, imagePasteShortcut, imageFilesFromClipboard } from '@/lib/clipboard-image';
import {
  FirstEnablePrompt,
  useFirstEnable,
  type ShelfCandidate,
  type ShelfRemoval,
} from '@/components/reader/shelf-first-enable-prompt';
import { IMAGE_SYNC_MAX_BYTES, FREE_SHELF_PER_LANGUAGE, PRO_SHELF_PER_LANGUAGE, admitImage, dashboardShelfImageSha, firstDashboardShelfImage, isImageUnsynced, remoteShelfItems, sortByAddedAt, justifiedImageGalleryLayout, imageUploadFormats } from '@langplayer/shared';
import type { ShelfItem } from '@langplayer/shared';
import { downloadShelfFile, sha256OfBlob, touchShelfItem } from '@/lib/shelf-sync';
import { log, logerr, logwarn } from '@/lib/logger';
import { CONTENT_CONTAINER_WIDTH, READER_DEFAULT_LEADING, readerLeadingPx } from '@/lib/reader-layout';
import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';
import {
  ImageIcon, Loader2, Clipboard, Upload, X, Maximize2, TriangleAlert, RefreshCw,
  CloudDownload, CloudOff, PanelTopOpen,
} from 'lucide-react';

/**
 * Image types the file picker offers. The four web-safe raster types are what
 * `msg.image_reader_supported` advertises; HEIC/HEIF/TIFF are added because
 * that is what Safari and iOS hand over (a camera-roll photo, a macOS
 * screenshot) — see `isSupportedImage`.
 */
const IMAGE_ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,image/tiff,image/bmp';

/** One OCR request must not spin forever. The vision model can take ~30s for a
 *  dense page; a request that never settles would leave the spinner up with no
 *  way to retry. Mirrors the mobile image reader (SPEC-090 § Vision pipeline). */
const OCR_TIMEOUT_MS = 90_000;
const browserOffline = () => navigator.onLine === false;

/** Immersive chrome geometry (SPEC-085 §6.2), same as the EPUB page. */
const HEADER_HEIGHT = 57;
const TOP_CHROME_RESERVE = HEADER_HEIGHT + 55;
const BOTTOM_CHROME_RESERVE = 41;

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
  /** SHA-256 of the downscaled copy once it is on the shelf (SPEC-130). */
  sha256?: string;
  /** The last upload attempt failed (SPEC-130 § Upload failed). Only this flag
   *  shows the "Not synced" strip: an upload still in flight is not a failure. */
  syncError?: boolean;
  error?: boolean;
  /** UI reason only; raw diagnostics stay in the log. Persist only the error flag. */
  ocrFailure?: RecognitionFailure;
  /** `IMAGE_READER_OCR_PROMPT_REVISION` this text came from. An entry stored by
   *  an older prompt holds text the current rules would not produce — e.g. the
   *  pre-L2-only result contains every language in the image (SPEC-090 §
   *  Cache) — so it is re-read instead of shown. */
  ocrRevision?: number;
  /** The model judged this image hard to read, so the text is held back until
   *  the user accepts it ("Use it anyway") or cancels (SPEC-090 § Low-quality
   *  images). Persisted: a reload must not quietly reveal text the user was
   *  never shown, and a pending image is not on the shelf yet. */
  unconfirmed?: boolean;
  /** Forced Re-recognize attempts used for this image on this device. */
  reRecognizeCount?: number;
  /** When the image was added here (ms): the sidebar's chronological key, so a
   *  downloaded image sits where it belongs among the local ones rather than in
   *  a block after them (SPEC-090 § Sidebar). */
  addedAt?: number;
}

/**
 * Whether a picked or dropped file is an image worth ingesting.
 *
 * Beyond the four web-safe raster types this accepts what Safari/iOS actually
 * produce — HEIC/HEIF from the camera roll, TIFF from a macOS screenshot,
 * BMP — because every ingest path already sends the bytes through
 * `downscaleImage` (a canvas), which re-encodes to PNG/JPEG for `/vision`.
 * That conversion is done by the browser's own image decoder, so a type this
 * browser cannot decode (TIFF in Chrome) ends in the normal "couldn't load
 * images" notice instead of being silently refused as "not an image".
 *
 * This is about *formats*. It does not change what the clipboard can deliver:
 * a plain text field gets no image from iOS at all (see `pasteIntoBox`), and
 * the paste box is a richly-editable element precisely because that is what
 * WebKit serves image types to.
 */
function isSupportedImage(file: File): boolean {
  return /^image\/(png|jpe?g|gif|webp|heic|heif|tiff?|bmp)$/i.test(file.type);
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

/** The body to store for an OCR result: the transcription, or the title line
 *  itself when the image held nothing else (a title-only image must still render
 *  its heading rather than a blank reader). */
function bodyFor(md: string, title: string | null, body: string): string {
  if (body.trim()) return body;
  if (title) return `# ${title}`;
  return md;
}

/** True when the entry already holds a result the CURRENT prompt revision would
 *  produce. Text from an older revision is treated as absent so it is re-read
 *  instead of displayed (SPEC-090 § Cache). */
function hasCurrentText(entry: ImageEntry): boolean {
  return Boolean(entry.md) && entry.ocrRevision === IMAGE_READER_OCR_PROMPT_REVISION;
}

let counter = 0;

function nextId(): string {
  counter += 1;
  return `img-${Date.now()}-${counter}`;
}

/** `items=[kind:type, …] files=<n>` for a paste event's payload — the only
 *  evidence of what a device actually put on the clipboard. */
function clipboardPayloadShape(data: DataTransfer | null): string {
  const kinds: string[] = [];
  const items = data?.items;
  if (items) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item) kinds.push(`${item.kind}:${item.type || '(none)'}`);
    }
  }
  return `items=[${kinds.join(', ')}] files=${data?.files?.length ?? 0}`;
}

export default function ImageReaderPage() {
  const { l1, l2 } = useLanguage();
  const { tokenizedText } = useSettingsContext();
  const { setImmersed } = useReaderChrome();
  const shelf = useShelf();
  const {data:session,status:sessionStatus}=useSession();
  const owner=sourceOwner(session);
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const [sourceIntent,setSourceIntent]=useState<SavedSourceIntent|null>(null);
  const imagesFirstEnable = useFirstEnable('images');
  const t = useT();
  const online = useNetworkOnline();

  // OCR transcribes only the L2 being read (SPEC-090 § OCR is limited to the
  // L2), so the prompt names the language in English — the form the model
  // recognises most reliably. `l2` is the route's language, so the prompt
  // changes with the URL and the server-side `/vision` cache stays per language.
  const ocrPrompt = useMemo(() => imageReaderOcrPrompt(languageName(l2.code, 'en')), [l2.code]);

  const [images, setImages] = useState<ImageEntry[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Id of the image waiting for the user to accept an OCR result the model
   *  judged hard to read (SPEC-090 § Low-quality images). */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  /** Set when the low-quality dialog's own buttons ran, so a dismiss can tell
   *  "the user answered" from "the dialog was closed some other way". */
  const lowQualityActionRef = useRef(false);
  /** Id of the image whose full-size preview dialog is open (current image). */
  const [previewId, setPreviewId] = useState<string | null>(null);
  /** True while the paste box is open (the route for a clipboard the Clipboard
   *  API cannot read, e.g. iOS Safari). */
  const [pasteShortcut, setPasteShortcut] = useState<string | null>(null);
  useEffect(() => { setPasteShortcut(imagePasteShortcut(navigator.platform, navigator.userAgent)); }, []);
  const [pasteTargetOpen, setPasteTargetOpen] = useState(false);
  /** True after a paste into that box produced no image. */
  const [pasteTargetEmpty, setPasteTargetEmpty] = useState(false);
  const pasteBoxRef = useRef<HTMLDivElement>(null);
  // Standard right-side sidebar: persistent collapsible panel on desktop, sheet on mobile.
  /** Immersive reader chrome: hidden by default, toggled by tapping blank space. */
  const [original, setOriginal] = useState(false);
  const readerSpeech = useSpeech();
  const playback = useReaderPlayback(readerSpeech.speak, readerSpeech.stop, l2.code);
  const closePlayback = playback.close;
  useEffect(() => { if (original || !currentId) closePlayback(); }, [original, currentId, closePlayback]);
  const [chromeVisible, setChromeVisible] = useState(false);
  const [windowWidth, setWindowWidth] = useState<number | null>(null);
  const [galleryWidth, setGalleryWidth] = useState(0);
  const galleryLayoutRef = useRef<HTMLDivElement>(null);
  const [galleryRatios, setGalleryRatios] = useState<Record<string, number>>({});
  const recordGalleryRatio = useCallback((key: string, ratio: number) => {
    if (Number.isFinite(ratio) && ratio > 0) setGalleryRatios(prev => prev[key] === ratio ? prev : { ...prev, [key]: ratio });
  }, []);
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
          // Never upload text an older prompt produced (SPEC-090 § Cache); an
          // empty body makes the other device re-read the image instead of
          // inheriting multilingual text.
          ocrMarkdown: hasCurrentText(entry) ? entry.md : '',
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
  /** The image reader becomes the immersive reader while an image is open. */
  const readerActive = !!current;
  useStudySurface('reading',l2.code,readerActive);

  // Hide the global app header while an image is open; the reader renders its
  // own chrome as overlays, exactly like the EPUB/PDF reader.
  useEffect(() => {
    setImmersed(readerActive);
    return () => setImmersed(false);
  }, [readerActive, setImmersed]);

  useEffect(() => {
    if (!readerActive) { setChromeVisible(false); setOriginal(false); }
  }, [readerActive]);

  // The chromeless buttons' right edge follows the reader content column
  // (SPEC-085 §17.2), so they line up with the per-block action trigger.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setWindowWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const closeRightMargin = useMemo(() => {
    const leadingPx = readerLeadingPx(
      tokenizedText.zoom,
      tokenizedText.leading ?? READER_DEFAULT_LEADING,
    );
    return Math.max(leadingPx, ((windowWidth ?? 0) - CONTENT_CONTAINER_WIDTH) / 2);
  }, [tokenizedText.zoom, tokenizedText.leading, windowWidth]);

  const { shown: overlayShown, reveal: revealOverlay } = useReaderOverlay(original ? 'original-image' : undefined);

  const previousOverlayImage = useRef(currentId);
  useEffect(() => {
    const changed = previousOverlayImage.current !== currentId;
    previousOverlayImage.current = currentId;
    if (changed && currentId && original) revealOverlay();
  }, [currentId, original, revealOverlay]);

  const toggleChrome = useCallback(() => {
    if (isReaderTapSuppressed()) return;
    revealOverlay();
    setChromeVisible(v => !v);
  }, [revealOverlay]);

  /** Close the reader and return to the image shelf. */
  const closeReader = useCallback(() => {
    setChromeVisible(false);
    setPreviewId(null);
    setCurrentId(null);
  }, []);

  /** The image whose low-quality warning dialog is open. */
  const confirmEntry = useMemo(
    () => images.find((im) => im.id === confirmId && im.unconfirmed) ?? null,
    [images, confirmId],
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
            // A body stored while the prompt emitted the verdict but the parser
            // did not strip it yet would render "READABILITY: …" as text.
            md: stripReadabilityVerdict(e.md),
            blocks: e.md ? parseMarkdown(stripReadabilityVerdict(e.md)) : null,
            converting: false,
            error: e.error,
            sha256: e.sha256,
            ocrRevision: e.ocrRevision,
            addedAt: e.addedAt,
            // Still waiting for the user's answer: a reload must not reveal
            // text they were never shown (SPEC-090 § Low-quality images).
            unconfirmed: e.unconfirmed,
            reRecognizeCount: e.reRecognizeCount,
          }));
          setImages(entries);
          // The image reader's home is the shelf: land there rather than on
          // the last image that was open, unless a dashboard tile deep-links
          // directly to a specific image (`?image=<id>`).
          const requestedImageId = new URLSearchParams(window.location.search).get('image');
          const requested = requestedImageId
            ? entries.find((entry) => entry.id === requestedImageId)
            : undefined;
          setCurrentId(requested?.id ?? null);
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
        ocrRevision: e.ocrRevision,
        addedAt: e.addedAt,
        unconfirmed: e.unconfirmed,
        reRecognizeCount: e.reRecognizeCount,
        // The shelf key must survive a reload: without it the entry is
        // re-keyed by re-encoding its picture, which gives different bytes and
        // so a different sha256, and its own shelf row reappears as an
        // online-only duplicate (SPEC-090 § Online-only images).
        ...(e.sha256 ? { sha256: e.sha256 } : {}),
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

  /** Ids with a shelf upload (first attempt or retry) in flight. The failed
   *  marker is hidden while a sync is running, so a slow upload is never
   *  mistaken for a failure. */
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());

  /**
   * Put an OCR'd image on the account's shelf (SPEC-130): the bytes are the
   * downscaled copy the reader displays, and the OCR text rides the row so
   * another device does not pay for `/vision` again. Failure is non-fatal — the
   * image stays in this device's gallery.
   */
  const syncEntry = useCallback((
    id: string,
    payload: string,
    title: string,
    md: string,
    knownSha256?: string,
  ) => {
    log(`image reader OCR: syncing ${knownSha256 ? `metadata only (known sha ${knownSha256.slice(0, 12)})` : 'a new upload'}`);
    setRetryingIds((prev) => new Set(prev).add(id));
    void shelf.syncImage({
      payloadDataUrl: payload,
      l2: l2.code,
      title,
      ocrMarkdown: md,
      // An image that already has a shelf row (downloaded from the shelf, or
      // uploaded before) must not be uploaded again: the re-encoded payload
      // would hash differently and create a duplicate row.
      knownSha256,
    }).then((synced) => {
      if (!synced.ok) {
        epubLog(`image reader: not synced (${synced.error ?? 'unknown'})`);
        // Say so, and say it once: the strip alone never explains itself
        // (SPEC-130 § Upload failed).
        setImages((prev) => prev.map((im) => (im.id === id ? { ...im, syncError: true } : im)));
        setNotice(t('msg.sync_failed'));
        return;
      }
      if (synced.sha256) {
        // Remember the shelf key so the reader can tell which shelf items are
        // already in this device's gallery (it shows the rest as cloud cards).
        setImages((prev) => prev.map((im) => (
          im.id === id ? { ...im, sha256: synced.sha256, syncError: false } : im
        )));
      }
    }).finally(() => {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    });
  }, [l2.code, shelf]);

  /**
   * Upload an image that never reached the shelf (SPEC-090 § Not synced).
   *
   * The badge is driven by the shelf list, so a retry is a real upload: no
   * `knownSha256` is passed, because that path only refreshes an existing row's
   * metadata and would leave the image local forever.
   */
  const retryImageSync = useCallback(async (entry: ImageEntry) => {
    if (!isImageUnsynced(entry.sha256, shelf.items)) return;
    if (!entry.dataUrl) return;
    // A retry the user asked for is not part of the automatic budget.
    autoAttemptsRef.current[entry.id] = 0;
    setRetryingIds((prev) => new Set(prev).add(entry.id));
    try {
      log(`image reader: retry sync "${entry.name}" sha=${entry.sha256?.slice(0, 12) ?? '(none)'}`);
      const payload = await downscaleImage(entry.dataUrl);
      syncEntry(entry.id, payload, entry.title ?? entry.name, entry.md ?? '');
    } catch (err) {
      epubLog(`image reader: retry sync failed for "${entry.name}": ${errMsg(err)}`);
      setNotice(t('msg.sync_failed'));
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
    }
  }, [shelf.items, syncEntry, t]);

  /** Run the vision OCR for an image entry (idempotent; no-op if already
   *  OCR'd). Takes the entry directly so a fresh add/paste can OCR immediately
   *  without waiting for the images ref to catch up, and so the error state's
   *  Retry button can re-run the failed image without a re-selection. */
  const runOcr = useCallback(async (entry: ImageEntry, opts?: { fresh?: boolean }) => {
    // Text from an older prompt revision is not shown: the current rules would
    // not produce it (the pre-L2-only result holds every language in the
    // image), so it is re-read rather than displayed (SPEC-090 § Cache).
    if (!entry || entry.converting) return;
    if (!opts?.fresh && hasCurrentText(entry)) return;
    const { id } = entry;
    if (ocrInFlight.current.has(id)) return;
    ocrInFlight.current.add(id);
    setImages((prev) => prev.map((im) => (
      im.id === id
        ? {
          ...im,
          converting: true,
          error: false,
          ocrFailure: undefined,
        }
        : im
    )));
    epubLog(`image reader OCR start file=${entry.name}`);
    /** Put the image into the failed state, keeping the reason for the UI. */
    const fail = (reason: RecognitionFailure) => {
      setImages((prev) => prev.map((im) => (
        im.id === id ? { ...im, converting: false, error: !hasCurrentText(im), ocrFailure: reason } : im
      )));
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
    try {
      if (browserOffline()) throw new DOMException('Browser is offline', 'OfflineModeError');
      // Downscale + re-encode before /vision to cap token usage.
      const payload = await downscaleImage(entry.dataUrl);
      epubLog(`image reader OCR payload b64=${entry.dataUrl.length}→${payload.length}`);
      if (browserOffline()) throw new DOMException('Browser is offline', 'OfflineModeError');
      const res = await fetch(`${PYTHON_API_URL}/vision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: payload,
          prompt: ocrPrompt,
          // Re-recognize: ask again and replace the cached answer, so the
          // corrected page/image stays corrected on the next open.
          ...(opts?.fresh ? { refresh: true } : {}),
        }),
        signal: controller.signal,
      });
      // Read the body once, as text. A failed request must be reported, never
      // swallowed into empty markdown: `res.ok ? await res.json() : null` used
      // to leave a blank reader with no explanation and nothing to retry
      // (SPEC-090 § A gallery or image that can no longer be read).
      const bodyText = await res.text();
      if (!res.ok) {
        const message = serverMessage(bodyText);
        // non-info-level: the request failed and this status/body line is the
        // only record of why; it is what a failure report needs.
        logerr(`image reader OCR HTTP ${res.status} — ${message || '(no message)'} body=${bodyText.slice(0, 300)}`);
        fail(classifyTextRecognitionError(null, browserOffline()));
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
      if (!md.trim()) {
        // non-info-level: the server answered 200 with nothing usable — a real
        // failure whose body is needed to tell "cached empty" from "model gave up".
        logerr(`image reader OCR empty response body=${bodyText.slice(0, 300)}`);
        fail('failed');
        return;
      }
      // Diagnostics: log the exact prompt sent and the full markdown returned.
      epubLog(`image reader OCR prompt: ${ocrPrompt}`);
      epubLog(`image reader OCR response:\n${md}`);
      const { title, readability, body } = parseImageReaderOcr(md);
      // A title-only OCR (e.g. an image that is just a chapter heading) must
      // still render something: the extracted heading itself becomes the body,
      // otherwise the reader would show a blank page with no error.
      const content = bodyFor(md, title, body);
      // The model's verdict on whether the image could be read at all
      // (SPEC-090 § Low-quality images). No verdict — an older stored result, a
      // non-compliant answer — means "no opinion", never a warning.
      const unclear = readability === 'unclear';
      // Bind newly accepted OCR text to the exact shelf upload bytes before
      // exposing token taps. Keep any previously known shelf identity.
      const captureSha = entry.sha256 ?? (!unclear ? await sha256OfBlob(await (await fetch(payload)).blob()) : undefined);
      epubLog(`image reader OCR md length=${md.length} title=${title ?? '(none)'} readability=${readability ?? '(none)'}`);
      epubLog(`image reader OCR sample: ${content.slice(0, 160).replace(/\n/g, ' ⏎ ')}`);
      log(`image reader OCR: readability=${readability ?? 'missing'} unclear=${unclear}`);
      setImages((prev) => prev.map((im) => (
        im.id === id
          ? {
            ...im,
            title: title ?? im.title,
            md: content,
            blocks: parseMarkdown(content),
            converting: false,
            ocrFailure: undefined,
            ocrRevision: IMAGE_READER_OCR_PROMPT_REVISION,
            sha256: captureSha ?? im.sha256,
            unconfirmed: unclear ? true : undefined,
          }
          : im
      )));
      if (unclear) {
        // Held back: the reader pane shows the pending state and the dialog
        // asks whether to use this text, so nothing is uploaded yet and the
        // text is not shown before the answer.
        log(`image reader OCR: image judged hard to read, asking the user (file=${entry.name})`);
        setConfirmId(id);
        return;
      }
      syncEntry(id, payload, title ?? entry.name, content, entry.sha256);
    } catch (err) {
      const detail = controller.signal.aborted
        ? `Timed out after ${Math.round(OCR_TIMEOUT_MS / 1000)}s`
        : String((err as Error)?.message ?? err).slice(0, 200);
      logerr(`image reader OCR failed: ${detail}`);
      const error = controller.signal.aborted ? new DOMException('Image OCR timed out', 'TimeoutError') : err;
      fail(classifyTextRecognitionError(error, browserOffline()));
    } finally {
      clearTimeout(timer);
      ocrInFlight.current.delete(id);
    }
  }, [l2.code, ocrPrompt, syncEntry]);

  /**
   * Images on the account's shelf that this device does not hold (SPEC-130).
   *
   * The reader is the images' shelf, so an item uploaded from another device has
   * to be reachable here. Matching is by the shelf key (sha256), which older
   * entries lack — they are backfilled once, in the background, by hashing the
   * downscaled copy (the same bytes the shelf stores).
   */
  const [remoteImages, setRemoteImages] = useState<ShelfItem[]>([]);
  const [downloadingSha, setDownloadingSha] = useState<string | null>(null);
  const backfilledRef = useRef(false);

  useEffect(() => {
    // Wait for the shelf: the key has to be matched against what the account
    // actually holds, not guessed from a re-encode.
    if (!initialized || !shelf.loaded) return;
    // Only once per mount, and only for entries that have no key yet.
    if (backfilledRef.current) return;
    const missing = images.filter((im) => !im.sha256 && im.dataUrl);
    if (missing.length === 0) return;
    backfilledRef.current = true;
    const shelfKeys = new Set(shelf.items.filter((item) => item.kind === 'image').map((item) => item.sha256));
    void (async () => {
      for (const entry of missing) {
        try {
          // 1. The stored bytes themselves: an image downloaded from the shelf
          //    IS the shelf copy, so this hash matches its row exactly.
          const own = await sha256OfBlob(await (await fetch(entry.dataUrl)).blob());
          let sha256 = own;
          let via = 'as-is';
          if (!shelfKeys.has(own)) {
            // 2. An image added here is stored as the original; the shelf holds
            //    its downscaled copy, so key it the way the upload did.
            const payload = await downscaleImage(entry.dataUrl);
            sha256 = await sha256OfBlob(await (await fetch(payload)).blob());
            via = 'downscaled';
            if (!shelfKeys.has(sha256)) {
              // Older Web uploads used one preferred encode without a payload
              // ceiling. Match an existing legacy key rather than duplicating
              // its row merely because adaptive compression is now enabled.
              const legacy = await downscaleImage(entry.dataUrl, undefined, undefined, Infinity);
              const legacyKey = await sha256OfBlob(await (await fetch(legacy)).blob());
              if (shelfKeys.has(legacyKey)) { sha256 = legacyKey; via = 'legacy-downscaled'; }
            }
          }
          log(`image reader backfill: ${entry.id} keyed ${sha256.slice(0, 12)} via ${via} (on shelf: ${shelfKeys.has(sha256)})`);
          setImages((prev) => prev.map((im) => (im.id === entry.id ? { ...im, sha256 } : im)));
        } catch (err) {
          epubLog(`image sync: could not key "${entry.name}": ${errMsg(err)}`);
        }
      }
    })();
  }, [initialized, images, shelf.loaded, shelf.items]);

  // Re-derive whenever the gallery or the shelf changes.
  useEffect(() => {
    if (!initialized) return;
    const localKeys = new Set(images.map((im) => im.sha256).filter(Boolean) as string[]);
    const l2Primary = l2.code;
    const remote = remoteShelfItems(shelf.items, localKeys, 'image', l2Primary) as ShelfItem[];
    log(`image reader shelf: ${images.length} local (${localKeys.size} keyed), ${shelf.items.length} on shelf, ${remote.length} online-only`);
    setRemoteImages(remote);
  }, [images, initialized, l2.code, shelf.items]);

  /** Download a shelf image into this device's gallery and open it. */
  const openRemoteImage = useCallback(async (item: ShelfItem, sourceOpen=false) => {
    const openingOwner=ownerRef.current;
    if (downloadingSha) return;
    setDownloadingSha(item.sha256);
    try {
      const { bytes, mime } = await downloadShelfFile(item.sha256, 'image');
      const blob = new Blob([bytes], { type: mime });
      if(sourceOpen){const {sha256OfBlob}=await import('@/lib/shelf-sync');if(await sha256OfBlob(blob)!==item.sha256)throw new Error('Source content mismatch');}
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('could not read the download'));
        reader.readAsDataURL(blob);
      });
      const md = stripReadabilityVerdict(item.ocrMarkdown ?? '');
      const entry: ImageEntry = {
        id: nextId(),
        name: item.title || `${item.sha256.slice(0, 8)}.image`,
        dataUrl,
        title: item.title || undefined,
        md,
        blocks: md ? parseMarkdown(md) : null,
        converting: false,
        sha256: item.sha256,
        // The image's own age, not the download's: the sidebar is chronological.
        addedAt: item.addedAt,
        // The row's text is current-revision text by construction: every upload
        // sends `hasCurrentText(entry) ? entry.md : ''`, so an older prompt's
        // result never reaches a row (SPEC-130 § Image Sync). Without the stamp
        // `hasCurrentText` reads it as stale, so the effect below re-runs
        // /vision for every download — paying twice for text we already have.
        ocrRevision: md ? IMAGE_READER_OCR_PROMPT_REVISION : undefined,
      };
      // The OCR text travels with the shelf row (ADR-0058 decision 8), so a
      // second device reads the image without paying for /vision again. Only an
      // item that never got OCR'd is left to run it.
      if(ownerRef.current!==openingOwner)return;
      if(sourceOpen)setOriginal(!md);
      setImages((prev) => [...prev, entry]);
      setCurrentId(entry.id);
      // A retry that worked must not leave the previous failure's message on
      // screen: it says the download failed, and it no longer has.
      setNotice(null);
      if (!sourceOpen && !original && !md) void runOcr(entry);
      if(sourceOpen&&!md)setNotice(t('msg.saved_source_quote_not_found'));
      epubLog(`image reader: downloaded shelf image ${item.sha256.slice(0, 12)} (${bytes.byteLength} bytes, ocr=${md ? 'synced' : 'missing'})`);
    } catch (err) {
      epubLog(`image reader: shelf image download failed: ${errMsg(err)}`);
      // Not `msg.sync_failed`: that line says the item "stays on this device",
      // which is false for an online-only image this device never held. The
      // download is what failed, and tapping the card again retries it.
      setNotice(t('msg.download_failed'));
    } finally {
      setDownloadingSha(null);
    }
  }, [original, downloadingSha, runOcr, t]);

  /** Retry a failed OCR for the given image, without the user having to pick
   *  the file again (or reselect the thumbnail). The failed entry comes from the
   *  current render, so `runOcr` clears its error state and starts over. */
  const retryOcr = useCallback((entry: ImageEntry) => {
    epubLog(`image reader OCR retry file=${entry.name} reason=${entry.ocrFailure ?? '(none)'}`);
    void runOcr(entry, { fresh: hasCurrentText(entry) });
  }, [runOcr]);

  /** Force a fresh OCR for the image, bypassing the server cache. The budget is
   *  counted per image entry, on this device only (SPEC-090 § Re-recognize). */
  const reRecognizeOcr = useCallback((entry: ImageEntry) => {
    const used = entry.reRecognizeCount ?? 0;
    if (!online || entry.converting || ocrInFlight.current.has(entry.id) || used >= OCR_RERECOGNIZE_LIMIT) {
      log(`image reader re-recognize blocked file=${entry.name} used=${used}`);
      return;
    }
    log(`image reader re-recognize file=${entry.name} used=${used + 1}/${OCR_RERECOGNIZE_LIMIT}`);
    setImages((prev) => prev.map((im) => (
      im.id === entry.id ? { ...im, reRecognizeCount: used + 1 } : im
    )));
    void runOcr(entry, { fresh: true });
  }, [runOcr, online]);

  // After restore, OCR the current image if it has no current result yet.
  useEffect(() => {
    if (!initialized) return;
    const cur = images.find((im) => im.id === currentId);
    if (!original && cur && !hasCurrentText(cur) && !cur.converting && !cur.error) void runOcr(cur);
  }, [original, initialized, currentId, images, runOcr]);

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
    for (const [index, file] of supported.entries()) {
      const id = nextId();
      // `+ index` keeps a multi-file drop in the order it was chosen.
      const entry: ImageEntry = {
        id, name: file.name, dataUrl: '', md: '', blocks: null, converting: false,
        addedAt: Date.now() + index,
      };
      newEntries.push(entry);
      const p = readAsDataUrl(file).then((dataUrl) => {
        entry.dataUrl = dataUrl;
      });


      pending.push(p);
    }
    setNotice(null);
    // allSettled, not all: a file that can no longer be read (it was moved or
    // deleted between the drop and the read) must not discard the whole batch.
    void Promise.allSettled(pending).then(async (results) => {
      const usable = newEntries.filter((e) => e.dataUrl);
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0) {
        epubStorageErr(`image reader: ${failed} of ${supported.length} file(s) could not be read`);
      }
      if (usable.length === 0) {
        setNotice(failed > 0 ? t('msg.failed_to_load_images') : null);
        return;
      }

      // Admit or refuse each image **before** it enters the gallery (SPEC-130 §
      // States, revised 2026-12-09): an over-limit or too-large image is refused
      // with its reason instead of becoming an unsynced card. Only a failed
      // upload may stay local.
      const admitted: ImageEntry[] = [];
      let tooLarge = 0;
      let overLimit = 0;
      for (const entry of usable) {
        try {
          const payload = await downscaleImage(entry.dataUrl);
          const blob = await (await fetch(payload)).blob();
          const sha256 = await sha256OfBlob(blob);
          const items = shelf.items;
          const alreadyOnShelf = items.some((it) => it.kind === 'image' && it.sha256 === sha256);
          const shelfCount = items.filter(
            (it) => it.kind === 'image' && (!it.l2 || it.l2 === l2.code),
          ).length;
          // Local images that never reached the shelf still count: they are meant
          // to be shelf rows, and a failed upload keeps its place (SPEC-130).
          const unsyncedLocal = imagesRef.current.filter(
            (im) => !im.sha256 || !items.some((it) => it.kind === 'image' && it.sha256 === im.sha256),
          ).length;
          const verdict = admitImage({
            bytes: blob.size,
            alreadyOnShelf,
            countedForLanguage: shelfCount + unsyncedLocal,
            limit: shelf.limit || FREE_SHELF_PER_LANGUAGE,
          });
          if (!verdict.ok) {
            if (verdict.reason === 'too_large') tooLarge++;
            else overLimit++;
            log('image reader: refused on add', { name: entry.name, reason: verdict.reason, bytes: blob.size });
            continue;
          }
          admitted.push(entry);
        } catch (err) {
          // A measurement failure must not throw the image away.
          logwarn('image reader: could not measure an added image', { name: entry.name, err: errMsg(err) });
          admitted.push(entry);
        }
      }

      const notices: string[] = [];
      if (failed > 0) notices.push(t('msg.failed_to_load_images'));
      if (tooLarge > 0) notices.push(t('msg.sync_shelf_reason_size', { size: Math.round(IMAGE_SYNC_MAX_BYTES / (1024 * 1024)) }));
      if (overLimit > 0) notices.push(t('msg.sync_shelf_reason_limit'));
      setNotice(notices.length > 0 ? notices.join(' · ') : null);
      if (admitted.length === 0) return;

      setImages((prev) => [...prev, ...admitted]);
      // Open the first newly added image by default and kick off its OCR.
      const first = admitted[0];
      if (first) {
        setCurrentId(first.id);
        void runOcr(first);
      }
    });
  }, [runOcr, t, shelf.items, shelf.limit, l2.code]);

  // Incoming image from the web reader's image action dialog:
  // `/image-reader?url=<encoded image url>`. Wait for the gallery restore so
  // addFiles cannot be overwritten by the initial load. The proxy supplies
  // remote image bytes without CORS, with a direct fetch fallback.
  const incomingImageRef = useRef(false);
  useEffect(() => {
    if (!initialized || incomingImageRef.current) return;
    const imageUrl = new URLSearchParams(window.location.search).get('url');
    if (!imageUrl) return;
    incomingImageRef.current = true;
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch { /* keep URL if history cannot be rewritten */ }
    void (async () => {
      try {
        let blob: Blob | null = null;
        if (/^https?:\/\//i.test(imageUrl)) {
          try {
            const proxy = await fetch(`${PYTHON_API_URL}/proxy?url=${encodeURIComponent(imageUrl)}`);
            if (proxy.ok) blob = await proxy.blob();
          } catch { /* try the direct image URL next */ }
        }
        if (!blob) {
          const direct = await fetch(imageUrl);
          if (!direct.ok) throw new Error(`HTTP ${direct.status}`);
          blob = await direct.blob();
        }
        if (!blob.type.startsWith('image/')) {
          throw new Error(`not an image: ${blob.type || 'unknown'}`);
        }
        let name = 'image';
        try {
          const u = new URL(imageUrl, window.location.href);
          name = decodeURIComponent(u.pathname.split('/').pop() || 'image') || 'image';
        } catch { /* keep generic name */ }
        addFiles([new File([blob], name, { type: blob.type })]);
      } catch (err) {
        setNotice(t('msg.failed_to_load_images'));
        logwarn('image reader: could not import incoming image URL', { err: errMsg(err) });
      }
    })();
  }, [initialized, addFiles, t]);

  // Dashboard handoff (SPEC-146): files picked/dropped from the empty widget
  // wait in IndexedDB until this screen mounts, then enter the same addFiles
  // pipeline as the page's own picker/drop (validation, shelf admission, OCR).
  const stagedHandledRef = useRef(false);
  useEffect(() => {
    if (!initialized || stagedHandledRef.current) return;
    stagedHandledRef.current = true;
    void takeStagedImageFiles(l2.code)
      .then((staged) => {
        if (staged.length === 0) return;
        const files: File[] = [];
        for (const item of staged) {
          try {
            const [, base64 = ''] = item.dataUrl.split(',');
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            files.push(new File([bytes], item.name || 'image', {
              type: item.type || 'image/jpeg',
              lastModified: item.lastModified,
            }));
          } catch {
            /* skip an unreadable handoff and keep the rest */
          }
        }
        if (files.length > 0) addFiles(files);
      })
      .catch((err) => {
        logwarn('image reader: dashboard image handoff could not be read', { err: errMsg(err) });
      });
  }, [addFiles, initialized, l2.code]);

  /** Switch the current image; lazily OCR it if it hasn't been read yet. */
  /** Set when the user chooses an image, so the account's last-opened image does
   *  not override a deliberate pick later in the same visit. */
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Tell the account which image is open (SPEC-090 § The open image follows the
   * account). Only images already on the shelf have a row to touch; a local-only
   * image has none. Debounced — clicking through the rail should not POST each.
   */
  const touchSelection = useCallback((entry: ImageEntry | undefined) => {
    if (!entry?.sha256 || isImageUnsynced(entry.sha256, shelf.items)) return;
    if (touchTimerRef.current) clearTimeout(touchTimerRef.current);
    touchTimerRef.current = setTimeout(() => {
      touchTimerRef.current = null;
      log('image reader: touch last-opened', { sha256: entry.sha256?.slice(0, 12) });
      void touchShelfItem(entry.sha256!, 'image');
    }, 700);
  }, [shelf.items]);

  const selectImage = useCallback((id: string) => {
    setCurrentId(id);
    // A notice describes the last thing that happened, so it must not survive
    // the next choice: a leftover "Couldn't sync this item" read as if opening
    // the image just picked had failed (mobile does the same).
    setNotice(null);
    const entry = imagesRef.current.find((im) => im.id === id);
    if (entry) touchSelection(entry);
    if (!original && entry && !hasCurrentText(entry) && !entry.converting) {
      void runOcr(entry);
    }
  }, [original, runOcr, touchSelection]);

  useEffect(() => () => {
    if (touchTimerRef.current) clearTimeout(touchTimerRef.current);
  }, []);

  // SPEC-146: match a cloud preview against this account's current-L2 shelf
  // before sending the request through the same handler as a shelf-card click.
  const handledDashboardCloudImage = useRef<string | null>(null);
  useEffect(() => {
    if (!initialized || !shelf.accountLoaded || downloadingSha) return;
    const sha256 = dashboardShelfImageSha(new URLSearchParams(window.location.search).get('image'));
    if (!sha256) return;
    const shelfL2 = baseCode(l2.code);
    const key = `${shelfL2}:${sha256}`;
    if (handledDashboardCloudImage.current === key) return;
    const item = firstDashboardShelfImage(shelf.items, shelfL2, sha256);
    if (!item) return;
    handledDashboardCloudImage.current = key;
    const local = images.find((entry) => entry.sha256 === sha256);
    if (local) selectImage(local.id);
    else void openRemoteImage(item);
  }, [initialized, shelf.accountLoaded, shelf.items, downloadingSha, l2.code, images,
    selectImage, openRemoteImage]);

  const sourceHandled=useRef(false);
  useEffect(()=>{
    if(!initialized||sessionStatus==='loading'||sourceHandled.current)return;
    const token=new URLSearchParams(window.location.search).get('sourceIntent');
    if(!token)return;sourceHandled.current=true;
    const intent=consumeSourceIntent(token,owner,'image');if(!intent)return;
    setSourceIntent(intent);
    void (async()=>{
      const resolved=await resolveWebInternal(intent.context,l2.code,owner);
      if(!resolved||ownerRef.current!==owner){setNotice(t('msg.saved_source_unavailable'));return;}
      // Prefer recognized cached text and do not re-run OCR on the entire gallery.
      if(!resolved.cloudOnly){const entry=imagesRef.current.find(i=>i.id===resolved.id);if(!entry){setNotice(t('msg.saved_source_unavailable'));return;}setOriginal(!hasCurrentText(entry));setCurrentId(entry.id);if(!hasCurrentText(entry))setNotice(t('msg.saved_source_quote_not_found'));return;}
      const {listShelf}=await import('@/lib/shelf-sync');
      const rows=await listShelf('image');
      const row=rows.items.find(i=>i.sha256===resolved.sha256&&i.kind==='image');
      if(row&&ownerRef.current===owner)await openRemoteImage(row,true);
    })().catch(()=>{if(ownerRef.current===owner)setNotice(t('msg.download_failed'));});
  },[initialized,sessionStatus,owner,l2.code,selectImage,openRemoteImage,t]);

  /**
   * Retry a failed upload automatically (SPEC-130 § Import: "retries on next
   * open and when the app next has a connection"). The strip is a last resort,
   * not the only way back. Throttled so a shelf refresh cannot loop.
   */
  const lastAutoRetryRef = useRef(0);
  /** Automatic attempts per entry, this session. Manual retries reset it. */
  const autoAttemptsRef = useRef<Record<string, number>>({});
  const autoRetryUnsynced = useCallback(async () => {
    if (Date.now() - lastAutoRetryRef.current < 60_000) return;
    lastAutoRetryRef.current = Date.now();
    for (const entry of imagesRef.current) {
      if (!entry.md || entry.converting || retryingIds.has(entry.id)) continue;
      // The shelf list is the truth: a key only proves the hash, not an upload.
      if (!isImageUnsynced(entry.sha256, shelf.items)) continue;
      const attempts = autoAttemptsRef.current[entry.id] ?? 0;
      // Bounded: a store that is down for good must not become a hot loop. The
      // icon stays, so the user can still retry by hand.
      if (attempts >= 3) {
        log('image reader: auto-retry gave up', { name: entry.name, attempts });
        continue;
      }
      autoAttemptsRef.current[entry.id] = attempts + 1;
      log('image reader: auto-retry sync', { name: entry.name, attempt: attempts + 1 });
      await retryImageSync(entry);
    }
  }, [retryImageSync, shelf.items]);

  useEffect(() => {
    if (!initialized || shelf.loading || shelf.items.length === 0) return;
    void autoRetryUnsynced();
  }, [initialized, shelf.loading, shelf.items.length, autoRetryUnsynced]);

  useEffect(() => {
    const onOnline = () => { void autoRetryUnsynced(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [autoRetryUnsynced]);

  /** Triggered by window paste (Ctrl/Cmd+V) — read image from the clipboard. */
  const handlePaste = useCallback((e: ClipboardEvent) => {
    const files = imageFilesFromClipboard(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    log(`image reader paste: image via paste-event (${files.length} file(s)) ${clipboardPayloadShape(e.clipboardData)}`);
    addFiles(files);
  }, [addFiles]);

  /**
   * Paste button. Tries the Clipboard API (reliable on desktop Chromium,
   * Android Chrome and desktop Safari), then an image embedded as a `data:`
   * URL in an HTML payload. When neither yields an image it opens the paste
   * box, which is the route that works where `navigator.clipboard.read()`
   * cannot read an image (iOS Safari — see `pasteIntoBox`).
   */
  const pasteFromButton = useCallback(async () => {
    const files = await readClipboardImages(navigator.clipboard, log, logerr);
    if (files.length) {
      setPasteTargetOpen(false);
      addFiles(files);
      return;
    }
    setPasteTargetEmpty(false);
    setPasteTargetOpen(true);
    // Focus while the click's user activation is still current, so iOS opens
    // the keyboard for the box (a later programmatic focus is not a gesture and
    // would leave the box without a caret — and no caret means no Paste item).
    requestAnimationFrame(() => pasteBoxRef.current?.focus());
  }, [addFiles]);

  /** Empty the paste box so a second paste shows only its own image. */
  const resetPasteBox = useCallback(() => {
    if (pasteBoxRef.current) pasteBoxRef.current.replaceChildren();
  }, []);

  /** Close the inline paste panel and drop anything it still holds. */
  const closePasteBox = useCallback(() => {
    log('image reader paste box: closed');
    setPasteTargetOpen(false);
    setPasteTargetEmpty(false);
    resetPasteBox();
  }, [resetPasteBox]);

  /**
   * Paste into the inline paste panel — the route that works on iOS Safari,
   * where `navigator.clipboard.read()` never returns an image.
   *
   * The box must be **richly editable** (`contentEditable`, not a
   * `<textarea>`): WebKit's `supportedPasteboardTypesForCurrentSelection`
   * returns the rich types — which include `UIPasteboardTypeListImage` — only
   * when `isContentRichlyEditable`, and returns `nil` when the element has no
   * selection at all (no caret). That nil is why a long-press on an unfocused
   * box shows the page's selection menu (Copy / Look Up / Translate) with no
   * Paste item, rather than the edit menu. The Paste button focuses the box
   * inside its click handler, and the user **taps** it instead of long-pressing.
   *
   * The panel is deliberately inline rather than a modal dialog: as a dialog,
   * Radix's outside-tap dismissal closed it on the first touch (see the panel's
   * own comment), destroying the edit menu the box exists to receive.
   *
   * On iOS the image usually arrives as an `<img>` WebKit inserts into the box
   * (its `src` is a `blob:` URL since WebKit bug 176986 — it used to be an
   * unreadable `webkit-fake-url`), not as a file on the event, so the default
   * must be left alone for that insertion to happen and the element read on
   * the next task.
   */
  const pasteIntoBox = useCallback((e: ReactClipboardEvent<HTMLDivElement>) => {
    log(`image reader paste box: ${clipboardPayloadShape(e.clipboardData)}`);
    const files = imageFilesFromClipboard(e.clipboardData);
    if (files.length > 0) {
      // A browser that does hand over the file: take it and do not let the
      // image also be inserted into the box.
      e.preventDefault();
      e.stopPropagation();
      resetPasteBox();
      setPasteTargetEmpty(false);
      setPasteTargetOpen(false);
      log(`image reader paste: image via paste-event (${files.length} file(s))`);
      addFiles(files);
      return;
    }
    // No file on the event: keep the default so WebKit inserts the image, then
    // read the inserted element. (`preventDefault()` here would discard it.)
    e.stopPropagation();
    window.setTimeout(() => {
      const src = pasteBoxRef.current?.querySelector('img')?.getAttribute('src') ?? null;
      resetPasteBox();
      if (!src) {
        log('image reader paste: box received no image element');
        setPasteTargetEmpty(true);
        return;
      }
      void imageFileFromSrc(src, log).then((file) => {
        if (!file) {
          log('image reader paste: the inserted image could not be read back');
          setPasteTargetEmpty(true);
          return;
        }
        log(`image reader paste: image via inserted <img> (${file.type})`);
        setPasteTargetEmpty(false);
        setPasteTargetOpen(false);
        addFiles([file]);
      });
    }, 0);
  }, [addFiles, resetPasteBox]);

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

  const translationOwner=useTranslationOwner();
  const handlePageTranslate = useCallback(async (texts: string[],signal?:AbortSignal) => {
    try {
      const { byKey } = await translateTextsKeyed(texts, l1.code, l2.code,translationOwner,signal);
      return byKey;
    } catch {
      return {};
    }
  }, [l1.code, l2.code,translationOwner]);

  // Saved-word context title: prefer the LLM title, then the file name.
  const ctx: Partial<SavedWordContext> = webFileContext({kind:'image',title:current?.title||current?.name||t('title.image_reader'),
    id:current?.id??'',fileName:current?.name,sha256:current?.sha256,owner,
    ownedOnShelf:shelf.items.some(i=>i.sha256===current?.sha256&&i.kind==='image'),location:{kind:'image'}});


  /**
   * Remove an image from the account's shelf (every device), keeping this
   * device's gallery untouched. A shelf failure is reported, never swallowed:
   * the cloud card stays, which is the honest state.
   */
  const removeFromShelf = useCallback(async (sha256: string) => {
    const item = shelf.items.find((it) => it.kind === 'image' && it.sha256 === sha256);
    if (!item) {
      log(`image reader remove: ${sha256.slice(0, 12)} is not on the shelf (nothing to delete)`);
      return;
    }
    try {
      await shelf.removeItem(item);
      log(`image reader remove: deleted shelf image ${sha256.slice(0, 12)}`);
    } catch (err) {
      // non-info-level: a failed server delete leaves the image on the account; the status is the only record of why.
      logerr(`image reader remove: shelf delete failed for ${sha256.slice(0, 12)} — ${errMsg(err)}`);
      setNotice(t('msg.sync_failed'));
    }
  }, [shelf, t]);

  /** Remove an online-only image without downloading it first. */
  const removeRemoteImage = useCallback((item: ShelfItem) => {
    log(`image reader remove: online-only image ${item.sha256.slice(0, 12)}`);
    void removeFromShelf(item.sha256);
  }, [removeFromShelf]);

  /** Remove a gallery image. One that is on the shelf is deleted there too:
   *  leaving the row would bring the image straight back as an online-only
   *  card (SPEC-090 § Online-only images). */
  const removeImage = useCallback((id: string) => {
    const entry = imagesRef.current.find((im) => im.id === id);
    log(`image reader remove: gallery image ${id} (shelf key ${entry?.sha256?.slice(0, 12) ?? 'none'})`);
    setImages((prev) => {
      const next = prev.filter((im) => im.id !== id);
      if (currentId === id) setCurrentId(next[0]?.id ?? null);
      return next;
    });
    if (entry?.sha256) void removeFromShelf(entry.sha256);
  }, [currentId, removeFromShelf]);

  /**
   * Accept text the model judged hard to read (SPEC-090 § Low-quality images):
   * the transcription is shown, and only now is the image uploaded to the shelf —
   * a rejected image never leaves a shelf row behind.
   */
  const acceptLowQuality = useCallback(async (entry: ImageEntry) => {
    log(`image reader low-quality: user accepted "${entry.name}"`);
    setConfirmId(null);
    const reveal = (sha256?: string) => setImages((prev) => prev.map((im) => (
      im.id === entry.id ? { ...im, sha256: sha256 ?? im.sha256, unconfirmed: undefined } : im
    )));
    try {
      const payload = await downscaleImage(entry.dataUrl);
      reveal(entry.sha256 ?? await sha256OfBlob(await (await fetch(payload)).blob()));
      syncEntry(entry.id, payload, entry.title || entry.name, entry.md, entry.sha256);
    } catch (err) {
      reveal(entry.sha256);
      epubLog(`image reader low-quality: could not re-encode "${entry.name}": ${errMsg(err)}`);
    }
  }, [syncEntry]);

  /** Reject it: the image leaves the gallery with the text. */
  const cancelUnconfirmed = useCallback((entry: ImageEntry) => {
    log(`image reader low-quality: user cancelled "${entry.name}"`);
    setConfirmId(null);
    removeImage(entry.id);
  }, [removeImage]);

  // The empty and populated shelves share the book-style upload control.
  const formats = imageUploadFormats(typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) &&
        (navigator.maxTouchPoints > 1 || (/Safari/.test(navigator.userAgent) &&
          !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent))))));
  const uploadCard = (compact: boolean) => (
    <div
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      className={`flex ${compact ? 'h-full w-full gap-2 p-3' : 'flex-1 gap-4 p-8'} flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition-colors ${dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/30'}`}
    >
      <Upload className={`${compact ? 'h-6 w-6' : 'h-9 w-9'} text-primary`} aria-hidden="true" />
      <p className="text-sm font-semibold text-foreground">{t('msg.image_upload_drop')}</p>
      <div dir="ltr" className="flex flex-wrap justify-center gap-1">
        {formats.map(format => <span key={format} className="rounded-md border border-border bg-muted/30 px-1.5 py-0.5 text-xs text-foreground">{format}</span>)}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
          <ImageIcon className="h-4 w-4" />{t('action.browse')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => void pasteFromButton()}>
          <Clipboard className="h-4 w-4" />{t('action.paste')}
        </Button>
      </div>
      {pasteShortcut && <p className="text-xs text-muted-foreground">{t('msg.image_paste_shortcut', { shortcut: pasteShortcut })}</p>}
    </div>
  );
  const dropZone = uploadCard(false);
  const addTile = uploadCard(true);

  // Loaded state: OCR'd reader (main) + right collapsible thumbnail sidebar.
  //
  // The sidebar is also the images' *shelf* (SPEC-130), so it has to render when
  // this device holds nothing but the account does — otherwise the cloud cards
  // are unreachable on a fresh device, which is exactly when they matter.
  // No image selected (and none being fetched): the main pane offers the same
  // drop / select / paste placeholder as an empty reader (SPEC-090 § Empty state).
  const showDropZone = !current && !downloadingSha;

  /**
   * One chronological list for the image shelf: the local copies and the
   * account's online-only images interleaved, newest at the bottom (SPEC-090
   * § Shelf).
   */
  const shelfRows = useMemo(() => {
    const shelfBySha = new Map(
      shelf.items.filter((it) => it.kind === 'image').map((it) => [it.sha256, it] as const),
    );
    const rows: Array<{
      key: string;
      addedAt: number;
      local?: ImageEntry;
      remote?: ShelfItem;
    }> = [
      ...images.map((im) => ({
        key: `local:${im.id}`,
        // A legacy entry has no stamp of its own; its shelf row does, and it is
        // the same image, so use that rather than treating it as the newest.
        addedAt: im.addedAt ?? (im.sha256 ? shelfBySha.get(im.sha256)?.addedAt : undefined) ?? 0,
        local: im,
      })),
      ...remoteImages.map((item) => ({
        key: `remote:${item.sha256}`,
        addedAt: item.addedAt ?? 0,
        remote: item,
      })),
    ];
    return sortByAddedAt(rows, (row) => row.addedAt);
  }, [images, remoteImages, shelf.items]);
  const sourceIndex = shelfRows.findIndex(row => row.local?.id === currentId);
  const selectSource = (index: number) => {
    const row = shelfRows[index];
    if (row?.local) selectImage(row.local.id);
    else if (row?.remote) void openRemoteImage(row.remote);
  };
  const imageCarousel = chromeVisible ? (
    <ImageThumbnailBand
      label={t('title.images')}
      images={shelfRows.map(row => ({
        key: row.key,
        title: row.local?.title || row.local?.name || row.remote?.title || t('msg.online_only'),
        src: row.local?.dataUrl,
        sha256: row.remote?.sha256,
        loading: row.local?.converting || (!!downloadingSha && row.remote?.sha256 === downloadingSha),
      }))}
      selectedIndex={sourceIndex}
      onSelect={index => {
        if (index !== sourceIndex) selectSource(index);
        else if (!original) { setOriginal(true); setChromeVisible(false); revealOverlay(); }
      }}
    />
  ) : null;
  const renderTextPanel = (pendingContent?: ReactNode) => (
                <ReaderPanel
                  playback={playback}
                  source={{
                    page: sourceIndex + 1,
                    totalPages: shelfRows.length,
                    select: page => selectSource(page - 1),
                  }}
                  l2={l2}
                  l1={l1}
                  text={pendingContent ? '' : current?.md ?? ''}
                  pendingContent={pendingContent}
                  loading={false}
                  activeTab="read"
                  translating={false}
                  blocks={pendingContent ? null : current?.blocks ?? null}
                  ctx={ctx}
                  savedSourceQuote={sourceIntent && (current?.id===sourceIntent.id||(!!sourceIntent.sha256&&current?.sha256===sourceIntent.sha256))?sourceIntent.context.text:undefined}
                  onTextChange={() => {}}
                  onTabChange={() => {}}
                  onTokenize={() => {}}
                  onFillSample={() => {}}
                  onPageTranslate={handlePageTranslate}
                  onLemmatize={handleLemmatize}
                  hideModeTabs
                  immersive
                  immersiveReserve={{ top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE + IMAGE_THUMBNAIL_BAND_HEIGHT }}
                  hideContents
                  bottomPanel={imageCarousel}
                  chromeVisible={chromeVisible}
                  topOverlay={(
                    <span className="max-w-[85%] truncate text-xs text-muted-foreground">
                      {current?.title || current?.name || t('title.image_reader')}
                    </span>
                  )}
                  pageInfoOverlay={(page, total, isEstimate) => (
                    <span className="text-xs text-muted-foreground">
                      {page}
                      {total > 0 ? ` / ${isEstimate ? '~' : ''}${total}` : ''}
                    </span>
                  )}
                  onReRecognize={() => { if (current) reRecognizeOcr(current); }}
                  reRecognizeDisabled={
                    !current || !online || current.converting
                    || (current?.reRecognizeCount ?? 0) >= OCR_RERECOGNIZE_LIMIT
                  }
                  askAiStorageKey={currentId ? `lp-ask-ai:image:${currentId}` : undefined}
                />
  );
  const shelfWidth = galleryWidth || Math.max(1, Math.min(windowWidth ?? 375, 1280) - 32);
  const shelfLayout = useMemo(() => justifiedImageGalleryLayout(shelfRows.map(row => ({ key: row.key, ratio: galleryRatios[row.key] })), shelfWidth), [shelfRows, galleryRatios, shelfWidth]);
  const shelfByKey = useMemo(() => new Map(shelfRows.map(row => [row.key, row])), [shelfRows]);
  useEffect(() => {
    const element = galleryLayoutRef.current;
    if (!element || readerActive || !shelfRows.length) return;
    const measure = () => { const width = element.clientWidth; if (width > 0) setGalleryWidth(width); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [readerActive, shelfRows.length]);

  /** One ordered justified row tile on the image shelf. */
  const renderShelfTile = (row: {
    key: string;
    local?: ImageEntry;
    remote?: ShelfItem;
  }) => {
    const im = row.local;
    const item = row.remote;
    if (im) {
      return (
        <div
          key={row.key}
          role="button"
          tabIndex={0}
          onClick={() => selectImage(im.id)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            selectImage(im.id);
          }}
          className="group relative block h-full w-full cursor-pointer overflow-hidden rounded-lg border-2 border-border bg-muted/20 transition-colors hover:border-muted-foreground/50"
        >
          {/* Retain the image's original aspect ratio (no forced crop). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={im.dataUrl} alt={im.title || im.name} className="block h-full w-full object-contain" onLoad={event => { const { naturalWidth, naturalHeight } = event.currentTarget; if (naturalWidth > 0 && naturalHeight > 0) recordGalleryRatio(row.key, naturalWidth / naturalHeight); }} />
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
            className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setPreviewId(im.id); }}
            aria-label={t('label.tokenized_text_preview')}
            title={t('label.tokenized_text_preview')}
            className="absolute bottom-1 right-1 rounded-full bg-background/80 p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
          {!im.converting && !retryingIds.has(im.id) && im.md && isImageUnsynced(im.sha256, shelf.items) && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void retryImageSync(im); }}
              aria-label={retryingIds.has(im.id) ? t('msg.syncing') : `${t('msg.sync_failed')} ${t('action.retry')}`}
              title={retryingIds.has(im.id) ? t('msg.syncing') : `${t('msg.sync_failed')} ${t('action.retry')}`}
              className="absolute left-1 top-1 rounded-full bg-black/60 p-1 text-white transition-colors hover:bg-black/80"
            >
              {retryingIds.has(im.id)
                ? <RefreshCw className="h-3 w-3 animate-spin" />
                : <CloudOff className="h-3 w-3" />}
            </button>
          )}
        </div>
      );
    }
    if (item) {
      return (
        <div
          key={row.key}
          role="button"
          tabIndex={0}
          title={item.title || item.sha256.slice(0, 8)}
          onClick={() => void openRemoteImage(item)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            void openRemoteImage(item);
          }}
          className={`group relative block h-full w-full cursor-pointer overflow-hidden rounded-lg border-2 border-dashed bg-muted/40 transition-colors ${
            downloadingSha === item.sha256 ? 'border-primary' : 'border-border hover:border-muted-foreground/50'
          }`}
        >
          <ShelfImageThumb
            sha256={item.sha256}
            fill contain
            onAspectRatio={ratio => recordGalleryRatio(row.key, ratio)}
            alt={item.title || item.sha256.slice(0, 8)}
            overlay={(
              <span
                className="pointer-events-none absolute left-1 top-1 rounded-full bg-black/60 p-1 text-white"
                aria-label={t('msg.online_only')}
                role="img"
                title={t('msg.online_only')}
              >
                <CloudDownload className="h-3 w-3" />
              </span>
            )}
            fallback={(failed) => (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center">
                <CloudDownload className="h-6 w-6 text-muted-foreground" />
                {failed && (
                  <>
                    <span className="w-full truncate text-xs text-foreground">
                      {item.title || item.sha256.slice(0, 8)}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{t('msg.online_only')}</span>
                  </>
                )}
              </div>
            )}
          />
          {downloadingSha === item.sha256 && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/60">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          )}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); removeRemoteImage(item); }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label={t('action.remove')}
            title={t('action.remove')}
            className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      );
    }
    return null;
  };

  return (
    <div
      className={`relative flex flex-col overflow-hidden ${
        readerActive ? 'h-screen w-full' : 'h-[calc(100vh-57px)]'
      }`}
      onClick={readerActive ? (event) => {
        if (isReaderTapSuppressed()) return;
        if (window.getSelection()?.toString()) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest?.('a, button, input, textarea, select, [contenteditable="true"]')) return;
        toggleChrome();
      } : undefined}
    >
      {imagesFirstEnable[0] && (
        <FirstEnablePrompt
          subject="images"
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
      {!readerActive && (
      <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-4 pt-6 pb-4">
        {/* Shelf title. */}
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-foreground">
          {t('title.image_reader')}
        </h1>
      </div>
      )}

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

      {/*
        Paste panel — the route for a clipboard whose image the Clipboard API
        cannot read (iOS Safari).

        Inline, NOT a modal dialog. As a Radix modal this box was dismissed by
        the dialog's own outside-tap detection the moment it was touched
        (`dismissableLayer.pointerDownOutside`, target outside the box), which
        destroyed the edit menu the user was reaching for — twice. An editable
        that must receive an OS paste gesture should sit in the page flow, with
        no overlay, no focus trap and no outside-tap dismissal to fight.

        The box must be RICHLY editable: WebKit serves image pasteboard types
        only when `isContentRichlyEditable`, and no edit menu at all without a
        selection, so the Paste button focuses it inside the click's user
        activation.
      */}
      {pasteTargetOpen && (
        <div className="mx-auto mb-3 w-full max-w-7xl px-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">{t('action.paste')}</p>
              <button
                type="button"
                onClick={closePasteBox}
                aria-label={t('action.close')}
                title={t('action.close')}
                className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">{t('msg.paste_image_here')}</p>
            <div
              ref={pasteBoxRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-label={t('msg.paste_image_here')}
              tabIndex={0}
              onPaste={pasteIntoBox}
              className="min-h-[6rem] w-full cursor-text overflow-hidden rounded-lg border border-dashed border-border bg-muted/30 p-4 text-xs text-foreground outline-none focus:border-primary [&_img]:max-h-24 [&_img]:max-w-full"
            />
            {pasteTargetEmpty && (
              <p className="mt-2 text-xs text-destructive">{t('msg.no_image_in_clipboard')}</p>
            )}
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  closePasteBox();
                  fileInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5" />
                {t('action.select_images')}
              </button>
            </div>
          </div>
        </div>
      )}

      {!readerActive ? (
        <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col px-4 pb-6">
          {shelf.loading && shelfRows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t('msg.loading')}</span>
            </div>
          ) : shelfRows.length === 0 ? (
            dropZone
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div
                ref={galleryLayoutRef}
                className="relative w-full"
                style={{ height: shelfLayout.height }}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
              >
                {shelfLayout.tiles.map(tile => (
                  <div key={tile.key} className="absolute" style={{ left: tile.x, top: tile.y, width: tile.width, height: tile.height }}>
                    {tile.key === 'upload' ? addTile : renderShelfTile(shelfByKey.get(tile.key)!)}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 w-full flex-1 flex-col">
          {/* OCR result (tokenized text) */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {downloadingSha ? (
              /* An online-only image was selected: it is downloaded
                 automatically and opens as soon as it has arrived. */
              renderTextPanel(<div role="status" className="flex min-h-full flex-1 items-center justify-center gap-2">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                <span className="text-sm text-muted-foreground">{t('msg.loading')}</span>
              </div>)
            ) : showDropZone ? (
              /* Nothing selected: the usual drop / select / paste placeholder. */
              dropZone
            ) : current && current.unconfirmed && !current.converting ? (
              /* The text is read but the model judged the image hard to read:
                 it stays hidden until the user answers (SPEC-090 § Low-quality
                 images). The dialog asks; this panel is what remains after it is
                 dismissed (or after a reload). */
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
                <TriangleAlert className="h-6 w-6 text-muted-foreground" />
                <p className="text-sm text-foreground">{t('msg.image_reader_low_quality_title')}</p>
                <p className="max-w-md text-xs text-muted-foreground">{t('msg.image_reader_low_quality_body')}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cancelUnconfirmed(current)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    {t('action.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void acceptLowQuality(current)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    {t('action.use_anyway')}
                  </button>
                </div>
              </div>
            ) : current ? (
              original ? (
              <OriginalView src={current.dataUrl} alt={current.title || current.name}
                chrome={chromeVisible} overlayShown={overlayShown || chromeVisible}
                page={sourceIndex + 1}
                total={shelfRows.length}
                select={page => selectSource(page - 1)}
                carousel={imageCarousel}
              />
            ) : !hasCurrentText(current) && (current.converting || !current.error) ? (
                renderTextPanel(<div role="status" className="flex min-h-full flex-1 items-center justify-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">{t('msg.recognizing_text')}</span>
                </div>)
              ) : current.error ? (
                renderTextPanel(<TextRecognitionFailure reader="image" reason={online ? current.ocrFailure ?? 'failed' : 'offline'}
                  onRetry={() => retryOcr(current)} onShowOriginal={() => setOriginal(true)} />)
              ) : (
                <>
                {!current.converting && current.ocrFailure && (
                  <TextRecognitionFailure compact reader="image" reason={online ? current.ocrFailure : 'offline'}
                    onRetry={() => retryOcr(current)} onShowOriginal={() => setOriginal(true)} />
                )}
                {renderTextPanel()}
                </>
              )
            ) : null}
            {!original && current?.unconfirmed && !current.converting && imageCarousel}
          </div>

        </div>
      )}

      {readerActive && (
        <>
          <div
            className={`absolute inset-x-0 top-0 z-30 transition-transform duration-300 motion-reduce:transition-none ${
              chromeVisible ? 'translate-y-0' : '-translate-y-full'
            }`}
            inert={!chromeVisible}
            style={{ pointerEvents: chromeVisible ? 'auto' : 'none' }}
          >
            <ReaderChromeProvider immersed={false}>
              <Header />
            </ReaderChromeProvider>
          </div>
          {(original || !current?.error) && <ViewSwitch overlayShown={overlayShown || chromeVisible} revealOverlay={revealOverlay} chromeVisible={chromeVisible} original={original} toggle={() => setOriginal(v => !v)} chromeInset={closeRightMargin} />}
          <div
            className={`absolute z-40 flex items-center gap-2 transition-[transform,opacity] duration-300 motion-reduce:transition-none ${overlayShown || chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100'}`}
            onFocusCapture={revealOverlay}
            style={{ top: (HEADER_HEIGHT - 36) / 2, right: closeRightMargin, transform: chromeVisible ? 'translateY(57px)' : undefined }}
          >
            <Button
              variant="outline"
              className={original ? 'border-input/30 bg-background/30 text-foreground hover:bg-accent/30 hover:text-foreground' : undefined}
              size="sm"
              onClick={toggleChrome}
              aria-expanded={chromeVisible}
              aria-label={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
              title={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
            >
              <PanelTopOpen className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}</span>
            </Button>
            <Button
              variant="outline"
              className={original ? 'border-input/30 bg-background/30 text-foreground hover:bg-accent/30 hover:text-foreground' : undefined}
              size="sm"
              onClick={closeReader}
              aria-label={t('action.close')}
              title={t('action.close')}
            >
              <X className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('action.close')}</span>
            </Button>
          </div>
        </>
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

      {/* Low-quality warning: the model could not read the uploaded image
          cleanly (a thumbnail that never downloaded from iCloud, a blurry photo).
          Shows the image that was actually sent, so the user can see why. */}
      <Dialog open={!!confirmEntry} onOpenChange={(o) => {
        if (o) return;
        const entry = confirmEntry;
        const acted = lowQualityActionRef.current;
        lowQualityActionRef.current = false;
        setConfirmId(null);
        // Dismissing is not a silent "keep" (SPEC-090 § Low-quality images).
        if (!acted && entry) cancelUnconfirmed(entry);
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>{t('msg.image_reader_low_quality_title')}</DialogTitle>
          {confirmEntry && (
            <div className="space-y-3">
              <div className="flex justify-center overflow-hidden rounded-lg border border-border bg-muted/40 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={confirmEntry.dataUrl}
                  alt={confirmEntry.title || confirmEntry.name}
                  className="max-h-48 w-auto object-contain"
                />
              </div>
              <p className="text-sm text-muted-foreground">{t('msg.image_reader_low_quality_body')}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { lowQualityActionRef.current = true; cancelUnconfirmed(confirmEntry); }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  {t('action.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => { lowQualityActionRef.current = true; void acceptLowQuality(confirmEntry); }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  {t('action.use_anyway')}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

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
