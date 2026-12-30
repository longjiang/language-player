import { Sun, Moon, Monitor } from 'lucide-react-native';
import { usePalette } from '@/hooks/use-palette';
import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { getSampleSentence, loadSampleShort, normalizePdfOverlayOffsets, PDF_OVERLAY_OFFSET_RANGE, type PdfOverlayOffsets } from '@langplayer/shared';
import { clampTranslationSize, isPhoneticsEligible, resolvePdfGlossMode, translationSizeFactor } from '@langplayer/utils';
import { TokenizedText } from '@/components/TokenizedText';
import { TextActionMenu } from '@/components/TextActionMenu';
import { parseInlineMarkdownRanges, renderInlineMarkdown } from '@/lib/inline-markdown';
import { PYTHON_API_URL } from '@/lib/api-url';
import { SectionHeader } from '@/components/settings/SectionHeader';
import { ToggleRow } from '@/components/settings/ToggleRow';
import { SliderRow } from '@/components/settings/SliderRow';
import { SegmentedRow } from '@/components/settings/SegmentedRow';

export function DisplaySettings() {
  const colors = usePalette();
  const translationFocused=useTranslationDemandActive();
  const { ownerId, fetcher } = useTranslationAccess('ui-label');
  const { l1Lang, l2Lang } = useLanguage();
  const {
    tokenizedText,
    updateTokenizedText,
    display,
    updateDisplay,
    getL2,
    updateL2,
    ensureL2,
    loaded,
    cloudHydrated,
  } = useSettingsContext();
  const t = useT();

  // ensureL2 persists the whole settings blob with a fresh ts. Running it
  // before the cloud copy is hydrated would write a defaults-based blob that
  // outranks the user's saved settings in LWW (locally and server-side) —
  // the periodic "settings reset to default" failure mode. Wait for
  // hydration; `getL2()` already falls back to L2_DEFAULTS meanwhile.
  React.useEffect(() => {
    if (loaded && cloudHydrated) ensureL2(l2Lang.code);
  }, [l2Lang.code, loaded, cloudHydrated, ensureL2]);

  const l2Settings = getL2(l2Lang.code);
  const popupEnabled = tokenizedText.enabled;
  const pdfOffsets = normalizePdfOverlayOffsets(l2Settings.display.pdfOverlay);
  const pdfGlossMode = resolvePdfGlossMode(l2Lang.code, pdfOffsets.mode);
  const setPdfOffsets = (offsets: PdfOverlayOffsets) => updateL2(l2Lang.code, {
    display: { ...l2Settings.display, pdfOverlay: offsets },
  });
  const percent = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`;
  const [previewText, setPreviewText] = useState('');
  // Lazy-load the per-language sample paragraph (famous place), with the old
  // sentence as a fallback if loading fails.
  useEffect(() => {
    let cancelled = false;
    loadSampleShort(l2Lang.code)
      .then((text) => { if (!cancelled) setPreviewText(text.replace(/^!\[[^\]]*\]\([^)]+\)\s*/, '')); })
      .catch(() => { if (!cancelled) setPreviewText(getSampleSentence(l2Lang.code)); });
    return () => { cancelled = true; };
  }, [l2Lang.code]);
  const isChinese = l2Lang.code === 'zh';
  const isKorean = l2Lang.code === 'ko';
  const isVietnamese = l2Lang.code === 'vi';
  // Strip inline markdown to plain text + format ranges so the preview can be
  // ONE TokenizedText: furigana (when enabled) and bold/italic/code coexist.
  const parsedPreview = React.useMemo(
    () => parseInlineMarkdownRanges(previewText),
    [previewText],
  );

  // G2: Fetch L1 translation of the sample sentence when translation is enabled
  const [previewTranslation, setPreviewTranslation] = useState('');
  useLayoutEffect(() => { setPreviewTranslation(''); }, [ownerId]);
  useEffect(() => {
    setPreviewTranslation('');
    if (!translationFocused || !ownerId || !previewText || !l2Settings.display.translation || !popupEnabled) {
      setPreviewTranslation('');
      return;
    }
    let cancelled = false;
    fetcher(`${PYTHON_API_URL}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: previewText, l1: l1Lang.code, l2: l2Lang.code }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setPreviewTranslation(data.translated_text ?? '');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewText, l1Lang.code, l2Lang.code, l2Settings.display.translation, popupEnabled, ownerId, fetcher, translationFocused]);

  if (!loaded) return null;

  return (
    <ScrollView className="flex-1 bg-background">
      <View className="px-4 pt-6 pb-8">
        {/* Theme */}
        <View className="mb-5">
          <SectionHeader title={t('setting.theme')} />
          <SegmentedRow
            options={['light', 'dark', 'system'] as const}
            value={display.theme}
            onChange={(v) => updateDisplay({ theme: v })}
            renderLabel={(v) => t(`setting.${v}`)}
            renderIcon={(v, selected) => {
              const Icon = v === 'light' ? Sun : v === 'dark' ? Moon : Monitor;
              return <Icon size={18} color={selected ? colors.highlightForeground : colors.mutedForeground} />;
            }}
          />
        </View>

        {/* Basic toggles */}
        <View className="mb-5">
          <ToggleRow
            label={t('label.show_translation')}
            desc={t('msg.show_translation_desc')}
            value={l2Settings.display.translation}
            onValueChange={(v) => updateL2(l2Lang.code, {
              display: { ...l2Settings.display, translation: v },
            })}
          />
          <ToggleRow
            label={t('label.enable_popup_dictionary')}
            desc={t('msg.enable_popup_dictionary_desc')}
            value={tokenizedText.enabled}
            onValueChange={(v) => updateTokenizedText({ enabled: v })}
          />
        </View>

        {/* Tokenized text preview */}
        {popupEnabled && (
          <View className="mb-5">
            <SectionHeader title={t('label.tokenized_text_preview')} />
            <View className="rounded-lg border border-border bg-muted p-3">
              <TextActionMenu text={previewText} l2Code={l2Lang.code} l1Code={l1Lang.code}>
                <TokenizedText
                  alignWithActionMenu
                  text={parsedPreview.text}
                  l2Code={l2Lang.code}
                  formats={parsedPreview.formats}
                  showDefinition={false}
                />
              </TextActionMenu>
              {ownerId && previewTranslation ? (
                <Text
                  className="pt-1 text-sm text-muted-foreground leading-relaxed"
                  style={{ writingDirection: l1Lang.direction, fontSize: 16 * translationSizeFactor({ tokenizedText }) }}
                >
                  {renderInlineMarkdown(previewTranslation, { markBold: true })}
                </Text>
              ) : null}
            </View>
          </View>
        )}

        {/* Text appearance */}
        {popupEnabled && (
          <>
            <View className="mb-5">
              <SectionHeader title={t('setting.text_appearance')} />
              <Text className="self-start text-sm font-medium text-foreground mb-1.5">{t('label.font')}</Text>
              <SegmentedRow
                options={['default', 'serif', 'sans-serif'] as const}
                value={tokenizedText.typeFace}
                onChange={(v) => updateTokenizedText({ typeFace: v })}
                renderLabel={(v) => t(`setting.font_${v === 'default' ? 'default' : v === 'serif' ? 'serif' : 'sans_serif'}`)}
              />
              <SliderRow
                label={t('label.text_size')}
                value={tokenizedText.zoom}
                min={0}
                max={7}
                onValueChange={(v) => updateTokenizedText({ zoom: v })}
                valueDisplay={`${Math.round(([1, 1.125, 1.25, 1.375, 1.5, 1.75, 2, 2.25] as const)[tokenizedText.zoom] * 16)}px`}
                leftLabel={t('setting.smaller')}
                rightLabel={t('setting.bigger')}
                centerLabel={`${Math.round(1 * 16)}–${Math.round(2.25 * 16)}px`}
              />
              <SliderRow
                label={t('label.translation_size')}
                desc={t('msg.translation_size_desc')}
                value={translationSizeFactor({ tokenizedText })}
                min={0.5}
                max={1}
                step={0.05}
                onValueChange={(v) => updateTokenizedText({ translationSize: clampTranslationSize(v) })}
                valueDisplay={`${Math.round(translationSizeFactor({ tokenizedText }) * 100)}%`}
                leftLabel="50%"
                rightLabel="100%"
              />
              <SliderRow
                label={t('setting.leading')}
                value={tokenizedText.leading ?? 1.625}
                min={1}
                max={2}
                step={0.125}
                onValueChange={(v) => updateTokenizedText({ leading: v })}
                valueDisplay={`×${(tokenizedText.leading ?? 1.625).toFixed(2)}`}
                leftLabel="1×"
                rightLabel="2×"
              />
            </View>

            {/* Phonetics — only where a reading can actually render. The
                language gate is `isPhoneticsEligible` (SPEC-136): Latin-script
                languages and Burmese never show ruby, so offering "reading
                above the word / replace the word / off" here would be a
                control that changes nothing. The saved value is left alone —
                switching to an eligible L2 restores it. */}
            {isPhoneticsEligible(l2Lang.code) && (
              <View className="mb-5">
                <SectionHeader title={t('setting.phonetics')} />
                <Text className="self-start text-sm font-medium text-foreground mb-1.5">{t('label.show_phonetics')}</Text>
                <SegmentedRow
                  options={['ruby', 'word', 'off'] as const}
                  value={l2Settings.tokenSpan.phonetics.show === false ? 'off' : l2Settings.tokenSpan.phonetics.show}
                  onChange={(v) => {
                    const ts = l2Settings.tokenSpan;
                    updateL2(l2Lang.code, {
                      tokenSpan: { ...ts, phonetics: { ...ts.phonetics, show: v === 'off' ? false : (v as any), conditions: v === 'word' ? ('always' as const) : ts.phonetics.conditions } },
                    });
                  }}
                  renderLabel={(v) => t(v === 'ruby' ? 'setting.phonetics_on_top' : v === 'word' ? 'setting.phonetics_replace' : 'setting.off')}
                />
                {l2Settings.tokenSpan.phonetics.show === 'ruby' && (
                  <>
                    <Text className="self-start text-sm font-medium text-foreground mt-4 mb-1.5">{t('label.phonetics_conditions')}</Text>
                    <SegmentedRow
                      options={['always', 'hardWords'] as const}
                      value={l2Settings.tokenSpan.phonetics.conditions}
                      onChange={(v) => {
                        const ts = l2Settings.tokenSpan;
                        updateL2(l2Lang.code, { tokenSpan: { ...ts, phonetics: { ...ts.phonetics, conditions: v } } });
                      }}
                      renderLabel={(v) => t(v === 'always' ? 'setting.all_words' : 'setting.hard_words_only')}
                    />
                  </>
                )}
              </View>
            )}

            {/* Word-level display */}
            <View className="mb-5">
              <SectionHeader title={t('setting.word_level_display')} />
              <ToggleRow
                label={t('label.show_interlinear_gloss')}
                desc={t('msg.show_definition_desc')}
                value={l2Settings.tokenSpan.definition.show}
                onValueChange={(v) => {
                  updateL2(l2Lang.code, {
                    tokenSpan: { ...l2Settings.tokenSpan, definition: { ...l2Settings.tokenSpan.definition, show: v } },
                  });
                  // Interlinear makes quick gloss redundant — force it off
                  if (v && tokenizedText.quickGloss) {
                    updateTokenizedText({ quickGloss: false });
                  }
                }}
              />
              <ToggleRow
                label={t('label.show_gloss_saved')}
                desc={t('msg.show_gloss_saved_desc')}
                value={tokenizedText.quickGloss}
                onValueChange={(v) => updateTokenizedText({ quickGloss: v })}
                disabled={l2Settings.tokenSpan.definition.show}
              />
              {tokenizedText.quickGloss && (
                <View className="gap-2 py-3">
                  <SectionHeader title={t('setting.pdf_quick_gloss')} />
                  <SegmentedRow options={['phonetic', 'definition'] as const} value={pdfGlossMode}
                    renderLabel={(mode) => t(mode === 'phonetic' ? 'setting.pdf_gloss_phonetic' : 'setting.pdf_gloss_definition')}
                    onChange={(mode) => setPdfOffsets({ ...pdfOffsets, mode })} />
                  <SliderRow label={t('setting.pdf_gloss_offset')} desc={t('msg.pdf_gloss_offset_desc')} {...PDF_OVERLAY_OFFSET_RANGE}
                    leftLabel={t('setting.pdf_offset_lower')} rightLabel={t('setting.pdf_offset_higher')}
                  value={-pdfOffsets.gloss} valueDisplay={percent(-pdfOffsets.gloss)}
                    onValueChange={(gloss) => setPdfOffsets({ ...pdfOffsets, gloss: -gloss })} />
                </View>
              )}
              <SliderRow label={t('setting.pdf_underline_offset')} desc={t('msg.pdf_underline_offset_desc')} {...PDF_OVERLAY_OFFSET_RANGE}
                leftLabel={t('setting.pdf_offset_lower')} rightLabel={t('setting.pdf_offset_higher')}
                  value={-pdfOffsets.underline} valueDisplay={percent(-pdfOffsets.underline)}
                onValueChange={(underline) => setPdfOffsets({ ...pdfOffsets, underline: -underline })} />
              {isChinese && (
                <>
                  <Text className="self-start text-sm font-medium text-foreground mt-2 mb-1.5">{t('label.character_set')}</Text>
                  <View className="flex-row rounded-lg border border-border bg-muted p-0.5">
                    {([{ v: 'false', l: `简 ${t('setting.simplified')}` }, { v: 'true', l: `繁 ${t('setting.traditional')}` }] as const).map((o) => (
                      <Pressable
                        key={o.v}
                        onPress={() => updateL2(l2Lang.code, { display: { ...l2Settings.display, traditional: o.v === 'true' } })}
                        className={`flex-1 py-2 items-center rounded-md ${String(l2Settings.display.traditional) === o.v ? 'bg-card' : ''}`}
                      >
                        <Text className={`text-sm font-semibold ${String(l2Settings.display.traditional) === o.v ? 'text-foreground' : 'text-muted-foreground'}`}>
                          {o.l}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              )}
              {isKorean && (
                <ToggleRow
                  label={t('label.show_hanja')}
                  value={l2Settings.display.byeonggi !== false}
                  onValueChange={(v) => updateL2(l2Lang.code, { display: { ...l2Settings.display, byeonggi: v } })}
                />
              )}
              {isVietnamese && (
                <ToggleRow
                  label={t('label.show_hantu')}
                  value={l2Settings.display.byeonggi !== false}
                  onValueChange={(v) => updateL2(l2Lang.code, { display: { ...l2Settings.display, byeonggi: v } })}
                />
              )}
            </View>

            {/* Interaction */}
            <View className="mb-5">
              <SectionHeader title={t('setting.interaction')} />
              <ToggleRow
                label={t('setting.quiz_mode')}
                desc={t('msg.quiz_mode_desc')}
                value={tokenizedText.mode === 'quiz'}
                onValueChange={(v) => updateTokenizedText({ mode: v ? 'quiz' : 'normal' })}
              />
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

export default DisplaySettings;
