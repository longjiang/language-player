import React from 'react';
import { previewVars } from './preview-vars';
import { Text, View } from 'react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { PlainTokenSpan } from '@/components/tokenized-text-spans';
import { NoteBadge } from '@/components/note-popup';
import { CollocationGroupGrid } from '@/components/dictionary/corpus/collocation-group-grid';
import { renderInlineMarkdown } from '@/lib/inline-markdown';
import {
  levelBgClass,
  levelSubtleBgClass,
  levelSubtleTextClass,
} from '@/lib/level-colors';
import {
  COLLOCATION_LAYOUT_SPECIMENS,
  VISUAL_TOKEN_SAMPLES,
  VISUAL_TRANSLATION_SAMPLES,
} from '@langplayer/shared';

const LEVELS = [1, 2, 3, 4, 5, 6, 7] as const;

function writingDirection(lang: string): 'rtl' | 'ltr' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

function TokenSpecimen({
  sample,
  l1Code,
  saved = false,
  highlighted = false,
  selected = false,
}: {
  sample: (typeof VISUAL_TOKEN_SAMPLES)[number];
  l1Code: string;
  saved?: boolean;
  highlighted?: boolean;
  selected?: boolean;
}) {
  return (
    <Text
      className="rounded text-base text-foreground"
      style={{
        writingDirection: writingDirection(sample.lang),
        textAlign: sample.lang === 'ar' ? 'right' : 'left',
        lineHeight: 24,
      }}
    >
      <PlainTokenSpan
        index={0}
        word={sample.word}
        displayText={sample.word}
        isWordToken
        isBlanked={false}
        isHighlighted={highlighted}
        isBoldFormat={false}
        isItalicFormat={false}
        isCodeFormat={false}
        isStrikethroughFormat={false}
        isLink={false}
        isSearchHighlight={false}
        isSavedWord={saved}
        isTokenSelected={selected}
        isPressed={false}
        isKaraokeDimmed={false}
        karaokeDimOpacity={0.4}
        showByeonggi={false}
        byeonggiText={null}
        showQuickGloss={false}
        quickGlossDef={null}
        quickGlossLang={l1Code}
        firstLemma={sample.word}
        tokenPron={null}
        linkUrl={null}
        quizBlanking={false}
        popupEnabled={false}
        textColor="text-foreground"
        textStyle={{ fontSize: 16, lineHeight: 24 }}
        onOpenLink={() => {}}
        onPressWord={() => {}}
        onReveal={() => {}}
        onPressIn={() => {}}
        onPressOut={() => {}}
      />
    </Text>
  );
}

