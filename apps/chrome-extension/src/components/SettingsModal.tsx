import { authenticatedTranslationFetch, useTranslationOwner } from '../translation-auth';
import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Dialog } from './ui/dialog';
import { Input } from './ui/input';
import { Select } from './ui/select';
import { Slider } from './ui/slider';
import { Switch } from './ui/switch';
import { Segmented } from './ui/segmented';
import { t, log, logerr, logwarn, getLocaleVersion } from '../i18n';
import { API_BASE } from '../api-config';
import { apiFetch } from '../api-fetch';
import { getSampleSentence } from '@langplayer/shared';
import type { LemmatizedToken } from '@langplayer/shared';
import { glyphLangTag, rankVoicesForL2 } from '@langplayer/shared';
import { buildRuby, baseCode, isRTL, katakanaToHiragana, rubyReading } from '@langplayer/utils';
import {
  type PlaybackSettings,
  type SpeechSettings,
  DEFAULT_PLAYBACK,
  DEFAULT_SPEECH,
  applySpeechToUtterance,
} from '../extension-settings';
import { bootstrapSettings, ensureL2, l2SettingsFor, mutateSettings } from '../settings-v2';

type Theme = 'light' | 'dark' | 'system';
type PhoneticsMode = 'above' | 'replace' | 'off';
type SettingsCategory = 'display' | 'playback' | 'speech';

export interface ExtensionDisplaySettings {
  theme: Theme;
  showTranslation: boolean;
  /** Show an inline first definition after saved words (apps/web quick gloss). */
  showGlossSaved: boolean;
  typeFace: 'default' | 'serif' | 'sans-serif';
  textSize: number;
  translationSize: number;
  leading: number;
  phoneticsMode: PhoneticsMode;
  phoneticsScope: 'all' | 'hard';
  /** SPEC-135 EXT-31: show a dictionary definition under every tokenized word. */
  showDefinition: boolean;
  /** SPEC-135 EXT-31: blank saved words in tokenized text for self-testing. */
  quizMode: boolean;
  /** SPEC-135 EXT-31: ko hanja / vi hán tự alongside the modern script. */
  byeonggi: boolean;
  /** SPEC-135 EXT-31 / EXT-11: zh script preference (true = traditional). */
  useTraditional: boolean;
}

const DEFAULTS: ExtensionDisplaySettings = {
  // SPEC-135 EXT-19: translation display defaults on (web shared default).
  theme: 'system', showTranslation: true, showGlossSaved: true, typeFace: 'default', textSize: 24,
  translationSize: 0.75, leading: 1.5, phoneticsMode: 'above', phoneticsScope: 'all',
  showDefinition: false, quizMode: false, byeonggi: true, useTraditional: false,
};

// Flat extension keys used to resolve locale-agnostic search terms per category
// (apps/web SettingsListPanel + ADR-0015: match titles AND control labels).
const SEARCH_TERMS: Record<SettingsCategory, string[]> = {
  display: [
    'theme', 'light', 'dark', 'system', 'typeface', 'defaultTypeface', 'serif', 'sansSerif',
    'textSize', 'translationSize', 'leading', 'phonetics', 'above', 'replace', 'off',
    'scope', 'allWords', 'hardWords', 'showTranslation', 'showGlossSaved', 'quickGloss', 'gloss',
    'characterSet', 'simplified', 'traditional', 'showInterlinearGloss', 'quizMode',
    'showHanja', 'showHantu',
  ],
  playback: ['smoothScroll'],
  speech: ['voice', 'rate', 'speed'],
};

interface SettingsModalProps {
  open: boolean;
  l2Code: string;
  onOpenChange: (open: boolean) => void;
  onThemeChange: (theme: Theme) => void;
}

