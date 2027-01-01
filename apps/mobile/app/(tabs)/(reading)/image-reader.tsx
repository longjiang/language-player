import { useUiMotion } from '@/hooks/use-ui-motion';
import { useStudySurface } from '@/lib/study-time';
import { useMobileLocalHandle } from '@/lib/saved-source-local';
import { bookSource, findSavedQuote, peekSavedSourceIntent, finishSavedSourceIntent, type SourceIntent } from '@/lib/saved-source-navigation';
import { useAuth } from '@/contexts/AuthContext';
import { sha256FileHex } from '@/lib/book-hash';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReaderOverlay, useReaderOverlayForeground } from '@/hooks/use-reader-overlay';
import {
  Animated, View, Text, ScrollView, FlatList, ActivityIndicator, Pressable, Image, Linking, AppState,
  Modal, useWindowDimensions, Platform, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { ImageDropTarget, type ImageDrop } from '@/components/reader/ImageDropTarget';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useEpubPagination } from '@/hooks/use-epub-pagination';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { useSpeech } from '@/hooks/use-speech';
import { useReaderPlayback } from '@langplayer/utils';
import { TextRecognitionError } from '@/components/reader/TextRecognitionError';
import { OfflineModeError } from '@/lib/offline-mode';
import { isRecognitionOffline, restoreRecognitionFailure, shelfOfflineMessage, type RecognitionFailure } from '@/lib/reader-recognition-state';
import { ReaderAskAiSheet } from '@/components/reader/ReaderAskAiSheet';
import { Header } from '@/components/layout/Header';
import { ReaderChromeProvider, useReaderChrome } from '@/contexts/ReaderChromeContext';
import { Button, buttonTextClass } from '@/components/ui/button';
import { CONTENT_CONTAINER_WIDTH, READER_DEFAULT_LEADING, readerLeadingPx } from '@/lib/reader-layout';
import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';
import { useReaderTocSearch, ReaderTocSearchOverlays } from '@/components/reader/reader-toc-search';
import { ShelfFirstEnablePrompt, useFirstEnable } from '@/components/reader/ShelfFirstEnablePrompt';
import { ContextMenu } from '@/components/ui/context-menu';
import { READER_ASK_AI_TEXT_PRESETS, baseCode, languageNameFromCode, type ReaderAiContent } from '@langplayer/utils';
import {
  FREE_SHELF_PER_LANGUAGE,
  IMAGE_READER_OCR_PROMPT_REVISION,
  OCR_RERECOGNIZE_LIMIT,
  classifyTextRecognitionError,
  parseImageReaderOcr,
  stripReadabilityVerdict,
  IMAGE_SYNC_MAX_BYTES,
  PRO_SHELF_PER_LANGUAGE,
  imageReaderOcrPrompt,
} from '@langplayer/shared';
import { downscaleImage } from '@/lib/downscale-image';
import {
  loadImageGallery,
  saveImageGallery,
  readImageDataUrl,
  imageFileUri,
  extForMime,
  type PersistedImageGallery,
} from '@/lib/image-reader-store';
import {
  takeDashboardImageAssets,
  subscribeDashboardImageHandoff,
  type PendingImageAsset,
} from '@/lib/image-reader-handoff';
import { downloadShelfFile, sha256Bytes, touchShelfItem } from '@/lib/shelf-sync';
import { getGalleryPreview, discardGalleryPreview, copyGalleryPreviewForOpen } from '@/lib/image-gallery-preview-cache';
import { useShelf } from '@/hooks/use-shelf';
import { admitImage, dashboardShelfImageSha, firstDashboardShelfImage, isImageUnsynced, remoteShelfItems, shelfSurfaceHasContent, sortByAddedAt, justifiedImageGalleryLayout, imageUploadFormats } from '@langplayer/shared';
import type { ShelfItem } from '@langplayer/shared';
import {
  base64ByteLength,
  dataUrlToBytes,
  maxSizeMb,
  parseDataUrl,
  planShelfItems,
  type ShelfCandidate,
  type ShelfRemoval,
} from '@/lib/shelf-plan';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr, logwarn } from '@/lib/logger';
import { subscribeConnectivity } from '@/lib/connectivity';
import { ICON_MUTED, ICON_ON_PRIMARY, ICON_PRIMARY } from '@/lib/theme-colors';
import {
  ImageIcon, Clipboard as ClipboardIcon, X, Camera, Images, FolderOpen, RefreshCw,
  CloudDownload, CloudOff, TriangleAlert, Upload, PanelTopOpen, Maximize2,
} from 'lucide-react-native';
import { OriginalView, ViewSwitch } from '@/components/reader/OriginalView';
import { ZoomableImage } from '@/components/reader/ZoomableImage';
import * as Dialog from '@/components/ui/dialog';

/** One loaded image and its vision-OCR result (lazy, per selection). */
interface ImageEntry {
  id: string;
  name: string;
  /** SHA-256 of the downscaled copy once it is on the shelf (SPEC-130). */
  sha256?: string;
  /** The last upload attempt failed (SPEC-130 § Upload failed). Only this flag
   *  shows the "Not synced" strip: an upload that is merely still in flight must
   *  not look like a failure. */
  syncError?: boolean;
  /** OCR source data URL. Absent once the image's bytes are on disk (a
   *  restored entry): `uri` then holds the `file://` copy and the data URL is
   *  rebuilt from it only when an OCR retry needs one. */
  dataUrl: string | null;
  /** Thumbnail source — a `data:` URL while the image is only in memory, then
   *  the stored `file://` URI (SPEC-090 § Persistence). */
  uri: string;
  /** OCR markdown with the leading `# title` heading stripped. */
  md: string;
  /** Title extracted from the OCR markdown's leading `# heading` (web parity:
   *  apps/web image-reader extractTitle). Null when the OCR had no title. */
  title: string | null;
  converting: boolean;
  /** Stable category only; raw conversion errors are logged, never rendered. */
  recognitionFailure?: RecognitionFailure;
  /** `IMAGE_READER_OCR_PROMPT_REVISION` that produced `md`. Text from an older
   *  prompt holds what the current rules would not produce — the pre-L2-only
   *  result contains every language in the image — so it is re-read instead of
   *  shown (SPEC-090 § Cache). */
  ocrRevision?: number;
  /** Unix ms when the image was added (keeps gallery order stable). */
  addedAt: number;
  /** The model judged this image hard to read: the text is held back until the
   *  user accepts it or cancels (SPEC-090 § Low-quality images). */
  unconfirmed?: boolean;
  /** Forced Re-recognize attempts used for this image on this device. */
  reRecognizeCount?: number;
}

/** True when the entry already holds a result the CURRENT prompt revision would
 *  produce. Older text is treated as absent so it is re-read rather than shown
 *  (SPEC-090 § Cache). */
function hasCurrentText(entry: ImageEntry): boolean {
  return Boolean(entry.md) && entry.ocrRevision === IMAGE_READER_OCR_PROMPT_REVISION;
}

/** How long the gallery is written this long after the last change (an OCR
 *  result landing, a selection, a removal) — one file write per image, not one
 *  per keystroke-level state change. */
const GALLERY_SAVE_DEBOUNCE_MS = 500;

/** Floor between automatic upload retries, so a shelf refresh cannot loop. */
const AUTO_RETRY_INTERVAL_MS = 60_000;

/** Automatic attempts per image per session, then the user retries by hand. */
const MAX_AUTO_SYNC_ATTEMPTS = 3;

let counter = 0;
function nextId(): string {
  counter += 1;
  return `img-${Date.now()}-${counter}`;
}

/** Pull the leading `# <title>` heading out of the OCR markdown as the
 *  image's human-readable title; the rest is the body. Ported from apps/web
 *  image-reader/page.tsx so saved words get the same title on both platforms. */
/** The body to store for an OCR result: the transcription, or the title line
 *  itself when the image held nothing else. */
function bodyFor(md: string, title: string | null, body: string): string {
  if (body.trim()) return body;
  if (title) return `# ${title}`;
  return md;
}

function mimeFor(name: string): string {
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.(gif|webp)$/i.test(name)) return 'image/webp';
  // HEIC/HEIF is what an iPhone/iPad photo picker hands back, and neither the
  // vision API nor <Image> wants it called "webp"; downscaleImage re-encodes it
  // (not a PNG source, so to JPEG) before /vision.
  if (/\.(heic|heif)$/i.test(name)) return 'image/heic';
  return 'image/jpeg';
}

/** Build an ImageEntry from a system picker asset (camera or photo library),
 *  reading the file into a data URL the same way the document-picker path
 *  does. The picker's own `mimeType` wins when it reports one. */
async function entryFromAsset(asset: Pick<ImagePicker.ImagePickerAsset, 'uri' | 'fileName' | 'mimeType'>): Promise<ImageEntry> {
  const base64 = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const name = asset.fileName ?? `photo-${Date.now()}.jpg`;
  const mime = asset.mimeType ?? mimeFor(name);
  const dataUrl = `data:${mime};base64,${base64}`;
  return {
    id: nextId(), name, dataUrl, uri: dataUrl, md: '', title: null, converting: false, addedAt: Date.now(),
  };
}

/** One OCR request must not spin forever. The vision model can take ~30s for a
 *  dense page and the production front end gives up around 100s. */
const OCR_TIMEOUT_MS = 90_000;
/** Same height as the PDF page carousel. */
const IMAGE_THUMBNAIL_BAND_HEIGHT = 112;

/** Preparing the image (temp file + native re-encode) is a separate step from
 *  the request, so the OCR timeout does not cover it: a manipulator that never
 *  settles would leave the image "converting" forever. Bound it. */
const DOWNSCALE_TIMEOUT_MS = 30_000;

/** `downscaleImage` with a hard deadline (see DOWNSCALE_TIMEOUT_MS). */
function downscaleWithTimeout(dataUrl: string, ms: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Object.assign(new Error(`Timed out preparing the image after ${Math.round(ms / 1000)}s`), { name: 'TimeoutError' })),
      ms,
    );
    downscaleImage(dataUrl).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

/** How long the "Select images" sheet is given to finish dismissing before a
 *  picker is presented. iOS drops a presentation that starts while another one
 *  is still in flight, which shows up as "tapping Photo Library / Choose Files
 *  does nothing" (the picker resolves as cancelled without ever appearing). The
 *  camera path never hit this because it awaits the permission prompt first. */
const SOURCE_SHEET_DISMISS_MS = 400;

/** How long the sidebar sheet is given to finish dismissing before the
 *  full-size preview is presented. The sheet is an RN `Modal` presented from
 *  this screen and the preview is a second one; iOS refuses a presentation that
 *  starts while another is still in flight, which would leave the preview
 *  invisible (the tap reads as doing nothing). */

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

/** Aspect ratio a sidebar thumbnail starts at, before its image reports its own.
 *  The sidebar keeps every picture at its real shape (web parity — neither
 *  cropped nor forced to 3:2), so a tall receipt still reads as a tall receipt. */

/**
 * A local gallery image as a sidebar thumbnail: the panel's full width at the
 * image's own aspect ratio. The ratio arrives with the image (`onLoad`), so a
 * picture that never loads simply keeps the 3:2 placeholder box. Deliberately
 * not an accessibility element of its own — the card around it is the button and
 * carries the label.
 */
function SidebarThumb({ uri, onAspectRatio }: { uri: string; onAspectRatio: (ratio: number) => void }) {
  return (
    <Image
      source={{ uri }}
      style={{ width: '100%', height: '100%' }}
      resizeMode="contain"
      onLoad={(event) => {
        const { width, height } = event.nativeEvent.source;
        if (width > 0 && height > 0) onAspectRatio(width / height);
      }}
    />
  );
}

/**
 * The picture of an online-only image from the private preview cache.
 * The bounded cache retains exact bytes but not gallery availability. Until
 * a preview arrives (or if it fails), keep the cloud marker.
 */
function ShelfImageThumb({
  owner, sha256, title, onlineOnlyLabel, onAspectRatio,
}: {
  owner?: string;
  sha256: string;
  /** Shown only when the picture cannot be loaded (offline). */
  title: string;
  onlineOnlyLabel: string;
  onAspectRatio: (ratio: number) => void;
}) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setUri(null); setFailed(false);
    void getGalleryPreview(owner, sha256).then(
      (url) => { if (!cancelled) { setUri(url); setFailed(!url); } },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [owner,sha256]);
  if (uri && !failed) {
    return (
      <View className="h-full w-full">
        <Image
          source={{ uri }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="contain"
          onLoad={(event) => {
            const { width, height } = event.nativeEvent.source;
            if (width > 0 && height > 0) onAspectRatio(width / height);
          }}
          onError={() => {
            if(owner)void discardGalleryPreview(owner,sha256);
            setFailed(true);
          }}
        />
        {/* Online-only marker: the picture says what it is, so only a small
            icon on a dark scrim (legible on any image). */}
        <View
          pointerEvents="none"
          className="absolute left-1 top-1 rounded-full bg-black/60 p-0.5"
          accessibilityLabel={onlineOnlyLabel}
        >
          <CloudDownload size={10} color={ICON_ON_PRIMARY} />
        </View>
      </View>
    );
  }
  // No picture: a cloud while it loads. When it cannot be loaded (offline, an
  // expired URL) the card says what it is in words.
  return (
    <View className="h-full w-full items-center justify-center gap-0.5 px-2">
      <CloudDownload size={failed ? 16 : 20} color={ICON_MUTED} />
      {failed && (
        <>
          <Text numberOfLines={1} className="text-center text-[10px] text-foreground">{title}</Text>
          <Text numberOfLines={1} className="text-center text-[9px] text-muted-foreground">{onlineOnlyLabel}</Text>
        </>
      )}
    </View>
  );
}

