import React, { useMemo, useState } from 'react';
import { CONTENT_L2S, POPULAR_L2S, SUPPORTED_L1S } from '@langplayer/shared';
import { Dialog } from './ui/dialog';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { languageName, nativeLanguageName } from '../language-names';
import { t } from '../i18n';
import { loadSettings, l2SettingsFor } from '../settings-v2';

type PickerTab = 'l1' | 'l2';

// Pair validity + the browser L1 suggestion live in src/language-pair.ts so the
// side panel, the setup gate, and the content scripts share one definition.
export { hasChosenLanguagePair, browserSuggestedL1, isSupportedL1, isSupportedL2 } from '../language-pair';
import { browserSuggestedL1, hasChosenLanguagePair, isSupportedL1, isSupportedL2 } from '../language-pair';

interface PickerContentProps {
  activeTab: PickerTab;
  onActiveTabChange: (tab: PickerTab) => void;
  search: string;
  onSearchChange: (value: string) => void;
  selectedL1: string;
  selectedL2: string;
  traditional: boolean;
  onTraditionalChange: (value: boolean) => void;
  onSelect: (code: string) => void;
}

/** Shared picker body (L1/L2 tabs, search, language lists, Chinese script
 *  toggle) used by both the in-panel change-language dialog and the first-run
 *  setup gate, so the two surfaces cannot drift. */
