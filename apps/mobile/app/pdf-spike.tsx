/**
 * PDF native-render spike (SPEC-089 § Mobile implementation, ADR-0061 task 1).
 *
 * TEMPORARY: this screen exists only to prove the native module on a device and
 * to record timings. It is not linked from the UI; reach it with
 *   xcrun simctl openurl booted "languageplayer://pdf-spike"
 * and delete it (with the fixture) once the PDF reader ships.
 *
 * What it proves:
 *   - the local Expo module autolinks and resolves in a dev build;
 *   - PDFKit opens the fixture and returns page count + a nested outline;
 *   - a page renders to a FILE at thumbnail scale and at the OCR payload scale;
 *   - JPEG vs PNG size at the OCR scale (the /vision budget decision);
 *   - how long open / per-page renders take on the host device.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Platform, ScrollView, Text, View } from 'react-native';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Pressable } from '@/components/ui/pressable';
import { log } from '@/lib/logger';
import {
  closePdf,
  isPdfRenderAvailable,
  openPdf,
  renderPdfPage,
  type PdfInfo,
  type PdfRenderResult,
} from '../modules/pdf-render/src';

/** The fixture: 40 text pages, 4 chapters with 2 sections each (ADR-0061 task 1). */
const FIXTURE = require('../modules/pdf-render/test-fixtures/spike.pdf');

interface Line {
  label: string;
  value: string;
}

export default function PdfSpikeScreen() {
  const [lines, setLines] = useState<Line[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [jpeg, setJpeg] = useState<string | null>(null);
  const [png, setPng] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const ranRef = useRef(false);

  const say = useCallback((label: string, value: string) => {
    setLines((prev) => [...prev, { label, value }]);
    log(`[pdf-spike] ${label}: ${value}`);
  }, []);

  const run = useCallback(async () => {
    if (running) return;
    // A release build can reach this route by deep link; never run the spike there.
    if (!__DEV__) {
      setFailed('Dev builds only.');
      return;
    }
    setRunning(true);
    setLines([]);
    setFailed(null);
    setThumb(null);
    setJpeg(null);
    setPng(null);
    let uri: string | null = null;

    try {
      say('platform', `${Platform.OS} ${String(Platform.Version)}`);
      say('module available', String(isPdfRenderAvailable()));
      if (!isPdfRenderAvailable()) {
        setFailed('PdfRender is missing from this build — this is Expo Go or a build without the module.');
        return;
      }

      const asset = Asset.fromModule(FIXTURE);
      await asset.downloadAsync();
      uri = asset.localUri ?? asset.uri;
      say('fixture', `${uri.split('/').pop() ?? uri} (${new File(uri).size ?? '?'} bytes)`);

      // ── open: page count + outline ──
      let started = Date.now();
      const info: PdfInfo = await openPdf(uri);
      say('open', `${Date.now() - started} ms — ${info.pageCount} pages, ${countOutline(info)} outline nodes, title=${info.title ?? 'none'}`);

      // ── one thumbnail at the rail's scale ──
      started = Date.now();
      const thumbResult = await renderPdfPage(uri, 1, { maxDimension: 320, format: 'jpeg', quality: 70 });
      say('thumb p1 (≤320)', describe(thumbResult, Date.now() - started));
      setThumb(thumbResult.uri);

      // ── the OCR page at the production budget, both encodings ──
      started = Date.now();
      const jpegResult = await renderPdfPage(uri, 1, { maxDimension: 1600, format: 'jpeg', quality: 90 });
      say('ocr p1 jpeg q90 (≤1600)', describe(jpegResult, Date.now() - started));
      setJpeg(jpegResult.uri);

      started = Date.now();
      const pngResult = await renderPdfPage(uri, 1, { maxDimension: 1600, format: 'png' });
      say('ocr p1 png (≤1600)', describe(pngResult, Date.now() - started));
      setPng(pngResult.uri);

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
      if (info.outline.length > 0) {
        const first = info.outline[0]!;
        say(
          'outline[0]',
          `"${first.title}" → page ${first.page}` +
            (first.children?.length ? `, ${first.children.length} children (first at page ${first.children[0]!.page})` : ''),
        );
      }
      say('result', 'PASS');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setFailed(message);
      log(`[pdf-spike] FAILED: ${message}`);
    } finally {
      if (uri) await closePdf(uri).catch(() => undefined);
      setRunning(false);
    }
  }, [running, say]);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 16 }}>
      <Text className="text-lg font-bold text-foreground">PDF native-render spike</Text>
      <Text className="mt-1 text-xs text-muted-foreground">
        ADR-0061 task item 1. Proves PDFKit/PdfRenderer through the local module and records timings.
      </Text>

      <Pressable
        onPress={() => void run()}
        className="mt-4 self-start rounded-md bg-primary px-4 py-2 active:opacity-80"
        accessibilityRole="button"
      >
        <Text className="text-sm font-semibold text-primary-foreground">
          {running ? 'Running…' : 'Run again'}
        </Text>
      </Pressable>

      {failed && (
        <View className="mt-4 rounded-md border border-destructive/50 bg-destructive/10 p-3">
          <Text className="text-sm text-destructive">FAILED: {failed}</Text>
        </View>
      )}

      <View className="mt-4 gap-1">
        {lines.map((line, index) => (
          <View key={`${line.label}-${index}`} className="flex-row gap-2">
            <Text className="w-40 shrink-0 text-xs font-semibold text-foreground">{line.label}</Text>
            <Text className="flex-1 text-xs text-muted-foreground">{line.value}</Text>
          </View>
        ))}
      </View>

      {thumb && (
        <View className="mt-6">
          <Text className="mb-2 text-xs font-semibold text-foreground">Thumbnail (≤320, jpeg q70)</Text>
          <Image source={{ uri: thumb }} style={{ width: 160, height: 226 }} resizeMode="contain" />
        </View>
      )}
      {jpeg && (
        <View className="mt-6">
          <Text className="mb-2 text-xs font-semibold text-foreground">OCR page (≤1600, jpeg q90)</Text>
          <Image source={{ uri: jpeg }} style={{ width: '100%', height: 420 }} resizeMode="contain" />
        </View>
      )}
      {png && (
        <View className="mt-6">
          <Text className="mb-2 text-xs font-semibold text-foreground">OCR page (≤1600, png)</Text>
          <Image source={{ uri: png }} style={{ width: '100%', height: 420 }} resizeMode="contain" />
        </View>
      )}
    </ScrollView>
  );
}

function describe(result: PdfRenderResult, ms: number): string {
  const bytes = new File(result.uri).size ?? 0;
  return `${ms} ms — ${result.width}x${result.height}, ${Math.round(bytes / 1024)} KB`;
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
