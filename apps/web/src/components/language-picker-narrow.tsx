/**
 * Narrow/tab-based language picker layout (ADR-0017).
 *
 * Used on small screens (< 640px) and in dialog/header mode.
 * Two tabs: "I speak" (L1) and "I'm learning" (L2).
 * Tapping L1 auto-advances to L2 tab.
 */

'use client';

import React from 'react';
import { levelBgClass } from '@/lib/level-colors';
import { useT } from '@/hooks/use-t';
import { Search, X, Check, ArrowRight, FlaskConical } from 'lucide-react';
import { languageName, isRTL, flagEmoji } from '@/lib/language-data';
import { isExperimentalL2, switcherLevelLabel } from '@langplayer/shared';
import type {
  LanguageSection,
  UseLanguagePickerReturn,
} from '@langplayer/shared';

// ── Props ─────────────────────────────────────

interface LanguagePickerNarrowProps extends UseLanguagePickerReturn {
  onConfirm: () => void;
  showTitle?: boolean;
  showClose?: boolean;
  onDismiss?: () => void;
  getName: (code: string) => string;
  /** Resolver for L1 names (self-names). Defaults to getName. */
  getNameL1?: (code: string) => string;
  /** Whether the L2 list (translated names) renders RTL — follows the UI locale. */
  l2Rtl?: boolean;
  storedLevels?: Readonly<Record<string, number>>;
  isSwitcher?: boolean;
}

// ── Helpers ───────────────────────────────────

const TABS = ['l1', 'l2'] as const;

// ── Component ─────────────────────────────────