function TokenStateRow({
  label,
  l1Code,
  saved,
  highlighted,
  selected,
}: {
  label: string;
  l1Code: string;
  saved?: boolean;
  highlighted?: boolean;
  selected?: boolean;
}) {
  return (
    <View className="rounded-xl border border-border bg-card p-3">
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      <View className="mt-2 flex-row flex-wrap items-end gap-5">
        {VISUAL_TOKEN_SAMPLES.map((sample) => (
          <View key={sample.id} className="items-start gap-1">
            <TokenSpecimen
              sample={sample}
              l1Code={l1Code}
              saved={saved}
              highlighted={highlighted}
              selected={selected}
            />
            <Text className="text-[10px] text-muted-foreground">
              {sample.lang}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function TranslationSpecimen({
  sample,
  highlighted,
}: {
  sample: (typeof VISUAL_TRANSLATION_SAMPLES)[number];
  highlighted: boolean;
}) {
  const marked = highlighted
    ? sample.text.replace(sample.highlight, `**${sample.highlight}**`)
    : sample.text;

  return (
    <Text
      className="text-muted-foreground"
      style={{
        fontSize: 14,
        lineHeight: 20,
        writingDirection: writingDirection(sample.lang),
        textAlign: sample.lang === 'ar' ? 'right' : 'left',
      }}
    >
      {renderInlineMarkdown(marked, { markBold: highlighted })}
    </Text>
  );
}

function TranslationStateRow({
  label,
  highlighted,
}: {
  label: string;
  highlighted: boolean;
}) {
  return (
    <View className="rounded-xl border border-border bg-card p-3">
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      <View className="mt-2 gap-3">
        {VISUAL_TRANSLATION_SAMPLES.map((sample) => (
          <TranslationSpecimen
            key={sample.id}
            sample={sample}
            highlighted={highlighted}
          />
        ))}
      </View>
    </View>
  );
}

function NoteBadgeRow({ label }: { label: string }) {
  return (
    <View className="rounded-xl border border-border bg-card p-3">
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      <View className="mt-2 flex-row flex-wrap items-center gap-5">
        {VISUAL_TOKEN_SAMPLES.map((sample, index) => (
          <View key={sample.id} className="flex-row items-center gap-1">
            <Text
              className="text-base text-foreground"
              style={{ writingDirection: writingDirection(sample.lang) }}
            >
              {sample.word}
            </Text>
            <NoteBadge id={index + 1} onPress={() => {}} />
          </View>
        ))}
      </View>
    </View>
  );
}

function LevelBadgeRow({ label }: { label: string }) {
  return (
    <View className="rounded-xl border border-border bg-card p-3">
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      <View className="mt-3 gap-3">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="w-32 text-[10px] text-muted-foreground">
            levelBgClass
          </Text>
          {LEVELS.map((level) => (
            <View
              key={level}
              className={`rounded px-1.5 py-0.5 ${levelBgClass(level)}`}
            >
              <Text className="text-xs font-bold text-primary-foreground">
                {level}
              </Text>
            </View>
          ))}
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="w-32 text-[10px] text-muted-foreground">
            levelSubtleClass
          </Text>
          {LEVELS.map((level) => (
            <View
              key={level}
              className={`rounded-full px-3 py-1 ${levelSubtleBgClass(level)}`}
            >
              <Text className={`text-xs font-medium ${levelSubtleTextClass(level)}`}>
                {level}
              </Text>
            </View>
          ))}
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="w-32 text-[10px] text-muted-foreground">
            levelBgClass · filter pill
          </Text>
          {LEVELS.map((level) => (
            <View
              key={level}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${levelBgClass(level)}`}
            >
              <Text className="text-sm font-medium text-primary-foreground">{level}</Text>
            </View>
          ))}
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="w-32 text-[10px] text-muted-foreground">
            bg-muted · text-muted-foreground
          </Text>
          {LEVELS.map((level) => (
            <View
              key={level}
              className="rounded-full border border-border bg-muted px-2 py-0.5"
            >
              <Text className="text-[11px] text-muted-foreground">
                HSK {level}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

/**
 * Text states section: the real mobile token span, note badge, level-badge
 * styles, and translation markdown for every required state, with Latin, CJK,
 * and Arabic samples.
 */
export function TextStatesSection() {
  const t = useT();
  const { l1Lang } = useLanguage();

  return (
    <View>
      <Text className="self-start text-xl font-bold text-foreground">
        {t('label.text_states')}
      </Text>
      <View className="mt-4 gap-3">
        <View className="flex-row flex-wrap gap-4">
          {(['light', 'dark'] as const).map(theme => (
            <View key={theme} className="min-w-0 grow shrink basis-80 gap-3 rounded-2xl bg-background p-3 border border-border"
              style={previewVars[theme]}>
              <Text className="text-base font-semibold text-foreground">{t(theme === 'dark' ? 'setting.dark' : 'setting.light')}</Text>
              <TokenStateRow
                l1Code={l1Lang.code}
                label={t('label.tokenized_text_preview')}
              />
              <TokenStateRow
                label={t('label.saved_word_highlight')}
                l1Code={l1Lang.code}
                saved
              />
              <TokenStateRow
                label={t('label.key_term_highlight')}
                l1Code={l1Lang.code}
                highlighted
              />
              <TokenStateRow
                l1Code={l1Lang.code}
                label={`${t('label.saved_word_highlight')} + ${t('label.key_term_highlight')}`}
                saved
                highlighted
              />
              <TokenStateRow
                label={t('label.selected_token')}
                l1Code={l1Lang.code}
                selected
              />
              <TranslationStateRow
                label={t('label.muted_translation')}
                highlighted={false}
              />
              <TranslationStateRow
                label={t('label.translation_highlight')}
                highlighted
              />
              <View className="rounded-xl border border-border bg-card p-3">
                <Text className="text-sm font-semibold text-foreground">{t('title.playback')}</Text>
                {VISUAL_TRANSLATION_SAMPLES.map(sample => (
                  <Text key={sample.id} className="mt-1 text-base text-highlight-foreground"
                    style={{ writingDirection: writingDirection(sample.lang) }}>{sample.text}</Text>
                ))}
              </View>
            </View>
          ))}
        </View>
        <View className="gap-3 rounded-xl border border-border bg-card p-3">
          <Text className="font-semibold text-foreground">{t('title.collocations')}</Text>
          {[350, 448].map(width => (
            <View key={width} style={{width: '100%', maxWidth: width}}>
              <Text className="text-xs text-muted-foreground">{width} pt max</Text>
              <CollocationGroupGrid>
                {COLLOCATION_LAYOUT_SPECIMENS.map(group => (
                  <View key={group.title} className="border-b border-border py-2">
                    <Text className="text-sm font-semibold text-foreground">{group.title}</Text>
                    <Text className="text-base text-foreground">{group.phrase}</Text>
                    <Text className="text-xs text-muted-foreground">{renderInlineMarkdown(group.translation, {markBold: true})}</Text>
                  </View>
                ))}
              </CollocationGroupGrid>
            </View>
          ))}
        </View>
        <NoteBadgeRow label={t('label.note_badge')} />
        <LevelBadgeRow label={t('label.level_badge')} />
      </View>
    </View>
  );
}
