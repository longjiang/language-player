'use client';

import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { TokenSpan } from '@/components/token-span';
import { NoteBadge } from '@/components/note-popup';
import { translationClass } from '@/components/reader/shared-reader-styles';
import { CollocationGroupGrid } from '@/components/dictionary/corpus/collocation-group-grid';
import { renderInlineMarkdown } from '@/components/text-action-panels';
import { levelBgClass, levelSubtleClass } from '@/lib/level-colors';
import {
  COLLOCATION_LAYOUT_SPECIMENS,
  VISUAL_TOKEN_SAMPLES,
  VISUAL_TRANSLATION_SAMPLES,
  type LemmatizedToken,
  type TextBlock,
} from '@langplayer/shared';

const LEVELS = [1, 2, 3, 4, 5, 6, 7] as const;

function direction(lang: string): 'rtl' | undefined {
  return lang === 'ar' ? 'rtl' : undefined;
}

function TokenSpecimen({
  l1Code,
  sample,
  saved = false,
  highlighted = false,
  selected = false,
}: {
  l1Code: string;
  sample: (typeof VISUAL_TOKEN_SAMPLES)[number];
  saved?: boolean;
  highlighted?: boolean;
  selected?: boolean;
}) {
  const token: LemmatizedToken = {
    text: sample.word,
    lemmas: [{ lemma: sample.word }],
  };

  return (
    <TokenSpan
      token={token}
      l2Code={sample.l2Code}
      l1Code={l1Code}
      phoneticsMode={false}
      phoneticsConditions="always"
      quickGloss={false}
      showDefinition={false}
      isSelected={selected}
      isSaved={saved}
      isHighlighted={highlighted}
      mode="normal"
      byeonggi={false}
      onClick={() => {}}
      cacheVersion={0}
      skipScriptConversion
    />
  );
}

function TokenStateRow({
  l1Code,
  label,
  saved,
  highlighted,
  selected,
}: {
  l1Code: string;
  label: string;
  saved?: boolean;
  highlighted?: boolean;
  selected?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <h3 className="text-sm font-semibold">{label}</h3>
      <div className="mt-2 flex flex-wrap items-end gap-5">
        {VISUAL_TOKEN_SAMPLES.map((sample) => (
          <div key={sample.id} className="flex flex-col items-start gap-1">
            <span
              lang={sample.lang}
              dir={direction(sample.lang)}
              className="inline-block text-base"
            >
              <TokenSpecimen
                l1Code={l1Code}
                sample={sample}
                saved={saved}
                highlighted={highlighted}
                selected={selected}
              />
            </span>
            <code className="text-[10px] text-muted-foreground">
              {sample.lang}
            </code>
          </div>
        ))}
      </div>
    </div>
  );
}

function TranslationSpecimen({
  sample,
  highlighted,
}: {
  sample: (typeof VISUAL_TRANSLATION_SAMPLES)[number];
  highlighted: boolean;
}) {
  const block: TextBlock = {
    kind: 'text',
    type: 'paragraph',
    text: sample.text,
    formats: [],
  };
  const marked = highlighted
    ? sample.text.replace(sample.highlight, `**${sample.highlight}**`)
    : sample.text;

  return (
    <div
      lang={sample.lang}
      dir={direction(sample.lang)}
      className={`text-muted-foreground ${translationClass(block)}`}
      style={{ fontSize: '0.875rem' }}
    >
      {renderInlineMarkdown(marked, { markBold: highlighted })}
    </div>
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
    <div className="rounded-xl border border-border bg-card p-3">
      <h3 className="text-sm font-semibold">{label}</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3 md:grid-cols-1 xl:grid-cols-3">
        {VISUAL_TRANSLATION_SAMPLES.map((sample) => (
          <TranslationSpecimen
            key={sample.id}
            sample={sample}
            highlighted={highlighted}
          />
        ))}
      </div>
    </div>
  );
}

function NoteBadgeRow({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <h3 className="text-sm font-semibold">{label}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-5">
        {VISUAL_TOKEN_SAMPLES.map((sample, index) => (
          <span
            key={sample.id}
            lang={sample.lang}
            dir={direction(sample.lang)}
            className="inline-flex items-center gap-1 text-base"
          >
            {sample.word}
            <NoteBadge id={index + 1} onClick={() => {}} />
          </span>
        ))}
      </div>
    </div>
  );
}