export function LanguagePickerContent({
  activeTab,
  onActiveTabChange,
  search,
  onSearchChange,
  selectedL1,
  selectedL2,
  traditional,
  onTraditionalChange,
  onSelect,
}: PickerContentProps) {
  const allCodes = activeTab === 'l1' ? SUPPORTED_L1S : CONTENT_L2S;
  const popularCodes = activeTab === 'l2' ? POPULAR_L2S.filter((code) => CONTENT_L2S.includes(code)) : [];
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return allCodes.filter((code) => {
      if (!query) return true;
      const name = activeTab === 'l1' ? nativeLanguageName(code) : languageName(code, selectedL1);
      return name.toLowerCase().includes(query) || code.toLowerCase().includes(query);
    });
  }, [activeTab, allCodes, search, selectedL1]);
  const popular = filtered.filter((code) => popularCodes.includes(code));
  const rest = filtered.filter((code) => !popularCodes.includes(code));

  return (
    <>
      <div className="lpv-picker-tabs" role="tablist">
        <button
          className={`lpv-picker-tab ${activeTab === 'l1' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'l1'}
          onClick={() => onActiveTabChange('l1')}
        >
          {t('iSpeak')}
        </button>
        <button
          className={`lpv-picker-tab ${activeTab === 'l2' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'l2'}
          onClick={() => onActiveTabChange('l2')}
        >
          {t('iLearning')}
        </button>
      </div>
      <Input
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder={t('searchLanguages')}
        aria-label={t('searchLanguages')}
        autoCapitalize="none"
      />
      <div className="lpv-language-list">
        {popular.length > 0 && (
          <div className="lpv-language-group">
            <p className="lpv-language-group-title">{t('popularLanguages')}</p>
            {popular.map((code) => (
              <LanguageRow
                key={code}
                code={code}
                selected={code === (activeTab === 'l1' ? selectedL1 : selectedL2)}
                l1Code={selectedL1}
                l1={activeTab === 'l1'}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
        <div className="lpv-language-group">
          <p className="lpv-language-group-title">{t('allLanguages')}</p>
          {rest.map((code) => (
            <LanguageRow
              key={code}
              code={code}
              selected={code === (activeTab === 'l1' ? selectedL1 : selectedL2)}
              l1Code={selectedL1}
              l1={activeTab === 'l1'}
              onSelect={onSelect}
            />
          ))}
          {popular.length === 0 && rest.length === 0 && <p className="lpv-ui-muted">{t('noLanguagesFound')}</p>}
        </div>
      </div>
      {selectedL2 === 'zh' && (
        <label className="lpv-picker-traditional">
          <input
            type="checkbox"
            checked={traditional}
            onChange={(event) => onTraditionalChange(event.target.checked)}
          />
          <span>{traditional ? t('traditional') : t('simplified')}</span>
        </label>
      )}
    </>
  );
}

interface LanguagePickerProps {
  open: boolean;
  l1Code: string;
  l2Code: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: (l1: string, l2: string, traditional: boolean, traditionalEdited: boolean) => void;
  /** Called as soon as an L1 row is picked, to retranslate the UI immediately
   *  (apps/web language-picker parity — `switchLocale()` runs on L1 select,
   *  before the pair is confirmed). */
  onPreviewL1?: (l1: string) => void;
}

export function LanguagePicker({ open, l1Code, l2Code, onOpenChange, onConfirm, onPreviewL1 }: LanguagePickerProps) {
  const [activeTab, setActiveTab] = useState<PickerTab>('l2');
  const [selectedL1, setSelectedL1] = useState(l1Code);
  const [selectedL2, setSelectedL2] = useState(l2Code);
  const [search, setSearch] = useState('');
  const [traditional, setTraditional] = useState(false);
  const traditionalEdited = React.useRef(false);
  const changeTraditional = (value: boolean) => {
    traditionalEdited.current = true;
    setTraditional(value);
  };
  // Re-seed the dialog ONLY when it opens. `l1Code` also changes while it is
  // open (picking an L1 previews the new UI locale), and re-syncing on that
  // would wipe a just-picked L2 / the search query.
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setSelectedL1(l1Code);
    setSelectedL2(l2Code);
    setSearch('');
    traditionalEdited.current = false;
    // The active flat key may describe a different L2. Read Mandarin's
    // own preference, and never turn this display seed into a write.
    void loadSettings().then(settings => {
      if (!traditionalEdited.current) setTraditional(l2SettingsFor(settings, 'zh').display.traditional);
    });
  }, [open, l1Code, l2Code]);

  const select = (code: string) => {
    if (activeTab === 'l1') {
      setSelectedL1(code);
      // Retranslate the whole side panel into the newly picked L1 right away
      // (apps/web language-picker parity). Persistence still happens on Confirm.
      onPreviewL1?.(code);
      setActiveTab('l2');
    } else {
      setSelectedL2(code);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('changeLanguage')} closeLabel={t('close')} className="lpv-language-dialog">
      <LanguagePickerContent
        activeTab={activeTab}
        onActiveTabChange={setActiveTab}
        search={search}
        onSearchChange={setSearch}
        selectedL1={selectedL1}
        selectedL2={selectedL2}
        traditional={traditional}
        onTraditionalChange={changeTraditional}
        onSelect={select}
      />
      <div className="lpv-dialog-actions">
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t('close')}</Button>
        <Button onClick={() => onConfirm(selectedL1, selectedL2, traditional, traditionalEdited.current)}>{t('confirm')}</Button>
      </div>
    </Dialog>
  );
}

/**
 * First-run setup gate (SPEC-086 §2.4) — replaces the tabbed panel until the
 * learner has explicitly chosen an L1 and an L2. It is not dismissible: closing
 * the side panel is the only way out, and the next open shows it again, because
 * there is no valid saved pair to fall back to.
 *
 * The L1 starts pre-selected from the browser UI language (a suggestion the
 * learner confirms); the L2 starts EMPTY, so a pair can never be persisted
 * without the learner actively choosing what they are learning.
 */
export function LanguageSetupGate({
  initialL1,
  onComplete,
  onPreviewL1,
}: {
  initialL1: string;
  onComplete: (l1: string, l2: string, traditional: boolean, traditionalEdited: boolean) => void | Promise<void>;
  /** Retranslate the gate (and the whole panel) the moment an L1 is picked —
   *  apps/web language-picker parity; nothing is persisted until Continue. */
  onPreviewL1?: (l1: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<PickerTab>('l1');
  const [selectedL1, setSelectedL1] = useState(initialL1);
  const [selectedL2, setSelectedL2] = useState('');
  const [search, setSearch] = useState('');
  const [traditional, setTraditional] = useState(false);
  const traditionalEdited = React.useRef(false);
  const changeTraditional = (value: boolean) => {
    traditionalEdited.current = true;
    setTraditional(value);
  };
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    traditionalEdited.current = false;
    // The active flat key may describe a different L2. Read Mandarin's
    // own preference, and never turn this display seed into a write.
    void loadSettings().then(settings => {
      if (!traditionalEdited.current) setTraditional(l2SettingsFor(settings, 'zh').display.traditional);
    });
  }, []);

  const ready = isSupportedL1(selectedL1) && isSupportedL2(selectedL2);

  const select = (code: string) => {
    if (activeTab === 'l1') {
      setSelectedL1(code);
      // Retranslate the gate immediately in the chosen L1 (apps/web parity), so
      // the learner keeps reading in their own language while picking L2.
      onPreviewL1?.(code);
      // Make the two-step flow explicit: after picking what you speak, pick
      // what you are learning.
      setActiveTab('l2');
      setSearch('');
    } else {
      setSelectedL2(code);
    }
  };

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      await onComplete(selectedL1, selectedL2, traditional, traditionalEdited.current);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lpv-setup">
      <div className="lpv-setup-heading">
        {/* First-run title is deliberately "Select your language", not the
         * switcher's "Change language": the learner has no pair yet, so nothing
         * is being switched. The picker body below is the same component the
         * change-language dialog uses (SPEC-086 §2.4). */}
        <h2 className="lpv-setup-title">{t('selectYourLanguage')}</h2>
      </div>
      <div className="lpv-setup-picker">
        <LanguagePickerContent
          activeTab={activeTab}
          onActiveTabChange={setActiveTab}
          search={search}
          onSearchChange={setSearch}
          selectedL1={selectedL1}
          selectedL2={selectedL2}
          traditional={traditional}
          onTraditionalChange={changeTraditional}
          onSelect={select}
        />
      </div>
      <div className="lpv-setup-actions">
        {!ready && <p className="lpv-setup-hint" role="status">{t('languageRequired')}</p>}
        <Button className="lpv-setup-submit" disabled={!ready || saving} onClick={submit}>
          {t('continue')}
        </Button>
      </div>
    </div>
  );
}

function LanguageRow({ code, selected, l1Code, l1, onSelect }: { code: string; selected: boolean; l1Code: string; l1: boolean; onSelect: (code: string) => void }) {
  return (
    <button className={`lpv-language-row ${selected ? 'is-selected' : ''}`} onClick={() => onSelect(code)} dir={l1 ? undefined : 'ltr'}>
      <span>{l1 ? nativeLanguageName(code) : languageName(code, l1Code)}</span>
      <span className="lpv-language-code">{selected ? '✓' : code.toUpperCase()}</span>
    </button>
  );
}
