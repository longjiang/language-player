import React, { useMemo, useState } from 'react';
import { CONTENT_L2S, POPULAR_L2S, SUPPORTED_L1S } from '@langplayer/shared';
import { Dialog } from './ui/dialog';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { languageName, nativeLanguageName } from '../language-names';
import { t } from '../i18n';

type PickerTab = 'l1' | 'l2';

/** True for a valid interface language (L1). */
function isSupportedL1(code: string): boolean {
  return (SUPPORTED_L1S as readonly string[]).includes(code);
}

/** True for a language the extension can learn (L2). */
function isSupportedL2(code: string): boolean {
  return (CONTENT_L2S as readonly string[]).includes(code);
}

/**
 * First-run language setup check (SPEC-086 §2.4).
 *
 * A pair is "chosen" only when BOTH stored codes are valid for their role. The
 * extension must never fall back to a default pair (the legacy behaviour was a
 * silent en/en pair, which tokenized and translated into the wrong language
 * for every learner who never picked one).
 */
export function hasChosenLanguagePair(l1Code: unknown, l2Code: unknown): boolean {
  return typeof l1Code === 'string' && typeof l2Code === 'string'
    && isSupportedL1(l1Code) && isSupportedL2(l2Code);
}

/** Best-effort L1 suggestion for the first-run picker: the browser UI language
 *  mapped onto the 18 supported interface locales. This only PRE-SELECTS the L1
 *  row — the learner still has to confirm, and no pair is persisted from it. */
export function browserSuggestedL1(): string {
  let raw = 'en';
  try {
    raw = (chrome.i18n.getUILanguage() || 'en').toLowerCase();
  } catch {}
  if (raw.startsWith('zh')) {
    // zh-CN / zh-SG / zh-Hans → Simplified; zh-TW / zh-HK / zh-Hant → Traditional.
    return /-(cn|sg|hans)$/.test(raw) ? 'zh-Hans' : 'zh-Hant';
  }
  const base = raw.split('-')[0];
  const exact = (SUPPORTED_L1S as readonly string[]).find((code) => code.toLowerCase() === raw);
  const byBase = (SUPPORTED_L1S as readonly string[]).find((code) => code.toLowerCase() === base);
  return exact || byBase || 'en';
}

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
  onConfirm: (l1: string, l2: string, traditional: boolean) => void;
}

export function LanguagePicker({ open, l1Code, l2Code, onOpenChange, onConfirm }: LanguagePickerProps) {
  const [activeTab, setActiveTab] = useState<PickerTab>('l2');
  const [selectedL1, setSelectedL1] = useState(l1Code);
  const [selectedL2, setSelectedL2] = useState(l2Code);
  const [search, setSearch] = useState('');
  const [traditional, setTraditional] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    setSelectedL1(l1Code);
    setSelectedL2(l2Code);
    setSearch('');
    chrome.storage.local.get('useTraditional').then((result) => setTraditional(result.useTraditional === true)).catch(() => {});
  }, [open, l1Code, l2Code]);

  const select = (code: string) => {
    if (activeTab === 'l1') {
      setSelectedL1(code);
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
        onTraditionalChange={setTraditional}
        onSelect={select}
      />
      <div className="lpv-dialog-actions">
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t('close')}</Button>
        <Button onClick={() => onConfirm(selectedL1, selectedL2, traditional)}>{t('confirm')}</Button>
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
}: {
  initialL1: string;
  onComplete: (l1: string, l2: string, traditional: boolean) => void | Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<PickerTab>('l1');
  const [selectedL1, setSelectedL1] = useState(initialL1);
  const [selectedL2, setSelectedL2] = useState('');
  const [search, setSearch] = useState('');
  const [traditional, setTraditional] = useState(false);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    chrome.storage.local.get('useTraditional').then((result) => setTraditional(result.useTraditional === true)).catch(() => {});
  }, []);

  const ready = isSupportedL1(selectedL1) && isSupportedL2(selectedL2);

  const select = (code: string) => {
    if (activeTab === 'l1') {
      setSelectedL1(code);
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
      await onComplete(selectedL1, selectedL2, traditional);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lpv-setup">
      <div className="lpv-setup-heading">
        <h2 className="lpv-setup-title">{t('welcomeTitle')}</h2>
        <p className="lpv-setup-subtitle">{t('chooseLanguages')}</p>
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
          onTraditionalChange={setTraditional}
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