export function LanguagePickerNarrow(props: LanguagePickerNarrowProps) {
  const {
    selectedL1,
    selectedL2,
    searchL1,
    searchL2,
    activeTab,
    useTraditional,
    filteredL1,
    filteredL2,
    setSelectedL1,
    setSelectedL2,
    setSearchL1,
    setSearchL2,
    setActiveTab,
    setUseTraditional,
    onConfirm,
    showTitle,
    showClose,
    onDismiss,
    getName,
    getNameL1,
    l2Rtl,
    storedLevels,
    isSwitcher = false,
  } = props;

  const t = useT();

  const isL1 = activeTab === 'l1';
  const search = isL1 ? searchL1 : searchL2;
  const setSearch = isL1 ? setSearchL1 : setSearchL2;
  const sections = isL1 ? filteredL1 : filteredL2;
  const selectedCode = isL1 ? selectedL1 : selectedL2;
  const accentBg = isL1 ? 'bg-primary' : 'bg-accent';
  const accentText = 'text-primary-foreground';
  const resolveName = (code: string) => (isL1 ? getNameL1 ?? getName : getName)(code);

  // True when at least one section has items (search can return empty).
  const hasResults = sections.some((s) => s.data.length > 0);

  const handleSelect = (code: string) => {
    if (isL1) {
      setSelectedL1(code);
    } else {
      setSelectedL2(code);
    }
  };

  return (
    <div className="w-full min-w-0">
      {/* Header / title */}
      {showTitle && (
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-foreground">{t('title.welcome')}</h1>
          <p className="mt-1 text-muted-foreground">{t('msg.choose_languages')}</p>
        </div>
      )}

      {/* Close button */}
      {showClose && (
        <div className="mb-4 flex justify-end">
          <button
            onClick={onDismiss}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            aria-label={t('action.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Tab bar */}
      <div className="mb-3">
        <div className="flex rounded-lg border border-border bg-muted p-0.5">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 rounded-md py-2 text-sm font-semibold transition-colors ${
                activeTab === tab
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab === 'l1' ? t('title.i_speak') : t('title.i_learning')}
            </button>
          ))}
        </div>
      </div>

      {/* Bordered panel: search + language list */}
      <div className="mb-4 rounded-xl border border-border bg-card">
        {/* Search */}
        {!isL1 && (
          <div className="px-4 pt-4 pb-2">
            <div className="flex items-center rounded-lg border border-input bg-background px-3 py-2 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="ml-2 min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                placeholder={t('placeholder.search_languages')}
                autoCapitalize="none"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="ml-1 shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={t('action.clear')}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Language list */}
        <div className="max-h-80 overflow-y-auto px-4 pb-4">
          {hasResults ? (
            sections.map((section: LanguageSection) => (
              <div key={section.title} className="space-y-1 pb-2">
                {!isL1 && section.title && (
                  <div className="sticky top-0 z-10 bg-card px-1 pt-2 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {section.title}
                  </div>
                )}
                {section.data.map((code) => {
                  const isSelected = code === selectedCode;
                  const level = isL1 ? undefined : storedLevels?.[code];
                  // L1 tab shows native self-names (RTL per language); L2 tab
                  // shows names translated into the UI locale (follow its direction).
                  const nameRtl = isL1 ? isRTL(code) : (l2Rtl ?? false);
                  return (
                    <button
                      key={code}
                      onClick={() => handleSelect(code)}
                      aria-pressed={isSelected}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                        isSelected
                          ? `${accentBg} ${accentText} shadow-sm`
                          : 'text-foreground hover:bg-muted'
                      }`}
                      dir="ltr"
                    >
                      {!isL1 && (
                        <span className="text-base leading-none" aria-hidden="true">
                          {flagEmoji(code)}
                        </span>
                      )}
                      <span dir={nameRtl ? 'rtl' : 'ltr'} className="min-w-0 flex-1 truncate text-left">{resolveName(code)}</span>
                      {!isL1 && isExperimentalL2(code) && (
                        <span role="img" aria-label={t('label.experimental')} title={t('label.experimental')} className={"shrink-0 " + (isSelected ? "text-primary-foreground/80" : "text-muted-foreground/70")}>
                          <FlaskConical size={14} aria-hidden="true" />
                        </span>
                      )}
                      {level !== undefined && (
                        <span className={levelBgClass(level) + " shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground"}
                          aria-label={t('label.level') + ': ' + switcherLevelLabel(level, code)}>
                          {switcherLevelLabel(level, code)}
                        </span>
                      )}
                      {(isSwitcher || !isSelected || level !== undefined) && (
                        <span className={`shrink-0 text-xs font-medium ${isSelected ? "text-primary-foreground/80" : "text-muted-foreground/70"}`}>
                          {code.toUpperCase()}
                        </span>
                      )}
                      {!isSwitcher && isSelected && <Check className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ))
          ) : (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {t('msg.no_languages_match')}
            </div>
          )}
        </div>
      </div>

      {/* Summary bar */}
      <div className={isSwitcher ? "space-y-2" : "rounded-xl border border-border bg-card px-4 py-3"}>
        {/* Script toggle for Chinese */}
        {selectedL2 === 'zh' && (
          <div className="mb-2 flex rounded-lg border border-border bg-muted p-0.5">
            <button
              onClick={() => setUseTraditional(false)}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                !useTraditional
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('setting.simplified')}
            </button>
            <button
              onClick={() => setUseTraditional(true)}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                useTraditional
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('setting.traditional')}
            </button>
          </div>
        )}

        {/* Bottom action: Next (L1) or Start Learning (L2) */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {activeTab === 'l1' && (
            <button
              onClick={() => setActiveTab('l2')}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-lg bg-primary px-4 font-bold text-primary-foreground shadow-sm transition-colors whitespace-normal hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${isSwitcher ? "w-full min-h-12 justify-center py-3 text-center text-base" : "py-2 text-left text-sm"}`}
            >
              {t('action.next')}
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          )}

          {activeTab === 'l2' && selectedL2 && (
            <button
              onClick={onConfirm}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-lg bg-accent px-4 font-bold text-accent-foreground shadow-sm transition-colors whitespace-normal hover:bg-accent/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${isSwitcher ? "w-full min-h-12 justify-center py-3 text-center text-base" : "py-2 text-left text-sm"}`}
            >
              {t('action.start_learning_lang', { name: getName(selectedL2) })}
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
