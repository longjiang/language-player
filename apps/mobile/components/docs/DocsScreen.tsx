import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Linking, Alert, Keyboard } from 'react-native';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { SearchBar } from '@/components/ui/search-bar';
import { useLocalSearchParams } from 'expo-router';
import { guidesWithFallback, stripDocIcons, DOCS, DOCS_BY_LOCALE, docCategoryTranslationKey, docNavigationCategory, compareDocCategories, compareDocArticles, type HelpArticle, type DocEntry } from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { DocLabel } from './DocLabel';
import { MarkdownText } from '@/components/MarkdownText';
import { ArrowUpRight, BookOpen, List, Mail, MessageCircle, X } from 'lucide-react-native';
import { PageContainer } from '@/components/layout/PageContainer';
import { SupportFeedbackForm } from '@/components/support/SupportFeedbackForm';
import { AskAiButton } from '@/components/docs/AskAiButton';

function stripMarkdown(text: string): string {
  return stripDocIcons(text)
    .replace(/^#{1,6} /gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

/** Slugify a heading for the TOC anchor — matches apps/web (rehype-slug). */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Extract H2/H3 headings from markdown content (matches web's extractToc). */
function extractToc(content: string): { level: number; text: string; id: string }[] {
  const headings: { level: number; text: string; id: string }[] = [];
  const regex = /^(##|###) (.+)$/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const level = match[1]!.length;
    const text = match[2]!.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1');
    headings.push({ level, text, id: slugify(text) });
  }
  return headings;
}

export function DocsScreen({ support = false, article, onClose }: { support?: boolean; article?: HelpArticle; onClose?: () => void }) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { path } = useLocalSearchParams<{ path?: string }>();
  const pathParam = article ?? path;
  const { isSm, isXl } = useResponsive();
  const [query, setQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | undefined>(pathParam);
  const localeDocs = useMemo(() => guidesWithFallback(
    DOCS_BY_LOCALE[l1Lang.code] ?? [], DOCS, d => d.path,
  ), [l1Lang.code]);
  const selectedDoc = localeDocs.find(doc => doc.path === selectedPath);
  const [tocOpen, setTocOpen] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const headingOffsets = useRef<Record<string, number>>({});
  const [markdownY, setMarkdownY] = useState(0);

  // Web deep links and contextual shortcuts use the same embedded directory.
  useEffect(() => {
    setSelectedPath(pathParam);
    setTocOpen(false);
    headingOffsets.current = {};
  }, [pathParam]);

  const filtered = useMemo(() => {
    if (!query.trim()) return localeDocs;
    const q = query.toLowerCase();
    return localeDocs.filter((d) => d.title.toLowerCase().includes(q) || stripDocIcons(d.content).toLowerCase().includes(q));
  }, [query, localeDocs]);

  // Split into root-level (no / in path) and categorized docs
  const { rootDocs, categorizedDocs } = useMemo(() => {
    const roots: DocEntry[] = [];
    const cats: DocEntry[] = [];
    for (const doc of filtered) {
      if (doc.path.includes('/')) {
        cats.push(doc);
      } else {
        roots.push(doc);
      }
    }
    return { rootDocs: roots.sort(compareDocArticles), categorizedDocs: cats };
  }, [filtered]);

  // Group categorized docs by category
  const grouped = useMemo(() => {
    const map: Record<string, DocEntry[]> = {};
    for (const doc of categorizedDocs) {
      const cat = docNavigationCategory(doc.path) || 'general';
      if (!map[cat]) map[cat] = [];
      map[cat]!.push(doc);
    }
    return Object.fromEntries(Object.entries(map).sort(([a], [b]) => compareDocCategories(a, b)).map(([cat, docs]) => [cat, docs.sort(compareDocArticles)]));
  }, [categorizedDocs]);

  const handleSelectDoc = (doc: DocEntry) => {
    Keyboard.dismiss();
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
    setSelectedPath(doc.path);
    setTocOpen(false);
    headingOffsets.current = {};
  };

  const scrollToHeading = (id: string) => {
    const y = (headingOffsets.current[id] ?? 0) + markdownY - 12;
    scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: true });
    setTocOpen(false);
  };

  // Heading render-rule overrides record each heading's offset for TOC scrolling.
  const makeHeadingRule = (level: 2 | 3) => (
    node: any,
    children: any[],
    _parent: any[],
    styles: any,
  ) => {
    const raw = String(node.content ?? '');
    const text = raw.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1');
    const id = slugify(text);
    return (
      <View
        key={node.key}
        style={styles[`_VIEW_SAFE_heading${level}`]}
        onLayout={(e) => {
          headingOffsets.current[id] = e.nativeEvent.layout.y;
        }}
      >
        {children}
      </View>
    );
  };

  // ── Selected doc detail view ──
  if (selectedDoc) {
    const isRootDoc = !selectedDoc.path.includes('/');
    const headings = extractToc(selectedDoc.content);
    // The Markdown article owns its H1; only supply a fallback for content
    // that does not start with an article title.
    const hasArticleTitle = /^#[ \t]+\S/.test(selectedDoc.content.trimStart());

    const tocSidebar = (
      <View className="flex-1">
        {isXl && (
          <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('docs.table_of_contents')}
          </Text>
        )}
        <ScrollView className="flex-1">
          {rootDocs.map((doc) => (
            <Pressable key={doc.path} onPress={() => handleSelectDoc(doc)} className="py-1.5 active:bg-muted">
              <Text
                className={
                  doc.path === selectedDoc.path
                    ? 'text-sm font-medium text-primary'
                    : 'text-sm text-foreground'
                }
              >
                {doc.title}
              </Text>
            </Pressable>
          ))}
          {Object.entries(grouped).map(([cat, catDocs]) => (
            <View key={cat} className="mt-3">
              <Text className="mb-1 text-xs font-bold uppercase text-muted-foreground">
                {t(docCategoryTranslationKey(cat))}
              </Text>
              {catDocs.map((doc) => (
                <Pressable key={doc.path} onPress={() => handleSelectDoc(doc)} className="py-1.5 active:bg-muted">
                  <Text
                    className={
                      doc.path === selectedDoc.path
                        ? 'text-sm font-medium text-primary'
                        : 'text-sm text-foreground'
                    }
                  >
                    {doc.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>

        {headings.length > 0 && (
          <View className="mt-4 border-t border-border pt-3">
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('docs.on_this_page')}
            </Text>
            {headings.map((h) => (
              <Pressable
                key={h.id}
                onPress={() => scrollToHeading(h.id)}
                className="py-1.5 active:bg-muted"
                style={{ paddingLeft: 4 + (h.level - 2) * 12 }}
              >
                <Text className="text-sm text-muted-foreground">{h.text}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );

    const docToolbar = (
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Button variant="link" onPress={onClose ?? (() => setSelectedPath(undefined))} className="self-start">
          {onClose ? <><X size={18} color={ICON_PRIMARY} /><Text className={buttonTextClass('link')}>{t('action.close')}</Text></>
            : <Text className={buttonTextClass('link')}>← {t('action.back')}</Text>}
        </Button>
        <View className="flex-row flex-wrap items-center gap-2">
          <AskAiButton />
          {!isXl && (
            <Button
              onPress={() => setTocOpen(true)}
              variant="outline"
              size="icon"
              accessibilityLabel={t('docs.table_of_contents')}
              accessibilityState={{ expanded: tocOpen }}
            >
              <List size={18} color={ICON_MUTED} />
            </Button>
          )}
        </View>
      </View>
    );

    const docContent = (
      <>
        {!hasArticleTitle && (
          <Text accessibilityRole="header" className="text-xl font-bold text-foreground mb-2">
            {selectedDoc.title}
          </Text>
        )}
        {!isRootDoc && (
          <Text className="text-xs font-bold text-primary uppercase mb-4">
            {t(docCategoryTranslationKey(docNavigationCategory(selectedDoc.path) || 'general'))}
          </Text>
        )}

        {/* ── Markdown content — web-style prose, no card panel ── */}
        <View key={selectedDoc.path} onLayout={(e) => setMarkdownY(e.nativeEvent.layout.y)}>
          <MarkdownText
            renderLabel={text => <DocLabel text={text} />}
            onOpenLink={href => {
              const slug = /^\/docs\/([^?#]+)/.exec(href)?.[1];
              if (slug) {
                const target = localeDocs.find(d => d.path === slug);
                if (target) handleSelectDoc(target);
              } else if (/^(https?:\/\/|mailto:)/i.test(href)) {
                void Linking.openURL(href).catch(() => Alert.alert(href));
              }
            }}
            rules={{
              heading2: makeHeadingRule(2),
              heading3: makeHeadingRule(3),
            }}
          >
            {selectedDoc.content}
          </MarkdownText>
        </View>
      </>
    );

    return (
      <PageContainer maxWidth="7xl">
        {isXl ? (
          /* ≥1280: persistent right-side TOC (matches web's sticky xl sidebar). */
          <View className="flex-1 flex-row">
            <ScrollView ref={scrollRef} className="flex-1 px-4 py-5">
              <View className="w-full max-w-3xl">
                <View className="mb-4">{docToolbar}</View>
                {docContent}
              </View>
            </ScrollView>
            <View className="w-56 shrink-0 border-l border-border p-4">{tocSidebar}</View>
          </View>
        ) : (
          <>
            {/* Keep the compact TOC reachable after scrolling; all three
                actions occupy normal layout space above the scroll body. */}
            <View className="px-4 pt-5 pb-2">
              <View className="w-full max-w-3xl">{docToolbar}</View>
            </View>
            <ScrollView ref={scrollRef} className="flex-1 px-4 pt-2 pb-5">
              <View className="w-full max-w-3xl">{docContent}</View>
            </ScrollView>

            {/* Slide-in TOC below xl, matching web's xl:hidden drawer. */}
            {tocOpen && (
              <>
                <Pressable
                  className="absolute inset-0 z-40 bg-black/30"
                  onPress={() => setTocOpen(false)}
                />
                <View className="absolute bottom-0 right-0 top-0 z-50 w-72 border-l border-border bg-background p-4">
                  <View className="mb-3 flex-row items-center justify-between">
                    <Text className="text-sm font-semibold text-foreground">
                      {t('docs.table_of_contents')}
                    </Text>
                    <Button variant="ghost" size="icon" onPress={() => setTocOpen(false)} accessibilityLabel={t('action.close')}>
                      <X size={18} color={ICON_MUTED} />
                    </Button>
                  </View>
                  {tocSidebar}
                </View>
              </>
            )}

          </>
        )}
      </PageContainer>
    );
  }

  // ── Doc listing view ──
  return (
    <PageContainer>
      <ScrollView className="flex-1 px-4 py-5" keyboardShouldPersistTaps="handled">
      {support && (
        <View className="mb-8">
          <Text className="text-3xl font-bold text-foreground">{t('title.support')}</Text>
          <Text className="mt-3 text-muted-foreground">{t('msg.contact_support')}</Text>
          <View className={`mt-5 gap-3 ${isSm ? 'flex-row items-stretch' : 'flex-col'}`}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('action.email_support')}
              onPress={() => void Linking.openURL('mailto:support@zerotohero.ca').catch(() =>
                Alert.alert(t('action.email_support'), 'support@zerotohero.ca'))}
              className={`flex-row items-center gap-3 rounded-xl border border-border bg-card p-4 active:bg-muted ${isSm ? 'flex-1' : ''}`}
            >
              <Mail size={24} color={ICON_PRIMARY} />
              <View className="flex-1">
                <Text className="font-semibold text-foreground">{t('action.email_support')}</Text>
                <Text selectable className="mt-1 text-sm text-primary underline">support@zerotohero.ca</Text>
              </View>
              <ArrowUpRight size={16} color={ICON_MUTED} />
            </Pressable>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('label.discord_server')}
              onPress={() => void Linking.openURL('https://discord.gg/D7vKcuKXuA').catch(() =>
                Alert.alert(t('label.discord_server'), 'https://discord.gg/D7vKcuKXuA'))}
              className={`flex-row items-center gap-3 rounded-xl border border-border bg-card p-4 active:bg-muted ${isSm ? 'flex-1' : ''}`}
            >
              <MessageCircle size={24} color={ICON_PRIMARY} />
              <Text className="flex-1 font-semibold text-foreground">{t('label.discord_server')}</Text>
              <ArrowUpRight size={16} color={ICON_MUTED} />
            </Pressable>
          </View>
          <View className="mt-5"><SupportFeedbackForm l1={l1Lang.code} l2={l2Lang?.code} /></View>
        </View>
      )}
      <View className="mb-1 flex-row items-center justify-between">
        <Text className="text-2xl font-bold text-foreground">{t(support ? 'title.documentation' : 'title.docs')}</Text>
        <AskAiButton />
      </View>

      {/* Search */}
      <View className="mb-4 mt-5">
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={t(support ? 'docs.search_placeholder' : 'placeholder.filter')}
        />
      </View>

      {filtered.length === 0 ? (
        <View className="items-center mt-10">
          <BookOpen size={40} color={ICON_MUTED} style={{ opacity: 0.3 }} />
          <Text className="text-center mt-4 text-sm text-muted-foreground">{t('msg.no_results')}</Text>
        </View>
      ) : (
        <>
          {/* Root-level docs (no / in path) — shown without category label */}
          {rootDocs.length > 0 && (
            <View className="mb-5">
              {rootDocs.map((doc) => (
                <Pressable
                  key={doc.path}
                  onPress={() => handleSelectDoc(doc)}
                  className="border border-border rounded-xl bg-card p-3.5 mb-2.5"
                >
                  <Text className="text-sm font-semibold text-foreground mb-1">{doc.title}</Text>
                  <Text className="text-xs text-muted-foreground leading-5" numberOfLines={2}>
                    {stripMarkdown(doc.content).substring(0, 200)}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* Categorized docs — grouped under translated category labels */}
          {Object.entries(grouped).map(([cat, catDocs]) => (
            <View key={cat} className="mb-5">
              <Text className="text-sm font-bold text-primary uppercase mb-1.5">
                {t(docCategoryTranslationKey(cat))}
              </Text>
              {catDocs.map((doc) => (
                <Pressable
                  key={doc.path}
                  onPress={() => handleSelectDoc(doc)}
                  className="border border-border rounded-xl bg-card p-3.5 mb-2.5"
                >
                  <Text className="text-sm font-semibold text-foreground mb-1">{doc.title}</Text>
                  <Text className="text-xs text-muted-foreground leading-5" numberOfLines={2}>
                    {stripMarkdown(doc.content).substring(0, 200)}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </>
      )}
      </ScrollView>
    </PageContainer>
  );
}
