import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, Modal, KeyboardAvoidingView, Platform, Linking } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import { X } from 'lucide-react-native';
import { ReaderHeadingToc, extractHeadings, type ReaderHeading } from '@/components/reader/ReaderHeadingToc';
import { EpubSearchPanel } from '@/components/reader/EpubSearchPanel';
import type { ContentBlock } from '@/lib/parse-markdown';
import { findNavigationAnchorBlock, type ReaderNavigationItem } from '@langplayer/shared';

/** Active search-match highlight (block + char range). */
export interface ReaderHighlight {
  blockIndex: number;
  start: number;
  end: number;
}

interface UseReaderTocSearchArgs {
  /** The reader's block stream. */
  blocks: ContentBlock[] | null;
  /** Site-navigation headings removed from the cleaned article content. */
  navigation?: ReaderNavigationItem[];
  /** Jump the reader straight to a global block index. */
  goToBlock: (blockIndex: number) => void;
  /** Current global block index (first text block on the visible page). */
  currentBlockIndex?: number | null;
}

/** Heading TOC + search state and handlers, shared by the notes and web readers. */
export function useReaderTocSearch({ blocks, navigation, goToBlock, currentBlockIndex }: UseReaderTocSearchArgs) {
  const headings = useMemo(() => extractHeadings(blocks), [blocks]);
  const visibleNavigation = useMemo(() => (navigation ?? []).filter(item => (
    Boolean(item.href)
    && (!item.href!.startsWith('#') || findNavigationAnchorBlock(blocks, item) !== null)
  )), [navigation, blocks]);
  const hasToc = headings.length > 0 || visibleNavigation.length > 0;
  const [tocOpen, setTocOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Pre-fill the search (quote chips) — `searchNonce` re-applies the query. */
  const [searchQuery, setSearchQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const [highlight, setHighlight] = useState<ReaderHighlight | null>(null);

  const openToc = useCallback(() => setTocOpen(true), []);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  /** Open the search panel pre-filled with a query (quote chip tap). */
  const openSearchFor = useCallback((query: string) => {
    setSearchQuery(query);
    setSearchNonce((n) => n + 1);
    setSearchOpen(true);
  }, []);

  const handleTocSelect = useCallback((heading: ReaderHeading) => {
    setTocOpen(false);
    setHighlight(null);
    goToBlock(heading.blockIndex);
  }, [goToBlock]);

  const handleSearchSelect = useCallback((match: ReaderHighlight) => {
    setSearchOpen(false);
    setHighlight(match);
    goToBlock(match.blockIndex);
  }, [goToBlock]);

  return {
    headings,
    navigation: visibleNavigation,
    hasToc,
    tocOpen,
    setTocOpen,
    searchOpen,
    setSearchOpen,
    searchQuery,
    searchNonce,
    openSearchFor,
    highlight,
    openToc,
    openSearch,
    handleTocSelect,
    handleSearchSelect,
    currentBlockIndex,
  };
}

interface ReaderTocSearchOverlaysProps {
  headings: ReaderHeading[];
  siteNavigation?: ReaderNavigationItem[];
  /** Open an external site-navigation link inside the reader. */
  onOpenExternal?: (href: string) => void;
  tocOpen: boolean;
  onTocClose: () => void;
  onTocSelect: (heading: ReaderHeading) => void;
  searchOpen: boolean;
  onSearchClose: () => void;
  onSearchSelect: (match: ReaderHighlight) => void;
  /** The reader's block stream (searched). */
  blocks: ContentBlock[] | null;
  /** Optional TOC icon visible in the bottom bar (not rendered here). */
  activeIndex?: number | null;
  /** Pre-fill the search for a quote-chip tap (re-applied on `searchNonce`). */
  searchQuery?: string;
  searchNonce?: number;
}

/** Renders the TOC + Search modals for the notes/web readers (native parity). */
export function ReaderTocSearchOverlays({
  headings,
  siteNavigation,
  onOpenExternal,
  tocOpen,
  onTocClose,
  onTocSelect,
  searchOpen,
  onSearchClose,
  onSearchSelect,
  blocks,
  activeIndex,
  searchQuery,
  searchNonce,
}: ReaderTocSearchOverlaysProps) {
  const t = useT();
  const navigationItems = useMemo(() => (siteNavigation ?? []).flatMap(item => {
    if (!item.href) return [];
    if (item.href.startsWith('#')) {
      const blockIndex = findNavigationAnchorBlock(blocks, item);
      return blockIndex == null ? [] : [{ ...item, blockIndex }];
    }
    return [item];
  }), [siteNavigation, blocks]);
  const handleNavigationSelect = (item: ReaderNavigationItem & { blockIndex?: number | null }) => {
    if (!item.href) return;
    if (item.href.startsWith('#')) {
      if (item.blockIndex != null) {
        onTocSelect({ blockIndex: item.blockIndex, text: item.text, depth: item.level });
      }
      return;
    }
    onTocClose();
    if (onOpenExternal) onOpenExternal(item.href);
    else void Linking.openURL(item.href);
  };
  return (
    <>
      {/* ── TOC modal (heading-derived, nested) ── */}
      {(headings.length > 0 || navigationItems.length > 0) && (
        <Modal
          visible={tocOpen}
          transparent
          animationType="fade"
          onRequestClose={onTocClose}
        >
          <View className="flex-1 items-center justify-center bg-black/40 px-6">
            <View className="max-h-[85%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
              <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
                <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
                  {t('action.table_of_contents')}
                </Text>
                <Pressable
                  onPress={onTocClose}
                  className="rounded p-1 active:bg-muted"
                  accessibilityLabel={t('action.close')}
                >
                  <X size={18} color={ICON_MUTED} />
                </Pressable>
              </View>
              <ReaderHeadingToc
                headings={headings}
                activeIndex={activeIndex}
                onSelect={onTocSelect}
                siteNavigation={navigationItems}
                navigationLabel={t('reader.site_navigation')}
                onSelectNavigation={handleNavigationSelect}
              />
            </View>
          </View>
        </Modal>
      )}

      {/* ── Search modal (block navigation + term highlight) ── */}
      <Modal
        visible={searchOpen}
        transparent
        animationType="fade"
        onRequestClose={onSearchClose}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1"
        >
          <View className="flex-1 items-center justify-center bg-black/40 px-6">
            <View className="h-[70%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
              <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
                <Text className="flex-1 text-base font-semibold text-foreground">{t('action.search')}</Text>
                <Pressable
                  onPress={onSearchClose}
                  className="rounded p-1 active:bg-muted"
                  accessibilityLabel={t('action.close')}
                >
                  <X size={18} color={ICON_MUTED} />
                </Pressable>
              </View>
              <View className="flex-1">
                <EpubSearchPanel
                  blocks={blocks}
                  onSelect={onSearchSelect}
                  initialQuery={searchQuery}
                  queryNonce={searchNonce}
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