export default function ImageReaderScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const { display, tokenizedText, updateDisplay, getL2, updateL2 } = useSettingsContext();
  const t = useT();
  const latestT = useRef(t);
  latestT.current = t;
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  // Render the new layout before the app-wide settings update finishes.
  const savedTranslation = getL2(l2Lang.code).display.translation;
  const [showTranslation, previewTranslation] = React.useOptimistic(savedTranslation);
  const { isMd } = useResponsive();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [galleryWidth, setGalleryWidth] = useState(0);
  const [galleryRatios, setGalleryRatios] = useState<Record<string, number>>({});
  const recordGalleryRatio = useCallback((key: string, ratio: number) => {
    if (Number.isFinite(ratio) && ratio > 0) setGalleryRatios(prev => prev[key] === ratio ? prev : { ...prev, [key]: ratio });
  }, []);
  const { setImmersed } = useReaderChrome();
  // The account's shelf (SPEC-130): images are uploaded as the downscaled OCR
  // copy, with the OCR markdown, so another device does not pay for /vision.
  const shelf = useShelf();
  const { user }=useAuth();
  const ownerRef=useRef(user?.id);ownerRef.current=user?.id;
  const [sourceTarget,setSourceTarget]=useState<SourceIntent|null>(null);
  const sourceStarted=useRef<string|null>(null);
  const sourceHandled=useRef<string|null>(null);
  const { savedSource }=useLocalSearchParams<{savedSource?:string}>();
  const imagesFirstEnable = useFirstEnable('images');
  /** Latest shelf handle for `runOcr`, whose identity must stay stable (the
   *  gallery-restore effect depends on it). */
  const shelfRef = useRef(shelf);
  useEffect(() => { shelfRef.current = shelf; }, [shelf]);

  const [images, setImages] = useState<ImageEntry[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  /** Id of the image whose full-size preview is open. Only the image being read
   *  can be previewed (tapping another thumbnail selects it — web parity). */
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Immersive reader chrome: hidden by default, toggled by tapping blank space. */
  const [original, setOriginal] = useState(false);
  const readerSpeech = useSpeech(undefined,true);
  const playback = useReaderPlayback(readerSpeech.speak, readerSpeech.stop, l2Lang.code);
  const closePlayback = playback.close;
  useEffect(() => { if (original || !currentId) closePlayback(); }, [original, currentId, closePlayback]);
  useFocusEffect(useCallback(() => () => closePlayback(), [closePlayback]));
  const [chromeVisible, setChromeVisible] = useState(false);
  const topChromeTranslateY = useUiMotion(-160, chromeVisible ? 0 : -160, 250, { curve: 'native' });
  const chromeActionShift = topChromeTranslateY.interpolate({ inputRange: [-160, 0], outputRange: [0, 57] });
  /** Non-offline shelf diagnostic, e.g. `HTTP 413 — file_too_large · uploading
   *  the bytes`. Recognizer failures do not use this notice. */
  const [syncDetail, setSyncDetail] = useState<string | null>(null);
  /** Image waiting for the user's answer about a low-quality warning
   *  (SPEC-090 § Low-quality images). */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  /** Set when the low-quality dialog's own buttons ran, so a dismiss can tell
   *  "the user answered" from "the user swiped the sheet away". */
  const lowQualityActionRef = useRef(false);
  /** Reader "Ask AI" summary chat. */
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');
  const imagesRef = useRef<ImageEntry[]>([]);
  useEffect(() => { imagesRef.current = images; }, [images]);
  const currentIdRef = useRef<string | null>(null);
  useEffect(() => { currentIdRef.current = currentId; }, [currentId]);

  /** The gallery belongs to the L2 the user is reading in (SPEC-090 § The
   *  gallery is per language), so the persisted store is keyed by it. */
  const galleryL2 = baseCode(l2Lang.code);
  /** False until the stored gallery for `galleryL2` has been restored — the
   *  empty initial state must never be written over an existing gallery. */
  const [galleryReady, setGalleryReady] = useState(false);
  const galleryReadyRef = useRef(false);
  /** True once a stored gallery was actually read for this L2. Until then the
   *  empty in-memory gallery is not the user's gallery, and persisting it would
   *  overwrite a valid index (and, before the store's prune guard, its files). */
  const galleryLoadedOkRef = useRef(false);
  /** Key whose gallery currently sits in `images` (a save landing after an L2
   *  switch must not write the new language's gallery under the old one). */
  const galleryKeyRef = useRef(galleryL2);
  const gallerySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const current = useMemo(
    () => images.find((im) => im.id === currentId) ?? null,
    [images, currentId],
  );
  const localSource=useMobileLocalHandle(user?.id,'image',current?.id,current?.addedAt,current?.sha256);
  /** The image reader becomes the immersive reader while an image is open. */
  const readerActive = !!current;
  useStudySurface('reading',l2Lang.code,readerActive);

  useFocusEffect(
    useCallback(() => {
      setImmersed(readerActive);
      return () => setImmersed(false);
    }, [readerActive, setImmersed]),
  );

  useEffect(() => {
    if (!readerActive) { setChromeVisible(false); setOriginal(false); }
  }, [readerActive]);

  // The chromeless "show toolbars" button's right edge follows the reader
  // content column (SPEC-085 §17.2), so it lines up with the action trigger.
  const chromeRightMargin = useMemo(() => {
    const leadingPx = readerLeadingPx(
      tokenizedText.zoom,
      tokenizedText.leading ?? READER_DEFAULT_LEADING,
    );
    return Math.max(leadingPx, (windowWidth - CONTENT_CONTAINER_WIDTH) / 2);
  }, [tokenizedText.zoom, tokenizedText.leading, windowWidth]);

  const overlayForeground = useReaderOverlayForeground();
  const { shown: overlayShown, reveal: revealOverlay, opacity: overlayOpacity } = useReaderOverlay(original ? 'original-image' : undefined, chromeVisible);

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
    if(savedSource){finishSavedSourceIntent(savedSource);router.back();}
  }, [savedSource]);

  /** Ids with an OCR request in flight. The `converting` flag lives in state
   *  (and in the `imagesRef` mirror, which lags a render behind), so a tap on a
   *  thumbnail moments after it was added could otherwise start a second
   *  request for the same image. */
  const ocrInFlight = useRef<Set<string>>(new Set());

  /** OCR a single image (idempotent — no-op if already OCR'd / converting).
   *  `known` lets a caller that just created the entry pass it directly:
   *  `imagesRef` only catches up with `setImages` after the next render, so a
   *  ref lookup from `append` no-ops and the image stays unread until the user
   *  taps its thumbnail. */
  const runOcr = useCallback(async (id: string, known?: ImageEntry, opts?: { fresh?: boolean; retry?: boolean }) => {
    const entry = known ?? imagesRef.current.find((im) => im.id === id);
    // Text from an older prompt revision is not shown: the current rules would
    // not produce it (the pre-L2-only result holds every language in the
    // image), so it is re-read instead of displayed (SPEC-090 § Cache).
    if (!entry || entry.converting) return;
    if (!opts?.fresh && !opts?.retry && hasCurrentText(entry)) return;
    if (ocrInFlight.current.has(id)) return;
    const fail = (kind: RecognitionFailure) => {
      setImages((prev) => prev.map((im) => (
        im.id === id ? { ...im, converting: false, recognitionFailure: kind } : im
      )));
    };
    if (isRecognitionOffline()) {
      fail('offline');
      return;
    }
    ocrInFlight.current.add(id);
    // The language this image belongs to, captured before the request: an OCR
    // pass can outlive an L2 switch, and the shelf row must be tagged with the
    // gallery it actually came from.
    const l2AtStart = galleryKeyRef.current;
    // OCR transcribes only the L2 being read (SPEC-090 § OCR is limited to the
    // L2), named in English so the prompt — and the server-side `/vision` cache
    // key — does not change with the user's interface language.
    const ocrPrompt = imageReaderOcrPrompt(languageNameFromCode(baseCode(l2AtStart)));
    setImages((prev) => prev.map((im) => (
      im.id === id
        ? {
          ...im,
          // Keep prior text until replacement succeeds.
          converting: true,
          recognitionFailure: undefined,
        }
        : im
    )));
    const url = `${PYTHON_API_URL}/vision`;
    log('[image-reader] OCR start', { name: entry.name, url, l2: l2AtStart, prompt: ocrPrompt });
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A restored image only has its stored file, so the OCR payload is rebuilt
      // from it. (The gallery stores the markdown result, so this only happens
      // for an image whose OCR never completed, e.g. it failed before the app
      // was closed.)
      const source = entry.dataUrl ?? await readImageDataUrl(entry.uri);
      if (!source) {
        logerr('[image-reader] OCR failed: stored image could not be read');
        fail('failed');
        return;
      }
      const payload = await downscaleWithTimeout(source, DOWNSCALE_TIMEOUT_MS);
      log(`[image-reader] OCR payload bytes=${payload.length}`);
      if (isRecognitionOffline()) throw new OfflineModeError();
      timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
      const res = await fetch(url, {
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
      // swallowed into empty markdown: that used to leave a blank reader with
      // no explanation (which is how the Release-only OCR failure presented).
      const bodyText = await res.text();
      if (!res.ok) {
        const message = serverMessage(bodyText);
        // non-info-level: the request itself failed and this status/body line is
        // the only record of why; it is what a Release-build report needs.
        logerr(`[image-reader] OCR HTTP ${res.status} — ${message || '(no message)'} body=${bodyText.slice(0, 300)}`);
        fail(classifyTextRecognitionError({ status: res.status }, isRecognitionOffline()));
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
        logerr(`[image-reader] OCR empty response body=${bodyText.slice(0, 300)}`);
        fail('failed');
        return;
      }
      // Diagnostics: log the exact prompt sent and the full markdown returned.
      log('[image-reader] OCR prompt: ' + ocrPrompt);
      log('[image-reader] OCR response:\n' + md);
      const { title, readability, body } = parseImageReaderOcr(md);
      // A title-only OCR (e.g. an image that is just a chapter heading) must
      // still render something: the extracted heading itself becomes the body,
      // otherwise the reader would show a blank page with no error.
      const content = bodyFor(md, title, body);
      // The model's verdict on whether the image could be read at all
      // (SPEC-090 § Low-quality images). No verdict means "no opinion", never a
      // warning.
      const unclear = readability === 'unclear';
      // OCR text is tappable as soon as it is rendered. Bind it to the exact
      // bytes the shelf upload will use, before the asynchronous upload starts.
      // An older/current shelf row keeps its existing identity on re-recognition.
      const captureSha = entry.sha256 ?? (!unclear ? await sha256Bytes(dataUrlToBytes(payload)) : undefined);
      log(`[image-reader] OCR md length=${md.length} title=${title ?? '(none)'} readability=${readability ?? '(none)'}`);
      setImages((prev) => prev.map((im) => (
        im.id === id
          ? {
            ...im,
            md: content,
            title: title ?? im.title,
            converting: false,
            recognitionFailure: undefined,
            ocrRevision: IMAGE_READER_OCR_PROMPT_REVISION,
            sha256: captureSha ?? im.sha256,
            unconfirmed: unclear ? true : undefined,
          }
          : im
      )));
      if (unclear) {
        // Held back: the pane shows the pending state, the dialog asks, and the
        // image is not uploaded until it is accepted.
        log(`[image-reader] OCR: image judged hard to read, asking the user (${entry.name})`);
        setConfirmId(id);
        return;
      }
      // Sync the image to the shelf (SPEC-130 § Image Sync): the bytes are the
      // downscaled copy the reader displays (ADR-0058 decision 8), and the OCR
      // text rides the row so another device does not pay for /vision again.
      // Non-fatal: the image stays in this device's gallery either way.
      log(`[image-reader] OCR: syncing ${entry.sha256 ? `metadata only (known sha ${entry.sha256.slice(0, 12)})` : 'a new upload'}`);
      setRetryingIds((prev) => new Set(prev).add(id));
      void shelfRef.current.syncImage({
        payloadDataUrl: payload,
        l2: l2AtStart,
        title: title ?? entry.name,
        ocrMarkdown: content,
        // An image that already has a shelf row (downloaded from the shelf, or
        // uploaded before) must not be uploaded again: the re-encoded payload
        // would hash differently and create a duplicate row.
        knownSha256: entry.sha256,
      }).then((synced) => {
        if (!synced.ok) {
          log(`[image-reader] not synced (${synced.error ?? 'unknown'})`);
          // Say so, and say it once: the strip alone is easy to miss and never
          // explains itself (SPEC-130 § Upload failed).
          setImages((prev) => prev.map((im) => (
            im.id === id ? { ...im, syncError: true } : im
          )));
          const offlineMessage = shelfOfflineMessage(synced.error, synced.detail);
          setNotice(latestT.current(offlineMessage ?? 'msg.sync_failed'));
          setSyncDetail(offlineMessage ? null : synced.detail ?? null);
          return;
        }
        // The row is up to date: any earlier reason is no longer true.
        setSyncDetail(null);
        if (synced.sha256) {
          // Remember the shelf key so the rail can tell which shelf images this
          // device already holds (it shows the rest as cloud cards).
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
    } catch (err) {
      const timedOut = controller.signal.aborted;
      const detail = timedOut
        ? `Timed out after ${Math.round(OCR_TIMEOUT_MS / 1000)}s`
        : String((err as Error)?.message ?? err).slice(0, 200);
      const kind = classifyTextRecognitionError(timedOut ? { name: 'TimeoutError' } : err, isRecognitionOffline());
      if (kind === 'offline') log('[image-reader] OCR offline:', detail);
      else logerr('[image-reader] OCR failed:', detail);
      fail(kind);
    } finally {
      clearTimeout(timer);
      ocrInFlight.current.delete(id);
    }
  }, []);

  /**
   * Write the in-memory gallery to disk now (SPEC-090 § Persistence).
   *
   * Called debounced on every change, and immediately on unmount, on an app
   * background and before an L2 switch. Reads the refs synchronously, so a flush
   * triggered by an L2 change still writes the gallery that belonged to the old
   * language.
   */
  const persistGallery = useCallback(async () => {
    if (gallerySaveTimerRef.current) {
      clearTimeout(gallerySaveTimerRef.current);
      gallerySaveTimerRef.current = null;
    }
    const key = galleryKeyRef.current;
    if (!key || !galleryReadyRef.current) return;
    // Nothing loaded and nothing in memory: this is not a gallery the user
    // emptied, it is a gallery we could not read. Saving it would erase the index.
    if (!galleryLoadedOkRef.current && imagesRef.current.length === 0) return;
    const stored: PersistedImageGallery | null = await saveImageGallery(key, {
      entries: imagesRef.current.map((im) => ({
        id: im.id,
        name: im.name,
        title: im.title,
        md: im.md,
        uri: im.uri,
        dataUrl: im.dataUrl,
        recognitionFailure: im.recognitionFailure,
        ocrRevision: im.ocrRevision,
        addedAt: im.addedAt,
        unconfirmed: im.unconfirmed,
        reRecognizeCount: im.reRecognizeCount,
        ...(im.sha256 ? { sha256: im.sha256 } : {}),
        ...(im.syncError ? { syncError: true } : {}),
      })),
      currentId: currentIdRef.current,
    });
    if (!stored || galleryKeyRef.current !== key) return;
    // A new image's bytes now live in the gallery directory: point the entry at
    // that file and drop the base64 copy (an OCR retry re-reads it from disk).
    setImages((prev) => {
      let changed = false;
      const next = prev.map((im) => {
        const savedEntry = stored.entries.find((e) => e.id === im.id);
        if (!savedEntry || !im.dataUrl || savedEntry.uri === im.uri) return im;
        changed = true;
        return { ...im, uri: savedEntry.uri, dataUrl: null };
      });
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => () => {
    if (touchTimerRef.current) clearTimeout(touchTimerRef.current);
  }, []);

  // Flush the gallery when the app is backgrounded or the screen unmounts — the
  // debounced write must not be lost when iOS suspends the process.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void persistGallery();
    });
    return () => {
      sub.remove();
      void persistGallery();
    };
  }, [persistGallery]);

  // Persist on change, debounced (one write for a burst of state changes).
  useEffect(() => {
    if (!galleryReady) return;
    if (gallerySaveTimerRef.current) clearTimeout(gallerySaveTimerRef.current);
    gallerySaveTimerRef.current = setTimeout(() => {
      gallerySaveTimerRef.current = null;
      void persistGallery();
    }, GALLERY_SAVE_DEBOUNCE_MS);
    return () => {
      if (gallerySaveTimerRef.current) {
        clearTimeout(gallerySaveTimerRef.current);
        gallerySaveTimerRef.current = null;
      }
    };
  }, [images, currentId, galleryReady, persistGallery]);

  // Restore the stored gallery for this L2, on mount and on every language
  // switch. The in-memory gallery is REPLACED, never appended to: an image added
  // under Chinese must not show up under Japanese (SPEC-090 § The gallery is per
  // language). The saved selection is restored too, so reopening the reader
  // lands on the image the user last viewed in that language (the store falls
  // back to the first image when it no longer exists).
  useEffect(() => {
    // Flush the previous language's gallery before swapping the memory.
    void persistGallery();
    let cancelled = false;
    setImages([]);
    setCurrentId(null);
    setNotice(null);
    setGalleryReady(false);
    galleryReadyRef.current = false;
    galleryLoadedOkRef.current = false;
    galleryKeyRef.current = galleryL2;
    void (async () => {
      const gallery: PersistedImageGallery | null = await loadImageGallery(galleryL2);
      if (cancelled) return;
      // `null` means no index was read (a new language, or the index was lost),
      // which is not the same as an empty gallery.
      galleryLoadedOkRef.current = gallery !== null;
      const restored: ImageEntry[] = (gallery?.entries ?? []).map((e) => ({
        id: e.id,
        name: e.name,
        title: e.title,
        // A body stored while the prompt emitted the verdict but the parser did
        // not strip it yet would render "READABILITY: …" as text.
        md: stripReadabilityVerdict(e.md),
        uri: e.uri,
        dataUrl: null,
        converting: false,
        recognitionFailure: restoreRecognitionFailure(e.recognitionFailure, e.error),
        ocrRevision: e.ocrRevision,
        addedAt: e.addedAt,
        sha256: e.sha256,
        syncError: e.syncError,
        // Still waiting for the user's answer: a restart must not reveal text
        // they were never shown (SPEC-090 § Low-quality images).
        unconfirmed: e.unconfirmed,
        reRecognizeCount: e.reRecognizeCount,
      }));
      setImages(restored);
      // The image reader's home is the shelf: always land there, not on the
      // last image that was open.
      setCurrentId(null);
      galleryReadyRef.current = true;
      setGalleryReady(true);
      log(`[image-reader] gallery loaded for "${galleryL2}": ${restored.length} image(s), shelf`);
    })();
    return () => { cancelled = true; };
  }, [galleryL2, persistGallery, runOcr]);

  /** Switch current image; lazily OCR it if not yet read. */
  /** Reports selection changes; the reader is the only place that knows what
   *  the user chose, so it owns the "picked something" flag. */
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Tell the account which image is open (SPEC-090 § The open image follows the
   * account). A shelf row's `last_opened_at` is what another device reads, so
   * only images already on the shelf are touched; a local-only image has no row.
   * Debounced, because scrolling the rail selects as it goes.
   */
  const touchSelection = useCallback((entry: ImageEntry | undefined) => {
    if (!entry?.sha256 || !shelfRef.current.isOnShelf(entry.sha256)) return;
    if (touchTimerRef.current) clearTimeout(touchTimerRef.current);
    touchTimerRef.current = setTimeout(() => {
      touchTimerRef.current = null;
      log(`[image-reader] touch: image ${entry.sha256?.slice(0, 12)} opened`);
      void touchShelfItem(entry.sha256!, 'image');
    }, 700);
  }, []);

  const selectImage = useCallback((id: string) => {
    setCurrentId(id);
    // A notice describes the last thing that happened, so it must not survive
    // the next choice: a leftover "Couldn't sync this item" read as if opening
    // the image the user just picked had failed.
    setNotice(null);
    setSyncDetail(null);
    const entry = imagesRef.current.find((im) => im.id === id);
    if (entry) touchSelection(entry);
    if (!original && entry && !hasCurrentText(entry) && !entry.converting) void runOcr(id);
  }, [original, runOcr, touchSelection]);

  /** Retry a failed OCR for this image, without the user having to pick the
   *  photo again (or reselect its thumbnail). The failed entry is handed over
   *  directly so there is no dependency on `imagesRef` catching up. */
  const retryOcr = useCallback((entry: ImageEntry) => {
    log('[image-reader] OCR retry', { name: entry.name, kind: entry.recognitionFailure });
    void runOcr(entry.id, entry, { retry: true });
  }, [runOcr]);

  /** Force a fresh OCR for the image, bypassing the server cache. The budget is
   *  counted per image entry, on this device only (SPEC-090 § Re-recognize). */
  const reRecognizeOcr = useCallback((entry: ImageEntry) => {
    const used = entry.reRecognizeCount ?? 0;
    if (entry.converting || ocrInFlight.current.has(entry.id) || used >= OCR_RERECOGNIZE_LIMIT) {
      log(`[image-reader] re-recognize blocked name=${entry.name} used=${used}`);
      return;
    }
    if (isRecognitionOffline()) {
      void runOcr(entry.id, entry, { fresh: true });
      return;
    }
    log(`[image-reader] re-recognize name=${entry.name} used=${used + 1}/${OCR_RERECOGNIZE_LIMIT}`);
    setImages((prev) => prev.map((im) => (
      im.id === entry.id ? { ...im, reRecognizeCount: used + 1 } : im
    )));
    void runOcr(entry.id, entry, { fresh: true });
  }, [runOcr]);

  /**
   * The pending pane must always have a request behind it.
   *
   * The reader shows "Recognizing text…" for a selected entry that holds no
   * current text, so every path that leaves an entry in that state has to start
   * its OCR (web has the same effect). The shelf download did not: it dropped
   * the stored text in unstamped, nothing re-read it, and the spinner ran
   * forever (release 3.14). Restored and picked entries are handled where they
   * are created; this is the catch-all, and it is also what re-reads text an
   * older prompt produced (SPEC-090 § Cache).
   */
  useEffect(() => {
    const entry = current;
    if (original || !entry || entry.converting || entry.recognitionFailure || hasCurrentText(entry)) return;
    void runOcr(entry.id, entry);
  }, [original, current, runOcr]);

  /** Append entries, select the first new one, and OCR it immediately.
   *  `failedCount` counts the picked files that could not be read, so the reader
   *  says how many were skipped instead of appearing to ignore the selection. */
  const append = useCallback(async (entries: ImageEntry[], failedCount = 0) => {
    if (entries.length === 0) {
      setNotice(failedCount > 0 ? t('msg.failed_to_load_images') : null);
      return;
    }

    // Admit or refuse each image **before** it enters the gallery (SPEC-130 §
    // States, revised 2026-12-09). An over-limit or too-large image is refused
    // with its reason; it never becomes an unsynced card the user has to wonder
    // about. Only a failed upload may stay local.
    const admitted: ImageEntry[] = [];
    let tooLarge = 0;
    let overLimit = 0;
    for (const entry of entries) {
      if (!entry.dataUrl) {
        admitted.push(entry);
        continue;
      }
      try {
        const payload = await downscaleImage(entry.dataUrl);
        const bytes = dataUrlToBytes(payload);
        const sha256 = await sha256Bytes(bytes);
        const items = shelfRef.current.items;
        const alreadyOnShelf = items.some((it) => it.kind === 'image' && it.sha256 === sha256);
        const shelfCount = items.filter(
          (it) => it.kind === 'image' && (!it.l2 || it.l2 === galleryL2),
        ).length;
        // Local images that never reached the shelf still count: they are meant
        // to be shelf rows, and a failed upload keeps its place (SPEC-130).
        const unsyncedLocal = imagesRef.current.filter(
          (im) => !im.sha256 || !items.some((it) => it.kind === 'image' && it.sha256 === im.sha256),
        ).length;
        const verdict = admitImage({
          bytes: bytes.byteLength,
          alreadyOnShelf,
          countedForLanguage: shelfCount + unsyncedLocal,
          limit: shelfRef.current.limit || FREE_SHELF_PER_LANGUAGE,
        });
        if (!verdict.ok) {
          if (verdict.reason === 'too_large') tooLarge++;
          else overLimit++;
          log(`[image-reader] refused "${entry.name}": ${verdict.reason}`);
          continue;
        }
        admitted.push(entry);
      } catch (err) {
        // A measurement failure must not throw the image away.
        logwarn('[image-reader] could not measure an added image:', (err as Error)?.message ?? err);
        admitted.push(entry);
      }
    }

    const notices: string[] = [];
    if (failedCount > 0) notices.push(t('msg.failed_to_load_images'));
    if (tooLarge > 0) notices.push(t('msg.sync_shelf_reason_size', { size: maxSizeMb(IMAGE_SYNC_MAX_BYTES) }));
    if (overLimit > 0) notices.push(t('msg.sync_shelf_reason_limit'));
    setNotice(notices.length > 0 ? notices.join(' · ') : null);
    if (admitted.length === 0) return;

    setImages((prev) => [...prev, ...admitted]);
    const first = admitted[0]!;
    setCurrentId(first.id);
    // Hand over the entry itself — see `runOcr`'s `known` argument.
    void runOcr(first.id, first);
  }, [galleryL2, runOcr, t]);

  // Incoming image from the Web Reader image-action dialog:
  // `/image-reader?url=<encoded image url>`. Download through Flask `/proxy`
  // after the gallery restores, then add it with the normal admission + OCR
  // pipeline (mirrors the web reader's URL handoff).
  const { url: incomingImageUrl, image: incomingImageId } = useLocalSearchParams<{
    url?: string;
    image?: string;
  }>();
  const incomingImageRef = useRef(false);

  // SPEC-146: the dashboard's empty Image Reader widget hands over the assets
  // chosen in the native photo picker. They enter this screen's own
  // `entryFromAsset` → `append` pipeline (validation, size limits, OCR, shelf).
  // Drained when the gallery is ready and again whenever new assets arrive
  // while this screen is already mounted.
  const handoffRunningRef = useRef(false);
  const drainDashboardHandoffRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!galleryReady) return;
    const drain = async () => {
      if (handoffRunningRef.current) return;
      const assets: PendingImageAsset[] = takeDashboardImageAssets(galleryL2);
      if (assets.length === 0) return;
      handoffRunningRef.current = true;
      try {
        const results = await Promise.allSettled(assets.map((a) => entryFromAsset(a)));
        const entries = results
          .filter((r): r is PromiseFulfilledResult<ImageEntry> => r.status === 'fulfilled')
          .map((r) => r.value);
        const failed = results.length - entries.length;
        if (failed > 0) logwarn(`[image-reader] ${failed} dashboard image(s) could not be read`); // non-info-level: caught dashboard handoff failure — stack trace needed
        log('[LP Mobile] image-reader: draining dashboard handoff', {
          l2: galleryL2, assets: assets.length, entries: entries.length,
        });
        await append(entries, failed);
      } catch (err) {
        logwarn('[image-reader] dashboard handoff failed', (err as Error)?.message ?? String(err)); // non-info-level: caught dashboard handoff failure — stack trace needed
        setNotice(t('msg.failed_to_load_images'));
      } finally {
        handoffRunningRef.current = false;
      }
    };
    drainDashboardHandoffRef.current = drain;
    void drain();
    return subscribeDashboardImageHandoff(() => { void drainDashboardHandoffRef.current(); });
  }, [galleryReady, galleryL2, append, t]);

  // SPEC-146: tapping a dashboard Image Reader tile opens that exact image:
  // `?image=<id>` is the documented exception to the reader's shelf landing.
  // Runs once per param and per restored gallery; at that point `images` holds
  // the persisted entries (each with its uri) restored for this L2.
  const incomingImageIdHandled = useRef<string | null>(null);
  useEffect(() => {
    if (!galleryReady) return;
    if (typeof incomingImageId !== 'string' || !incomingImageId) return;
    if (incomingImageIdHandled.current === incomingImageId) return;
    const found = images.find((entry) => entry.id === incomingImageId);
    if (!found) {
      // The id may only have become visible after the gallery restored; wait
      // for the next images change. Not marking it handled lets it retry.
      return;
    }
    incomingImageIdHandled.current = incomingImageId;
    log('[LP Mobile] image-reader: opening dashboard image', { l2: galleryL2, id: incomingImageId });
    selectImage(incomingImageId);
  }, [galleryReady, incomingImageId, images, galleryL2, selectImage]);
  useEffect(() => {
    if (!galleryReady || incomingImageRef.current || typeof incomingImageUrl !== 'string' || !incomingImageUrl) return;
    incomingImageRef.current = true;
    void (async () => {
      try {
        let name = 'image';
        try { name = decodeURIComponent(new URL(incomingImageUrl).pathname.split('/').pop() || 'image') || 'image'; } catch { /* keep name */ }
        const dest = `${FileSystem.cacheDirectory ?? ''}lp-incoming-${Date.now()}`;
        if (!FileSystem.cacheDirectory) throw new Error('no cache directory');
        const proxyUrl = `${PYTHON_API_URL}/proxy?url=${encodeURIComponent(incomingImageUrl)}`;
        const downloaded = await FileSystem.downloadAsync(proxyUrl, dest);
        if (downloaded.status < 200 || downloaded.status >= 300) throw new Error(`HTTP ${downloaded.status}`);
        const base64 = await FileSystem.readAsStringAsync(downloaded.uri, { encoding: FileSystem.EncodingType.Base64 });
        await FileSystem.deleteAsync(downloaded.uri, { idempotent: true }).catch(() => {});
        const headerMime = String(downloaded.headers?.['content-type'] ?? downloaded.headers?.['Content-Type'] ?? '').split(';')[0];
        const mime = headerMime.startsWith('image/') ? headerMime : mimeFor(name);
        const dataUrl = `data:${mime};base64,${base64}`;
        await append([{
          id: nextId(),
          name,
          dataUrl,
          uri: dataUrl,
          md: '',
          title: null,
          converting: false,
          addedAt: Date.now(),
        }]);
      } catch (err) {
        setNotice(t('msg.failed_to_load_images'));
        logwarn('[image-reader] incoming image URL import failed:', (err as Error)?.message ?? err);
      }
    })();
  }, [galleryReady, incomingImageUrl, append, t]);

  /** Open image files with a document picker. */
  const addFromPicker = useCallback(async () => {
    log('[image-reader] source: choose files');
    const pick = await DocumentPicker.getDocumentAsync({
      type: ['image/*'],
      copyToCacheDirectory: true,
      multiple: true,
    });
    // An immediate `canceled` means the picker never appeared (the system
    // dropped its presentation), not that the user backed out.
    log('[image-reader] choose files result', { canceled: pick.canceled, assets: pick.assets?.length ?? 0 });
    if (pick.canceled || !pick.assets?.length) return;
    const entries: ImageEntry[] = [];
    let failedReads = 0;
    for (const asset of pick.assets) {
      try {
        const base64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const mime = mimeFor(asset.name ?? 'image');
        const dataUrl = `data:${mime};base64,${base64}`;
        entries.push({
          id: nextId(),
          name: asset.name ?? 'image',
          dataUrl,
          uri: dataUrl,
          md: '',
          title: null,
          converting: false,
          addedAt: Date.now(),
        });
      } catch (err) {
        // A picked file that can no longer be read (a purged cache copy, a
        // vanished iCloud placeholder) must be counted, not just logged.
        failedReads++;
        logwarn('[image-reader] picker read failed:', (err as Error)?.message ?? err);
      }
    }
    append(entries, failedReads);
  }, [append]);

  /** Pick images from the photo library (camera roll). No permission prompt is
   *  needed on iOS 14+/Android 13+ — the system photo picker runs out of
   *  process and only hands back the items the user chose. */
  const addFromLibrary = useCallback(async () => {
    try {
      log('[image-reader] source: photo library');
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        // quality < 1 makes iOS re-encode a HEIC pick as JPEG. downscaleImage
        // re-encodes anyway; this keeps the thumbnail data URL small too.
        quality: 0.9,
      });
      // An immediate `canceled` means the picker never appeared (the system
      // dropped its presentation), not that the user backed out.
      log('[image-reader] photo library result', { canceled: res.canceled, assets: res.assets?.length ?? 0 });
      if (res.canceled || !res.assets?.length) return;
      // allSettled: one asset that cannot be read (its temp file was already
      // reclaimed) used to reject the whole batch, so choosing five photos could
      // add none of them, with nothing on screen.
      const results = await Promise.allSettled(res.assets.map(entryFromAsset));
      const entries = results
        .filter((r): r is PromiseFulfilledResult<ImageEntry> => r.status === 'fulfilled')
        .map((r) => r.value);
      const failedReads = results.length - entries.length;
      if (failedReads > 0) {
        logwarn(`[image-reader] ${failedReads} of ${results.length} library image(s) could not be read`);
      }
      append(entries, failedReads);
    } catch (err) {
      logwarn('[image-reader] photo library failed:', (err as Error)?.message ?? err);
      setNotice(t('msg.failed_to_load_images'));
    }
  }, [append, t]);

  /** Photograph a page with the camera. Needs NSCameraUsageDescription, which
   *  the expo-image-picker config plugin adds (app.config.js). */
  const addFromCamera = useCallback(async () => {
    try {
      log('[image-reader] source: camera');
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setNotice(t('msg.camera_permission_denied'));
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
      log('[image-reader] camera result', { canceled: res.canceled, assets: res.assets?.length ?? 0 });
      if (res.canceled || !res.assets?.length) return;
      try {
        append([await entryFromAsset(res.assets[0]!)]);
      } catch (err) {
        // The captured photo's file could not be read — say so; silently adding
        // nothing looks like the camera did not work.
        logwarn('[image-reader] captured photo could not be read:', (err as Error)?.message ?? err);
        setNotice(t('msg.failed_to_load_images'));
      }
    } catch (err) {
      logwarn('[image-reader] camera failed:', (err as Error)?.message ?? err);
      setNotice(t('msg.failed_to_load_images'));
    }
  }, [append, t]);

  /** Sources offered by every "Select images" button — the same three choices a
   *  Safari file input offers: take a photo, pick from the photo library, or
   *  browse files. */
  const imageSourceItems = useMemo(() => [
    { key: 'camera', icon: Camera, label: t('action.take_photo'), onPress: () => void addFromCamera() },
    { key: 'library', icon: Images, label: t('action.photo_library'), onPress: () => void addFromLibrary() },
    { key: 'files', icon: FolderOpen, label: t('action.choose_files'), onPress: () => void addFromPicker() },
  ], [t, addFromCamera, addFromLibrary, addFromPicker]);

  const addFromDrop = useCallback(async ({ images, failed }: ImageDrop) => {
    const entries: ImageEntry[] = [];
    for (const image of images) {
      try {
        entries.push(await entryFromAsset(image));
      } catch {
        failed++;
      } finally {
        await FileSystem.deleteAsync(image.uri, { idempotent: true }).catch(() => {});
      }
    }
    await append(entries, failed);
  }, [append]);

  /** Paste an image from the OS clipboard. */
  const pasteFromClipboard = useCallback(async () => {
    try {
      const img = await Clipboard.getImageAsync({ format: 'png' });
      if (!img) {
        setNotice(t('msg.no_image_in_clipboard'));
        return;
      }
      const dataUrl = img.data;
      append([{
        id: nextId(),
        name: `clipboard-${Date.now()}.png`,
        dataUrl,
        uri: dataUrl,
        md: '',
        title: null,
        converting: false,
        addedAt: Date.now(),
      }]);
    } catch (err) {
      logwarn('[image-reader] clipboard paste failed:', (err as Error)?.message ?? err);
      setNotice(t('msg.no_image_in_clipboard'));
    }
  }, [append, t]);

  /** The image whose low-quality warning dialog is open. */
  const confirmEntry = useMemo(
    () => images.find((im) => im.id === confirmId && im.unconfirmed) ?? null,
    [images, confirmId],
  );

  /**
   * Remove an image from the account's shelf (every device), keeping this
   * device's gallery untouched. A shelf failure is reported, never swallowed:
   * the cloud card stays, which is the honest state.
   */
  const removeFromShelf = useCallback(async (sha256: string) => {
    const item = shelfRef.current.items.find((it) => it.kind === 'image' && it.sha256 === sha256);
    if (!item) {
      log(`[image-reader] remove: ${sha256.slice(0, 12)} is not on the shelf (nothing to delete)`);
      return;
    }
    try {
      await shelfRef.current.removeItem(item);
      log(`[image-reader] remove: deleted shelf image ${sha256.slice(0, 12)}`);
    } catch (err) {
      // non-info-level: a failed server delete leaves the image on the account; the status is the only record of why.
      logerr(`[image-reader] remove: shelf delete failed for ${sha256.slice(0, 12)} — ${(err as Error)?.message ?? err}`);
      const offlineMessage = shelfOfflineMessage(err);
      setNotice(t(offlineMessage ?? 'msg.sync_failed'));
      setSyncDetail(offlineMessage ? null : `${(err as Error)?.message ?? String(err)} · removing it from the shelf`.slice(0, 200));
    }
  }, [t]);

  /** Remove an online-only image without downloading it first. */
  const removeRemoteImage = useCallback((item: ShelfItem) => {
    log(`[image-reader] remove: online-only image ${item.sha256.slice(0, 12)}`);
    void removeFromShelf(item.sha256);
  }, [removeFromShelf]);

  /** Remove a gallery image. One that is on the shelf is deleted there too:
   *  leaving the row would bring the image straight back as an online-only
   *  card (SPEC-090 § Online-only images). */
  const removeImage = useCallback((id: string) => {
    const entry = imagesRef.current.find((im) => im.id === id);
    log(`[image-reader] remove: gallery image ${id} (shelf key ${entry?.sha256?.slice(0, 12) ?? 'none'})`);
    setImages((prev) => {
      const next = prev.filter((im) => im.id !== id);
      if (currentId === id) setCurrentId(next[0]?.id ?? null);
      return next;
    });
    if (entry?.sha256) void removeFromShelf(entry.sha256);
  }, [currentId, removeFromShelf]);

  // ── Full-size preview (SPEC-090 § Preview & zoom) ──
  /** The image whose preview dialog is open; null when it is closed. */
  const previewEntry = useMemo(
    () => images.find((im) => im.id === previewId) ?? null,
    [images, previewId],
  );

  /** The image went away (removed here or by the low-quality dialog): the
   *  preview cannot outlive the entry it was showing. */
  useEffect(() => {
    if (previewId && !images.some((im) => im.id === previewId)) setPreviewId(null);
  }, [images, previewId]);

  /**
   * Open the full-size, zoomable preview of an image (web `previewId` dialog).
   * Web parity: tapping the thumbnail of the image being read previews it;
   * tapping any other thumbnail selects that image instead.
   */
  const openPreview = useCallback((entry: ImageEntry) => {
    log(`[image-reader] preview: "${entry.title || entry.name}" (${entry.id})`);
    setPreviewId(entry.id);
  }, []);

  const closePreview = useCallback(() => setPreviewId(null), []);

  /**
   * Accept text the model judged hard to read: show it, and only now upload the
   * image to the shelf (SPEC-090 § Low-quality images) — a rejected image never
   * leaves a shelf row behind.
   */
  const acceptLowQuality = useCallback(async (entry: ImageEntry) => {
    log(`[image-reader] low-quality: user accepted ${entry.name}`);
    setConfirmId(null);
    // Preserve accepted text even if its bytes cannot be rebuilt, but do not
    // expose it before an available stable digest is assigned.
    const reveal = (sha256?: string) => setImages((prev) => prev.map((im) => (
      im.id === entry.id ? { ...im, sha256: sha256 ?? im.sha256, unconfirmed: undefined } : im
    )));
    try {
      const dataUrl = entry.dataUrl ?? (entry.uri ? await readImageDataUrl(entry.uri) : null);
      if (!dataUrl) { reveal(entry.sha256); return; }
      const payload = await downscaleImage(dataUrl);
      reveal(entry.sha256 ?? await sha256Bytes(dataUrlToBytes(payload)));
      void shelfRef.current.syncImage({
        payloadDataUrl: payload,
        l2: galleryKeyRef.current,
        title: entry.title ?? entry.name,
        ocrMarkdown: entry.md,
        // Already on the shelf: refresh the row rather than re-upload a
        // re-encode under a new key.
        knownSha256: entry.sha256,
      }).then((synced) => {
        if (synced.ok && synced.sha256) {
          setImages((prev) => prev.map((im) => (
            im.id === entry.id ? { ...im, sha256: synced.sha256 } : im
          )));
        }
      });
    } catch (err) {
      reveal(entry.sha256);
      log(`[image-reader] low-quality: could not re-encode: ${(err as Error)?.message ?? err}`);
    }
  }, []);

  /** Reject it: the image leaves the gallery with the text. */
  const cancelUnconfirmed = useCallback((entry: ImageEntry) => {
    log(`[image-reader] low-quality: user cancelled ${entry.name}`);
    setConfirmId(null);
    removeImage(entry.id);
  }, [removeImage]);


  /**
   * Upload one image that never reached the shelf (SPEC-090 § Not synced).
   *
   * The badge is driven by the shelf list, so "retry" means a real upload: the
   * stored key is not passed as `knownSha256` (that path only refreshes metadata
   * and would leave the image local forever). Rebuilding the payload from the
   * stored copy reproduces the same downscaled bytes, so the key stays stable.
   */
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const retryImageSync = useCallback(async (entry: ImageEntry) => {
    if (entry.sha256 && shelfRef.current.isOnShelf(entry.sha256)) return;
    // A retry the user asked for is not part of the automatic budget.
    autoAttemptsRef.current[entry.id] = 0;
    setRetryingIds((prev) => new Set(prev).add(entry.id));
    try {
      log(`[image-reader] retry sync "${entry.name}" sha=${entry.sha256?.slice(0, 12) ?? '(none)'}`);
      const dataUrl = entry.dataUrl ?? await readImageDataUrl(entry.uri);
      if (!dataUrl) {
        setNotice(t('msg.sync_failed'));
        // The bytes are gone from this device, so no upload is even attempted:
        // say that, or it reads like the server refused the image.
        setSyncDetail('The stored image could not be read · reading the image');
        return;
      }
      const payload = await downscaleImage(dataUrl);
      const result = await shelfRef.current.syncImage({
        payloadDataUrl: payload,
        l2: galleryL2,
        title: entry.title ?? entry.name,
        // An older prompt's result must not be uploaded: another device would
        // then read text the current rules would never produce (SPEC-090 § Cache).
        ocrMarkdown: hasCurrentText(entry) ? entry.md : '',
      });
      if (!result.ok) {
        log(`[image-reader] retry sync failed (${result.error ?? 'unknown'})`);
        setImages((prev) => prev.map((im) => (im.id === entry.id ? { ...im, syncError: true } : im)));
        const offlineMessage = shelfOfflineMessage(result.error, result.detail);
        setNotice(t(offlineMessage ?? 'msg.sync_failed'));
        setSyncDetail(offlineMessage ? null : result.detail ?? null);
        return;
      }
      if (result.sha256) {
        setImages((prev) => prev.map((im) => (
          im.id === entry.id ? { ...im, sha256: result.sha256, syncError: false } : im
        )));
      }
      setNotice(null);
      setSyncDetail(null);
      log(`[image-reader] retry sync ok sha=${result.sha256?.slice(0, 12) ?? '(none)'}`);
    } catch (err) {
      logwarn('[image-reader] retry sync failed:', (err as Error)?.message ?? err);
      const offlineMessage = shelfOfflineMessage(err);
      setNotice(t(offlineMessage ?? 'msg.sync_failed'));
      setSyncDetail(offlineMessage ? null : `${(err as Error)?.message ?? String(err)} · retrying the upload`.slice(0, 200));
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
    }
  }, [galleryL2, t]);

  // ── Shelf images this device does not hold (SPEC-130) ──
  /**
   * The rail is the images' shelf, so a device with an empty gallery still has
   * to reach what the account holds. Matching is by the shelf key (sha256);
   * entries added before images synced lack it and are keyed once, in the
   * background, by hashing the same downscaled copy the shelf stores.
   */
  const remoteImages = useMemo(() => {
    const localKeys = new Set(
      images.map((im) => im.sha256).filter(Boolean) as string[],
    );
    // One shared definition (SPEC-130): each surface asks for its own kind.
    const remote = remoteShelfItems(shelf.items, localKeys, 'image', galleryL2) as ShelfItem[];
    log(`[image-reader] shelf: ${images.length} local (${localKeys.size} keyed), ${shelf.items.length} on shelf, ${remote.length} online-only`);
    return remote;
  }, [images, galleryL2, shelf.items]);

  /**
   * One chronological rail: this device's copies and the account's online-only
   * images interleaved, newest at the bottom (SPEC-090 § Sidebar). Two blocks —
   * locals then cloud cards — put an old image above one just added.
   */
  const railRows = useMemo(() => {
    const shelfBySha = new Map(shelf.items.filter((it) => it.kind === 'image').map((it) => [it.sha256, it] as const));
    const rows: Array<{ key: string; addedAt: number; local?: ImageEntry; remote?: ShelfItem }> = [
      ...images.map((im) => ({
        key: `local:${im.id}`,
        // A legacy entry may predate its own stamp; its shelf row has one.
        addedAt: im.addedAt || (im.sha256 ? shelfBySha.get(im.sha256)?.addedAt : undefined) || 0,
        local: im,
      })),
      ...remoteImages.map((item) => ({
        key: `remote:${item.sha256}`,
        addedAt: item.addedAt || 0,
        remote: item,
      })),
    ];
    return sortByAddedAt(rows, (row) => row.addedAt);
  }, [images, remoteImages, shelf.items]);

  const [downloadingSha, setDownloadingSha] = useState<string | null>(null);
  /** Which gallery card is drawn as current. A cloud image being downloaded is
   *  the one the reader is showing (the pane is its loading state), so the image
   *  that still holds `currentId` must not look selected beside it — otherwise
   *  two thumbnails carry the highlight and the spinner looks like it landed on
   *  the wrong one (SPEC-090 § Empty state & selection). */
  const backfilledRef = useRef(false);
  useEffect(() => {
    if (!galleryReady || backfilledRef.current) return;
    const missing = images.filter((im) => !im.sha256 && im.uri);
    if (missing.length === 0) return;
    backfilledRef.current = true;
    void (async () => {
      for (const entry of missing) {
        try {
          const dataUrl = entry.dataUrl ?? await readImageDataUrl(entry.uri);
          if (!dataUrl) continue;
          const payload = await downscaleImage(dataUrl);
          const sha256 = await sha256Bytes(dataUrlToBytes(payload));
          setImages((prev) => prev.map((im) => (im.id === entry.id ? { ...im, sha256 } : im)));
        } catch (err) {
          log(`[image-reader] could not key "${entry.name}": ${(err as Error)?.message ?? err}`);
        }
      }
    })();
  }, [galleryReady, images]);

  /** Download a shelf image into this device's gallery and open it. */
  const openRemoteImage = useCallback(async (item: ShelfItem, source?:SourceIntent) => {
    const owner=ownerRef.current;
    if (downloadingSha || !owner || (source && source.owner!==owner)) return;
    setDownloadingSha(item.sha256);
    try {
      const id = nextId();
      const target = imageFileUri(galleryL2, id, extForMime(item.mime));
      // Explicit open is still the only operation that promotes bytes into
      // the gallery. A preview hit avoids downloading the same source twice.
      const copied=await copyGalleryPreviewForOpen(owner,item.sha256,target);
      if(ownerRef.current!==owner){await FileSystem.deleteAsync(target,{idempotent:true}).catch(()=>{});return;}
      const mime=copied?item.mime:(await downloadShelfFile(item.sha256, 'image', target)).mime;
      if(await sha256FileHex(target)!==item.sha256){await FileSystem.deleteAsync(target,{idempotent:true}).catch(()=>{});throw Error('Shelf identity mismatch');}
      if(ownerRef.current!==owner){await FileSystem.deleteAsync(target,{idempotent:true}).catch(()=>{});return;}
      const md = stripReadabilityVerdict(item.ocrMarkdown ?? '');
      const title = item.title || null;
      const entry: ImageEntry = {
        id,
        name: item.title || `${item.sha256.slice(0, 8)}.${extForMime(mime)}`,
        dataUrl: null,
        uri: target,
        md,
        title,
        converting: false,
        // The image's own age, not the download's: the rail is chronological.
        addedAt: item.addedAt || Date.now(),
        sha256: item.sha256,
        // The row's text is current-revision text by construction: every upload
        // sends `hasCurrentText(entry) ? entry.md : ''`, so an older prompt's
        // result never reaches a row (SPEC-130 § Image Sync). Leaving the
        // revision unstamped made `hasCurrentText` read stored text as stale,
        // the pane waited for an OCR nothing had started, and the
        // "Recognizing text…" spinner never ended (release 3.14).
        ocrRevision: md ? IMAGE_READER_OCR_PROMPT_REVISION : undefined,
      };
      // The OCR text rides the shelf row (ADR-0058 decision 8), so this device
      // reads the image without paying for /vision again.
      setImages((prev) => [...prev, entry]);
      setCurrentId(id);
      // A retry that worked must not leave the previous failure's message on
      // screen: it says the download failed, and it no longer has.
      setNotice(null);
      setSyncDetail(null);
      if (!source && !original && !md) void runOcr(id, entry);
      log(`[image-reader] downloaded shelf image ${item.sha256.slice(0, 12)} (ocr=${md ? 'synced' : 'missing'})`);
    } catch (err) {
      log(`[image-reader] shelf image download failed: ${(err as Error)?.message ?? err}`);
      // Not `msg.sync_failed`: that line says the item "stays on this device",
      // which is false for an online-only image this device never held. The
      // download is what failed, and tapping the card again retries it.
      const offlineMessage = shelfOfflineMessage(err);
      setNotice(t(offlineMessage ?? 'msg.download_failed'));
      // The detail line names the stage, so a download failure cannot be read
      // as an upload failure. Offline failures use translated guidance only.
      setSyncDetail(offlineMessage ? null : `${(err as Error)?.message ?? String(err)} · downloading the image`.slice(0, 200));
      if(source){setSourceTarget(null);finishSavedSourceIntent(savedSource);Alert.alert(t('msg.saved_source_unavailable'));router.back();}
    } finally {
      setDownloadingSha(null);
    }
  }, [original, downloadingSha, galleryL2, runOcr, t,savedSource]);

  // SPEC-146: a cloud dashboard tile passes a shelf key, never a signed URL.
  // Wait for this account's shelf and reuse the regular tap-to-open pipeline.
  const handledDashboardCloudImage = useRef<string | null>(null);
  useEffect(() => {
    const sha256 = dashboardShelfImageSha(incomingImageId);
    if (!sha256) {
      handledDashboardCloudImage.current = null;
      return;
    }
    if (!galleryReady || !shelf.accountLoaded || downloadingSha) return;
    const key = `${galleryL2}:${sha256}`;
    if (handledDashboardCloudImage.current === key) return;
    const item = firstDashboardShelfImage(shelf.items, galleryL2, sha256);
    if (!item) return;
    handledDashboardCloudImage.current = key;
    const local = images.find((entry) => entry.sha256 === sha256);
    if (local) selectImage(local.id);
    else void openRemoteImage(item);
  }, [incomingImageId, galleryReady, shelf.accountLoaded, shelf.items, downloadingSha, galleryL2,
    images, selectImage, openRemoteImage]);

  useEffect(()=>{
    if(!savedSource||!user||!galleryReady||sourceStarted.current===savedSource)return;
    const intent=peekSavedSourceIntent(savedSource,user.id,l2Lang.code,['image']);
    if(!intent||intent.destination.cloud&&!shelf.accountLoaded)return;
    sourceStarted.current=savedSource;
    const open=async()=>{
      try {
        const local=images.find(im=>intent.destination.sha256?im.sha256===intent.destination.sha256:im.id===intent.destination.id);
        if(local){
          if(intent.destination.sha256 && local.uri && await sha256FileHex(local.uri)!==intent.destination.sha256)throw Error('identity mismatch');
          if(ownerRef.current!==intent.owner)return;
          setSourceTarget(intent);setCurrentId(local.id);setOriginal(!hasCurrentText(local));return;
        }
        const remote=shelf.items.find(i=>i.kind==='image'&&i.sha256===intent.destination.sha256);
        if(!remote)throw Error('unavailable');
        if(ownerRef.current!==intent.owner)return;
        setSourceTarget(intent);setOriginal(!remote.ocrMarkdown);await openRemoteImage(remote,intent);
      }catch{if(ownerRef.current===intent.owner){finishSavedSourceIntent(savedSource);setSourceTarget(null);Alert.alert(t('msg.saved_source_unavailable'));router.back();}}
    };void open();
  },[savedSource,user?.id,l2Lang.code,galleryReady,shelf.accountLoaded,shelf.items,images,openRemoteImage,t]);
  useEffect(()=>{if(sourceTarget&&sourceTarget.owner!==user?.id){setSourceTarget(null);setCurrentId(null);}},[sourceTarget,user?.id]);

  // ── Automatic retry for a failed upload (SPEC-130 § Import) ──
  /**
   * A failed upload is not the user's job to fix: SPEC-130 says it retries on the
   * next open and when the connection returns, so the "Not synced" strip is a
   * last resort rather than the only way back. Throttled so a shelf refresh loop
   * cannot turn into an upload storm.
   */
  const lastAutoRetryRef = useRef(0);
  /** Automatic attempts per entry, this session. Manual retries reset it. */
  const autoAttemptsRef = useRef<Record<string, number>>({});
  const autoRetryUnsynced = useCallback(async () => {
    if (Date.now() - lastAutoRetryRef.current < AUTO_RETRY_INTERVAL_MS) return;
    lastAutoRetryRef.current = Date.now();
    for (const entry of imagesRef.current) {
      if (!entry.md || entry.converting || retryingIds.has(entry.id)) continue;
      // The shelf list is the truth: an image the account does not hold can be
      // shown on this device and looks synced, but no other device has it.
      if (!isImageUnsynced(entry.sha256, shelfRef.current.items)) continue;
      const attempts = autoAttemptsRef.current[entry.id] ?? 0;
      // Bounded: a store that is down for good must not become a hot loop. The
      // icon stays, so the user can still retry by hand.
      if (attempts >= MAX_AUTO_SYNC_ATTEMPTS) {
        log(`[image-reader] auto-retry gave up on "${entry.name}" after ${attempts} attempts`);
        continue;
      }
      autoAttemptsRef.current[entry.id] = attempts + 1;
      log(`[image-reader] auto-retry sync "${entry.name}" (${attempts + 1}/${MAX_AUTO_SYNC_ATTEMPTS})`);
      await retryImageSync(entry);
    }
  }, [retryImageSync]);

  useEffect(() => {
    if (!galleryReady || shelf.loading || shelf.items.length === 0) return;
    void autoRetryUnsynced();
  }, [galleryReady, shelf.loading, shelf.items.length, autoRetryUnsynced]);

  useEffect(() => subscribeConnectivity((state) => {
    if (state === 'online') void autoRetryUnsynced();
  }), [autoRetryUnsynced]);

  // ── First enable for images (SPEC-130 § First enable) ──
  /**
   * The image dialog's lists.
   *
   * An image's stored shelf copy is the downscaled OCR payload, so its size is
   * only known after downscaling. The dialog measures each pending image once
   * (re-reading a restored entry's bytes from disk first), then applies the
   * same rules as the upload: per language, the newest images that fit the byte
   * cap and the plan limit upload; the rest are removed with the reason that
   * disqualified them.
   */
  const [imagePlan, setImagePlan] = useState<{
    upload: ShelfCandidate[];
    remove: ShelfRemoval[];
  } | null>(null);
  const measuring = useRef(false);
  /** Only the boolean gates the effect: `imagesFirstEnable` is a fresh object
   *  each render, so depending on it would cancel the measuring pass. */
  const imagesFirstEnableNeeded = imagesFirstEnable.needed;

  useEffect(() => {
    if (!imagesFirstEnableNeeded || !galleryReady || measuring.current) return;
    if (imagesRef.current.length === 0) {
      setImagePlan({ upload: [], remove: [] });
      return;
    }
    measuring.current = true;
    let cancelled = false;
    void (async () => {
      const measured: Array<{
        id: string;
        name: string;
        byteSize: number;
        l2: string;
        addedAt: number;
      }> = [];
      for (const entry of imagesRef.current) {
        if (cancelled) return;
        try {
          // The exact copy that would be uploaded, so the size verdict is real.
          const source = entry.dataUrl ?? (await readImageDataUrl(entry.uri));
          if (!source) continue; // unreadable: it cannot be judged, so leave it
          const payload = await downscaleImage(source);
          measured.push({
            id: entry.id,
            name: entry.title || entry.name,
            byteSize: base64ByteLength(parseDataUrl(payload).base64),
            l2: galleryKeyRef.current,
            addedAt: entry.addedAt,
          });
        } catch (err) {
          // A failed measurement is not a verdict: skip the image rather than
          // listing it for removal on a size we could not compute.
          log(`[image-reader] first sync: could not measure "${entry.name}": ${(err as Error)?.message ?? err}`);
        }
      }
      if (cancelled) return;
      setImagePlan(planShelfItems(measured, {
        limit: shelfRef.current.limit || FREE_SHELF_PER_LANGUAGE,
        maxBytes: IMAGE_SYNC_MAX_BYTES,
      }));
    })().finally(() => {
      measuring.current = false;
    });
    return () => {
      cancelled = true;
      measuring.current = false;
    };
    // Deliberately not re-run when the gallery changes: the lists are measured
    // once when the dialog opens, and re-measuring on every OCR update would
    // make the dialog flicker its verdicts. `shelf.limit` is a dependency
    // because it arrives asynchronously (0 → 3 → 50 for a Pro account) and a
    // Pro user's dialog must judge against the Pro pool, not the free fallback.
  }, [imagesFirstEnableNeeded, galleryReady, shelf.limit]);

  /** Upload the listed images, then remove the listed ones. */
  const handleImagesUploadAll = useCallback(async () => {
    if (!imagePlan) return;
    for (const candidate of imagePlan.upload) {
      const entry = imagesRef.current.find((im) => im.id === candidate.id);
      if (!entry) continue;
      try {
        const source = entry.dataUrl ?? (await readImageDataUrl(entry.uri));
        if (!source) continue;
        const payload = await downscaleImage(source);
        const result = await shelf.syncImage({
          payloadDataUrl: payload,
          l2: candidate.l2,
          title: candidate.name,
          // Never upload text an older prompt produced (SPEC-090 § Cache): an
          // empty body makes the other device re-read the image.
          ocrMarkdown: hasCurrentText(entry) ? entry.md : '',
        });
        if (!result.ok) {
          log(`[image-reader] first sync: "${candidate.name}" stayed local (${result.error ?? 'upload failed'})`);
        }
      } catch (err) {
        log(`[image-reader] first sync of "${candidate.name}" failed: ${(err as Error)?.message ?? err}`);
      }
    }
    const removeIds = new Set(imagePlan.remove.map((item) => item.id));
    if (removeIds.size > 0) {
      setImages((prev) => {
        const next = prev.filter((im) => !removeIds.has(im.id));
        setCurrentId((cur) => (cur && removeIds.has(cur) ? next[0]?.id ?? null : cur));
        return next;
      });
    }
    setImagePlan(null);
  }, [imagePlan, shelf]);

  /** Remove every pending image from this device; nothing is uploaded. */
  const handleImagesRemoveAll = useCallback(async () => {
    setImages([]);
    setCurrentId(null);
    setNotice(null);
    setImagePlan(null);
  }, []);

  // ── Pagination for the current image's OCR'd markdown ──
  // Stale text (an older prompt revision) is neither displayed nor paginated.
  const currentText = current && hasCurrentText(current) ? current.md : '';
  const sourceIndex = railRows.findIndex(row => row.local?.id === currentId);
  const thumbnailRail = useRef<FlatList<(typeof railRows)[number]>>(null);
  const thumbnailRailWidth = useRef(0);
  const thumbnailOffset = useCallback((width: number) => {
    const middle = 16 + Math.max(0, sourceIndex) * 80 + 36;
    return Math.max(0, Math.min(middle - width / 2, 32 + railRows.length * 80 - width));
  }, [sourceIndex, railRows.length]);
  const centerThumbnail = useCallback((width: number) => {
    if (chromeVisible && width > 0) thumbnailRail.current?.scrollToOffset({ offset: thumbnailOffset(width), animated: false });
  }, [chromeVisible, thumbnailOffset]);
  useEffect(() => { centerThumbnail(thumbnailRailWidth.current); }, [centerThumbnail, original]);

  const selectSource = (index: number) => {
    if (index < 0 || index >= railRows.length || index === sourceIndex) return;
    const row = railRows[index];
    if (row?.local) selectImage(row.local.id);
    else if (row?.remote) void openRemoteImage(row.remote);
  };
  const pagination = useEpubPagination({
    text: currentText,
    l1Code: l1Lang.code,
    l2Code: l2Lang.code,
    showTranslation,
    translationSplit: display.translationSplit,
    resetKey: current ? current.id : null,
    singlePage: true,
  });

  const handleOpenLink = useCallback((href: string) => {
    if (/^https?:\/\//i.test(href)) {
      Linking.openURL(href).catch(() => {});
    }
  }, []);

  // In-content search over the current image's OCR'd blocks (quote chips open it).
  const tocSearch = useReaderTocSearch({
    blocks: pagination.blocks,
    goToBlock: pagination.goToBlock,
    currentBlockIndex: undefined,
  });

  useEffect(()=>{
    if(!savedSource||!sourceTarget||sourceHandled.current===savedSource||sourceTarget.owner!==user?.id||!current)return;
    if(sourceTarget.destination.sha256?current.sha256!==sourceTarget.destination.sha256:current.id!==sourceTarget.destination.id)return;
    if(!currentText){sourceHandled.current=savedSource;finishSavedSourceIntent(savedSource);Alert.alert(t('msg.saved_source_quote_not_found'));return;}
    if(!pagination.blocks||!pagination.hasMeasured)return;
    sourceHandled.current=savedSource;finishSavedSourceIntent(savedSource);
    const match=findSavedQuote(pagination.blocks,sourceTarget.context.text);
    if(match)tocSearch.handleSearchSelect(match);else Alert.alert(t('msg.saved_source_quote_not_found'));
  },[savedSource,sourceTarget,user?.id,current,currentText,pagination.blocks,pagination.hasMeasured,tocSearch.handleSearchSelect,t]);

  // ── First enable (SPEC-130 § First enable): the images dialog ──
  // Nothing is rendered until the stored answer has been read, and the dialog
  // never appears when there is nothing to decide (it records that answer).
  // `ready={false}` while the measuring pass runs, so it shows its loading state
  // instead of guessing at sizes it has not measured.
  const firstEnablePrompt = imagesFirstEnable.loaded && imagesFirstEnable.needed ? (
    <ShelfFirstEnablePrompt
      subject="images"
      uploading={imagePlan?.upload ?? []}
      removing={imagePlan?.remove ?? []}
      ready={imagePlan !== null}
      isPro={shelf.isPro}
      limit={shelf.limit || FREE_SHELF_PER_LANGUAGE}
      proLimit={PRO_SHELF_PER_LANGUAGE}
      maxMb={maxSizeMb(IMAGE_SYNC_MAX_BYTES)}
      onUploadAll={handleImagesUploadAll}
      onRemoveAll={handleImagesRemoveAll}
      onAnswered={imagesFirstEnable.answer}
    />
  ) : null;

  // ── Restoring the stored gallery ──
  // The persisted gallery for this L2 is read on mount, so show a spinner rather
  // than the "no images" empty state (which would flash for a gallery that is
  // about to be restored).
  if (!galleryReady) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        {firstEnablePrompt}
        <ActivityIndicator size="large" color={ICON_MUTED} />
      </View>
    );
  }

  // ── Empty state ──
  //
  // "Empty" means nothing locally AND nothing on the shelf: a fresh device must
  // still reach the account's images, which is what the cloud cards are for.
  // The placeholder offered when there is nothing to read: the drop / select /
  // paste prompt. Shown as the whole screen when the gallery and the shelf are
  // empty, and in the reader pane when images exist but none is selected
  // (SPEC-090 § Empty state).
  const nothingAnywhere = !shelfSurfaceHasContent(images.length, remoteImages.length);
  const formats = imageUploadFormats(Platform.OS === 'ios');
  const uploadCard = (compact: boolean) => (
    <View className={`flex-1 items-center justify-center rounded-xl border-2 border-dashed border-border ${compact ? 'gap-2 p-3' : 'gap-4 px-8 py-10'}`}>
      <Upload size={compact ? 24 : 36} color={ICON_PRIMARY} />
      <Text className="text-center text-sm font-semibold text-foreground">
        {t(isMd && Platform.OS === 'ios' ? 'msg.image_upload_drop' : 'action.select_images')}
      </Text>
      <View className="flex-row flex-wrap justify-center gap-1">
        {formats.map(format => <Text key={format} className="rounded-md border border-border bg-muted/30 px-1.5 py-0.5 text-xs text-foreground">{format}</Text>)}
      </View>
      {!compact && nothingAnywhere && notice && <Text className="text-center text-xs text-destructive">{notice}</Text>}
      <View className="flex-row flex-wrap items-center justify-center gap-2">
        <ContextMenu
          items={imageSourceItems}
          itemPressDelayMs={SOURCE_SHEET_DISMISS_MS}
          trigger={(
            <Pressable className="flex-row items-center gap-1.5 rounded-md border border-border px-3 py-2 active:bg-muted"
              accessibilityRole="button" accessibilityLabel={t('action.browse')}>
              <ImageIcon size={14} color={ICON_MUTED} />
              <Text className="text-xs font-medium text-foreground">{t('action.browse')}</Text>
            </Pressable>
          )}
        />
        <Pressable onPress={() => void pasteFromClipboard()}
          className="flex-row items-center gap-1.5 rounded-md border border-border px-3 py-2 active:bg-muted"
          accessibilityRole="button" accessibilityLabel={t('action.paste')}>
          <ClipboardIcon size={14} color={ICON_MUTED} />
          <Text className="text-xs font-medium text-foreground">{t('action.paste')}</Text>
        </Pressable>
      </View>
    </View>
  );
  const dropPlaceholder = (
    <ImageDropTarget style={{ flex: 1 }} onDrop={addFromDrop}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} className="p-4">
        {uploadCard(false)}
      </ScrollView>
    </ImageDropTarget>
  );

  if (nothingAnywhere) {
    return (
      <View className="flex-1 bg-background">
        {firstEnablePrompt}
        <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
          <Text numberOfLines={1} className="flex-1 text-lg font-bold text-foreground">
            {t('title.image_reader')}
          </Text>
        </View>
        {dropPlaceholder}
      </View>
    );
  }

  // ── Loaded state: OCR'd reader + right-hand thumbnail sidebar (SPEC-090 §
  // Sidebar) ──
  //
  // The thumbnails are the images' shelf, so the sidebar has to render when this
  // device holds nothing but the account does — that is when the online-only
  // cards matter. One chronological column, newest at the bottom, plus the
  // dashed "add next image" tile; the reader keeps the rest of the width.
  const addTile = (
    <ImageDropTarget onDrop={addFromDrop} style={{ width: '100%', height: '100%' }}>
      {uploadCard(true)}
    </ImageDropTarget>
  );

  /** One ordered justified row tile on the image shelf. */
  const renderShelfTile = (row: (typeof railRows)[number]) => {
    const im = row.local;
    const item = row.remote;
    if (im) {
      return (
        <Pressable
          key={row.key}
          onPress={() => selectImage(im.id)}
          className="relative h-full w-full overflow-hidden rounded-lg border-2 border-border bg-muted/20"
          accessibilityRole="button"
          accessibilityLabel={im.title || im.name}
        >
          <SidebarThumb uri={im.uri} onAspectRatio={ratio => recordGalleryRatio(row.key, ratio)} />
          {im.converting && (
            <View className="absolute inset-0 items-center justify-center bg-background/60">
              <ActivityIndicator size="small" color={ICON_MUTED} />
            </View>
          )}
          <Pressable
            onPress={() => removeImage(im.id)}
            className="absolute right-1 top-1 rounded-full bg-background/80 p-1"
            accessibilityRole="button"
            accessibilityLabel={t('action.remove')}
          >
            <X size={12} color={ICON_MUTED} />
          </Pressable>
          <Pressable
            onPress={() => openPreview(im)}
            className="absolute bottom-1 right-1 rounded-full bg-background/80 p-1"
            accessibilityRole="button"
            accessibilityLabel={t('label.tokenized_text_preview')}
          >
            <Maximize2 size={12} color={ICON_MUTED} />
          </Pressable>
          {!im.converting && !retryingIds.has(im.id) && im.md && isImageUnsynced(im.sha256, shelf.items) && (
            <Pressable
              onPress={() => void retryImageSync(im)}
              className="absolute left-1 top-1 rounded-full bg-black/60 p-1"
              accessibilityRole="button"
              accessibilityLabel={retryingIds.has(im.id) ? t('msg.syncing') : `${t('msg.sync_failed')} ${t('action.retry')}`}
            >
              {retryingIds.has(im.id)
                ? <RefreshCw size={12} color={ICON_ON_PRIMARY} />
                : <CloudOff size={12} color={ICON_ON_PRIMARY} />}
            </Pressable>
          )}
        </Pressable>
      );
    }
    if (item) {
      return (
        <Pressable
          key={row.key}
          onPress={() => void openRemoteImage(item)}
          className={`relative h-full w-full overflow-hidden rounded-lg border-2 border-dashed bg-muted/40 ${downloadingSha === item.sha256 ? 'border-primary' : 'border-border'}`}
          accessibilityRole="button"
          accessibilityLabel={item.title || t('msg.online_only')}
        >
          <ShelfImageThumb
            key={`${user?.id}:${item.sha256}`}
            owner={user?.id}
            sha256={item.sha256}
            title={item.title || item.sha256.slice(0, 8)}
            onlineOnlyLabel={t('msg.online_only')}
            onAspectRatio={ratio => recordGalleryRatio(row.key, ratio)}
          />
          {downloadingSha === item.sha256 && (
            <View className="absolute inset-0 items-center justify-center bg-background/60">
              <ActivityIndicator size="small" color={ICON_MUTED} />
            </View>
          )}
          <Pressable
            onPress={() => removeRemoteImage(item)}
            className="absolute right-1 top-1 rounded-full bg-background/80 p-1"
            accessibilityRole="button"
            accessibilityLabel={t('action.remove')}
          >
            <X size={12} color={ICON_MUTED} />
          </Pressable>
        </Pressable>
      );
    }
    return null;
  };

  // Keep cards keyed in one flat parent so learning their intrinsic aspect
  // ratios can reflow rows without remounting/re-fetching remote thumbnails.
  const shelfLayout = justifiedImageGalleryLayout(railRows.map(row => ({ key: row.key, ratio: galleryRatios[row.key] })), galleryWidth || Math.max(1, windowWidth - 32));
  const shelfByKey = new Map(railRows.map(row => [row.key, row]));
  const imageCarousel = chromeVisible ? (
    <View className="border-t border-border bg-background" style={{ height: IMAGE_THUMBNAIL_BAND_HEIGHT }}>
      <FlatList
        ref={thumbnailRail}
        horizontal
        data={railRows}
        keyExtractor={row => row.key}
        onLayout={event => {
          thumbnailRailWidth.current = event.nativeEvent.layout.width;
          centerThumbnail(thumbnailRailWidth.current);
        }}
        contentOffset={{ x: thumbnailOffset(thumbnailRailWidth.current || windowWidth), y: 0 }}
        initialScrollIndex={Math.floor(thumbnailOffset(thumbnailRailWidth.current || windowWidth) / 80)}
        initialNumToRender={Math.max(8, Math.ceil(windowWidth / 80) + 1)}
        windowSize={5}
        getItemLayout={(_, index) => ({ index, length: 80, offset: index * 80 })}
        contentContainerStyle={{ paddingHorizontal: 16, alignItems: 'center' }}
        showsHorizontalScrollIndicator={false}
        renderItem={({ item: row, index }) => {
          const active = index === sourceIndex;
          return (
            <Pressable
              style={{ width: 72, height: 96, marginRight: 8 }}
              className={`overflow-hidden rounded-lg border-2 bg-muted/20 ${active ? 'border-primary' : 'border-border'}`}
              accessibilityRole="button"
              accessibilityLabel={`${index + 1}. ${row.local?.title || row.local?.name || row.remote?.title || t('msg.online_only')}`}
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (!active) selectSource(index);
                else if (!original) { setOriginal(true); setChromeVisible(false); revealOverlay(); }
              }}
            >
              {row.local ? <Image source={{ uri: row.local.uri }} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
                : row.remote ? <ShelfImageThumb sha256={row.remote.sha256}
                  title={row.remote.title || String(index + 1)} onlineOnlyLabel={t('msg.online_only')}
                  onAspectRatio={() => {}} /> : null}
              {(row.local?.converting || (!!downloadingSha && row.remote?.sha256 === downloadingSha)) && (
                <View className="absolute inset-0 items-center justify-center bg-background/40"><ActivityIndicator size="small" color={ICON_MUTED} /></View>
              )}
            </Pressable>
          );
        }}
      />
    </View>
  ) : null;


  const renderTextPanel = (pendingContent?: React.ReactNode) => (
              <PaginatedReader
                playback={playback}
                pendingContent={pendingContent}
                blocks={pagination.blocks}
                visibleBlocks={pagination.visibleBlocks}
                visibleStartIdx={pagination.visibleStartIdx}
                page={sourceIndex}
                totalPages={railRows.length}
                hasMeasured={pagination.hasMeasured}
                loadingTokens={pagination.loadingTokens}
                tokenCache={pagination.tokenCache}
                blockTranslations={pagination.blockTranslations}
                translationIncomplete={pagination.translationIncomplete}
                onRetryTranslations={pagination.retryTranslations}
                isTranslating={pagination.isTranslating || showTranslation !== savedTranslation}
                prevPage={() => selectSource(sourceIndex - 1)}
                nextPage={() => selectSource(sourceIndex + 1)}
                goToPage={selectSource}
                handleMeasureBlock={pagination.handleMeasureBlock}
                onVisibleBlocksChange={pagination.onVisibleBlocksChange}
                contentWidth={pagination.contentWidth}
                measureStart={pagination.measureStart}
                measureEnd={pagination.measureEnd}
                measureNonce={pagination.measureNonce}
                onViewportLayout={pagination.handleViewportLayout}
                hasPrev={sourceIndex > 0}
                hasNext={sourceIndex < railRows.length - 1}
                flipping={pagination.flipping}
                measuring={pagination.measuring}
                l2Code={l2Lang.code}
                l1Code={l1Lang.code}
                showTranslation={showTranslation}
                onToggleTranslation={() => {
                  const next = !showTranslation;
                  React.startTransition(() => {
                    previewTranslation(next);
                    updateL2(l2Lang.code, {
                      display: { ...getL2(l2Lang.code).display, translation: next },
                    });
                  });
                }}
                showTextActions
                translationSideBySide={isMd}
                selectionDictionary
                firstLineIndent
                onOpenLink={handleOpenLink}
                onOpenSearch={tocSearch.openSearch}
                highlight={tocSearch.highlight}
                onOpenAskAi={() => setAskAiOpen(true)}
                onReRecognize={() => { if (current) reRecognizeOcr(current); }}
                reRecognizeDisabled={
                  !current || current.converting
                  || (current?.reRecognizeCount ?? 0) >= OCR_RERECOGNIZE_LIMIT
                }
                onPageTextChange={setCurrentPageText}
                immersive
                immersiveReserve={{ top: insets.top + 112, bottom: 38 + insets.bottom + IMAGE_THUMBNAIL_BAND_HEIGHT }}
                bottomPanel={imageCarousel}
                chromeVisible={chromeVisible}
                onToggleChrome={toggleChrome}
                topOverlay={(
                  <Text className="max-w-[85%] text-xs text-muted-foreground" numberOfLines={1}>
                    {current?.title || current?.name || t('title.image_reader')}
                  </Text>
                )}
                pageInfoOverlay={(page, total) => (
                  <Text className="text-xs text-muted-foreground">{page} / {total}</Text>
                )}
                // Saved words carry the OCR `# title` (web parity: apps/web
                // image-reader passes `title || name || Image Reader`).
                ctx={{ readerKind: 'image', textTitle: current?.title || current?.name || t('title.image_reader'), source:bookSource('image',current?.title||current?.name||t('title.image_reader'),current?.sha256,current?.name,{kind:'image'},localSource) }}
                textScale={1}
                t={t}
              />
  );

  return (
    <View className="flex-1 bg-background">
      {firstEnablePrompt}
      {/* An OCR-synced image was refused because the language is at its plan
          limit (SPEC-130 § Pro Gate): the image stays in this device's gallery. */}
      {shelf.limitHit && (
        <View className="mx-4 mt-3 flex-row items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
          <Text className="flex-1 text-xs text-foreground">
            {t('msg.book_limit_reached', {
              kind: shelf.limitHit.kind === 'image' ? t('title.images') : t('title.my_books'),
              limit: shelf.limitHit.limit,
              proLimit: PRO_SHELF_PER_LANGUAGE,
            })}
          </Text>
          <Pressable
            onPress={shelf.clearLimitHit}
            hitSlop={8}
            className="rounded p-1 active:bg-muted"
            accessibilityRole="button"
            accessibilityLabel={t('action.close')}
          >
            <X size={14} color={ICON_MUTED} />
          </Pressable>
        </View>
      )}
      {!readerActive && (
      <View className="flex-row items-center gap-2 px-4 py-4">
        <Text numberOfLines={1} className="flex-1 text-lg font-bold text-foreground">
          {t('title.image_reader')}
        </Text>
      </View>
      )}

      {notice && (
        <View className="px-4 py-2">
          <Text className="text-center text-xs text-destructive">{notice}</Text>
          {/* Untranslated diagnostic (not prose): the HTTP status, the server's
              code and the step that failed, so a Release-build report can be
              acted on from a screenshot (SPEC-090 § Logging). */}
          {syncDetail && (
            <Text className="mt-0.5 text-center text-[10px] text-muted-foreground">{syncDetail}</Text>
          )}
        </View>
      )}

      {!readerActive ? (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
          {shelf.loading && railRows.length === 0 ? (
            <View className="flex-1 items-center justify-center gap-2 py-10">
              <ActivityIndicator size="small" color={ICON_MUTED} />
              <Text className="text-xs text-muted-foreground">{t('msg.loading')}</Text>
            </View>
          ) : railRows.length === 0 ? (
            dropPlaceholder
          ) : (
            <View className="relative w-full" style={{ height: shelfLayout.height }}
              onLayout={event => {
                const width = event.nativeEvent.layout.width;
                if (width > 0) setGalleryWidth(width);
              }}>
              {shelfLayout.tiles.map(tile => (
                <View key={tile.key} style={{ position: 'absolute', left: tile.x, top: tile.y, width: tile.width, height: tile.height }}>
                  {tile.key === 'upload' ? addTile : renderShelfTile(shelfByKey.get(tile.key)!)}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      ) : (
        <View className="flex-1">
          {downloadingSha ? (
            // An online-only image was selected: it is downloaded automatically
            // and opens as soon as it has arrived.
            renderTextPanel(<View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color={ICON_MUTED} />
              <Text className="mt-3 text-sm text-muted-foreground">{t('msg.loading')}</Text>
            </View>)
          ) : !current ? (
            // Nothing selected: the usual drop / select / paste placeholder.
            dropPlaceholder
          ) : current && current.unconfirmed && !current.converting ? (
            /* Read, but the model judged the image hard to read: the text stays
               hidden until the user answers (SPEC-090 § Low-quality images). */
            <View className="flex-1 items-center justify-center gap-3 px-8">
              <TriangleAlert size={24} color={ICON_MUTED} />
              <Text className="text-center text-sm text-foreground">
                {t('msg.image_reader_low_quality_title')}
              </Text>
              <Text className="text-center text-xs text-muted-foreground">
                {t('msg.image_reader_low_quality_body')}
              </Text>
              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={() => cancelUnconfirmed(current)}
                  className="rounded-md border border-border px-3.5 py-2 active:bg-muted"
                  accessibilityRole="button"
                  accessibilityLabel={t('action.cancel')}
                >
                  <Text className="text-xs font-medium text-foreground">{t('action.cancel')}</Text>
                </Pressable>
                <Pressable
                  onPress={() => void acceptLowQuality(current)}
                  className="rounded-md bg-primary px-3.5 py-2 active:opacity-90"
                  accessibilityRole="button"
                  accessibilityLabel={t('action.use_anyway')}
                >
                  <Text className="text-xs font-medium text-primary-foreground">{t('action.use_anyway')}</Text>
                </Pressable>
              </View>
            </View>
          ) : current ? (original ? (
              <OriginalView src={current.uri} alt={current.title || current.name}
                chrome={chromeVisible} overlayShown={overlayShown || chromeVisible} overlayOpacity={overlayOpacity}
                page={sourceIndex + 1} total={railRows.length}
                toggleChrome={toggleChrome} select={page => selectSource(page - 1)}
                carousel={imageCarousel}
              />
            ) : !hasCurrentText(current) && (current.converting || !current.recognitionFailure) ? (
            renderTextPanel(<View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color={ICON_MUTED} />
              <Text className="mt-3 text-sm text-muted-foreground">{t('msg.recognizing_text')}</Text>
            </View>)
          ) : current.recognitionFailure && !hasCurrentText(current) ? (
            renderTextPanel(<TextRecognitionError source="image" kind={current.recognitionFailure}
              onRetry={() => retryOcr(current)} onOriginal={() => setOriginal(true)} />)
          ) : (
            <View className="min-h-0 flex-1">
              {renderTextPanel()}
              {current.recognitionFailure && (
                <TextRecognitionError source="image" kind={current.recognitionFailure}
                  onRetry={() => retryOcr(current)} compact />
              )}
            </View>
          )) : null}
          {!original && current?.unconfirmed && !current.converting && imageCarousel}
        </View>
      )}

      {/* Full-size preview of the image being read (web parity: tapping the
          current thumbnail opens it). Pinch zooms, tap toggles 1× ↔ 2×, drag pans
          while zoomed — the same ZoomableImage the PDF page preview uses. */}
      <Modal
        visible={previewEntry !== null}
        transparent
        animationType="fade"
        onRequestClose={closePreview}
        supportedOrientations={['portrait', 'landscape']}
      >
        <View className="flex-1 bg-black/80" style={{ paddingTop: insets.top + 8 }}>
          <View className="flex-row justify-end px-4 py-2">
            <Pressable
              onPress={closePreview}
              className="rounded-full bg-background/90 p-2"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
            >
              <X size={18} color={ICON_MUTED} />
            </Pressable>
          </View>
          <View className="flex-1 p-3">
            {previewEntry ? (
              <ZoomableImage
                uri={previewEntry.uri}
                accessibilityLabel={previewEntry.title || previewEntry.name}
                style={{ width: '100%', height: '100%' }}
              />
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Low-quality warning: the model could not read the uploaded image cleanly
          (a photo that never finished downloading from iCloud, a blurry shot).
          Shows the image that was actually sent, so the user sees why. */}
      <Dialog.Root open={!!confirmEntry} onOpenChange={(open) => {
        if (open) return;
        const entry = confirmEntry;
        const acted = lowQualityActionRef.current;
        lowQualityActionRef.current = false;
        setConfirmId(null);
        // Dismissing is not a silent "keep": an image the model could not read
        // must either be accepted or leave the gallery (SPEC-090 § Low-quality
        // images, revised 2026-12-09).
        if (!acted && entry) cancelUnconfirmed(entry);
      }}>
        <Dialog.Portal>
          <Dialog.Content className="max-w-md">
            <Dialog.Title>{t('msg.image_reader_low_quality_title')}</Dialog.Title>
            {confirmEntry && (
              <View className="gap-3">
                <View className="items-center overflow-hidden rounded-lg border border-border bg-muted/40 p-2">
                  <Image
                    source={{ uri: confirmEntry.uri }}
                    style={{ width: 160, height: 160 }}
                    resizeMode="contain"
                  />
                </View>
                <Text className="text-sm text-muted-foreground">
                  {t('msg.image_reader_low_quality_body')}
                </Text>
                <View className="flex-row justify-end gap-2">
                  <Pressable
                    onPress={() => { lowQualityActionRef.current = true; cancelUnconfirmed(confirmEntry); }}
                    className="rounded-md border border-border px-3.5 py-2 active:bg-muted"
                    accessibilityRole="button"
                    accessibilityLabel={t('action.cancel')}
                  >
                    <Text className="text-xs font-medium text-foreground">{t('action.cancel')}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => { lowQualityActionRef.current = true; void acceptLowQuality(confirmEntry); }}
                    className="rounded-md bg-primary px-3.5 py-2 active:opacity-90"
                    accessibilityRole="button"
                    accessibilityLabel={t('action.use_anyway')}
                  >
                    <Text className="text-xs font-medium text-primary-foreground">{t('action.use_anyway')}</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* ── "Ask AI" summary chat (image reader) ── */}
      <ReaderAskAiSheet
        open={askAiOpen}
        onClose={() => setAskAiOpen(false)}
        title={current?.title || current?.name || t('title.image_reader')}
        presets={READER_ASK_AI_TEXT_PRESETS}
        storageKey={currentId ? `lp-ask-ai:image:${currentId}` : undefined}
        content={
          {
            text: currentText,
            page: currentPageText,
            chapter: null,
            bookUpToChapter: null,
          } satisfies ReaderAiContent
        }
        onQuotePress={tocSearch.openSearchFor}
      />

      {/* ── In-content search modal (image reader) ── */}
      <ReaderTocSearchOverlays
        headings={tocSearch.headings}
        tocOpen={tocSearch.tocOpen}
        onTocClose={() => tocSearch.setTocOpen(false)}
        onTocSelect={tocSearch.handleTocSelect}
        searchOpen={tocSearch.searchOpen}
        onSearchClose={() => tocSearch.setSearchOpen(false)}
        onSearchSelect={tocSearch.handleSearchSelect}
        blocks={pagination.blocks}
        searchQuery={tocSearch.searchQuery}
        searchNonce={tocSearch.searchNonce}
      />

      {readerActive && (
        <>
          <Animated.View
            pointerEvents={chromeVisible ? 'auto' : 'none'}
          accessibilityElementsHidden={!chromeVisible}
          importantForAccessibility={chromeVisible ? 'auto' : 'no-hide-descendants'}
            className="absolute inset-x-0 top-0 z-30"
            style={{ transform: [{ translateY: topChromeTranslateY }] }}
          >
            <ReaderChromeProvider immersed={false}>
              <Header />
            </ReaderChromeProvider>
          </Animated.View>
          <ViewSwitch overlayShown={overlayShown || chromeVisible} overlayOpacity={overlayOpacity} chromeShift={chromeActionShift} original={original} toggle={() => setOriginal(v => !v)} chromeInset={chromeRightMargin} />
          <Animated.View
            className="absolute z-40 flex-row items-center gap-2"
            pointerEvents={overlayShown ? 'auto' : 'none'}
            style={{ top: insets.top + (57 - 36) / 2, right: chromeRightMargin, opacity: overlayOpacity, transform: [{ translateY: chromeActionShift }] }}
          >
            <Button
              onPress={toggleChrome}
              variant="outline"
              className={original ? 'border-input/30 bg-background/30 active:bg-muted/30' : undefined}
              size="sm"
              accessibilityRole="button"
              accessibilityState={{ expanded: chromeVisible }}
            accessibilityLabel={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
            >
              <PanelTopOpen size={14} color={original ? overlayForeground : ICON_MUTED} />
              {isMd && <Text className={buttonTextClass('outline')}>{t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}</Text>}
            </Button>
            <Button
              onPress={closeReader}
              variant="outline"
              className={original ? 'border-input/30 bg-background/30 active:bg-muted/30' : undefined}
              size="sm"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
            >
              <X size={14} color={original ? overlayForeground : ICON_MUTED} />
              {isMd && <Text className={buttonTextClass('outline')}>{t('action.close')}</Text>}
            </Button>
          </Animated.View>
        </>
      )}
    </View>
  );
}