export function SettingsModal({ open, l2Code, onOpenChange, onThemeChange }: SettingsModalProps) {
  const [category, setCategory] = useState<SettingsCategory>('display');
  const [search, setSearch] = useState('');
  const [settings, setSettings] = useState(DEFAULTS);
  const [playback, setPlayback] = useState<PlaybackSettings>(DEFAULT_PLAYBACK);
  const [speech, setSpeech] = useState<SpeechSettings>(DEFAULT_SPEECH);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [sampleText, setSampleText] = useState('');
  const [sampleTranslation, setSampleTranslation] = useState('');
  const owner=useTranslationOwner();
  const sampleOwner=useRef<string|null>(null);
  /** SPEC-135 EXT-10: tokenized preview, so the preview honours the phonetics
   *  mode (Above/Replace/Off) and script preference like the real transcript. */
  const [sampleTokens, setSampleTokens] = useState<LemmatizedToken[] | null>(null);

  const localeVersion = getLocaleVersion();

  // Load the stored settings + L2-specific sample sentence each time the dialog
  // opens (or the L2 changes). SpeechSynthesis voices load asynchronously.
  useEffect(() => {
    if (!open) return;
    setSearch('');
    setCategory('display');

    // SPEC-135 EXT-30: the dialog edits the shared SettingsV2 blob (hydrated
    // from the account row), and the module mirrors the flat keys the readers
    // consume.
    bootstrapSettings().then((v2) => {
      const l2s = l2SettingsFor(v2, l2Code);
      const phoneticsShow = l2s.tokenSpan.phonetics.show;
      setSettings({
        theme: v2.display.theme,
        showTranslation: l2s.display.translation,
        showGlossSaved: v2.tokenizedText.quickGloss,
        typeFace: v2.tokenizedText.typeFace,
        textSize: Math.round(16 + (Math.max(0, Math.min(7, v2.tokenizedText.zoom)) / 7) * 20),
        translationSize: v2.tokenizedText.translationSize,
        leading: v2.tokenizedText.leading,
        phoneticsMode: phoneticsShow === false ? 'off' : phoneticsShow === 'word' ? 'replace' : 'above',
        phoneticsScope: l2s.tokenSpan.phonetics.conditions === 'hardWords' ? 'hard' : 'all',
        showDefinition: l2s.tokenSpan.definition.show,
        quizMode: v2.tokenizedText.mode === 'quiz',
        byeonggi: l2s.display.byeonggi,
        useTraditional: l2s.display.traditional,
      });
      setPlayback({ smoothScroll: v2.playback.smoothScroll, karaokeMode: v2.playback.karaokeMode });
      setSpeech({ voiceURI: l2s.speech.voiceURI ?? '', rate: l2s.speech.rate });
    }).catch((err) => {
      logerr('[LP Extension] SettingsModal SettingsV2 load failed — falling back to defaults:', err);
      setSettings(DEFAULTS);
    });

    // L2-specific short sample sentence (apps/web uses loadSampleShort; the
    // extension bundles everything, so use the synchronous shared sentence).
    setSampleText(getSampleSentence(l2Code));
    setSampleTranslation('');

    const loadVoices = () => { try { setVoices(speechSynthesis.getVoices()); } catch { setVoices([]); } };
    loadVoices();
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.addEventListener('voiceschanged', loadVoices);
    }
    return () => {
      if (typeof speechSynthesis !== 'undefined') {
        speechSynthesis.removeEventListener('voiceschanged', loadVoices);
      }
    };
  }, [open, l2Code]);

  // SPEC-135 EXT-10: tokenize the sample so the preview renders real tokens +
  // ruby (Above/Replace/Off), exactly like the transcript. Failure degrades to
  // the plain-text preview.
  useEffect(() => {
    if (!open || !sampleText) {
      setSampleTokens(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch(`${API_BASE}/lemmatize-normalized/batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ texts: [sampleText], l2: baseCode(l2Code) }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const tokens = (data.results?.[0] ?? []) as LemmatizedToken[];
        if (!cancelled && Array.isArray(tokens) && tokens.length > 0) setSampleTokens(tokens);
      } catch (err) {
        logwarn('[LP Extension] settings preview tokenization failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [open, sampleText, l2Code]);

  // Translate the preview sample when Show Translation is on (web parity). Avoid
  // re-fetching on every slider tick — only on sample/L1/L2/toggle change. The
  // destination L1 is the interface language stored in l1Language.
  useEffect(() => {
    if (!owner || !open || !settings.showTranslation || !sampleText) {
      setSampleTranslation('');
      return;
    }
    let cancelled = false;
    chrome.storage.local.get('l1Language').then(({ l1Language }) => {
      const l1Code = typeof l1Language === 'string' && l1Language ? l1Language : 'en';
      authenticatedTranslationFetch(owner, `${API_BASE}/translate_array`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: [sampleText], l1: l1Code, l2: l2Code }),
      })
        .then((res) => res.ok ? res.json() : {})
        .then((data) => { if (!cancelled) { sampleOwner.current=owner;setSampleTranslation(data.translated_texts?.[0] ?? ''); } })
        .catch((err) => { logwarn('[LP Extension] SettingsModal sample translation failed:', err); if (!cancelled) setSampleTranslation(''); });
    }).catch(() => { if (!cancelled) setSampleTranslation(''); });
    return () => { cancelled = true; };
  }, [open, settings.showTranslation, sampleText, l2Code,owner]);

  const update = (patch: Partial<ExtensionDisplaySettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      log('[LP Extension] SettingsModal write SettingsV2', { patch });
      void mutateSettings((v2) => {
        if (patch.theme) v2.display.theme = next.theme;
        if (patch.showGlossSaved !== undefined) v2.tokenizedText.quickGloss = next.showGlossSaved;
        if (patch.typeFace !== undefined) v2.tokenizedText.typeFace = next.typeFace;
        if (patch.textSize !== undefined) {
          v2.tokenizedText.zoom = Math.max(0, Math.min(7, Math.round(((next.textSize - 16) / 20) * 7)));
        }
        if (patch.translationSize !== undefined) v2.tokenizedText.translationSize = next.translationSize;
        if (patch.leading !== undefined) v2.tokenizedText.leading = next.leading;
        if (patch.quizMode !== undefined) v2.tokenizedText.mode = next.quizMode ? 'quiz' : 'normal';
        const l2 = ensureL2(v2, l2Code);
        if (patch.showTranslation !== undefined) l2.display.translation = next.showTranslation;
        if (patch.useTraditional !== undefined) l2.display.traditional = next.useTraditional;
        if (patch.byeonggi !== undefined) l2.display.byeonggi = next.byeonggi;
        if (patch.showDefinition !== undefined) l2.tokenSpan.definition.show = next.showDefinition;
        if (patch.phoneticsMode !== undefined) {
          l2.tokenSpan.phonetics.show = next.phoneticsMode === 'off'
            ? false
            : next.phoneticsMode === 'replace' ? 'word' : 'ruby';
        }
        if (patch.phoneticsScope !== undefined) {
          l2.tokenSpan.phonetics.conditions = next.phoneticsScope === 'hard' ? 'hardWords' : 'always';
        }
      }, l2Code);
      if (patch.theme) onThemeChange(next.theme);
      return next;
    });
  };

  const updatePlayback = (patch: Partial<PlaybackSettings>) => {
    setPlayback((current) => {
      const next = { ...current, ...patch };
      log('[LP Extension] SettingsModal write playback settings:', next);
      void mutateSettings((v2) => {
        v2.playback.smoothScroll = next.smoothScroll;
        v2.playback.karaokeMode = next.karaokeMode;
      }, l2Code);
      return next;
    });
  };

  const updateSpeech = (patch: Partial<SpeechSettings>) => {
    setSpeech((current) => {
      const next = { ...current, ...patch };
      log('[LP Extension] SettingsModal write speech settings:', next);
      void mutateSettings((v2) => {
        const l2 = ensureL2(v2, l2Code);
        l2.speech = { voiceURI: next.voiceURI || null, rate: next.rate };
      }, l2Code);
      return next;
    });
  };

  // Pre-resolve search terms per category, re-resolved only when the locale
  // version changes (ADR-0015 locale-agnostic search).
  const localizedTerms: Record<SettingsCategory, string[]> = useMemo(() => ({
    display: SEARCH_TERMS.display.map((k) => t(k).toLowerCase()),
    playback: SEARCH_TERMS.playback.map((k) => t(k).toLowerCase()),
    speech: SEARCH_TERMS.speech.map((k) => t(k).toLowerCase()),
  }), [localeVersion]);

  const categoryLabels: Array<{ key: SettingsCategory; label: string }> = [
    { key: 'display', label: t('display') },
    { key: 'playback', label: t('playback') },
    { key: 'speech', label: t('speech') },
  ];
  const query = search.trim().toLowerCase();
  const visibleCategories = categoryLabels.filter(({ key, label }) => {
    if (!query) return true;
    if (label.toLowerCase().includes(query)) return true;
    return (localizedTerms[key] || []).some((term) => term.includes(query));
  });

  // SPEC-135 EXT-36: rank the L2 voices with the shared quality ranking
  // (ARCH-031) and list the remaining voices after them, instead of an
  // unranked prefix split.
  const ranked = rankVoicesForL2(
    voices.map((voice) => ({
      identifier: voice.voiceURI,
      name: voice.name,
      lang: voice.lang,
      localService: voice.localService,
      isDefault: voice.default,
    })),
    l2Code,
  );
  const rankedIds = new Set(ranked.map((voice) => voice.identifier));
  const voiceOptions = [
    { value: '', label: t('defaultVoice') },
    ...ranked.map((voice) => ({ value: voice.identifier, label: voice.name })),
    ...voices.filter((voice) => !rankedIds.has(voice.voiceURI)).map((voice) => ({ value: voice.voiceURI, label: voice.name })),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('settings')} closeLabel={t('close')} className="lpv-settings-dialog">
      <div className="lpv-settings-layout">
        <aside className="lpv-settings-sidebar">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('searchSettings')} aria-label={t('searchSettings')} />
          <nav className="lpv-settings-nav" aria-label={t('settings')}>
            {visibleCategories.map(({ key, label }) => (
              <button key={key} className={`lpv-settings-nav-item ${category === key ? 'is-active' : ''}`} onClick={() => setCategory(key)}>{label}</button>
            ))}
            {/* SPEC-135 EXT-32: no-results state + clear action (web parity). */}
            {query && visibleCategories.length === 0 && (
              <div className="lpv-settings-no-results">
                <span>{t('noResults')}</span>
                <button type="button" className="lpv-settings-clear-search" onClick={() => setSearch('')}>
                  {t('clearSearch')}
                </button>
              </div>
            )}
          </nav>
        </aside>
        <section className="lpv-settings-content">
          {category === 'display' && <DisplaySettings settings={settings} update={update} sampleText={sampleText} sampleTranslation={owner&&sampleOwner.current===owner?sampleTranslation:''} sampleTokens={sampleTokens} l2Code={l2Code} />}
          {category === 'playback' && <PlaybackSettings playback={playback} update={updatePlayback} />}
          {category === 'speech' && <SpeechSettings speech={speech} update={updateSpeech} voiceOptions={voiceOptions} speak={handleTestSpeak} />}
        </section>
      </div>
    </Dialog>
  );

  function handleTestSpeak() {
    try {
      const text = sampleText || getSampleSentence(l2Code);
      const utterance = new SpeechSynthesisUtterance(text);
      applySpeechToUtterance(utterance, l2Code, speech);
      speechSynthesis.cancel();
      speechSynthesis.speak(utterance);
    } catch (err) {
      logwarn('[LP Extension] SettingsModal test-speak failed:', err);
    }
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="lpv-settings-subsection">
      <h4 className="lpv-settings-subsection-title">{title}</h4>
      <div className="lpv-settings-block-list">{children}</div>
    </div>
  );
}

function SettingBlock({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="lpv-settings-block">
      {label && <label className="lpv-settings-block-label">{label}</label>}
      <div className="lpv-settings-block-control">{children}</div>
    </div>
  );
}

function ToggleRow({ label, checked, onCheckedChange }: { label: string; checked: boolean; onCheckedChange: (checked: boolean) => void }) {
  return (
    <div className="lpv-settings-row">
      <label>{label}</label>
      <Switch checked={checked} onCheckedChange={onCheckedChange} ariaLabel={label} />
    </div>
  );
}

/** SPEC-135 EXT-10: the settings preview renders real tokens so Above /
 *  Replace / Off and the script preference are visible before committing. */
function PreviewTokens({ tokens, settings, l2Code }: {
  tokens: LemmatizedToken[];
  settings: ExtensionDisplaySettings;
  l2Code: string;
}) {
  const l2Base = baseCode(l2Code);
  return (
    <span lang={glyphLangTag(l2Base, false)} dir={isRTL(l2Code) ? 'rtl' : 'ltr'}>
      {tokens.map((token, i) => {
        if (!token.lemmas || token.lemmas.length === 0) {
          return <React.Fragment key={i}>{token.text}</React.Fragment>;
        }
        // SPEC-136: the preview obeys the same ruby rule as the real surfaces
        // (no reading for a phonetics-suppressed language). The sample has no
        // saved entry, so only the token pronunciation is considered.
        const reading = rubyReading({
          tokenPronunciation: token.pronunciation,
          surface: token.text,
          l2Code,
        });
        const isJapanese = l2Base === 'ja';
        const hasKanji = /[\u3400-\u4DBF\u4E00-\u9FFF\u3005\u3006]/.test(token.text);
        const canRead = !!reading && reading !== token.text;
        if (settings.phoneticsMode === 'replace' && canRead && (!isJapanese || hasKanji)) {
          return <React.Fragment key={i}>{isJapanese ? katakanaToHiragana(reading!) : reading}</React.Fragment>;
        }
        if (settings.phoneticsMode === 'above' && canRead) {
          const segments = buildRuby(token.text, reading!, l2Code);
          return (
            <React.Fragment key={i}>
              {segments.map((seg, j) =>
                seg.reading ? (
                  <ruby key={j}>
                    {seg.text}
                    <rt className="select-none" dir="ltr">{seg.reading}</rt>
                  </ruby>
                ) : (
                  <React.Fragment key={j}>{seg.text}</React.Fragment>
                ),
              )}
            </React.Fragment>
          );
        }
        return <React.Fragment key={i}>{token.text}</React.Fragment>;
      })}
    </span>
  );
}

function DisplaySettings({ settings, update, sampleText, sampleTranslation, sampleTokens, l2Code }: {
  settings: ExtensionDisplaySettings;
  update: (patch: Partial<ExtensionDisplaySettings>) => void;
  sampleText: string;
  sampleTranslation: string;
  sampleTokens: LemmatizedToken[] | null;
  l2Code: string;
}) {
  const previewStyle = {
    fontSize: `${settings.textSize}px`,
    lineHeight: settings.leading + (settings.phoneticsMode === 'above' ? 0.3 : 0),
    fontFamily: settings.typeFace === 'serif' ? 'Georgia, "Times New Roman", serif' : settings.typeFace === 'sans-serif' ? 'system-ui, -apple-system, "Segoe UI", sans-serif' : 'inherit',
  } as React.CSSProperties;
  return (
    <div className="lpv-settings-section">
      <h3>{t('display')}</h3>

      <div className="lpv-settings-preview">
        <p className="lpv-settings-preview-token" style={previewStyle}>
          {sampleTokens
            ? <PreviewTokens tokens={sampleTokens} settings={settings} l2Code={l2Code} />
            : sampleText}
        </p>
        {settings.showTranslation && sampleTranslation && (
          <p
            className="lpv-settings-preview-translation"
            style={{ fontSize: `${settings.textSize * settings.translationSize}px`, fontFamily: previewStyle.fontFamily }}
          >{sampleTranslation}</p>
        )}
      </div>

      <Section title={t('theme')}>
        <SettingBlock label={t('theme')}>
          <Segmented value={settings.theme} onChange={(value) => update({ theme: value as Theme })} ariaLabel={t('theme')} options={[{ value: 'light', label: t('light') }, { value: 'dark', label: t('dark') }, { value: 'system', label: t('system') }]} />
        </SettingBlock>
      </Section>

      <Section title={t('showTranslation')}>
        <ToggleRow label={t('showTranslation')} checked={settings.showTranslation} onCheckedChange={(checked) => update({ showTranslation: checked })} />
      </Section>

      <Section title={t('wordLevelDisplay')}>
        <ToggleRow label={t('showGlossSaved')} checked={settings.showGlossSaved} onCheckedChange={(checked) => update({ showGlossSaved: checked })} />
      </Section>

      <Section title={t('textAppearance')}>
        <SettingBlock label={t('typeface')}>
          <Segmented value={settings.typeFace} onChange={(value) => update({ typeFace: value as ExtensionDisplaySettings['typeFace'] })} ariaLabel={t('typeface')} options={[{ value: 'default', label: t('defaultTypeface') }, { value: 'serif', label: t('serif') }, { value: 'sans-serif', label: t('sansSerif') }]} />
        </SettingBlock>
        <SettingBlock label={`${t('textSize')} (${settings.textSize}px)`}>
          <Slider value={settings.textSize} min={16} max={36} step={1} onChange={(value) => update({ textSize: value })} ariaLabel={t('textSize')} />
        </SettingBlock>
        <SettingBlock label={`${t('translationSize')} (${Math.round(settings.translationSize * 100)}%)`}>
          <Slider value={settings.translationSize} min={0.5} max={1} step={0.05} onChange={(value) => update({ translationSize: value })} ariaLabel={t('translationSize')} />
        </SettingBlock>
        <SettingBlock label={`${t('leading')} (${settings.leading.toFixed(2)}×)`}>
          <Slider value={settings.leading} min={1} max={2} step={0.125} onChange={(value) => update({ leading: value })} ariaLabel={t('leading')} />
        </SettingBlock>
      </Section>

      <Section title={t('phonetics')}>
        <SettingBlock label={t('phonetics')}>
          <Segmented value={settings.phoneticsMode} onChange={(value) => update({ phoneticsMode: value as PhoneticsMode })} ariaLabel={t('phonetics')} options={[{ value: 'above', label: t('above') }, { value: 'replace', label: t('replace') }, { value: 'off', label: t('off') }]} />
        </SettingBlock>
        {settings.phoneticsMode !== 'off' && (
          <SettingBlock label={t('scope')}>
            <Segmented value={settings.phoneticsScope} onChange={(value) => update({ phoneticsScope: value as ExtensionDisplaySettings['phoneticsScope'] })} ariaLabel={t('scope')} options={[{ value: 'all', label: t('allWords') }, { value: 'hard', label: t('hardWords') }]} />
          </SettingBlock>
        )}
      </Section>

      {/* SPEC-135 EXT-31: the tokenized-text controls web exposes — character
          set, interlinear definition, quiz mode and hanja/hán tự. They apply to
          every tokenized surface (transcript, page reader), not just a reader. */}
      <Section title={t('characterSet')}>
        <SettingBlock label={t('characterSet')}>
          <Segmented
            value={settings.useTraditional ? 'traditional' : 'simplified'}
            onChange={(value) => update({ useTraditional: value === 'traditional' })}
            ariaLabel={t('characterSet')}
            options={[{ value: 'simplified', label: t('simplified') }, { value: 'traditional', label: t('traditional') }]}
          />
        </SettingBlock>
      </Section>

      <Section title={t('showInterlinearGloss')}>
        <ToggleRow label={t('showInterlinearGloss')} checked={settings.showDefinition} onCheckedChange={(checked) => update({ showDefinition: checked })} />
      </Section>

      <Section title={t('quizMode')}>
        <ToggleRow label={t('quizMode')} checked={settings.quizMode} onCheckedChange={(checked) => update({ quizMode: checked })} />
      </Section>

      <Section title={baseCode(l2Code) === 'vi' ? t('showHantu') : t('showHanja')}>
        <ToggleRow
          label={baseCode(l2Code) === 'vi' ? t('showHantu') : t('showHanja')}
          checked={settings.byeonggi}
          onCheckedChange={(checked) => update({ byeonggi: checked })}
        />
      </Section>
    </div>
  );
}

function PlaybackSettings({ playback, update }: { playback: PlaybackSettings; update: (patch: Partial<PlaybackSettings>) => void }) {
  return (
    <div className="lpv-settings-section">
      <h3>{t('playback')}</h3>
      <ToggleRow label={t('smoothScroll')} checked={playback.smoothScroll} onCheckedChange={(checked) => update({ smoothScroll: checked })} />
      {/* SPEC-135 karaoke visual: dim unspoken words on the active subtitle line. */}
      <ToggleRow label={t('karaoke')} checked={playback.karaokeMode} onCheckedChange={(checked) => update({ karaokeMode: checked })} />
    </div>
  );
}

function SpeechSettings({ speech, update, voiceOptions, speak }: {
  speech: SpeechSettings;
  update: (patch: Partial<SpeechSettings>) => void;
  voiceOptions: Array<{ value: string; label: string }>;
  speak: () => void;
}) {
  return (
    <div className="lpv-settings-section">
      <h3>{t('speech')}</h3>
      <Section title={t('voice')}>
        <SettingBlock label={t('voice')}>
          <Select value={speech.voiceURI} onChange={(value) => update({ voiceURI: value })} ariaLabel={t('voice')} options={voiceOptions} />
        </SettingBlock>
        <SettingBlock label={`${t('rate')} (${speech.rate.toFixed(2)}×)`}>
          <Slider value={speech.rate} min={0.25} max={2} step={0.05} onChange={(value) => update({ rate: value })} ariaLabel={t('rate')} />
        </SettingBlock>
      </Section>
      <button type="button" className="lpv-ui-button lpv-settings-test-speak" onClick={speak}>{t('testVoice')}</button>
    </div>
  );
}
