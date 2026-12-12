import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Video, BookOpen, Play } from 'lucide-react-native';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { buildPlaybackVideoFromContext, resolveSavedWordSource } from '@langplayer/shared';
import type { SavedWordContext } from '@langplayer/shared';
import { SubsSearchPlaybackModal } from '@/components/video/SubsSearchPlaybackModal';

interface SavedWordSourceProps {
  /** Context object describing where the word was saved from. */
  context?: SavedWordContext | null;
  /** Unix-ms timestamp when the word was saved. */
  date: number;
  /** BCP 47 locale for the date string (e.g. "zh-Hans" → localized). */
  locale?: string;
}

/**
 * Source attribution line for a saved word:
 *   🎬 Show Title · Jul 18
 *   📖 Book Title · Jul 18
 *   Jul 18                       (no title stored)
 *
 * Which attribution shows is resolved by the shared `resolveSavedWordSource()`
 * (SPEC-066 §Card front), exactly as the web `SavedWordSource` does — parity
 * matters here: a title must render even when the context has no `youtube_id`
 * (a Netflix page saved through the Chrome extension, or the web player's
 * overlay band, carries a title but no video id), which mobile used to drop.
 *
 * When the context carries a `youtube_id`, the source line is tappable and
 * reopens the shared subs-search playback modal cued/paused at the saved
 * timestamp (SPEC-066 context playback). The tokenized context sentence itself
 * stays fully interactive (per-word dictionary lookups) — only this line
 * handles the play action.
 */
export function SavedWordSource({ context, date, locale = 'en' }: SavedWordSourceProps) {
  const t = useT();
  const [playing, setPlaying] = useState(false);
  // Build the replayable video only when the context is from a YouTube video.
  const playbackVideo = context ? buildPlaybackVideoFromContext(context) : null;
  const source = resolveSavedWordSource(context);

  const dateStr = date ? new Date(date).toLocaleDateString(locale) : '';
  // A date-only line carries no separator; titled lines read "Title · Jul 18".
  const dateLabel = source.kind === 'none' ? dateStr : `· ${dateStr}`;

  // No context at all (legacy/corrupt record) — date only.
  if (!context) {
    return <Text className="text-xs text-muted-foreground/70">{dateStr}</Text>;
  }

  const content = (
    <>
      {source.kind === 'video' && <Video size={12} color={ICON_MUTED} />}
      {source.kind === 'text' && <BookOpen size={12} color={ICON_MUTED} />}
      {source.title ? (
        <Text className="flex-1 text-xs text-muted-foreground/70" numberOfLines={1}>
          {source.title}
        </Text>
      ) : null}
      <Text className="text-xs text-muted-foreground/70">{dateLabel}</Text>
    </>
  );

  // Not replayable → the attribution line is informational only.
  if (!playbackVideo) {
    return <View className="mt-1 flex-row items-center gap-1">{content}</View>;
  }

  // Replayable → the line reopens the subs-search modal at the saved moment.
  return (
    <>
      <Pressable
        onPress={() => setPlaying(true)}
        accessibilityRole="button"
        accessibilityLabel={t('action.watch')}
        className="mt-1 flex-row items-center gap-1 active:opacity-70"
      >
        {content}
        {/* Web parity: the play affordance is primary-coloured (apps/web
            saved-word-source.tsx uses `text-primary`), while the title/date stay
            muted. */}
        <Play size={12} color={ICON_PRIMARY} />
      </Pressable>
      <SubsSearchPlaybackModal
        videos={[playbackVideo]}
        index={playing ? 0 : null}
        onIndexChange={(i) => setPlaying(i !== null)}
        highlightTerms={context.form ? [context.form] : []}
        autoplay={false}
      />
    </>
  );
}