function LevelBadgeRow({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <h3 className="text-sm font-semibold">{label}</h3>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <code className="w-32 shrink-0 text-[10px] text-muted-foreground">
            levelBgClass
          </code>
          {LEVELS.map((level) => (
            <span
              key={level}
              className={`rounded px-1.5 py-0.5 text-xs font-bold text-primary-foreground ${levelBgClass(level)}`}
            >
              {level}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="w-32 shrink-0 text-[10px] text-muted-foreground">
            levelSubtleClass
          </code>
          {LEVELS.map((level) => (
            <span
              key={level}
              className={`rounded-full px-3 py-1 text-xs font-medium ${levelSubtleClass(level)}`}
            >
              {level}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="w-32 shrink-0 text-[10px] text-muted-foreground">
            levelBgClass · filter pill
          </code>
          {LEVELS.map((level) => (
            <span
              key={level}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium text-primary-foreground ${levelBgClass(level)}`}
            >
              {level}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="w-32 shrink-0 text-[10px] text-muted-foreground">
            bg-muted · text-muted-foreground
          </code>
          {LEVELS.map((level) => (
            <span
              key={level}
              className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              HSK {level}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Text states section: the real token, note, and level-badge rendering for
 * every required state, with Latin, CJK, and Arabic samples. Translation
 * states use the production highlight and translation classes.
 */
export function TextStatesSection() {
  const t = useT();
  const { l1 } = useLanguage();

  return (
    <section aria-labelledby="design-text-states">
      <h2 id="design-text-states" className="text-xl font-bold">
        {t('label.text_states')}
      </h2>
      <div className="mt-4 space-y-3">
        <div className="grid gap-4 md:grid-cols-2">
          {(['light', 'dark'] as const).map(theme => (
            <div key={theme} data-highlight-preview-theme={theme} data-web-theme={theme}
              className="min-w-0 space-y-3 rounded-2xl border border-border bg-background p-3 text-foreground shadow-sm sm:p-4">
              <h3 className="text-base font-semibold">{t(theme === 'dark' ? 'setting.dark' : 'setting.light')}</h3>
              <TokenStateRow
                l1Code={l1.code}
                label={t('label.tokenized_text_preview')}
              />
              <TokenStateRow
                l1Code={l1.code}
                label={t('label.saved_word_highlight')}
                saved
              />
              <TokenStateRow
                l1Code={l1.code}
                label={t('label.key_term_highlight')}
                highlighted
              />
              <TokenStateRow
                l1Code={l1.code}
                label={`${t('label.saved_word_highlight')} + ${t('label.key_term_highlight')}`}
                saved
                highlighted
              />
              <TokenStateRow
                l1Code={l1.code}
                label={t('label.selected_token')}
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
              <div className="rounded-xl border border-border bg-card p-3">
                <h3 className="text-sm font-semibold">{t('title.playback')}</h3>
                {VISUAL_TRANSLATION_SAMPLES.map(sample => (
                  <p key={sample.id} lang={sample.lang} dir={direction(sample.lang)}
                    data-reader-speech-range className="mt-1 text-base text-highlight-foreground">{sample.text}</p>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-3">
          <h3 className="font-semibold">{t('title.collocations')}</h3>
          <div className="flex flex-wrap items-start gap-4">
            {[350, 448].map(width => (
              <div key={width} className="min-w-0 w-full" style={{maxWidth: width}} data-collocation-preview-width={width}>
                <p className="text-xs text-muted-foreground">{width} px max</p>
                <CollocationGroupGrid>
                  {COLLOCATION_LAYOUT_SPECIMENS.map(group => (
                    <div key={group.title} className="min-w-0 border-b border-border py-2">
                      <h4 className="text-sm font-semibold">{group.title}</h4>
                      <p className="text-base">{group.phrase}</p>
                      <p className="text-xs text-muted-foreground">{renderInlineMarkdown(group.translation, {markBold: true})}</p>
                    </div>
                  ))}
                </CollocationGroupGrid>
              </div>
            ))}
          </div>
        </div>
        <NoteBadgeRow label={t('label.note_badge')} />
        <LevelBadgeRow label={t('label.level_badge')} />
      </div>
    </section>
  );
}
