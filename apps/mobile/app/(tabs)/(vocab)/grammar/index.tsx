import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { PageContainer } from '@/components/layout/PageContainer';
import { Pressable } from '@/components/ui/pressable';
import { GrammarBrowser } from '@/components/grammar/GrammarBrowser';
import { supportsGrammar } from '@/lib/grammar-scale';
import { loadGrammarData, type GrammarLoadResult } from '@/lib/grammar-data';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log } from '@/lib/logger';

/**
 * Study → Grammar: the Chinese grammar browser (SPEC-119 § Mobile port).
 *
 * The screen owns the corpus load and its two non-happy states (loading, failed with Retry); the
 * browser owns every filter and the pages. The corpus is fetched once per session by
 * `lib/grammar-data.ts`, so re-entering this screen — or opening a point — does not refetch it.
 */
export default function GrammarScreen() {
  const t = useT();
  const { l2Lang } = useLanguage();
  const { restore } = useLocalSearchParams<{ restore?: string }>();

  const [result, setResult] = useState<GrammarLoadResult | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    void loadGrammarData().then((next) => {
      if (cancelled) return;
      log(
        '[LP Mobile] grammar browser load: %s',
        next.ok ? `${next.data.items.length} items + ${next.data.bank.length} bank rows` : `failed: ${next.error}`,
      );
      setResult(next);
    });
    return () => {
      cancelled = true;
    };
  }, [retryKey]);

  // Grammar data exists for Chinese only (SPEC-119 § Non-goals). The nav item is hidden for other
  // L2s, so this is only reachable from a stale link or a language switch while the screen is
  // open: send the learner back to Study rather than showing an empty browser.
  if (!supportsGrammar(l2Lang.code)) {
    log('[LP Mobile] grammar browser: %s has no grammar data, leaving', l2Lang.code);
    return <Redirect href={'/(tabs)/(vocab)' as never} />;
  }

  if (result === null) {
    return (
      <PageContainer maxWidth="5xl">
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={ICON_MUTED} />
        </View>
      </PageContainer>
    );
  }

  if (!result.ok) {
    return (
      <PageContainer maxWidth="5xl">
        <View className="flex-1 items-center justify-center px-4">
          <View className="w-full rounded-lg border border-border bg-card p-6">
            {/* The technical reason is logged by lib/grammar-data; the learner gets a
                localized line rather than the endpoint's error string. */}
            <Text className="text-center text-sm text-muted-foreground">
              {t('msg.something_wrong')}
            </Text>
            <Pressable
              onPress={() => setRetryKey((key) => key + 1)}
              accessibilityRole="button"
              className="mt-4 self-center rounded-md border border-border px-3 py-1.5"
            >
              <Text className="text-sm text-foreground">{t('action.retry')}</Text>
            </Pressable>
          </View>
        </View>
      </PageContainer>
    );
  }

  return (
    <PageContainer maxWidth="5xl">
      <GrammarBrowser
        data={result.data}
        l2Code={l2Lang.code}
        initialQuery={typeof restore === 'string' ? restore : undefined}
      />
    </PageContainer>
  );
}
