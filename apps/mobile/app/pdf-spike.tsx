/**
 * PDF native-render spike screen (SPEC-089 § Mobile implementation, ADR-0061
 * task 1).
 *
 * TEMPORARY: not linked from any menu; delete with `lib/pdf-spike.ts` and the
 * fixture once the PDF reader ships. On a simulator:
 *   xcrun simctl openurl booted "languageplayer://pdf-spike"
 * On a physical device use the headless path instead (Metro started with
 * EXPO_PUBLIC_PDF_SPIKE=1), because devicectl cannot open a URL.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { log } from '@/lib/logger';
import { runPdfSpike, type PdfSpikeResult } from '@/lib/pdf-spike';

export default function PdfSpikeScreen() {
  const [result, setResult] = useState<PdfSpikeResult | null>(null);
  const [running, setRunning] = useState(false);
  const [devOnly, setDevOnly] = useState(false);
  const ranRef = useRef(false);

  const run = useCallback(async () => {
    if (running) return;
    // A release build can reach this route by deep link; never run the spike there.
    if (!__DEV__) {
      setDevOnly(true);
      return;
    }
    setRunning(true);
    setResult(null);
    setResult(await runPdfSpike((label, value) => log(`[pdf-spike] ${label}: ${value}`)));
    setRunning(false);
  }, [running]);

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

      {devOnly && (
        <View className="mt-4 rounded-md border border-border bg-muted p-3">
          <Text className="text-sm text-muted-foreground">Dev builds only.</Text>
        </View>
      )}

      {result?.failed && (
        <View className="mt-4 rounded-md border border-destructive/50 bg-destructive/10 p-3">
          <Text className="text-sm text-destructive">FAILED: {result.failed}</Text>
        </View>
      )}

      <View className="mt-4 gap-1">
        {(result?.lines ?? []).map((line, index) => (
          <View key={`${line.label}-${index}`} className="flex-row gap-2">
            <Text className="w-40 shrink-0 text-xs font-semibold text-foreground">{line.label}</Text>
            <Text className="flex-1 text-xs text-muted-foreground">{line.value}</Text>
          </View>
        ))}
      </View>

      {result?.thumbUri && (
        <View className="mt-6">
          <Text className="mb-2 text-xs font-semibold text-foreground">Thumbnail (≤320, jpeg q70)</Text>
          <Image source={{ uri: result.thumbUri }} style={{ width: 160, height: 226 }} resizeMode="contain" />
        </View>
      )}
      {result?.jpegUri && (
        <View className="mt-6">
          <Text className="mb-2 text-xs font-semibold text-foreground">OCR page (≤1600, jpeg q90)</Text>
          <Image source={{ uri: result.jpegUri }} style={{ width: '100%', height: 420 }} resizeMode="contain" />
        </View>
      )}
      {result?.pngUri && (
        <View className="mt-6">
          <Text className="mb-2 text-xs font-semibold text-foreground">OCR page (≤1600, png)</Text>
          <Image source={{ uri: result.pngUri }} style={{ width: '100%', height: 420 }} resizeMode="contain" />
        </View>
      )}
    </ScrollView>
  );
}
