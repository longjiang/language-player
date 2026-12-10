/**
 * Native PDF render spike — SPEC-089 § Mobile implementation, ADR-0061 task 1.
 *
 * TEMPORARY: this module exists only to prove the local `PdfRender` module on a
 * device/simulator and to record timings. Delete it with `app/pdf-spike.tsx`
 * once the PDF reader ships.
 *
 * Two entry points share it:
 *   - `app/pdf-spike.tsx` renders the report and the rendered images (reachable
 *     by deep link on a simulator);
 *   - `app/_layout.tsx` runs it headlessly at boot when Metro is started with
 *     `EXPO_PUBLIC_PDF_SPIKE=1`, so a physical device can be measured without a
 *     deep link (`devicectl` cannot open one).
 *
 * What it proves:
 *   - the local Expo module autolinks and resolves in a dev build;
 *   - PDFKit opens the fixture and returns page count + a nested outline;
 *   - a page renders to a FILE at thumbnail scale and at the OCR payload scale;
 *   - JPEG vs PNG size at the OCR scale (the /vision budget decision);
 *   - how long open / per-page renders take on the host device.
 */
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { log } from '@/lib/logger';
import {
  closePdf,
  isPdfRenderAvailable,
  openPdf,
  renderPdfPage,
  type PdfInfo,
  type PdfRenderResult,
} from '../modules/pdf-render/src';

/** The fixture: 40 text pages, 4 chapters with 2 sections each. */
const FIXTURE = require('../modules/pdf-render/test-fixtures/spike.pdf');

export interface PdfSpikeResult {
  failed: string | null;
  thumbUri: string | null;
  jpegUri: string | null;
  pngUri: string | null;
  /** Full report lines, for the screen. The headless path logs them too. */
  lines: { label: string; value: string }[];
}

export type PdfSpikeReport = (label: string, value: string) => void;

/** Run the whole spike. Never throws: a failure is reported as `failed`. */
export async function runPdfSpike(report: PdfSpikeReport): Promise<PdfSpikeResult> {
  const lines: { label: string; value: string }[] = [];
  const result: PdfSpikeResult = {
    failed: null,
    thumbUri: null,
    jpegUri: null,
    pngUri: null,
    lines,
  };
  const say: PdfSpikeReport = (label, value) => {
    lines.push({ label, value });
    report(label, value);
  };

  let uri: string | null = null;
  try {
    say('platform', `${Platform.OS} ${String(Platform.Version)}`);
    say('module available', String(isPdfRenderAvailable()));
    if (!isPdfRenderAvailable()) {
      result.failed = 'PdfRender is missing from this build — Expo Go, or a build without the module.';
      return result;
    }

    const asset = Asset.fromModule(FIXTURE);
    await asset.downloadAsync();
    uri = asset.localUri ?? asset.uri;
    say('fixture', `${uri.split('/').pop() ?? uri} (${new File(uri).size ?? '?'} bytes)`);

    // ── open: page count + outline ──
    let started = Date.now();
    const info: PdfInfo = await openPdf(uri);
    say(
      'open',
      `${Date.now() - started} ms — ${info.pageCount} pages, ${countOutline(info)} outline nodes, title=${info.title ?? 'none'}`,
    );

    // ── one thumbnail at the rail's scale ──
    started = Date.now();
    const thumb = await renderPdfPage(uri, 1, { maxDimension: 320, format: 'jpeg', quality: 70 });
    say('thumb p1 (<=320)', describe(thumb, Date.now() - started));
    result.thumbUri = thumb.uri;

    // ── the OCR page at the production budget, both encodings ──
    started = Date.now();
    const jpeg = await renderPdfPage(uri, 1, { maxDimension: 1600, format: 'jpeg', quality: 90 });
    say('ocr p1 jpeg q90 (<=1600)', describe(jpeg, Date.now() - started));
    result.jpegUri = jpeg.uri;

    started = Date.now();
    const png = await renderPdfPage(uri, 1, { maxDimension: 1600, format: 'png' });
    say('ocr p1 png (<=1600)', describe(png, Date.now() - started));
    result.pngUri = png.uri;

    // ── amortised thumbnail cost over the next five pages ──
    started = Date.now();
    for (let page = 2; page <= 6; page += 1) {
      await renderPdfPage(uri, page, { maxDimension: 320, format: 'jpeg', quality: 70 });
    }
    say('thumbs p2-p6', `${Date.now() - started} ms total`);

    // ── a cached re-render must be instant ──
    started = Date.now();
    await renderPdfPage(uri, 1, { maxDimension: 1600, format: 'jpeg', quality: 90 });
    say('ocr p1 jpeg (cached)', `${Date.now() - started} ms`);

    // ── outline shape, so the TOC mapping can be checked by eye ──
    const first = info.outline[0];
    if (first) {
      const child = first.children?.[0];
      say(
        'outline[0]',
        `"${first.title}" -> page ${first.page}` +
          (child ? `, ${first.children?.length ?? 0} children (first at page ${child.page})` : ''),
      );
    }
    say('result', 'PASS');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result.failed = message;
    say('result', `FAILED: ${message}`);
  } finally {
    if (uri) await closePdf(uri).catch(() => undefined);
  }
  return result;
}

function describe(render: PdfRenderResult, ms: number): string {
  const bytes = new File(render.uri).size ?? 0;
  return `${ms} ms — ${render.width}x${render.height}, ${Math.round(bytes / 1024)} KB`;
}

function countOutline(info: PdfInfo): number {
  let count = 0;
  const walk = (nodes: PdfInfo['outline']) => {
    for (const node of nodes) {
      count += 1;
      if (node.children) walk(node.children);
    }
  };
  walk(info.outline);
  return count;
}

/** Headless entry point: logs the report and never throws. */
export async function logPdfSpike(): Promise<void> {
  log('[pdf-spike] starting native PDF render spike');
  await runPdfSpike((label, value) => log(`[pdf-spike] ${label}: ${value}`));
}
